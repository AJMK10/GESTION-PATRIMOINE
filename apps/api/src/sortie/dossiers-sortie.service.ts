import { createHash, randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import type { CreationDossierSortie, DossierSortie, PageDossierSortie } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { type ContexteTrace, JournalService } from '../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';
import { NotificationsService } from '../socle/notifications/notifications.service.js';
import { NumerotationService } from '../socle/numerotation/numerotation.service.js';

const MOTIFS = new Set([
  'OBSOLESCENCE',
  'HORS_USAGE',
  'IRREPARABLE',
  'SINISTRE',
  'CESSION_SOUHAITEE',
  'DON_SOUHAITE',
  'FIN_MISE_A_DISPOSITION',
]);

/** UUID déterministe pour l’idempotence des notifications. */
function uuidEvenement(cle: string): string {
  const h = createHash('sha256').update(cle).digest();
  const b = Buffer.from(h.subarray(0, 16));
  b[6] = (b[6]! & 0x0f) | 0x50;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const hex = b.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Dossiers de sortie (US-080 T1). */
@Injectable()
export class DossiersSortieService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
    @Inject(NumerotationService) private readonly numeros: NumerotationService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  async lister(entiteId: string, page: number, taille: number): Promise<PageDossierSortie> {
    return this.base.avecEntites([entiteId], async (client) => {
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM sortie.dossier_sortie WHERE entite_id = $1`,
        [entiteId],
      );
      const rows = await client.query(
        `SELECT * FROM sortie.dossier_sortie WHERE entite_id = $1
         ORDER BY cree_le DESC LIMIT $2 OFFSET $3`,
        [entiteId, taille, (page - 1) * taille],
      );
      const donnees: DossierSortie[] = [];
      for (const r of rows.rows) {
        donnees.push(await this.mapDossier(client, r));
      }
      return { donnees, page, taille, total: Number(total.rows[0]!.n) };
    });
  }

  async lire(entiteId: string, id: string): Promise<DossierSortie> {
    return this.base.avecEntites([entiteId], async (client) => this.vue(client, entiteId, id));
  }

  async creer(
    entiteId: string,
    utilisateurId: string,
    demande: CreationDossierSortie,
    cleIdempotence: string,
    contexte: ContexteTrace,
  ): Promise<{ dossier: DossierSortie; rejouee: boolean }> {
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
        return { dossier: ligne.reponse as DossierSortie, rejouee: true };
      }
      await client.query(
        `INSERT INTO socle.cle_idempotence (cle, utilisateur_id, entite_id, methode, route, empreinte_requete)
         VALUES ($1,$2,$3,'POST','POST /api/v1/dossiers-sortie',$4)`,
        [cleIdempotence, utilisateurId, entiteId, empreinte],
      );
      try {
        if (demande.type !== 'REFORME') {
          throw new ErreurMetier('REQUETE_INVALIDE', 'Seule la réforme est supportée en T1 (US-080).');
        }
        if (!demande.commissionId) {
          throw new ErreurMetier('REQUETE_INVALIDE', 'commissionId obligatoire pour une réforme.');
        }
        const com = await client.query(
          `SELECT 1 FROM sortie.commission_reforme WHERE entite_id = $1 AND id = $2 AND active`,
          [entiteId, demande.commissionId],
        );
        if (!com.rows[0]) throw new ErreurMetier('REQUETE_INVALIDE', 'Commission inactive ou introuvable.');

        const id = randomUUID();
        await client.query(
          `INSERT INTO sortie.dossier_sortie
             (id, entite_id, nature, origine, statut, commission_id, initie_par, cree_par, version)
           VALUES ($1,$2,'REFORME',$3,'BROUILLON',$4,$5,$5,1)`,
          [id, entiteId, demande.origine ?? 'FICHE', demande.commissionId, utilisateurId],
        );

        let rang = 1;
        for (const ligne of demande.lignes) {
          const motif = String(ligne.motif).toUpperCase();
          if (!MOTIFS.has(motif)) {
            throw new ErreurMetier('REQUETE_INVALIDE', `Motif « ${ligne.motif} » invalide.`);
          }
          const bien = await client.query<{
            id: string;
            statut: string;
            quantite: number;
            engagement_piece_id: string | null;
          }>(
            `SELECT id, statut, quantite, engagement_piece_id FROM patrimoine.bien
             WHERE entite_id = $1 AND id = $2 FOR UPDATE`,
            [entiteId, ligne.bienId],
          );
          if (!bien.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Bien introuvable.');
          if (bien.rows[0]!.statut === 'EN_STOCK') {
            throw new ErreurMetier(
              'BIEN_TRANSITION_INTERDITE',
              'Un bien en stock n’est pas proposable à la réforme.',
            );
          }
          if (bien.rows[0]!.statut !== 'EN_SERVICE') {
            throw new ErreurMetier(
              'BIEN_TRANSITION_INTERDITE',
              `Statut « ${bien.rows[0]!.statut} » non proposable.`,
            );
          }
          if (bien.rows[0]!.engagement_piece_id) {
            throw new ErreurMetier('BIEN_DEJA_ENGAGE', 'Le bien est engagé.');
          }
          if (Number(bien.rows[0]!.quantite) > 1) {
            throw new ErreurMetier('MOUVEMENT_PARTIEL_LOT_INTERDIT', 'Lot partiel interdit.', {
              regle: 'RG-BIEN-06',
            });
          }
          const etat = await client.query<{ id: string }>(
            `SELECT id FROM referentiel.valeur_referentiel
             WHERE type_referentiel = 'ETAT_PHYSIQUE' AND code = $1
               AND (entite_id IS NULL OR entite_id = $2)
             ORDER BY entite_id NULLS LAST LIMIT 1`,
            [ligne.etatConstate, entiteId],
          );
          await client.query(
            `INSERT INTO sortie.ligne_dossier_sortie
               (id, entite_id, dossier_id, rang, bien_id, motif, etat_physique_id, mode_souhaite,
                statut_bien_avant, statut_ligne, cree_par, version)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'PROPOSEE',$10,1)`,
            [
              randomUUID(),
              entiteId,
              id,
              rang,
              ligne.bienId,
              motif,
              etat.rows[0]?.id ?? null,
              ligne.modeSouhaite ?? null,
              bien.rows[0]!.statut,
              utilisateurId,
            ],
          );
          rang += 1;
        }

        const dossier = await this.vue(client, entiteId, id);
        await this.journal.insererCreation(
          client,
          entiteId,
          utilisateurId,
          'dossier_sortie',
          id,
          { type: 'REFORME', nbLignes: demande.lignes.length },
          contexte,
        );
        await client.query(
          `UPDATE socle.cle_idempotence SET statut = 'TERMINE', code_http = 201, reponse = $3::jsonb
           WHERE utilisateur_id = $1 AND cle = $2`,
          [utilisateurId, cleIdempotence, JSON.stringify(dossier)],
        );
        return { dossier, rejouee: false };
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
  ): Promise<DossierSortie> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query(
        `SELECT * FROM sortie.dossier_sortie WHERE entite_id = $1 AND id = $2 FOR UPDATE`,
        [entiteId, id],
      );
      if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Dossier introuvable.');
      const dossier = r.rows[0] as Record<string, unknown>;
      if (Number(dossier['version']) !== versionAttendue) {
        throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
      }
      if (String(dossier['statut']) !== 'BROUILLON') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Seul un brouillon peut être soumis.');
      }
      if (String(dossier['initie_par']) !== utilisateurId) {
        throw new ErreurMetier('ACCES_REFUSE', 'Seul l’initiateur peut soumettre.');
      }
      if (!dossier['commission_id']) {
        throw new ErreurMetier('REQUETE_INVALIDE', 'Commission obligatoire.');
      }

      const entite = await client.query<{ code: string }>(
        `SELECT code FROM referentiel.entite WHERE id = $1`,
        [entiteId],
      );
      const annee = new Date().getUTCFullYear().toString();
      const seq = await this.numeros.prochain(client, entiteId, 'DSO', annee);
      const numero = `DSO-${entite.rows[0]!.code}-${annee}-${seq.padStart(6, '0')}`;

      const lignes = await client.query<{ bien_id: string; statut_bien_avant: string }>(
        `SELECT bien_id, statut_bien_avant FROM sortie.ligne_dossier_sortie WHERE dossier_id = $1`,
        [id],
      );
      for (const l of lignes.rows) {
        await client.query(
          `UPDATE patrimoine.bien
           SET statut = 'PROPOSE_REFORME', statut_avant_proposition = $2,
               modifie_par = $3, modifie_le = now(), version = version + 1
           WHERE id = $1`,
          [l.bien_id, l.statut_bien_avant, utilisateurId],
        );
      }

      await client.query(
        `UPDATE sortie.dossier_sortie
         SET statut = 'PROPOSE', numero = $2, modifie_par = $3, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [id, numero, utilisateurId],
      );
      const apres = await this.vue(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'dossier_sortie',
        id,
        { statut: 'BROUILLON' },
        { statut: 'PROPOSE', numero },
        contexte,
        'Soumission dossier sortie',
      );
      await this.notifications.notifierPermission(client, {
        entiteId,
        permissionCode: 'dossier-sortie:creer',
        exclusIds: [utilisateurId],
        typeEvenement: 'TACHE_A_TRAITER',
        titre: 'Dossier de sortie à examiner',
        message: `Le dossier « ${numero} » a été soumis et attend une mise en examen.`,
        objetType: 'dossier_sortie',
        objetId: id,
        priorite: 'HAUTE',
        creePar: utilisateurId,
        evenementCle: uuidEvenement(`dossier-sortie:soumettre:${id}`),
      });
      return apres;
    });
  }

  async mettreEnExamen(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<DossierSortie> {
    return this.base.avecEntites([entiteId], async (client) => {
      const dossier = await this.verrouiller(client, entiteId, id, versionAttendue);
      if (String(dossier['statut']) !== 'PROPOSE') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Seul un dossier proposé peut passer en examen.');
      }
      await client.query(
        `UPDATE sortie.dossier_sortie
         SET statut = 'EN_EXAMEN', modifie_par = $2, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [id, utilisateurId],
      );
      const apres = await this.vue(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'dossier_sortie',
        id,
        { statut: 'PROPOSE' },
        { statut: 'EN_EXAMEN' },
        contexte,
        'Mise en examen',
      );
      const ref = apres.numero ?? apres.identifiantProvisoire ?? id.slice(0, 8);
      const initiateurId = String(dossier['initie_par']);
      if (initiateurId !== utilisateurId) {
        await this.notifications.emettreInApp(client, {
          entiteId,
          destinataireId: initiateurId,
          typeEvenement: 'TRAITEMENT_TERMINE',
          titre: 'Dossier de sortie en examen',
          message: `Le dossier « ${ref} » est passé en examen.`,
          objetType: 'dossier_sortie',
          objetId: id,
          priorite: 'NORMALE',
          creePar: utilisateurId,
          evenementId: uuidEvenement(`dossier-sortie:examen:${id}:${initiateurId}`),
        });
      }
      await this.notifications.notifierPermission(client, {
        entiteId,
        permissionCode: 'dossier-sortie:creer',
        exclusIds: [utilisateurId, initiateurId],
        typeEvenement: 'TACHE_A_TRAITER',
        titre: 'Avis / PV de réforme à produire',
        message: `Le dossier « ${ref} » est en examen : avis et PV à établir.`,
        objetType: 'dossier_sortie',
        objetId: id,
        priorite: 'HAUTE',
        creePar: utilisateurId,
        evenementCle: uuidEvenement(`dossier-sortie:examen:${id}`),
      });
      return apres;
    });
  }

  async enregistrerAvis(
    entiteId: string,
    id: string,
    ligneId: string,
    versionAttendue: number,
    utilisateurId: string,
    avis: { avis: 'REFORMER' | 'REPARER' | 'REAFFECTER'; modeRecommande?: string; justification: string },
    contexte: ContexteTrace,
  ): Promise<DossierSortie> {
    return this.base.avecEntites([entiteId], async (client) => {
      const dossier = await this.verrouiller(client, entiteId, id, versionAttendue);
      if (String(dossier['statut']) !== 'EN_EXAMEN') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Avis possible uniquement en examen.');
      }
      const ligne = await client.query(
        `SELECT id FROM sortie.ligne_dossier_sortie WHERE dossier_id = $1 AND id = $2`,
        [id, ligneId],
      );
      if (!ligne.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Ligne introuvable.');
      if (avis.avis === 'REFORMER' && !avis.modeRecommande) {
        throw new ErreurMetier('REQUETE_INVALIDE', 'modeRecommande obligatoire pour REFORMER.');
      }
      await client.query(
        `UPDATE sortie.ligne_dossier_sortie
         SET avis = $2, mode_recommande = $3, justification_avis = $4,
             modifie_par = $5, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [ligneId, avis.avis, avis.modeRecommande ?? null, avis.justification, utilisateurId],
      );
      await client.query(
        `UPDATE sortie.dossier_sortie
         SET modifie_par = $2, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [id, utilisateurId],
      );
      const apres = await this.vue(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'ligne_dossier_sortie',
        ligneId,
        {},
        avis,
        contexte,
        'Avis commission',
      );
      return apres;
    });
  }

  async genererPv(
    entiteId: string,
    id: string,
    utilisateurId: string,
    presentIds: string[],
    contexte: ContexteTrace,
  ): Promise<{ id: string; dossierSortieId: string; numero: string; statut: 'VALIDEE'; version: number }> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query(
        `SELECT * FROM sortie.dossier_sortie WHERE entite_id = $1 AND id = $2 FOR UPDATE`,
        [entiteId, id],
      );
      if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Dossier introuvable.');
      const dossier = r.rows[0] as Record<string, unknown>;
      if (String(dossier['statut']) !== 'EN_EXAMEN') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'PV générable uniquement en examen.');
      }
      if (dossier['numero_pv']) {
        return {
          id,
          dossierSortieId: id,
          numero: String(dossier['numero_pv']),
          statut: 'VALIDEE' as const,
          version: Number(dossier['version']),
        };
      }
      const sansAvis = await client.query(
        `SELECT 1 FROM sortie.ligne_dossier_sortie WHERE dossier_id = $1 AND avis IS NULL LIMIT 1`,
        [id],
      );
      if (sansAvis.rows[0]) {
        throw new ErreurMetier('AVIS_MANQUANT', 'Tous les biens doivent avoir un avis.', {
          regle: 'AVIS_MANQUANT',
        });
      }
      const nature = String(dossier['nature'] ?? '');
      const commissionId =
        dossier['commission_id'] != null && String(dossier['commission_id']).trim() !== ''
          ? String(dossier['commission_id'])
          : null;
      // PERTE / VOL : pas de commission (US-083). Réforme : quorum obligatoire.
      if (nature !== 'PERTE_VOL') {
        if (!commissionId) {
          throw new ErreurMetier('REQUETE_INVALIDE', 'Commission de réforme absente sur le dossier.');
        }
        const com = await client.query<{ quorum: number }>(
          `SELECT quorum FROM sortie.commission_reforme WHERE id = $1`,
          [commissionId],
        );
        if (!com.rows[0] || presentIds.length < Number(com.rows[0]!.quorum)) {
          throw new ErreurMetier('QUORUM_NON_ATTEINT', 'Quorum de présence non atteint.', {
            regle: 'QUORUM_NON_ATTEINT',
          });
        }
      }
      const entite = await client.query<{ code: string }>(
        `SELECT code FROM referentiel.entite WHERE id = $1`,
        [entiteId],
      );
      const annee = new Date().getUTCFullYear().toString();
      const seq = await this.numeros.prochain(client, entiteId, 'PRF', annee);
      const numeroPv = `PRF-${entite.rows[0]!.code}-${annee}-${seq.padStart(6, '0')}`;
      const dateSeance = new Date().toISOString().slice(0, 10);
      await client.query(
        `UPDATE sortie.dossier_sortie
         SET numero_pv = $2, date_seance = $3::date, presents = $4::jsonb,
             modifie_par = $5, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [id, numeroPv, dateSeance, JSON.stringify(presentIds), utilisateurId],
      );
      await this.journal.insererCreation(
        client,
        entiteId,
        utilisateurId,
        'pv_reforme',
        id,
        { numero: numeroPv, presentIds },
        contexte,
      );
      const refDossier = dossier['numero'] != null ? String(dossier['numero']) : id.slice(0, 8);
      const initiateurId = String(dossier['initie_par']);
      const exclus = [utilisateurId];
      if (initiateurId !== utilisateurId) {
        exclus.push(initiateurId);
        await this.notifications.emettreInApp(client, {
          entiteId,
          destinataireId: initiateurId,
          typeEvenement: 'TRAITEMENT_TERMINE',
          titre: 'PV de réforme généré',
          message: `Le PV « ${numeroPv} » a été généré pour le dossier « ${refDossier} ».`,
          objetType: 'dossier_sortie',
          objetId: id,
          priorite: 'NORMALE',
          creePar: utilisateurId,
          evenementId: uuidEvenement(`dossier-sortie:pv:${id}:${initiateurId}`),
        });
      }
      await this.notifications.notifierPermission(client, {
        entiteId,
        permissionCode: 'dossier-sortie:creer',
        exclusIds: exclus,
        typeEvenement: 'TACHE_A_TRAITER',
        titre: 'Dossier de sortie à approuver',
        message: `Le PV « ${numeroPv} » est prêt : le dossier « ${refDossier} » attend votre approbation.`,
        objetType: 'dossier_sortie',
        objetId: id,
        priorite: 'HAUTE',
        creePar: utilisateurId,
        evenementCle: uuidEvenement(`dossier-sortie:pv:${id}`),
      });
      const version = Number(dossier['version']) + 1;
      return { id, dossierSortieId: id, numero: numeroPv, statut: 'VALIDEE', version };
    });
  }

  async approuver(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<DossierSortie> {
    return this.base.avecEntites([entiteId], async (client) => {
      const dossier = await this.verrouiller(client, entiteId, id, versionAttendue);
      if (String(dossier['statut']) !== 'EN_EXAMEN') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Approbation réservée aux dossiers en examen.');
      }
      if (!dossier['numero_pv']) {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'PV de réforme requis avant approbation.');
      }
      if (String(dossier['initie_par']) === utilisateurId) {
        throw new ErreurMetier('SEPARATION_DES_TACHES', 'L’initiateur ne peut pas approuver.', {
          regle: 'RG-DRT-01',
        });
      }
      const lignes = await client.query<{
        id: string;
        bien_id: string;
        avis: string | null;
        statut_bien_avant: string;
      }>(
        `SELECT id, bien_id, avis, statut_bien_avant FROM sortie.ligne_dossier_sortie WHERE dossier_id = $1`,
        [id],
      );
      if (lignes.rows.some((l) => !l.avis)) {
        throw new ErreurMetier('AVIS_MANQUANT', 'Avis manquant.', { regle: 'AVIS_MANQUANT' });
      }
      const nature = String(dossier['nature'] ?? '');
      const perteVol = nature === 'PERTE_VOL';
      for (const l of lignes.rows) {
        if (l.avis === 'REFORMER') {
          if (perteVol) {
            // US-083 : le bien est déjà MANQUANT à la qualification ; on ne passe pas par REFORME.
            await client.query(
              `UPDATE sortie.ligne_dossier_sortie SET statut_ligne = 'REFORMEE', modifie_par = $2, modifie_le = now()
               WHERE id = $1`,
              [l.id, utilisateurId],
            );
          } else {
            await client.query(
              `UPDATE patrimoine.bien
               SET statut = 'REFORME', modifie_par = $2, modifie_le = now(), version = version + 1
               WHERE id = $1`,
              [l.bien_id, utilisateurId],
            );
            await client.query(
              `UPDATE sortie.ligne_dossier_sortie SET statut_ligne = 'REFORMEE', modifie_par = $2, modifie_le = now()
               WHERE id = $1`,
              [l.id, utilisateurId],
            );
          }
        } else if (l.avis === 'REAFFECTER') {
          await client.query(
            `UPDATE patrimoine.bien
             SET statut = $2, statut_avant_proposition = NULL,
                 modifie_par = $3, modifie_le = now(), version = version + 1
             WHERE id = $1`,
            [l.bien_id, l.statut_bien_avant, utilisateurId],
          );
          await client.query(
            `UPDATE sortie.ligne_dossier_sortie SET statut_ligne = 'ECARTEE', modifie_par = $2, modifie_le = now()
             WHERE id = $1`,
            [l.id, utilisateurId],
          );
        } else if (l.avis === 'REPARER') {
          await client.query(
            `UPDATE patrimoine.bien
             SET statut = 'EN_MAINTENANCE', statut_avant_proposition = NULL,
                 modifie_par = $2, modifie_le = now(), version = version + 1
             WHERE id = $1`,
            [l.bien_id, utilisateurId],
          );
          await client.query(
            `UPDATE sortie.ligne_dossier_sortie SET statut_ligne = 'ECARTEE', modifie_par = $2, modifie_le = now()
             WHERE id = $1`,
            [l.id, utilisateurId],
          );
        }
      }
      await client.query(
        `UPDATE sortie.dossier_sortie
         SET statut = 'APPROUVE', approuve_par = $2, approuve_le = now(),
             autorite_approbation = 'DIRECTEUR_PATRIMOINE',
             modifie_par = $2, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [id, utilisateurId],
      );
      const apres = await this.vue(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'dossier_sortie',
        id,
        { statut: 'EN_EXAMEN' },
        { statut: 'APPROUVE' },
        contexte,
        perteVol ? 'Approbation dossier perte / vol' : 'Approbation PV réforme',
      );
      const ref = apres.numero ?? apres.identifiantProvisoire ?? id.slice(0, 8);
      const initiateurId = String(dossier['initie_par']);
      if (initiateurId !== utilisateurId) {
        await this.notifications.emettreInApp(client, {
          entiteId,
          destinataireId: initiateurId,
          typeEvenement: 'TRAITEMENT_TERMINE',
          titre: perteVol ? 'Dossier perte / vol approuvé' : 'Dossier de réforme approuvé',
          message: `Le dossier « ${ref} » a été approuvé. L’exécution de sortie peut être engagée.`,
          objetType: 'dossier_sortie',
          objetId: id,
          priorite: 'HAUTE',
          creePar: utilisateurId,
          evenementId: uuidEvenement(`dossier-sortie:approuver:${id}:${initiateurId}`),
        });
      }
      await this.notifications.notifierPermission(client, {
        entiteId,
        permissionCode: 'sortie:executer',
        exclusIds: [utilisateurId],
        typeEvenement: 'TACHE_A_TRAITER',
        titre: 'Exécution de sortie à créer',
        message: `Le dossier « ${ref} » est approuvé : créez et soumettez l’exécution de sortie.`,
        objetType: 'dossier_sortie',
        objetId: id,
        priorite: 'HAUTE',
        creePar: utilisateurId,
        evenementCle: uuidEvenement(`dossier-sortie:approuver:${id}`),
      });
      return apres;
    });
  }

  private async verrouiller(
    client: PoolClient,
    entiteId: string,
    id: string,
    versionAttendue: number,
  ): Promise<Record<string, unknown>> {
    const r = await client.query(
      `SELECT * FROM sortie.dossier_sortie WHERE entite_id = $1 AND id = $2 FOR UPDATE`,
      [entiteId, id],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Dossier introuvable.');
    const dossier = r.rows[0] as Record<string, unknown>;
    if (Number(dossier['version']) !== versionAttendue) {
      throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
    }
    return dossier;
  }

  private async vue(client: PoolClient, entiteId: string, id: string): Promise<DossierSortie> {
    const r = await client.query(`SELECT * FROM sortie.dossier_sortie WHERE entite_id = $1 AND id = $2`, [
      entiteId,
      id,
    ]);
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Dossier introuvable.');
    return this.mapDossier(client, r.rows[0]!);
  }

  private async mapDossier(client: PoolClient, r: Record<string, unknown>): Promise<DossierSortie> {
    const id = String(r['id']);
    const lignes = await client.query<{
      id: string;
      bien_id: string;
      motif: string;
      mode_souhaite: string | null;
      statut_ligne: string;
      code_bien: string;
      libelle: string;
      etat_code: string | null;
      avis: string | null;
      mode_recommande: string | null;
      justification_avis: string | null;
      statut_bien_avant: string;
    }>(
      `SELECT l.id, l.bien_id, l.motif, l.mode_souhaite, l.statut_ligne,
              l.avis, l.mode_recommande, l.justification_avis, l.statut_bien_avant,
              b.code_bien, b.libelle, e.code AS etat_code
       FROM sortie.ligne_dossier_sortie l
       JOIN patrimoine.bien b ON b.id = l.bien_id
       LEFT JOIN referentiel.valeur_referentiel e ON e.id = l.etat_physique_id
       WHERE l.dossier_id = $1 ORDER BY l.rang`,
      [id],
    );
    const nature = String(r['nature']);
    const typeApi =
      nature === 'PERTE_VOL'
        ? ('PERTE' as const)
        : nature === 'REFORME'
          ? ('REFORME' as const)
          : ('REFORME' as const);
    const statutDb = String(r['statut']);
    return {
      id,
      entiteId: String(r['entite_id']),
      numero: r['numero'] != null ? String(r['numero']) : null,
      identifiantProvisoire: `PROV-DSO-${id.slice(0, 8)}`,
      statut: statutDb as DossierSortie['statut'],
      initiateurId: String(r['initie_par']),
      instanceCircuitId: null,
      etapeCourante: null,
      dateSoumission: null,
      dateValidation: r['approuve_le'] instanceof Date ? r['approuve_le'].toISOString() : null,
      motifRejet: r['motif_rejet'] != null ? String(r['motif_rejet']) : null,
      documentId: null,
      type: typeApi,
      ...(r['commission_id'] ? { commissionId: String(r['commission_id']) } : { commissionId: null }),
      lignes: lignes.rows.map((l) => {
        const statutLigne =
          l.statut_ligne === 'REFORMEE'
            ? ('REFORMEE' as const)
            : l.statut_ligne === 'ECARTEE'
              ? ('RETOUR_STATUT_ANTERIEUR' as const)
              : l.statut_ligne === 'SORTIE'
                ? ('EXECUTEE' as const)
                : l.statut_ligne === 'RETIREE'
                  ? ('RETIREE' as const)
                  : ('PROPOSEE' as const);
        return {
          id: l.id,
          bienId: l.bien_id,
          codeBien: l.code_bien,
          libelle: l.libelle,
          motif: l.motif,
          ...(l.etat_code ? { etatConstate: l.etat_code } : {}),
          ...(l.mode_souhaite
            ? { modeSouhaite: l.mode_souhaite as NonNullable<DossierSortie['lignes'][0]['modeSouhaite']> }
            : {}),
          ...(l.avis ? { avis: l.avis as 'REFORMER' | 'REPARER' | 'REAFFECTER' } : { avis: null }),
          ...(l.mode_recommande
            ? {
                modeRecommande: l.mode_recommande as NonNullable<
                  DossierSortie['lignes'][0]['modeRecommande']
                >,
              }
            : { modeRecommande: null }),
          justificationAvis: l.justification_avis,
          statutAnterieur: l.statut_bien_avant as DossierSortie['lignes'][0]['statutAnterieur'],
          statutLigne,
        };
      }),
      devise: 'XOF',
      version: Number(r['version'] ?? 1),
      ...(r['cree_le'] instanceof Date ? { creeLe: r['cree_le'].toISOString() } : {}),
      ...(r['cree_par'] ? { creePar: String(r['cree_par']) } : {}),
    };
  }
}
