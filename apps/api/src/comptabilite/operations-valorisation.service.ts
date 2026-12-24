import { createHash, randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import type {
  CreationOperationValorisation,
  OperationValorisation,
  PageOperationValorisation,
} from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { type ContexteTrace, JournalService } from '../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';
import { MoteurEcritures } from '../socle/comptabilite/moteur-ecritures.service.js';
import { NotificationsService } from '../socle/notifications/notifications.service.js';
import { NumerotationService } from '../socle/numerotation/numerotation.service.js';
import { jour } from '../socle/jour.js';
import { moisRestants } from './lineaire.js';

/** UUID déterministe pour l’idempotence des notifications. */
function uuidEvenement(cle: string): string {
  const h = createHash('sha256').update(cle).digest();
  const b = Buffer.from(h.subarray(0, 16));
  b[6] = (b[6]! & 0x0f) | 0x50;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const hex = b.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Opérations de valorisation (US-054 T1 : révision de durée). */
@Injectable()
export class OperationsValorisationService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
    @Inject(NumerotationService) private readonly numeros: NumerotationService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(MoteurEcritures) private readonly ecritures: MoteurEcritures,
  ) {}

  async lister(entiteId: string, page: number, taille: number): Promise<PageOperationValorisation> {
    return this.base.avecEntites([entiteId], async (client) => {
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM comptabilite.operation_valorisation WHERE entite_id = $1`,
        [entiteId],
      );
      const rows = await client.query(
        `SELECT o.*, e.devise_tenue
         FROM comptabilite.operation_valorisation o
         JOIN referentiel.entite e ON e.id = o.entite_id
         WHERE o.entite_id = $1
         ORDER BY o.cree_le DESC LIMIT $2 OFFSET $3`,
        [entiteId, taille, (page - 1) * taille],
      );
      return {
        donnees: rows.rows.map((r) => mapOperation(r as Record<string, unknown>)),
        page,
        taille,
        total: Number(total.rows[0]!.n),
      };
    });
  }

  async lire(entiteId: string, id: string): Promise<OperationValorisation> {
    return this.base.avecEntites([entiteId], async (client) => this.vue(client, entiteId, id));
  }

  async creer(
    entiteId: string,
    utilisateurId: string,
    demande: CreationOperationValorisation,
    cleIdempotence: string,
    contexte: ContexteTrace,
  ): Promise<{ operation: OperationValorisation; rejouee: boolean }> {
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
        return { operation: ligne.reponse as OperationValorisation, rejouee: true };
      }
      await client.query(
        `INSERT INTO socle.cle_idempotence (cle, utilisateur_id, entite_id, methode, route, empreinte_requete)
         VALUES ($1,$2,$3,'POST','POST /api/v1/operations-valorisation',$4)`,
        [cleIdempotence, utilisateurId, entiteId, empreinte],
      );
      try {
        const typesOk = new Set([
          'REVISION_DUREE',
          'VALORISATION_BIEN_ANCIEN',
          'DEPRECIATION',
          'REPRISE_DEPRECIATION',
          'REEVALUATION',
          'DEPENSE_ULTERIEURE',
          // Révision de la base amortissable par la valeur résiduelle (changement d'estimation).
          'REVISION_BASE',
        ]);
        if (!typesOk.has(demande.type)) {
          throw new ErreurMetier('REQUETE_INVALIDE', `Type « ${demande.type} » non supporté.`);
        }
        if (
          (demande.type === 'REVISION_DUREE' || demande.type === 'VALORISATION_BIEN_ANCIEN') &&
          (!demande.nouvelleDureeMois || demande.nouvelleDureeMois < 1)
        ) {
          throw new ErreurMetier('REQUETE_INVALIDE', 'nouvelleDureeMois obligatoire.');
        }
        const montantNum = Number(demande.valeurEstimee ?? demande.montant ?? NaN);
        const besoinMontant = [
          'VALORISATION_BIEN_ANCIEN',
          'DEPRECIATION',
          'REPRISE_DEPRECIATION',
          'REEVALUATION',
          'DEPENSE_ULTERIEURE',
        ].includes(demande.type);
        if (besoinMontant && !(Number.isFinite(montantNum) && montantNum > 0)) {
          throw new ErreurMetier('REQUETE_INVALIDE', 'montant / valeurEstimee obligatoire.');
        }
        if (demande.type === 'REVISION_BASE' && !(Number.isFinite(montantNum) && montantNum >= 0)) {
          throw new ErreurMetier('REQUETE_INVALIDE', 'Nouvelle valeur résiduelle obligatoire (0 ou plus).');
        }
        const valeur =
          demande.type === 'VALORISATION_BIEN_ANCIEN' || demande.type === 'REEVALUATION' ? montantNum : null;
        const montant = [
          'DEPRECIATION',
          'REPRISE_DEPRECIATION',
          'DEPENSE_ULTERIEURE',
          'REVISION_BASE',
        ].includes(demande.type)
          ? montantNum
          : null;
        const bien = await client.query<{ id: string; statut: string }>(
          `SELECT id, statut FROM patrimoine.bien WHERE entite_id = $1 AND id = $2`,
          [entiteId, demande.bienId],
        );
        if (!bien.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Bien introuvable.');
        if (['SORTI', 'REFORME'].includes(bien.rows[0]!.statut)) {
          throw new ErreurMetier('OPERATION_INTERDITE_BIEN_SORTI', 'Bien sorti.');
        }
        if (demande.type !== 'VALORISATION_BIEN_ANCIEN') {
          const plan = await client.query(
            `SELECT 1 FROM comptabilite.plan_amortissement
             WHERE bien_id = $1 AND type_plan = 'COMPTABLE' AND courant AND statut = 'ACTIF'`,
            [demande.bienId],
          );
          if (!plan.rows[0]) {
            throw new ErreurMetier('TRANSITION_INTERDITE', 'Aucun plan comptable actif.');
          }
        }
        const typesPlan = demande.typePlans?.length ? demande.typePlans : (['COMPTABLE'] as const);
        const id = randomUUID();
        await client.query(
          `INSERT INTO comptabilite.operation_valorisation
             (id, entite_id, bien_id, type_operation, types_plan, date_effet,
              nouvelle_duree_restante_mois, nouvelle_valeur, montant, motif, statut, initie_par, cree_par, version)
           VALUES ($1,$2,$3,$4,$5::text[],$6::date,$7,$8,$9,$10,'BROUILLON',$11,$11,1)`,
          [
            id,
            entiteId,
            demande.bienId,
            demande.type,
            typesPlan,
            demande.dateEffet,
            demande.nouvelleDureeMois ?? null,
            valeur,
            montant,
            demande.justification,
            utilisateurId,
          ],
        );
        const operation = await this.vue(client, entiteId, id);
        await this.journal.insererCreation(
          client,
          entiteId,
          utilisateurId,
          'operation_valorisation',
          id,
          { type: demande.type, bienId: demande.bienId },
          contexte,
        );
        await client.query(
          `UPDATE socle.cle_idempotence SET statut = 'TERMINE', code_http = 201, reponse = $3::jsonb
           WHERE utilisateur_id = $1 AND cle = $2`,
          [utilisateurId, cleIdempotence, JSON.stringify(operation)],
        );
        return { operation, rejouee: false };
      } catch (erreur) {
        await client.query(`DELETE FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`, [
          utilisateurId,
          cleIdempotence,
        ]);
        throw erreur;
      }
    });
  }

  async soumettre(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<OperationValorisation> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query(
        `SELECT * FROM comptabilite.operation_valorisation WHERE entite_id = $1 AND id = $2 FOR UPDATE`,
        [entiteId, id],
      );
      if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Opération introuvable.');
      const o = r.rows[0] as Record<string, unknown>;
      if (Number(o['version']) !== versionAttendue) {
        throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
      }
      if (String(o['statut']) !== 'BROUILLON') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Seule une opération brouillon peut être soumise.');
      }
      await client.query(
        `UPDATE comptabilite.operation_valorisation
         SET statut = 'SOUMISE', modifie_par = $2, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [id, utilisateurId],
      );
      const apres = await this.vue(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'operation_valorisation',
        id,
        { statut: 'BROUILLON' },
        { statut: 'SOUMISE' },
        contexte,
        'Soumission opération valorisation',
      );
      await this.notifications.notifierPermission(client, {
        entiteId,
        permissionCode: 'operation-valorisation:valider',
        exclusIds: [utilisateurId],
        typeEvenement: 'TACHE_A_TRAITER',
        titre: 'Valorisation à valider',
        message: `Une révision de durée attend la validation DAF.`,
        objetType: 'operation_valorisation',
        objetId: id,
        priorite: 'HAUTE',
        creePar: utilisateurId,
        evenementCle: uuidEvenement(`valorisation:soumettre:${id}`),
      });
      return apres;
    });
  }

  async valider(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<OperationValorisation> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query(
        `SELECT * FROM comptabilite.operation_valorisation WHERE entite_id = $1 AND id = $2 FOR UPDATE`,
        [entiteId, id],
      );
      if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Opération introuvable.');
      const o = r.rows[0] as Record<string, unknown>;
      if (Number(o['version']) !== versionAttendue) {
        throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
      }
      if (String(o['statut']) !== 'SOUMISE') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Opération non soumise.');
      }
      if (String(o['initie_par']) === utilisateurId) {
        throw new ErreurMetier('SEPARATION_DES_TACHES', 'L’initiateur ne peut pas valider.', {
          regle: 'RG-DRT-01',
        });
      }

      const bienId = String(o['bien_id']);
      const typeOp = String(o['type_operation']);
      const dateEffetBrut = o['date_effet'];
      const dateEffet =
        dateEffetBrut instanceof Date
          ? dateEffetBrut.toISOString().slice(0, 10)
          : String(dateEffetBrut).slice(0, 10);
      const nouvelleDureeBrut = o['nouvelle_duree_restante_mois'];
      const typesPlan = (o['types_plan'] as string[]) ?? ['COMPTABLE'];
      const nouvelleValeur = o['nouvelle_valeur'] != null ? Number(o['nouvelle_valeur']) : null;
      const montantOp = o['montant'] != null ? Number(o['montant']) : null;

      // État comptable avant l'opération, pour l'écriture (CPT-05).
      const avantOp = await client.query<{
        categorie_id: string;
        code_bien: string;
        libelle: string;
        valeur_origine: string;
        cumul: string;
      }>(
        `SELECT b.categorie_id, b.code_bien, b.libelle, coalesce(b.valeur_origine, 0)::text AS valeur_origine,
                coalesce((SELECT p.cumul_initial + coalesce((
                            SELECT sum(l.dotation) FROM comptabilite.ligne_amortissement l
                            WHERE l.plan_id = p.id AND l.statut = 'COMPTABILISEE'), 0)
                          FROM comptabilite.plan_amortissement p
                          WHERE p.bien_id = b.id AND p.type_plan = 'COMPTABLE' AND p.courant LIMIT 1), 0)::text AS cumul
         FROM patrimoine.bien b WHERE b.id = $1`,
        [bienId],
      );

      if ((typeOp === 'VALORISATION_BIEN_ANCIEN' || typeOp === 'REEVALUATION') && nouvelleValeur != null) {
        await client.query(
          `UPDATE patrimoine.bien
           SET valeur_origine = $2, modifie_par = $3, modifie_le = now(), version = version + 1
           WHERE id = $1`,
          [bienId, nouvelleValeur, utilisateurId],
        );
      }

      for (const typePlan of typesPlan) {
        const plan = await client.query(
          `SELECT * FROM comptabilite.plan_amortissement
           WHERE bien_id = $1 AND type_plan = $2 AND courant FOR UPDATE`,
          [bienId, typePlan],
        );
        if (plan.rows[0]) {
          const p = plan.rows[0] as Record<string, unknown>;
          const dureeActuelle = Number(p['duree_mois'] ?? 36);
          // Sans nouvelle durée, la valeur nette est répartie sur la durée restante du plan.
          const finPrevue =
            p['date_fin_prevue'] instanceof Date
              ? p['date_fin_prevue'].toISOString().slice(0, 10)
              : p['date_fin_prevue']
                ? String(p['date_fin_prevue']).slice(0, 10)
                : null;
          const nouvelleDuree =
            nouvelleDureeBrut != null && Number(nouvelleDureeBrut) > 0
              ? Number(nouvelleDureeBrut)
              : (moisRestants(dateEffet, finPrevue) ?? dureeActuelle);
          const baseActuelle = Number(p['base_amortissable']);
          // Cumul réel du plan : repris + dotations déjà calculées ou comptabilisées.
          const lignesPlan = await client.query<{ cumul: string }>(
            `SELECT coalesce(sum(dotation), 0)::text AS cumul FROM comptabilite.ligne_amortissement
             WHERE plan_id = $1 AND statut IN ('CALCULEE','COMPTABILISEE') AND type_ligne <> 'REPRISE_INITIALE'`,
            [p['id']],
          );
          const cumulActuel = Number(p['cumul_initial'] ?? 0) + Number(lignesPlan.rows[0]?.cumul ?? 0);
          let nouvelleBase = nouvelleValeur ?? baseActuelle;
          let nouveauCumul = typeOp === 'VALORISATION_BIEN_ANCIEN' ? 0 : cumulActuel;
          if (typeOp === 'DEPENSE_ULTERIEURE' && montantOp != null) {
            nouvelleBase = baseActuelle + montantOp;
          } else if (typeOp === 'DEPRECIATION' && montantOp != null) {
            const vnc = Math.max(0, baseActuelle - cumulActuel);
            if (montantOp > vnc) {
              throw new ErreurMetier('REEVALUATION_INFERIEURE_VNC', 'Dépréciation supérieure à la VNC.');
            }
            nouveauCumul = cumulActuel + montantOp;
          } else if (typeOp === 'REPRISE_DEPRECIATION' && montantOp != null) {
            nouveauCumul = Math.max(0, cumulActuel - montantOp);
          } else if (typeOp === 'REEVALUATION' && nouvelleValeur != null) {
            const vnc = Math.max(0, baseActuelle - cumulActuel);
            if (nouvelleValeur < vnc) {
              throw new ErreurMetier('REEVALUATION_INFERIEURE_VNC', 'Réévaluation inférieure à la VNC.');
            }
            nouvelleBase = nouvelleValeur;
            nouveauCumul = 0;
          }
          let nouvelleResiduelle = Number(p['valeur_residuelle'] ?? 0);
          if (typeOp === 'REVISION_BASE' && montantOp != null) {
            if (montantOp + nouveauCumul > nouvelleBase) {
              throw new ErreurMetier(
                'REQUETE_INVALIDE',
                'La valeur résiduelle dépasse la valeur nette comptable du bien.',
              );
            }
            nouvelleResiduelle = montantOp;
          }
          const dateFin = ajouterMois(dateEffet, nouvelleDuree);
          await client.query(
            `UPDATE comptabilite.plan_amortissement
             SET courant = false, statut = 'REMPLACE', modifie_par = $2, modifie_le = now(), version = version + 1
             WHERE id = $1`,
            [p['id'], utilisateurId],
          );
          await client.query(
            `INSERT INTO comptabilite.plan_amortissement
               (id, entite_id, bien_id, type_plan, numero_version, courant, plan_precedent_id, origine,
                operation_valorisation_id, methode, duree_mois, base_amortissable, valeur_residuelle,
                cumul_initial, date_debut, date_fin_prevue, convention_prorata, mode_arrondi,
                statut, motif_version, cree_par, version, unite_oeuvre_id, unites_totales, coefficient_degressif)
             VALUES ($1,$2,$3,$4,$5,true,$6,'OPERATION_VALORISATION',$7,$8,$9,$10::numeric,$11::numeric,
                     $12::numeric,$13::date,$14::date,$15,$16,'ACTIF',$17,$18,1,$19,$20,$21)`,
            [
              randomUUID(),
              entiteId,
              bienId,
              typePlan,
              Number(p['numero_version']) + 1,
              p['id'],
              id,
              p['methode'],
              nouvelleDuree,
              nouvelleBase,
              nouvelleResiduelle,
              nouveauCumul,
              dateEffet,
              dateFin,
              p['convention_prorata'],
              p['mode_arrondi'],
              String(o['motif']),
              utilisateurId,
              p['unite_oeuvre_id'] ?? null,
              p['unites_totales'] ?? null,
              p['coefficient_degressif'] ?? null,
            ],
          );
        } else if (typeOp === 'VALORISATION_BIEN_ANCIEN' && nouvelleValeur != null) {
          const nouvelleDuree =
            nouvelleDureeBrut != null && Number(nouvelleDureeBrut) > 0 ? Number(nouvelleDureeBrut) : 36;
          const dateFin = ajouterMois(dateEffet, nouvelleDuree);
          await client.query(
            `INSERT INTO comptabilite.plan_amortissement
               (id, entite_id, bien_id, type_plan, numero_version, courant, origine,
                operation_valorisation_id, methode, duree_mois, base_amortissable, valeur_residuelle,
                cumul_initial, date_debut, date_fin_prevue, convention_prorata, mode_arrondi,
                statut, motif_version, cree_par, version)
             VALUES ($1,$2,$3,$4,1,true,'OPERATION_VALORISATION',$5,'LINEAIRE',$6,$7::numeric,0,
                     0,$8::date,$9::date,'MOIS_ENTIERS','DEMI_SUPERIEUR','ACTIF',$10,$11,1)`,
            [
              randomUUID(),
              entiteId,
              bienId,
              typePlan,
              id,
              nouvelleDuree,
              nouvelleValeur,
              dateEffet,
              dateFin,
              String(o['motif']),
              utilisateurId,
            ],
          );
        }
      }

      const etat = avantOp.rows[0];
      if (
        etat &&
        typesPlan.includes('COMPTABLE') &&
        typeOp !== 'REVISION_DUREE' &&
        typeOp !== 'REVISION_BASE'
      ) {
        const brut = Number(etat.valeur_origine);
        const cumul = Math.min(Number(etat.cumul), brut);
        const montants =
          typeOp === 'REEVALUATION' && nouvelleValeur != null
            ? {
                CUMUL_AMORTISSEMENTS: cumul.toFixed(2),
                ECART_REEVALUATION: (nouvelleValeur - (brut - cumul)).toFixed(2),
              }
            : typeOp === 'VALORISATION_BIEN_ANCIEN'
              ? { VALEUR_RETENUE: nouvelleValeur ?? 0 }
              : { MONTANT_OPERATION: montantOp ?? 0 };
        await this.ecritures.generer(client, {
          entiteId,
          evenement: typeOp,
          categorieId: etat.categorie_id,
          bienId,
          dateComptable: dateEffet,
          sourceType: 'OPERATION_VALORISATION',
          sourceId: id,
          libelle: `${etat.code_bien} ${etat.libelle}`,
          montants,
          utilisateurId,
        });
      }

      const annee = dateEffet.slice(0, 4);
      const seq = await this.numeros.prochain(client, entiteId, 'OVA', annee);
      const entite = await client.query<{ code: string }>(
        `SELECT code FROM referentiel.entite WHERE id = $1`,
        [entiteId],
      );
      const numero = `OVA-${entite.rows[0]!.code}-${annee}-${seq.padStart(6, '0')}`;
      await client.query(
        `UPDATE comptabilite.operation_valorisation
         SET statut = 'VALIDEE', numero = $2, valide_par = $3, valide_le = now(),
             modifie_par = $3, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [id, numero, utilisateurId],
      );
      const apres = await this.vue(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'operation_valorisation',
        id,
        { statut: 'SOUMISE' },
        { statut: 'VALIDEE', numero },
        contexte,
        'Validation opération valorisation',
      );
      const initiateurId = String(o['initie_par']);
      if (initiateurId !== utilisateurId) {
        await this.notifications.emettreInApp(client, {
          entiteId,
          destinataireId: initiateurId,
          typeEvenement: 'PIECE_VALIDEE',
          titre: 'Valorisation validée',
          message: `L’opération « ${numero} » est validée — plan d’amortissement mis à jour.`,
          objetType: 'operation_valorisation',
          objetId: id,
          priorite: 'NORMALE',
          creePar: utilisateurId,
          evenementId: uuidEvenement(`valorisation:valider:${id}:${initiateurId}`),
        });
      }
      return apres;
    });
  }

  private async vue(client: PoolClient, entiteId: string, id: string): Promise<OperationValorisation> {
    const r = await client.query(
      `SELECT o.*, e.devise_tenue
       FROM comptabilite.operation_valorisation o
       JOIN referentiel.entite e ON e.id = o.entite_id
       WHERE o.entite_id = $1 AND o.id = $2`,
      [entiteId, id],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Opération introuvable.');
    return mapOperation(r.rows[0]! as Record<string, unknown>);
  }
}

function ajouterMois(dateIso: string, mois: number): string {
  const d = new Date(`${dateIso}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + mois);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

function mapOperation(r: Record<string, unknown>): OperationValorisation {
  return {
    id: String(r['id']),
    entiteId: String(r['entite_id']),
    bienId: String(r['bien_id']),
    type: r['type_operation'] as OperationValorisation['type'],
    dateEffet: jour(r['date_effet']),
    statut: String(r['statut']) as OperationValorisation['statut'],
    devise: String(r['devise_tenue'] ?? 'XOF') as OperationValorisation['devise'],
    version: Number(r['version'] ?? 1),
    numero: r['numero'] != null ? String(r['numero']) : null,
    initiateurId: String(r['initie_par']),
    typePlans: (r['types_plan'] as OperationValorisation['typePlans']) ?? ['COMPTABLE'],
    ...(r['nouvelle_duree_restante_mois'] != null
      ? { nouvelleDureeMois: Number(r['nouvelle_duree_restante_mois']) }
      : {}),
    ...(r['motif'] ? { justification: String(r['motif']) } : {}),
    ...(r['valide_le'] instanceof Date ? { dateValidation: r['valide_le'].toISOString() } : {}),
    ...(r['cree_le'] instanceof Date ? { creeLe: r['cree_le'].toISOString() } : {}),
    ...(r['cree_par'] ? { creePar: String(r['cree_par']) } : {}),
  };
}
