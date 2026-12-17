import { createHash, randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import type { CreationDeclarationPerte, DeclarationPerte, PageDeclarationPerte } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { type ContexteTrace, JournalService } from '../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';
import { NotificationsService } from '../socle/notifications/notifications.service.js';
import { NumerotationService } from '../socle/numerotation/numerotation.service.js';
import { jour } from '../socle/jour.js';

/** UUID déterministe pour l’idempotence des notifications. */
function uuidEvenement(cle: string): string {
  const h = createHash('sha256').update(cle).digest();
  const b = Buffer.from(h.subarray(0, 16));
  b[6] = (b[6]! & 0x0f) | 0x50;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const hex = b.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Déclarations de perte / vol (US-083 T1). */

/** Statuts depuis lesquels un bien peut être déclaré perdu ou volé (T11, T23, T24, T25). */
const STATUTS_DECLARABLES = new Set(['EN_SERVICE', 'EN_STOCK', 'EN_TRANSIT', 'EN_PRET']);
@Injectable()
export class DeclarationsPerteService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
    @Inject(NumerotationService) private readonly numeros: NumerotationService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  async lister(entiteId: string, page: number, taille: number): Promise<PageDeclarationPerte> {
    return this.base.avecEntites([entiteId], async (client) => {
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM sortie.declaration_perte_vol WHERE entite_id = $1`,
        [entiteId],
      );
      const rows = await client.query(
        `SELECT * FROM sortie.declaration_perte_vol WHERE entite_id = $1
         ORDER BY cree_le DESC LIMIT $2 OFFSET $3`,
        [entiteId, taille, (page - 1) * taille],
      );
      return {
        donnees: rows.rows.map((r) => mapDeclaration(r as Record<string, unknown>)),
        page,
        taille,
        total: Number(total.rows[0]!.n),
      };
    });
  }

  async lire(entiteId: string, id: string): Promise<DeclarationPerte> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query(
        `SELECT * FROM sortie.declaration_perte_vol WHERE entite_id = $1 AND id = $2`,
        [entiteId, id],
      );
      if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Déclaration introuvable.');
      return mapDeclaration(r.rows[0]! as Record<string, unknown>);
    });
  }

  async creer(
    entiteId: string,
    utilisateurId: string,
    demande: CreationDeclarationPerte,
    cleIdempotence: string,
    contexte: ContexteTrace,
  ): Promise<{ declaration: DeclarationPerte; rejouee: boolean }> {
    const empreinte = createHash('sha256').update(JSON.stringify(demande)).digest('hex');
    return this.base.avecEntites([entiteId], async (client) => {
      const existante = await client.query<{
        empreinte_requete: string;
        statut: string;
        reponse: unknown;
      }>(
        `SELECT empreinte_requete, statut, reponse FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`,
        [utilisateurId, cleIdempotence],
      );
      if (existante.rows[0]) {
        const ligne = existante.rows[0]!;
        if (ligne.empreinte_requete !== empreinte) {
          throw new ErreurMetier('CLE_IDEMPOTENCE_REUTILISEE', 'Clé d’idempotence déjà utilisée.');
        }
        if (ligne.statut === 'EN_COURS') {
          throw new ErreurMetier('REQUETE_IDEMPOTENTE_EN_COURS', 'Requête idempotente en cours.');
        }
        return { declaration: ligne.reponse as DeclarationPerte, rejouee: true };
      }
      await client.query(
        `INSERT INTO socle.cle_idempotence (cle, utilisateur_id, entite_id, methode, route, empreinte_requete)
         VALUES ($1,$2,$3,'POST','POST /api/v1/declarations-perte',$4)`,
        [cleIdempotence, utilisateurId, entiteId, empreinte],
      );
      try {
        const bien = await client.query<{ id: string; statut: string }>(
          `SELECT id, statut FROM patrimoine.bien WHERE entite_id = $1 AND id = $2`,
          [entiteId, demande.bienId],
        );
        if (!bien.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Bien introuvable.');
        if (!STATUTS_DECLARABLES.has(bien.rows[0]!.statut)) {
          throw new ErreurMetier('BIEN_TRANSITION_INTERDITE', 'Statut non déclarable.');
        }
        if (demande.type === 'VOL' && !demande.plainte) {
          // T1 : plainte facultative à la déclaration, contrôlée avant exécution
        }
        const entite = await client.query<{ code: string }>(
          `SELECT code FROM referentiel.entite WHERE id = $1`,
          [entiteId],
        );
        const annee = demande.dateConstat.slice(0, 4);
        const seq = await this.numeros.prochain(client, entiteId, 'DPV', annee);
        const numero = `DPV-${entite.rows[0]!.code}-${annee}-${seq.padStart(6, '0')}`;
        const id = randomUUID();
        await client.query(
          `INSERT INTO sortie.declaration_perte_vol
             (id, entite_id, numero, bien_id, nature, date_constat, lieu_constat, circonstances,
              declarant_id, statut, plainte_numero, plainte_date, plainte_autorite, cree_par, version)
           VALUES ($1,$2,$3,$4,$5,$6::date,$7,$8,$9,'DECLAREE',$10,$11::date,$12,$9,1)`,
          [
            id,
            entiteId,
            numero,
            demande.bienId,
            demande.type,
            demande.dateConstat,
            demande.lieuConstat,
            demande.circonstances,
            utilisateurId,
            demande.plainte?.numero ?? null,
            demande.plainte?.date ?? null,
            demande.plainte?.autorite ?? null,
          ],
        );
        const declaration = await this.vue(client, entiteId, id);
        await this.journal.insererCreation(
          client,
          entiteId,
          utilisateurId,
          'declaration_perte_vol',
          id,
          { type: demande.type, bienId: demande.bienId },
          contexte,
        );
        const natureLibelle = demande.type === 'VOL' ? 'vol' : 'perte';
        await this.notifications.notifierPermission(client, {
          entiteId,
          permissionCode: 'perte-vol:qualifier',
          exclusIds: [utilisateurId],
          typeEvenement: 'TACHE_A_TRAITER',
          titre: `Déclaration de ${natureLibelle} à qualifier`,
          message: `La déclaration « ${numero} » a été créée et attend votre qualification.`,
          objetType: 'declaration_perte_vol',
          objetId: id,
          priorite: 'HAUTE',
          creePar: utilisateurId,
          evenementCle: uuidEvenement(`declaration-perte:creer:${id}`),
        });
        await client.query(
          `UPDATE socle.cle_idempotence SET statut = 'TERMINE', code_http = 201, reponse = $3::jsonb
           WHERE utilisateur_id = $1 AND cle = $2`,
          [utilisateurId, cleIdempotence, JSON.stringify(declaration)],
        );
        return { declaration, rejouee: false };
      } catch (erreur) {
        await client.query(`DELETE FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`, [
          utilisateurId,
          cleIdempotence,
        ]);
        throw erreur;
      }
    });
  }

  async enregistrerPlainte(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    plainte: { numero: string; date: string; autorite: string },
    contexte: ContexteTrace,
  ): Promise<DeclarationPerte> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query(
        `SELECT * FROM sortie.declaration_perte_vol WHERE entite_id = $1 AND id = $2 FOR UPDATE`,
        [entiteId, id],
      );
      if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Déclaration introuvable.');
      const d = r.rows[0] as Record<string, unknown>;
      if (Number(d['version']) !== versionAttendue) {
        throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
      }
      if (String(d['nature']) !== 'VOL') {
        throw new ErreurMetier('REQUETE_INVALIDE', 'Plainte réservée aux déclarations de type VOL.');
      }
      await client.query(
        `UPDATE sortie.declaration_perte_vol
         SET plainte_numero = $2, plainte_date = $3::date, plainte_autorite = $4,
             modifie_par = $5, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [id, plainte.numero, plainte.date, plainte.autorite, utilisateurId],
      );
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'declaration_perte_vol',
        id,
        { plainte: null },
        { plainte },
        contexte,
        'Enregistrement plainte vol',
      );
      return this.vue(client, entiteId, id);
    });
  }

  async qualifier(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    imputer: boolean,
    agentImputeId: string | undefined,
    commentaire: string,
    contexte: ContexteTrace,
  ): Promise<DeclarationPerte> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query(
        `SELECT * FROM sortie.declaration_perte_vol WHERE entite_id = $1 AND id = $2 FOR UPDATE`,
        [entiteId, id],
      );
      if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Déclaration introuvable.');
      const d = r.rows[0] as Record<string, unknown>;
      if (Number(d['version']) !== versionAttendue) {
        throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
      }
      if (String(d['statut']) !== 'DECLAREE') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Déjà qualifiée.');
      }
      if (String(d['declarant_id']) === utilisateurId) {
        throw new ErreurMetier('SEPARATION_DES_TACHES', 'Le déclarant ne peut pas qualifier.', {
          regle: 'RG-DRT-01',
        });
      }
      if (imputer && !agentImputeId) {
        throw new ErreurMetier('REQUETE_INVALIDE', 'agentImputeId obligatoire si imputer=true.');
      }

      const bienId = String(d['bien_id']);
      const bien = await client.query<{ statut: string; detenteur_agent_id: string | null }>(
        `SELECT statut, detenteur_agent_id FROM patrimoine.bien WHERE id = $1 FOR UPDATE`,
        [bienId],
      );
      if (!bien.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Bien introuvable.');
      const statutAvant = bien.rows[0]!.statut;
      // AJ-09 : T11 (en service), T23 (en prêt), T24 (en transit), T25 (en stock) → manquant.
      if (STATUTS_DECLARABLES.has(statutAvant)) {
        await client.query(
          `UPDATE patrimoine.bien
           SET statut = 'MANQUANT', modifie_par = $2, modifie_le = now(), version = version + 1
           WHERE id = $1`,
          [bienId, utilisateurId],
        );
        if (statutAvant === 'EN_PRET') {
          // Le prêt en cours est clos « non restitué » : il ne peut plus être retourné.
          await client.query(
            `UPDATE exploitation.pret_bien
             SET statut = 'NON_RESTITUE', modifie_par = $2, modifie_le = now(), version = version + 1
             WHERE bien_id = $1 AND statut = 'EN_COURS'`,
            [bienId, utilisateurId],
          );
        }
        await this.journal.insererModification(
          client,
          entiteId,
          utilisateurId,
          'bien',
          bienId,
          { statut: statutAvant },
          { statut: 'MANQUANT' },
          contexte,
          'Déclaration de perte ou vol qualifiée',
        );
      }

      const nature = String(d['nature']);
      const dossierId = randomUUID();
      const entite = await client.query<{ code: string }>(
        `SELECT code FROM referentiel.entite WHERE id = $1`,
        [entiteId],
      );
      const annee = new Date().getUTCFullYear().toString();
      const seq = await this.numeros.prochain(client, entiteId, 'DSO', annee);
      const numero = `DSO-${entite.rows[0]!.code}-${annee}-${seq.padStart(6, '0')}`;
      await client.query(
        `INSERT INTO sortie.dossier_sortie
           (id, entite_id, numero, nature, origine, statut, initie_par, cree_par, version)
         VALUES ($1,$2,$3,'PERTE_VOL','DECLARATION_PERTE_VOL','PROPOSE',$4,$4,1)`,
        [dossierId, entiteId, numero, utilisateurId],
      );
      await client.query(
        `INSERT INTO sortie.ligne_dossier_sortie
           (id, entite_id, dossier_id, rang, bien_id, motif, statut_bien_avant, statut_ligne, cree_par, version)
         VALUES ($1,$2,$3,1,$4,$5,$6,'PROPOSEE',$7,1)`,
        [
          randomUUID(),
          entiteId,
          dossierId,
          bienId,
          nature === 'VOL' ? 'VOL' : 'PERTE',
          statutAvant,
          utilisateurId,
        ],
      );

      await client.query(
        `UPDATE sortie.declaration_perte_vol
         SET statut = 'ACCEPTEE', qualifie_par = $2, qualifie_le = now(),
             motif_qualification = $3, imputation_agent = $4, agent_imputable_id = $5,
             dossier_sortie_id = $6, modifie_par = $2, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [
          id,
          utilisateurId,
          commentaire,
          imputer,
          imputer ? (agentImputeId ?? bien.rows[0]!.detenteur_agent_id) : null,
          dossierId,
        ],
      );

      const apres = await this.vue(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'declaration_perte_vol',
        id,
        { statut: 'DECLAREE' },
        { statut: 'ACCEPTEE', dossierSortieId: dossierId },
        contexte,
        'Qualification déclaration',
      );
      const natureLibelle = nature === 'VOL' ? 'vol' : 'perte';
      const declarantId = String(d['declarant_id']);
      await this.notifications.emettreInApp(client, {
        entiteId,
        destinataireId: declarantId,
        typeEvenement: 'TRAITEMENT_TERMINE',
        titre: `Déclaration de ${natureLibelle} qualifiée`,
        message: `La déclaration « ${apres.numero ?? id.slice(0, 8)} » a été acceptée. Dossier de sortie « ${numero} » ouvert.`,
        objetType: 'declaration_perte_vol',
        objetId: id,
        priorite: 'NORMALE',
        creePar: utilisateurId,
        evenementId: uuidEvenement(`declaration-perte:qualifier:${id}:${declarantId}`),
      });
      await this.notifications.notifierPermission(client, {
        entiteId,
        permissionCode: 'dossier-sortie:lire',
        exclusIds: [utilisateurId, declarantId],
        typeEvenement: 'TRAITEMENT_TERMINE',
        titre: `Dossier de ${natureLibelle} ouvert`,
        message: `La déclaration « ${apres.numero ?? id.slice(0, 8)} » a ouvert le dossier « ${numero} ».`,
        objetType: 'dossier_sortie',
        objetId: dossierId,
        priorite: 'NORMALE',
        creePar: utilisateurId,
        evenementCle: uuidEvenement(`declaration-perte:dossier:${dossierId}`),
      });
      await this.notifications.notifierPermission(client, {
        entiteId,
        permissionCode: 'dossier-sortie:creer',
        exclusIds: [utilisateurId],
        typeEvenement: 'TACHE_A_TRAITER',
        titre: `Dossier de ${natureLibelle} à examiner`,
        message: `Le dossier « ${numero} » issu de la déclaration attend une mise en examen.`,
        objetType: 'dossier_sortie',
        objetId: dossierId,
        priorite: 'HAUTE',
        creePar: utilisateurId,
        evenementCle: uuidEvenement(`declaration-perte:examen:${dossierId}`),
      });
      return apres;
    });
  }

  private async vue(client: PoolClient, entiteId: string, id: string): Promise<DeclarationPerte> {
    const r = await client.query(
      `SELECT * FROM sortie.declaration_perte_vol WHERE entite_id = $1 AND id = $2`,
      [entiteId, id],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Déclaration introuvable.');
    return mapDeclaration(r.rows[0]! as Record<string, unknown>);
  }
}

function mapDeclaration(r: Record<string, unknown>): DeclarationPerte {
  const statutDb = String(r['statut']);
  const statut =
    statutDb === 'ACCEPTEE'
      ? ('QUALIFIEE' as const)
      : statutDb === 'REJETEE'
        ? ('REJETEE' as const)
        : ('DECLAREE' as const);
  return {
    id: String(r['id']),
    entiteId: String(r['entite_id']),
    bienId: String(r['bien_id']),
    type: r['nature'] as 'PERTE' | 'VOL',
    dateConstat: jour(r['date_constat']),
    circonstances: String(r['circonstances']),
    lieuConstat: String(r['lieu_constat']),
    declarantId: String(r['declarant_id']),
    statut,
    numero: String(r['numero']),
    ...(r['plainte_numero']
      ? {
          plainte: {
            numero: String(r['plainte_numero']),
            date: jour(r['plainte_date']),
            autorite: String(r['plainte_autorite'] ?? ''),
          },
        }
      : {}),
    imputationAgentId: r['agent_imputable_id'] != null ? String(r['agent_imputable_id']) : null,
    imputationLevee: r['imputation_levee_par'] != null,
    qualifieeParId: r['qualifie_par'] != null ? String(r['qualifie_par']) : null,
    dossierSortieId: r['dossier_sortie_id'] != null ? String(r['dossier_sortie_id']) : null,
    version: Number(r['version'] ?? 1),
    ...(r['cree_le'] instanceof Date ? { creeLe: r['cree_le'].toISOString() } : {}),
    ...(r['cree_par'] ? { creePar: String(r['cree_par']) } : {}),
  };
}
