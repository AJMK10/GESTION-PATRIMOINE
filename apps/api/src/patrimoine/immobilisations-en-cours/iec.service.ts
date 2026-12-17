import { createHash } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import type {
  CreationDecompte,
  CreationImmobilisationEnCours,
  Decompte,
  DemandeMiseEnServiceIec,
  ImmobilisationEnCours,
  PageImmobilisationEnCours,
  PieceEntree,
} from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { MasqueCodeService } from '../../referentiel/parametres/masque-code.service.js';
import { type ContexteTrace, JournalService } from '../../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../../socle/base-de-donnees.service.js';
import { aLaPermission, type Acteur } from '../../socle/identite/acteur.js';
import { NotificationsService } from '../../socle/notifications/notifications.service.js';
import { NumerotationService } from '../../socle/numerotation/numerotation.service.js';

/** UUID déterministe pour l’idempotence des notifications. */
function uuidEvenement(cle: string): string {
  const h = createHash('sha256').update(cle).digest();
  const b = Buffer.from(h.subarray(0, 16));
  b[6] = (b[6]! & 0x0f) | 0x50;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const hex = b.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

type StatutApi = ImmobilisationEnCours['statut'];
type StatutDb = 'OUVERT' | 'PARTIELLEMENT_MIS_EN_SERVICE' | 'MIS_EN_SERVICE' | 'CLOTURE';

interface IecDb {
  id: string;
  entite_id: string;
  numero: string;
  libelle: string;
  nature: string;
  categorie_cible_id: string | null;
  mode_entree_fiches: string;
  date_ouverture: string;
  budget_previsionnel: string | null;
  cumul_couts_valides: string;
  montant_mis_en_service: string;
  statut: StatutDb;
  motif_cloture: string | null;
  version: number;
  cree_le: Date;
  cree_par: string;
  modifie_le: Date | null;
  modifie_par: string | null;
  devise_tenue: string;
}

interface DecompteDb {
  id: string;
  entite_id: string;
  immobilisation_en_cours_id: string;
  numero: string | null;
  date_decompte: string;
  fournisseur_id: string | null;
  reference_facture: string | null;
  montant_ht: string;
  frais_accessoires: string;
  devise_origine: string | null;
  montant_devise_origine: string | null;
  taux_change: string | null;
  statut: string;
  initie_par: string;
  valide_par: string | null;
  valide_le: Date | null;
  motif_rejet: string | null;
  version: number;
  cree_le: Date;
  cree_par: string;
  modifie_le: Date | null;
  modifie_par: string | null;
}

interface PmsDb {
  id: string;
  entite_id: string;
  immobilisation_en_cours_id: string;
  numero: string | null;
  date_effective: string;
  montant: string;
  statut: string;
  initie_par: string;
  valide_par: string | null;
  valide_le: Date | null;
  motif_rejet: string | null;
  version: number;
  cree_le: Date;
  cree_par: string;
  modifie_le: Date | null;
  modifie_par: string | null;
  mode_entree_fiches: string;
}

/** Corps de création enrichi (nature / mode absents de l'OpenAPI minimal). */
export type CreationIecComplete = CreationImmobilisationEnCours & {
  nature?: 'TRAVAUX' | 'DEVELOPPEMENT_LOGICIEL' | 'AUTRE';
  modeEntreeFiches?: 'PRODUCTION_IMMOBILISEE' | 'ACHAT';
  budgetPrevisionnel?: string;
};

const STATUT_VERS_API: Record<StatutDb, StatutApi> = {
  OUVERT: 'OUVERTE',
  PARTIELLEMENT_MIS_EN_SERVICE: 'PARTIELLEMENT_MISE_EN_SERVICE',
  MIS_EN_SERVICE: 'MISE_EN_SERVICE',
  CLOTURE: 'CLOTUREE',
};

const STATUT_VERS_DB: Record<string, StatutDb> = {
  OUVERTE: 'OUVERT',
  PARTIELLEMENT_MISE_EN_SERVICE: 'PARTIELLEMENT_MIS_EN_SERVICE',
  MISE_EN_SERVICE: 'MIS_EN_SERVICE',
  CLOTUREE: 'CLOTURE',
};

function statutPieceApi(statutDb: string): Decompte['statut'] {
  switch (statutDb) {
    case 'SOUMIS':
      return 'SOUMISE';
    case 'VALIDE':
      return 'VALIDEE';
    case 'REJETE':
      return 'REJETEE';
    case 'ANNULE':
      return 'ANNULEE';
    case 'EN_VALIDATION':
      return 'EN_VALIDATION';
    default:
      return 'BROUILLON';
  }
}

/** Immobilisations en cours (US-024, F-ACQ-06, RG-CPT-06). */
@Injectable()
export class ImmobilisationsEnCoursService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
    @Inject(NumerotationService) private readonly numeros: NumerotationService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(MasqueCodeService) private readonly masques: MasqueCodeService,
  ) {}

  /** PV de mise en service encore en cours (SOUMIS / EN_VALIDATION). */
  async lirePmsEnCours(entiteId: string, iecId: string): Promise<PieceEntree | null> {
    return this.base.avecEntites([entiteId], async (client) => {
      await this.chargerIec(client, entiteId, iecId);
      const r = await client.query<{ id: string }>(
        `SELECT id FROM patrimoine.mise_en_service_iec
         WHERE immobilisation_en_cours_id = $1 AND statut IN ('SOUMIS','EN_VALIDATION')
         ORDER BY cree_le DESC LIMIT 1`,
        [iecId],
      );
      if (!r.rows[0]) return null;
      return this.vuePmsCommePiece(client, entiteId, r.rows[0]!.id);
    });
  }

  async lister(
    entiteId: string,
    filtres: { page: number; taille: number; statut?: string; q?: string },
  ): Promise<PageImmobilisationEnCours> {
    return this.base.avecEntites([entiteId], async (client) => {
      const clauses = ['i.entite_id = $1'];
      const valeurs: unknown[] = [entiteId];
      if (filtres.statut) {
        const db = STATUT_VERS_DB[filtres.statut];
        if (!db) throw new ErreurMetier('REQUETE_INVALIDE', 'Statut IEC inconnu.');
        valeurs.push(db);
        clauses.push(`i.statut = $${valeurs.length}`);
      }
      if (filtres.q) {
        valeurs.push(`%${filtres.q}%`);
        clauses.push(`(i.numero ILIKE $${valeurs.length} OR i.libelle ILIKE $${valeurs.length})`);
      }
      const where = clauses.join(' AND ');
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM patrimoine.immobilisation_en_cours i WHERE ${where}`,
        valeurs,
      );
      valeurs.push(filtres.taille, (filtres.page - 1) * filtres.taille);
      const ids = await client.query<{ id: string }>(
        `SELECT i.id FROM patrimoine.immobilisation_en_cours i WHERE ${where}
         ORDER BY i.date_ouverture DESC, i.numero
         LIMIT $${valeurs.length - 1} OFFSET $${valeurs.length}`,
        valeurs,
      );
      const donnees: ImmobilisationEnCours[] = [];
      for (const row of ids.rows) {
        donnees.push(await this.vue(client, entiteId, row.id, false));
      }
      return { donnees, page: filtres.page, taille: filtres.taille, total: Number(total.rows[0]?.n ?? 0) };
    });
  }

  async lire(entiteId: string, id: string): Promise<ImmobilisationEnCours> {
    return this.base.avecEntites([entiteId], async (client) => this.vue(client, entiteId, id, true));
  }

  async creer(
    entiteId: string,
    utilisateurId: string,
    corps: CreationIecComplete,
    cleIdempotence: string,
    contexte: ContexteTrace,
  ): Promise<{ iec: ImmobilisationEnCours; rejouee: boolean }> {
    const empreinte = createHash('sha256').update(JSON.stringify(corps)).digest('hex');
    return this.base.avecEntites([entiteId], async (client) => {
      const rejouee = await this.debutIdempotence(
        client,
        utilisateurId,
        cleIdempotence,
        entiteId,
        '/api/v1/immobilisations-en-cours',
        empreinte,
      );
      if (rejouee) return { iec: rejouee as ImmobilisationEnCours, rejouee: true };
      try {
        await this.assurerCategorie(client, entiteId, corps.categoriePrevueId);
        const entite = await client.query<{ code: string; devise_tenue: string }>(
          `SELECT code, devise_tenue FROM referentiel.entite WHERE id = $1`,
          [entiteId],
        );
        const devise = corps.devise ?? entite.rows[0]!.devise_tenue;
        if (devise !== entite.rows[0]!.devise_tenue) {
          throw new ErreurMetier('REQUETE_INVALIDE', 'La devise du dossier doit être la devise de tenue.');
        }
        const annee = corps.dateOuverture.slice(0, 4);
        const seq = await this.numeros.prochain(client, entiteId, 'IEC', annee);
        const numero = `IEC-${entite.rows[0]!.code}-${annee}-${seq.padStart(6, '0')}`;
        const nature = corps.nature ?? 'TRAVAUX';
        const mode = corps.modeEntreeFiches ?? 'PRODUCTION_IMMOBILISEE';
        const ins = await client.query<{ id: string }>(
          `INSERT INTO patrimoine.immobilisation_en_cours
             (entite_id, numero, libelle, nature, categorie_cible_id, mode_entree_fiches,
              date_ouverture, budget_previsionnel, cree_par)
           VALUES ($1,$2,$3,$4,$5,$6,$7::date,$8::numeric,$9)
           RETURNING id`,
          [
            entiteId,
            numero,
            corps.libelle.trim().slice(0, 150),
            nature,
            corps.categoriePrevueId,
            mode,
            corps.dateOuverture,
            corps.budgetPrevisionnel ?? null,
            utilisateurId,
          ],
        );
        const iec = await this.vue(client, entiteId, ins.rows[0]!.id, true);
        await this.journal.insererCreation(
          client,
          entiteId,
          utilisateurId,
          'immobilisation_en_cours',
          iec.id,
          iec,
          contexte,
        );
        await this.terminerIdempotence(client, utilisateurId, cleIdempotence, 201, iec);
        return { iec, rejouee: false };
      } catch (erreur) {
        await client.query(`DELETE FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`, [
          utilisateurId,
          cleIdempotence,
        ]);
        throw erreur;
      }
    });
  }

  async ajouterDecompte(
    entiteId: string,
    iecId: string,
    utilisateurId: string,
    corps: CreationDecompte,
    cleIdempotence: string,
    contexte: ContexteTrace,
  ): Promise<{ decompte: Decompte; rejouee: boolean }> {
    const empreinte = createHash('sha256')
      .update(JSON.stringify({ iecId, ...corps }))
      .digest('hex');
    return this.base.avecEntites([entiteId], async (client) => {
      const rejouee = await this.debutIdempotence(
        client,
        utilisateurId,
        cleIdempotence,
        entiteId,
        `/api/v1/immobilisations-en-cours/${iecId}/decomptes`,
        empreinte,
      );
      if (rejouee) return { decompte: rejouee as Decompte, rejouee: true };
      try {
        const iec = await this.chargerIec(client, entiteId, iecId);
        if (iec.statut === 'MIS_EN_SERVICE' || iec.statut === 'CLOTURE') {
          throw new ErreurMetier(
            'TRANSITION_INTERDITE',
            'Aucun nouveau décompte sur un dossier soldé ou clôturé.',
          );
        }
        await this.controlerPeriode(client, entiteId, corps.dateFacture);
        if (corps.fournisseurId) await this.assurerFournisseur(client, corps.fournisseurId);
        const deviseTenue = iec.devise_tenue;
        const devise = corps.devise;
        let montantHt = Number(corps.montantHt);
        let deviseOrigine: string | null = null;
        let montantDevise: string | null = null;
        let taux: string | null = null;
        if (devise !== deviseTenue) {
          if (!corps.tauxChange) {
            throw new ErreurMetier(
              'REQUETE_INVALIDE',
              'Le taux de change est obligatoire pour une devise étrangère.',
            );
          }
          deviseOrigine = devise;
          montantDevise = corps.montantHt;
          taux = corps.tauxChange;
          montantHt = Number(corps.montantHt) * Number(corps.tauxChange);
        }
        const ins = await client.query<{ id: string }>(
          `INSERT INTO patrimoine.decompte_immobilisation_en_cours
             (entite_id, immobilisation_en_cours_id, date_decompte, fournisseur_id, reference_facture,
              montant_ht, frais_accessoires, devise_origine, montant_devise_origine, taux_change,
              statut, initie_par, cree_par)
           VALUES ($1,$2,$3::date,$4,$5,$6::numeric,0,$7,$8::numeric,$9::numeric,'SOUMIS',$10,$10)
           RETURNING id`,
          [
            entiteId,
            iecId,
            corps.dateFacture,
            corps.fournisseurId ?? null,
            corps.numeroFacture.trim().slice(0, 40),
            montantHt.toFixed(2),
            deviseOrigine,
            montantDevise,
            taux,
            utilisateurId,
          ],
        );
        await client.query(
          `UPDATE patrimoine.immobilisation_en_cours
           SET modifie_le = now(), modifie_par = $2, version = version + 1 WHERE id = $1`,
          [iecId, utilisateurId],
        );
        const decompte = await this.vueDecompte(client, entiteId, ins.rows[0]!.id);
        await this.journal.insererCreation(
          client,
          entiteId,
          utilisateurId,
          'decompte_immobilisation_en_cours',
          decompte.id,
          decompte,
          contexte,
        );
        const refIec = iec.numero ?? iecId.slice(0, 8);
        await this.notifications.notifierPermission(client, {
          entiteId,
          permissionCode: 'piece-entree:valider-valeur',
          exclusIds: [utilisateurId],
          typeEvenement: 'TACHE_A_TRAITER',
          titre: 'Décompte IEC à valider',
          message: `Un décompte a été saisi sur le dossier « ${refIec} » et attend la validation DAF.`,
          objetType: 'immobilisation_en_cours',
          objetId: iecId,
          priorite: 'HAUTE',
          creePar: utilisateurId,
          evenementCle: uuidEvenement(`iec:decompte:${decompte.id}`),
        });
        await this.terminerIdempotence(client, utilisateurId, cleIdempotence, 201, decompte);
        return { decompte, rejouee: false };
      } catch (erreur) {
        await client.query(`DELETE FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`, [
          utilisateurId,
          cleIdempotence,
        ]);
        throw erreur;
      }
    });
  }

  async validerDecompte(
    entiteId: string,
    iecId: string,
    decompteId: string,
    versionAttendue: number,
    utilisateurId: string,
    acteur: Acteur,
    contexte: ContexteTrace,
  ): Promise<Decompte> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouillerDecompte(client, entiteId, iecId, decompteId, versionAttendue);
      if (avant.statut !== 'SOUMIS' && avant.statut !== 'EN_VALIDATION') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Ce décompte n’est pas en attente de validation.');
      }
      if (avant.initie_par === utilisateurId) {
        throw new ErreurMetier(
          'SEPARATION_DES_TACHES',
          'L’initiateur ne peut pas valider son propre décompte.',
          {
            regle: 'RG-DRT-01',
          },
        );
      }
      if (!aLaPermission(acteur, 'piece-entree:valider-valeur', entiteId)) {
        throw new ErreurMetier(
          'ACCES_REFUSE',
          'Permission « piece-entree:valider-valeur » absente sur cette entité.',
        );
      }
      await this.controlerPeriode(client, entiteId, avant.date_decompte);
      const iec = await this.chargerIec(client, entiteId, iecId);
      const entite = await client.query<{ code: string }>(
        `SELECT code FROM referentiel.entite WHERE id = $1`,
        [entiteId],
      );
      const annee = avant.date_decompte.slice(0, 4);
      const seq = await this.numeros.prochain(client, entiteId, 'DIC', annee);
      const numero = `DIC-${entite.rows[0]!.code}-${annee}-${seq.padStart(6, '0')}`;
      const montant = Number(avant.montant_ht) + Number(avant.frais_accessoires);
      await client.query(
        `UPDATE patrimoine.decompte_immobilisation_en_cours
         SET statut = 'VALIDE', numero = $2, valide_par = $3, valide_le = now(),
             modifie_par = $3, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [decompteId, numero, utilisateurId],
      );
      await client.query(
        `UPDATE patrimoine.immobilisation_en_cours
         SET cumul_couts_valides = cumul_couts_valides + $2::numeric,
             modifie_par = $3, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [iecId, montant.toFixed(2), utilisateurId],
      );
      if (iec.categorie_cible_id) {
        await this.genererEcritureCout(
          client,
          entiteId,
          iec,
          decompteId,
          montant.toFixed(2),
          utilisateurId,
          avant.date_decompte,
        );
      }
      const apres = await this.vueDecompte(client, entiteId, decompteId);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'decompte_immobilisation_en_cours',
        decompteId,
        this.mapperDecompte({ ...avant }),
        apres,
        contexte,
        'Validation du décompte',
      );
      const refIec = iec.numero ?? iecId.slice(0, 8);
      if (avant.initie_par !== utilisateurId) {
        await this.notifications.emettreInApp(client, {
          entiteId,
          destinataireId: avant.initie_par,
          typeEvenement: 'PIECE_VALIDEE',
          titre: 'Décompte IEC validé',
          message: `Le décompte « ${apres.numero ?? decompteId.slice(0, 8)} » du dossier « ${refIec} » est validé. Mise en service possible.`,
          objetType: 'immobilisation_en_cours',
          objetId: iecId,
          priorite: 'NORMALE',
          creePar: utilisateurId,
          evenementId: uuidEvenement(`iec:decompte-valide:${decompteId}:${avant.initie_par}`),
        });
      }
      await this.notifications.notifierPermission(client, {
        entiteId,
        permissionCode: 'immobilisation-en-cours:gerer',
        exclusIds: [utilisateurId],
        typeEvenement: 'TRAITEMENT_TERMINE',
        titre: 'Solde IEC disponible',
        message: `Le dossier « ${refIec} » a un solde validé : mise en service possible.`,
        objetType: 'immobilisation_en_cours',
        objetId: iecId,
        priorite: 'NORMALE',
        creePar: utilisateurId,
        evenementCle: uuidEvenement(`iec:decompte-valide:${decompteId}`),
      });
      return apres;
    });
  }

  async mettreEnService(
    entiteId: string,
    iecId: string,
    utilisateurId: string,
    corps: DemandeMiseEnServiceIec,
    cleIdempotence: string,
    contexte: ContexteTrace,
  ): Promise<{ piece: PieceEntree; rejouee: boolean }> {
    const empreinte = createHash('sha256')
      .update(JSON.stringify({ iecId, ...corps }))
      .digest('hex');
    return this.base.avecEntites([entiteId], async (client) => {
      const rejouee = await this.debutIdempotence(
        client,
        utilisateurId,
        cleIdempotence,
        entiteId,
        `/api/v1/immobilisations-en-cours/${iecId}/mises-en-service`,
        empreinte,
      );
      if (rejouee) return { piece: rejouee as PieceEntree, rejouee: true };
      try {
        const iec = await this.chargerIec(client, entiteId, iecId);
        if (iec.statut === 'MIS_EN_SERVICE' || iec.statut === 'CLOTURE') {
          throw new ErreurMetier('TRANSITION_INTERDITE', 'Dossier déjà soldé ou clôturé.');
        }
        await this.controlerPeriode(client, entiteId, corps.dateMiseEnService);
        const montant = corps.biens.reduce((s: number, b) => s + Number(b.valeurOrigine), 0);
        const solde = Number(iec.cumul_couts_valides) - Number(iec.montant_mis_en_service);
        if (montant <= 0)
          throw new ErreurMetier('REQUETE_INVALIDE', 'Le montant à mettre en service doit être positif.');
        if (montant > solde + 1e-9) {
          throw new ErreurMetier(
            'REQUETE_INVALIDE',
            `Le montant dépasse le solde du dossier (${solde.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} XOF)`,
          );
        }
        if (corps.totale && Math.abs(montant - solde) > 0.009) {
          throw new ErreurMetier(
            'REQUETE_INVALIDE',
            'Mise en service totale : le montant doit égaler le solde.',
          );
        }
        for (const bien of corps.biens) {
          await this.assurerCategorie(client, entiteId, bien.categorieId);
          await this.assurerLocalisation(client, entiteId, bien.localisationId);
        }
        const pms = await client.query<{ id: string }>(
          `INSERT INTO patrimoine.mise_en_service_iec
             (entite_id, immobilisation_en_cours_id, date_effective, montant, statut, initie_par, cree_par)
           VALUES ($1,$2,$3::date,$4::numeric,'SOUMIS',$5,$5)
           RETURNING id`,
          [entiteId, iecId, corps.dateMiseEnService, montant.toFixed(2), utilisateurId],
        );
        const pmsId = pms.rows[0]!.id;
        for (const bien of corps.biens) {
          await client.query(
            `INSERT INTO patrimoine.ligne_mise_en_service_iec
               (entite_id, mise_en_service_id, categorie_id, libelle, quantite, part_montant, localisation_id, cree_par)
             VALUES ($1,$2,$3,$4,$5::integer,$6::numeric,$7,$8)`,
            [
              entiteId,
              pmsId,
              bien.categorieId,
              bien.libelle.trim().slice(0, 150),
              Number(bien.quantite ?? '1'),
              bien.valeurOrigine,
              bien.localisationId,
              utilisateurId,
            ],
          );
        }
        await client.query(
          `UPDATE patrimoine.immobilisation_en_cours
           SET modifie_le = now(), modifie_par = $2, version = version + 1 WHERE id = $1`,
          [iecId, utilisateurId],
        );
        const piece = await this.vuePmsCommePiece(client, entiteId, pmsId);
        await this.journal.insererCreation(
          client,
          entiteId,
          utilisateurId,
          'mise_en_service_iec',
          pmsId,
          piece,
          contexte,
        );
        const refIec = iec.numero ?? iecId.slice(0, 8);
        await this.notifications.notifierPermission(client, {
          entiteId,
          permissionCode: 'piece-entree:valider',
          exclusIds: [utilisateurId],
          typeEvenement: 'TACHE_A_TRAITER',
          titre: 'PV de mise en service IEC à valider',
          message: `Le PV de mise en service du dossier « ${refIec} » attend la validation DPAT.`,
          objetType: 'immobilisation_en_cours',
          objetId: iecId,
          priorite: 'HAUTE',
          creePar: utilisateurId,
          evenementCle: uuidEvenement(`iec:pms:${pmsId}`),
        });
        await this.terminerIdempotence(client, utilisateurId, cleIdempotence, 201, piece);
        return { piece, rejouee: false };
      } catch (erreur) {
        await client.query(`DELETE FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`, [
          utilisateurId,
          cleIdempotence,
        ]);
        throw erreur;
      }
    });
  }

  async validerMiseEnService(
    entiteId: string,
    iecId: string,
    pmsId: string,
    versionAttendue: number,
    utilisateurId: string,
    acteur: Acteur,
    contexte: ContexteTrace,
  ): Promise<PieceEntree> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouillerPms(client, entiteId, iecId, pmsId, versionAttendue);
      if (avant.statut !== 'SOUMIS' && avant.statut !== 'EN_VALIDATION') {
        throw new ErreurMetier(
          'TRANSITION_INTERDITE',
          'Cette mise en service n’est pas en attente de validation.',
        );
      }
      if (avant.initie_par === utilisateurId) {
        throw new ErreurMetier(
          'SEPARATION_DES_TACHES',
          'L’initiateur ne peut pas valider sa propre mise en service.',
          {
            regle: 'RG-DRT-01',
          },
        );
      }
      const etapeValeur = avant.statut === 'EN_VALIDATION';
      const permission = etapeValeur ? 'piece-entree:valider-valeur' : 'piece-entree:valider';
      if (!aLaPermission(acteur, permission, entiteId)) {
        throw new ErreurMetier('ACCES_REFUSE', `Permission « ${permission} » absente sur cette entité.`);
      }
      if (avant.statut === 'SOUMIS') {
        const pieceAvant = await this.vuePmsCommePiece(client, entiteId, pmsId);
        await client.query(
          `UPDATE patrimoine.mise_en_service_iec
           SET statut = 'EN_VALIDATION', valide_par = $2, valide_le = now(),
               modifie_par = $2, modifie_le = now(), version = version + 1
           WHERE id = $1`,
          [pmsId, utilisateurId],
        );
        const apres = await this.vuePmsCommePiece(client, entiteId, pmsId);
        await this.journal.insererModification(
          client,
          entiteId,
          utilisateurId,
          'mise_en_service_iec',
          pmsId,
          pieceAvant,
          apres,
          contexte,
          'Validation de la mise en service (1re étape)',
        );
        await this.notifications.notifierPermission(client, {
          entiteId,
          permissionCode: 'piece-entree:valider-valeur',
          exclusIds: [utilisateurId, avant.initie_par],
          typeEvenement: 'TACHE_A_TRAITER',
          titre: 'Valeur PMS IEC à valider',
          message: `Le PV de mise en service du dossier IEC attend la validation de valeur (DAF).`,
          objetType: 'immobilisation_en_cours',
          objetId: iecId,
          priorite: 'HAUTE',
          creePar: utilisateurId,
          evenementCle: uuidEvenement(`iec:pms-etape1:${pmsId}`),
        });
        return apres;
      }
      if (avant.valide_par === utilisateurId) {
        throw new ErreurMetier(
          'SEPARATION_DES_TACHES',
          'Le valideur de l’entrée ne peut pas valider la valeur.',
          {
            regle: 'RG-DRT-01',
          },
        );
      }
      return this.finaliserMiseEnService(client, entiteId, iecId, pmsId, avant, utilisateurId, contexte);
    });
  }

  async cloturer(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    motif: string,
    contexte: ContexteTrace,
  ): Promise<ImmobilisationEnCours> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouillerIec(client, entiteId, id, versionAttendue);
      if (avant.statut === 'CLOTURE') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Dossier déjà clôturé.');
      }
      const pending = await client.query(
        `SELECT 1 FROM patrimoine.decompte_immobilisation_en_cours
         WHERE immobilisation_en_cours_id = $1 AND statut IN ('BROUILLON','SOUMIS','EN_VALIDATION')
         UNION ALL
         SELECT 1 FROM patrimoine.mise_en_service_iec
         WHERE immobilisation_en_cours_id = $1 AND statut IN ('BROUILLON','SOUMIS','EN_VALIDATION')
         LIMIT 1`,
        [id],
      );
      if (pending.rows[0]) {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Des pièces sont encore en cours de validation.');
      }
      await client.query(
        `UPDATE patrimoine.immobilisation_en_cours
         SET statut = 'CLOTURE', motif_cloture = $2, modifie_par = $3, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [id, motif, utilisateurId],
      );
      const apres = await this.vue(client, entiteId, id, true);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'immobilisation_en_cours',
        id,
        this.mapperIec(avant, [], []),
        apres,
        contexte,
        motif,
      );
      return apres;
    });
  }

  private async finaliserMiseEnService(
    client: PoolClient,
    entiteId: string,
    iecId: string,
    pmsId: string,
    avant: PmsDb,
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<PieceEntree> {
    await this.controlerPeriode(client, entiteId, avant.date_effective);
    const iec = await this.chargerIec(client, entiteId, iecId);
    const solde = Number(iec.cumul_couts_valides) - Number(iec.montant_mis_en_service);
    const montant = Number(avant.montant);
    if (montant > solde + 1e-9) {
      throw new ErreurMetier(
        'REQUETE_INVALIDE',
        `Le montant dépasse le solde du dossier (${solde.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} XOF)`,
      );
    }
    const entite = await client.query<{ code: string }>(`SELECT code FROM referentiel.entite WHERE id = $1`, [
      entiteId,
    ]);
    const annee = avant.date_effective.slice(0, 4);
    const seq = await this.numeros.prochain(client, entiteId, 'PMS', annee);
    const numero = `PMS-${entite.rows[0]!.code}-${annee}-${seq.padStart(6, '0')}`;
    const lignes = await client.query<{
      id: string;
      categorie_id: string;
      libelle: string;
      quantite: number;
      part_montant: string;
      localisation_id: string;
      code_cat: string;
      site_id: string | null;
      seuil: string | null;
      duree: number | null;
      mode_gestion: string;
    }>(
      `SELECT l.id, l.categorie_id, l.libelle, l.quantite, l.part_montant::text, l.localisation_id,
              c.code AS code_cat, loc.site_id, c.mode_gestion,
              p.seuil_immobilisation::text AS seuil, pl.duree_mois AS duree
       FROM patrimoine.ligne_mise_en_service_iec l
       JOIN referentiel.categorie c ON c.id = l.categorie_id
       JOIN referentiel.localisation loc ON loc.id = l.localisation_id
       LEFT JOIN LATERAL (
         SELECT seuil_immobilisation FROM referentiel.parametre_comptable_categorie
         WHERE categorie_id = c.id AND statut = 'VALIDE' AND date_effet <= current_date
         ORDER BY date_effet DESC LIMIT 1
       ) p ON true
       LEFT JOIN LATERAL (
         -- Un bien non amortissable (terrain) reste une immobilisation : durée illimitée.
         SELECT CASE WHEN ppc.methode = 'NON_AMORTISSABLE' THEN 9999 ELSE ppc.duree_mois END AS duree_mois
         FROM referentiel.parametre_plan_categorie ppc
         JOIN referentiel.parametre_comptable_categorie pc ON pc.id = ppc.parametre_categorie_id
         WHERE pc.categorie_id = c.id AND pc.statut = 'VALIDE' AND ppc.type_plan = 'COMPTABLE'
         ORDER BY pc.date_effet DESC LIMIT 1
       ) pl ON true
       WHERE l.mise_en_service_id = $1`,
      [pmsId],
    );
    const mode = iec.mode_entree_fiches;
    for (const ligne of lignes.rows) {
      if (!ligne.seuil)
        throw new ErreurMetier('CATEGORIE_NON_UTILISABLE', 'Paramètres comptables non validés.');
      await this.assurerSchema(client, entiteId, ligne.categorie_id, 'MISE_EN_SERVICE_IEC');
      const codeBien = await this.masques.genererCodeBien(client, entiteId, {
        categorieId: ligne.categorie_id,
        annee,
      });
      const valeur = ligne.part_montant;
      const seuil = Number(ligne.seuil);
      const duree = ligne.duree ?? 0;
      const nature = Number(valeur) >= seuil && duree > 12 ? 'IMMOBILISATION' : 'FAIBLE_VALEUR';
      const bien = await client.query<{ id: string }>(
        `INSERT INTO patrimoine.bien
           (entite_id, code_bien, libelle, categorie_id, nature, quantite,
            origine_creation, mode_entree, immobilisation_en_cours_id, statut,
            date_acquisition, date_mise_en_service, valeur_acquisition_ht, frais_accessoires,
            valeur_origine, localisation_id, site_id, cree_par)
         VALUES ($1,$2,$3,$4,$5,$6,'IMMOBILISATION_EN_COURS',$7,$8,'RECEPTIONNE',
                 $9::date,$9::date,$10::numeric,0,$10::numeric,$11,$12,$13)
         RETURNING id`,
        [
          entiteId,
          codeBien,
          ligne.libelle,
          ligne.categorie_id,
          nature,
          ligne.quantite,
          mode,
          iecId,
          avant.date_effective,
          valeur,
          ligne.localisation_id,
          ligne.site_id,
          utilisateurId,
        ],
      );
      await client.query(`UPDATE patrimoine.ligne_mise_en_service_iec SET bien_cree_id = $2 WHERE id = $1`, [
        ligne.id,
        bien.rows[0]!.id,
      ]);
      await this.journal.insererCreation(
        client,
        entiteId,
        utilisateurId,
        'bien',
        bien.rows[0]!.id,
        { codeBien, statut: 'RECEPTIONNE', dateMiseEnService: avant.date_effective },
        contexte,
      );
      await this.genererEcritureMes(
        client,
        entiteId,
        pmsId,
        bien.rows[0]!.id,
        valeur,
        ligne.categorie_id,
        utilisateurId,
        avant.date_effective,
      );
    }
    const nouveauMis = Number(iec.montant_mis_en_service) + montant;
    const nouveauStatut: StatutDb =
      nouveauMis + 1e-9 >= Number(iec.cumul_couts_valides)
        ? 'MIS_EN_SERVICE'
        : 'PARTIELLEMENT_MIS_EN_SERVICE';
    await client.query(
      `UPDATE patrimoine.immobilisation_en_cours
       SET montant_mis_en_service = $2::numeric, statut = $3,
           modifie_par = $4, modifie_le = now(), version = version + 1
       WHERE id = $1`,
      [iecId, nouveauMis.toFixed(2), nouveauStatut, utilisateurId],
    );
    await client.query(
      `UPDATE patrimoine.mise_en_service_iec
       SET statut = 'VALIDE', numero = $2, valide_par = $3, valide_le = now(),
           modifie_par = $3, modifie_le = now(), version = version + 1
       WHERE id = $1`,
      [pmsId, numero, utilisateurId],
    );
    const apres = await this.vuePmsCommePiece(client, entiteId, pmsId);
    await this.journal.insererModification(
      client,
      entiteId,
      utilisateurId,
      'mise_en_service_iec',
      pmsId,
      {
        ...apres,
        statut: 'EN_VALIDATION',
        numero: null,
      },
      apres,
      contexte,
      'Validation définitive de la mise en service',
    );
    const refIec = iec.numero ?? iecId.slice(0, 8);
    if (avant.initie_par !== utilisateurId) {
      await this.notifications.emettreInApp(client, {
        entiteId,
        destinataireId: avant.initie_par,
        typeEvenement: 'TRAITEMENT_TERMINE',
        titre: 'Mise en service IEC validée',
        message: `Le PV « ${apres.numero ?? pmsId.slice(0, 8)} » du dossier « ${refIec} » est validé. Les biens sont créés.`,
        objetType: 'immobilisation_en_cours',
        objetId: iecId,
        priorite: 'NORMALE',
        creePar: utilisateurId,
        evenementId: uuidEvenement(`iec:pms-valide:${pmsId}:${avant.initie_par}`),
      });
    }
    await this.notifications.notifierPermission(client, {
      entiteId,
      permissionCode: 'immobilisation-en-cours:gerer',
      exclusIds: [utilisateurId],
      typeEvenement: 'TRAITEMENT_TERMINE',
      titre: 'Biens nés d’une IEC',
      message: `Mise en service validée sur « ${refIec} » — biens créés (statut RÉCEPTIONNÉ).`,
      objetType: 'immobilisation_en_cours',
      objetId: iecId,
      priorite: 'NORMALE',
      creePar: utilisateurId,
      evenementCle: uuidEvenement(`iec:pms-valide:${pmsId}`),
    });
    return apres;
  }

  private async vue(
    client: PoolClient,
    entiteId: string,
    id: string,
    avecDetail: boolean,
  ): Promise<ImmobilisationEnCours> {
    const iec = await this.chargerIec(client, entiteId, id);
    const decomptes: Decompte[] = [];
    let biensCreesIds: string[] = [];
    if (avecDetail) {
      const d = await client.query<{ id: string }>(
        `SELECT id FROM patrimoine.decompte_immobilisation_en_cours
         WHERE immobilisation_en_cours_id = $1 ORDER BY date_decompte, cree_le`,
        [id],
      );
      for (const row of d.rows) decomptes.push(await this.vueDecompte(client, entiteId, row.id));
      const b = await client.query<{ id: string }>(
        `SELECT id FROM patrimoine.bien WHERE immobilisation_en_cours_id = $1 ORDER BY code_bien`,
        [id],
      );
      biensCreesIds = b.rows.map((r) => r.id);
    }
    return this.mapperIec(iec, decomptes, biensCreesIds);
  }

  private mapperIec(iec: IecDb, decomptes: Decompte[], biensCreesIds: string[]): ImmobilisationEnCours {
    return {
      id: iec.id,
      entiteId: iec.entite_id,
      numero: iec.numero,
      libelle: iec.libelle,
      ...(iec.categorie_cible_id ? { categoriePrevueId: iec.categorie_cible_id } : {}),
      dateOuverture: iec.date_ouverture,
      coutCumule: iec.cumul_couts_valides,
      montantMisEnService: iec.montant_mis_en_service,
      devise: iec.devise_tenue as ImmobilisationEnCours['devise'],
      statut: STATUT_VERS_API[iec.statut],
      decomptes,
      biensCreesIds,
      version: iec.version + 1,
      creeLe: iec.cree_le.toISOString(),
      creePar: iec.cree_par,
      ...(iec.modifie_le ? { modifieLe: iec.modifie_le.toISOString() } : {}),
      ...(iec.modifie_par ? { modifiePar: iec.modifie_par } : {}),
    };
  }

  private async vueDecompte(client: PoolClient, entiteId: string, id: string): Promise<Decompte> {
    const r = await client.query<DecompteDb>(
      `SELECT id, entite_id, immobilisation_en_cours_id, numero, date_decompte::text, fournisseur_id,
              reference_facture, montant_ht::text, frais_accessoires::text, devise_origine,
              montant_devise_origine::text, taux_change::text, statut, initie_par, valide_par, valide_le,
              motif_rejet, version, cree_le, cree_par, modifie_le, modifie_par
       FROM patrimoine.decompte_immobilisation_en_cours WHERE entite_id = $1 AND id = $2`,
      [entiteId, id],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Décompte introuvable.');
    return this.mapperDecompte(r.rows[0]!);
  }

  private mapperDecompte(d: DecompteDb): Decompte {
    const devise = (d.devise_origine ?? 'XOF') as Decompte['devise'];
    return {
      id: d.id,
      entiteId: d.entite_id,
      numero: d.numero,
      identifiantProvisoire: `PROV-DIC-${d.id.slice(0, 8)}`,
      statut: statutPieceApi(d.statut),
      initiateurId: d.initie_par,
      instanceCircuitId: null,
      etapeCourante: null,
      dateSoumission: d.cree_le.toISOString(),
      dateValidation: d.valide_le ? d.valide_le.toISOString() : null,
      motifRejet: d.motif_rejet,
      documentId: null,
      immobilisationEnCoursId: d.immobilisation_en_cours_id,
      ...(d.fournisseur_id ? { fournisseurId: d.fournisseur_id } : {}),
      ...(d.reference_facture ? { numeroFacture: d.reference_facture } : {}),
      dateFacture: d.date_decompte,
      montantHt: d.montant_ht,
      devise,
      ...(d.taux_change ? { tauxChange: d.taux_change } : {}),
      version: d.version + 1,
      creeLe: d.cree_le.toISOString(),
      creePar: d.cree_par,
      ...(d.modifie_le ? { modifieLe: d.modifie_le.toISOString() } : {}),
      ...(d.modifie_par ? { modifiePar: d.modifie_par } : {}),
    };
  }

  private async vuePmsCommePiece(client: PoolClient, entiteId: string, id: string): Promise<PieceEntree> {
    const r = await client.query<PmsDb>(
      `SELECT p.id, p.entite_id, p.immobilisation_en_cours_id, p.numero, p.date_effective::text, p.montant::text,
              p.statut, p.initie_par, p.valide_par, p.valide_le, p.motif_rejet, p.version, p.cree_le, p.cree_par,
              p.modifie_le, p.modifie_par, i.mode_entree_fiches
       FROM patrimoine.mise_en_service_iec p
       JOIN patrimoine.immobilisation_en_cours i ON i.id = p.immobilisation_en_cours_id
       WHERE p.entite_id = $1 AND p.id = $2`,
      [entiteId, id],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Mise en service introuvable.');
    return this.vuePmsCommePieceFromDb(r.rows[0]!, client as PoolClient);
  }

  private async vuePmsCommePieceFromDb(p: PmsDb, client: PoolClient): Promise<PieceEntree> {
    const l = await client.query<{
      id: string;
      categorie_id: string;
      libelle: string;
      quantite: number;
      part_montant: string;
      localisation_id: string;
      bien_cree_id: string | null;
    }>(
      `SELECT id, categorie_id, libelle, quantite, part_montant::text, localisation_id, bien_cree_id
       FROM patrimoine.ligne_mise_en_service_iec WHERE mise_en_service_id = $1 ORDER BY cree_le`,
      [p.id],
    );
    const localisation = l.rows[0]?.localisation_id ?? '00000000-0000-0000-0000-000000000000';
    const lignes: PieceEntree['lignes'] = l.rows.map((row) => ({
      id: row.id,
      categorieId: row.categorie_id,
      libelle: row.libelle,
      quantiteRecue: String(row.quantite),
      quantiteConforme: String(row.quantite),
      prixUnitaireHt: row.part_montant,
      valeurOrigine: row.part_montant,
      ...(row.bien_cree_id ? { biensCreesIds: [row.bien_cree_id] } : {}),
    }));
    return {
      id: p.id,
      entiteId: p.entite_id,
      numero: p.numero,
      identifiantProvisoire: `PROV-PMS-${p.id.slice(0, 8)}`,
      statut: statutPieceApi(p.statut),
      initiateurId: p.initie_par,
      instanceCircuitId: null,
      etapeCourante: null,
      dateSoumission: p.cree_le.toISOString(),
      dateValidation: p.valide_le ? p.valide_le.toISOString() : null,
      motifRejet: p.motif_rejet,
      documentId: null,
      typePiece: 'PV_MISE_EN_SERVICE_IEC',
      modeEntree: p.mode_entree_fiches as PieceEntree['modeEntree'],
      dateReception: p.date_effective,
      dateAcquisition: p.date_effective,
      localisationReceptionId: localisation,
      devise: 'XOF',
      tauxChange: '1',
      lignes,
      totalValeurOrigine: p.montant,
      version: p.version + 1,
      creeLe: p.cree_le.toISOString(),
      creePar: p.cree_par,
      ...(p.modifie_le ? { modifieLe: p.modifie_le.toISOString() } : {}),
      ...(p.modifie_par ? { modifiePar: p.modifie_par } : {}),
    };
  }

  private async chargerIec(client: PoolClient, entiteId: string, id: string): Promise<IecDb> {
    const r = await client.query<IecDb>(
      `SELECT i.id, i.entite_id, i.numero, i.libelle, i.nature, i.categorie_cible_id, i.mode_entree_fiches,
              i.date_ouverture::text, i.budget_previsionnel::text, i.cumul_couts_valides::text,
              i.montant_mis_en_service::text, i.statut, i.motif_cloture, i.version, i.cree_le, i.cree_par,
              i.modifie_le, i.modifie_par, e.devise_tenue
       FROM patrimoine.immobilisation_en_cours i
       JOIN referentiel.entite e ON e.id = i.entite_id
       WHERE i.entite_id = $1 AND i.id = $2`,
      [entiteId, id],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Immobilisation en cours introuvable.');
    return r.rows[0]!;
  }

  private async verrouillerIec(
    client: PoolClient,
    entiteId: string,
    id: string,
    versionAttendue: number,
  ): Promise<IecDb> {
    const iec = await this.chargerIec(client, entiteId, id);
    if (iec.version + 1 !== versionAttendue) {
      throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
    }
    return iec;
  }

  private async verrouillerDecompte(
    client: PoolClient,
    entiteId: string,
    iecId: string,
    id: string,
    versionAttendue: number,
  ): Promise<DecompteDb> {
    const r = await client.query<DecompteDb>(
      `SELECT id, entite_id, immobilisation_en_cours_id, numero, date_decompte::text, fournisseur_id,
              reference_facture, montant_ht::text, frais_accessoires::text, devise_origine,
              montant_devise_origine::text, taux_change::text, statut, initie_par, valide_par, valide_le,
              motif_rejet, version, cree_le, cree_par, modifie_le, modifie_par
       FROM patrimoine.decompte_immobilisation_en_cours
       WHERE entite_id = $1 AND immobilisation_en_cours_id = $2 AND id = $3 FOR UPDATE`,
      [entiteId, iecId, id],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Décompte introuvable.');
    if (r.rows[0]!.version + 1 !== versionAttendue) {
      throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
    }
    return r.rows[0]!;
  }

  private async verrouillerPms(
    client: PoolClient,
    entiteId: string,
    iecId: string,
    id: string,
    versionAttendue: number,
  ): Promise<PmsDb> {
    const r = await client.query<PmsDb>(
      `SELECT p.id, p.entite_id, p.immobilisation_en_cours_id, p.numero, p.date_effective::text, p.montant::text,
              p.statut, p.initie_par, p.valide_par, p.valide_le, p.motif_rejet, p.version, p.cree_le, p.cree_par,
              p.modifie_le, p.modifie_par, i.mode_entree_fiches
       FROM patrimoine.mise_en_service_iec p
       JOIN patrimoine.immobilisation_en_cours i ON i.id = p.immobilisation_en_cours_id
       WHERE p.entite_id = $1 AND p.immobilisation_en_cours_id = $2 AND p.id = $3 FOR UPDATE`,
      [entiteId, iecId, id],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Mise en service introuvable.');
    if (r.rows[0]!.version + 1 !== versionAttendue) {
      throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
    }
    return r.rows[0]!;
  }

  private async assurerCategorie(client: PoolClient, entiteId: string, categorieId: string): Promise<void> {
    const r = await client.query(
      `SELECT 1 FROM referentiel.categorie WHERE id = $1 AND entite_id = $2 AND actif AND niveau = 'CATEGORIE'`,
      [categorieId, entiteId],
    );
    if (!r.rows[0])
      throw new ErreurMetier('CATEGORIE_NON_UTILISABLE', 'Catégorie introuvable, inactive ou non feuille.');
  }

  private async assurerLocalisation(
    client: PoolClient,
    entiteId: string,
    localisationId: string,
  ): Promise<void> {
    const r = await client.query(`SELECT 1 FROM referentiel.localisation WHERE id = $1 AND entite_id = $2`, [
      localisationId,
      entiteId,
    ]);
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Localisation introuvable.');
  }

  private async assurerFournisseur(client: PoolClient, fournisseurId: string): Promise<void> {
    const r = await client.query(`SELECT 1 FROM referentiel.fournisseur WHERE id = $1 AND statut = 'ACTIF'`, [
      fournisseurId,
    ]);
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Fournisseur introuvable.');
  }

  private async controlerPeriode(client: PoolClient, entiteId: string, date: string): Promise<void> {
    const r = await client.query(
      `SELECT 1 FROM comptabilite.periode
       WHERE entite_id = $1 AND statut = 'OUVERTE' AND $2::date BETWEEN date_debut AND date_fin`,
      [entiteId, date],
    );
    if (!r.rows[0]) {
      throw new ErreurMetier('PERIODE_CLOTUREE', 'Aucune période ouverte pour cette date.', {
        regle: 'RG-T06',
      });
    }
  }

  private async assurerSchema(
    client: PoolClient,
    entiteId: string,
    categorieId: string,
    evenement: string,
  ): Promise<void> {
    const regle = await client.query<{ id: string; sans_ecriture: boolean }>(
      `SELECT r.id, r.sans_ecriture
       FROM comptabilite.regle_schema_comptable r
       JOIN comptabilite.schema_comptable s ON s.id = r.schema_id
       WHERE s.entite_id = $1 AND s.statut = 'VALIDE' AND s.date_effet <= current_date
         AND r.evenement_comptable = $3
         AND (r.categorie_id IS NULL OR r.categorie_id = $2)
       ORDER BY r.categorie_id NULLS LAST, s.date_effet DESC LIMIT 1`,
      [entiteId, categorieId, evenement],
    );
    if (!regle.rows[0] || regle.rows[0]!.sans_ecriture) {
      throw new ErreurMetier('SCHEMA_COMPTABLE_INCOMPLET', `Schéma comptable incomplet pour ${evenement}.`, {
        regle: 'RG-CPT-09',
      });
    }
  }

  private async genererEcritureCout(
    client: PoolClient,
    entiteId: string,
    iec: IecDb,
    decompteId: string,
    montant: string,
    utilisateurId: string,
    date: string,
  ): Promise<void> {
    if (!iec.categorie_cible_id) return;
    const schema = await client.query<{ schema_id: string; regle_id: string }>(
      `SELECT s.id AS schema_id, r.id AS regle_id
       FROM comptabilite.schema_comptable s
       JOIN comptabilite.regle_schema_comptable r ON r.schema_id = s.id
       WHERE s.entite_id = $1 AND s.statut = 'VALIDE' AND s.date_effet <= current_date
         AND r.evenement_comptable = 'COUT_IMMOBILISATION_EN_COURS'
         AND (r.categorie_id IS NULL OR r.categorie_id = $2) AND NOT r.sans_ecriture
       ORDER BY r.categorie_id NULLS LAST, s.date_effet DESC LIMIT 1`,
      [entiteId, iec.categorie_cible_id],
    );
    if (!schema.rows[0]) return;
    await this.insererEcriture(
      client,
      entiteId,
      schema.rows[0]!.schema_id,
      schema.rows[0]!.regle_id,
      'COUT_IMMOBILISATION_EN_COURS',
      date,
      decompteId,
      null,
      iec.categorie_cible_id,
      montant,
      utilisateurId,
      'Coût immobilisation en cours',
    );
  }

  private async genererEcritureMes(
    client: PoolClient,
    entiteId: string,
    pmsId: string,
    bienId: string,
    montant: string,
    categorieId: string,
    utilisateurId: string,
    date: string,
  ): Promise<void> {
    const schema = await client.query<{ schema_id: string; regle_id: string }>(
      `SELECT s.id AS schema_id, r.id AS regle_id
       FROM comptabilite.schema_comptable s
       JOIN comptabilite.regle_schema_comptable r ON r.schema_id = s.id
       WHERE s.entite_id = $1 AND s.statut = 'VALIDE' AND s.date_effet <= current_date
         AND r.evenement_comptable = 'MISE_EN_SERVICE_IEC'
         AND (r.categorie_id IS NULL OR r.categorie_id = $2) AND NOT r.sans_ecriture
       ORDER BY r.categorie_id NULLS LAST, s.date_effet DESC LIMIT 1`,
      [entiteId, categorieId],
    );
    if (!schema.rows[0]) {
      throw new ErreurMetier(
        'SCHEMA_COMPTABLE_INCOMPLET',
        'Schéma comptable incomplet pour MISE_EN_SERVICE_IEC.',
      );
    }
    await this.insererEcriture(
      client,
      entiteId,
      schema.rows[0]!.schema_id,
      schema.rows[0]!.regle_id,
      'MISE_EN_SERVICE_IEC',
      date,
      pmsId,
      bienId,
      categorieId,
      montant,
      utilisateurId,
      'Mise en service IEC',
    );
  }

  private async insererEcriture(
    client: PoolClient,
    entiteId: string,
    schemaId: string,
    regleId: string,
    evenement: string,
    date: string,
    sourceId: string,
    bienId: string | null,
    categorieId: string,
    montant: string,
    utilisateurId: string,
    libelle: string,
  ): Promise<void> {
    const periode = await client.query<{ id: string }>(
      `SELECT id FROM comptabilite.periode
       WHERE entite_id = $1 AND statut = 'OUVERTE' AND $2::date BETWEEN date_debut AND date_fin LIMIT 1`,
      [entiteId, date],
    );
    if (!periode.rows[0]) {
      throw new ErreurMetier('PERIODE_CLOTUREE', 'Aucune période ouverte pour cette date.', {
        regle: 'RG-T06',
      });
    }
    const comptes = await client.query<{
      sens: string;
      variable_compte: string | null;
      compte_fixe: string | null;
    }>(
      `SELECT sens, variable_compte, compte_fixe FROM comptabilite.ligne_regle_schema WHERE regle_id = $1 ORDER BY rang`,
      [regleId],
    );
    const param = await client.query<{ compte_immobilisation: string | null }>(
      `SELECT compte_immobilisation FROM referentiel.parametre_comptable_categorie
       WHERE categorie_id = $1 AND statut = 'VALIDE' ORDER BY date_effet DESC LIMIT 1`,
      [categorieId],
    );
    const annee = date.slice(0, 4);
    const seq = await this.numeros.prochain(client, entiteId, 'ECRITURE', annee);
    const numero = `ECR-${annee}-${seq.padStart(6, '0')}`;
    const ecriture = await client.query<{ id: string }>(
      `INSERT INTO comptabilite.ecriture
         (entite_id, numero, evenement_comptable, date_comptable, periode_id, journal, libelle,
          devise, source_type, source_id, bien_id, schema_id, cree_par)
       VALUES ($1,$2,$3,$4::date,$5,'OD',$6,'XOF','PIECE_ENTREE',$7,$8,$9,$10)
       RETURNING id`,
      [
        entiteId,
        numero,
        evenement,
        date,
        periode.rows[0]!.id,
        libelle,
        sourceId,
        bienId,
        schemaId,
        utilisateurId,
      ],
    );
    let rang = 1;
    for (const ligne of comptes.rows) {
      const compte =
        ligne.variable_compte === 'COMPTE_IMMOBILISATION'
          ? param.rows[0]?.compte_immobilisation
          : ligne.compte_fixe;
      if (!compte) throw new ErreurMetier('SCHEMA_COMPTABLE_INCOMPLET', 'Compte non résolu pour l’écriture.');
      await client.query(
        `INSERT INTO comptabilite.ligne_ecriture
           (entite_id, ecriture_id, rang, compte, debit, credit, libelle, cree_par)
         VALUES ($1,$2,$3,$4,$5::numeric,$6::numeric,$7,$8)`,
        [
          entiteId,
          ecriture.rows[0]!.id,
          rang,
          compte,
          ligne.sens === 'DEBIT' ? montant : '0',
          ligne.sens === 'CREDIT' ? montant : '0',
          libelle,
          utilisateurId,
        ],
      );
      rang += 1;
    }
  }

  private async debutIdempotence(
    client: PoolClient,
    utilisateurId: string,
    cle: string,
    entiteId: string,
    route: string,
    empreinte: string,
  ): Promise<unknown | null> {
    const existante = await client.query<{
      empreinte_requete: string;
      statut: string;
      reponse: unknown;
    }>(
      `SELECT empreinte_requete, statut, reponse FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`,
      [utilisateurId, cle],
    );
    if (existante.rows[0]) {
      const ligne = existante.rows[0]!;
      if (ligne.empreinte_requete !== empreinte) {
        throw new ErreurMetier(
          'CLE_IDEMPOTENCE_REUTILISEE',
          'Cette clé d’idempotence a déjà servi pour une autre requête.',
        );
      }
      if (ligne.statut === 'EN_COURS') {
        throw new ErreurMetier('REQUETE_IDEMPOTENTE_EN_COURS', 'La requête idempotente est encore en cours.');
      }
      return ligne.reponse;
    }
    await client.query(
      `INSERT INTO socle.cle_idempotence (cle, utilisateur_id, entite_id, methode, route, empreinte_requete)
       VALUES ($1,$2,$3,'POST',$4,$5)`,
      [cle, utilisateurId, entiteId, route, empreinte],
    );
    return null;
  }

  private async terminerIdempotence(
    client: PoolClient,
    utilisateurId: string,
    cle: string,
    codeHttp: number,
    reponse: unknown,
  ): Promise<void> {
    await client.query(
      `UPDATE socle.cle_idempotence SET statut = 'TERMINE', code_http = $3, reponse = $4::jsonb
       WHERE utilisateur_id = $1 AND cle = $2`,
      [utilisateurId, cle, codeHttp, JSON.stringify(reponse)],
    );
  }
}
