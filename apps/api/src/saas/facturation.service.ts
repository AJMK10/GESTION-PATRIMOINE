import { randomBytes } from 'node:crypto';

import { Inject, Injectable, Logger } from '@nestjs/common';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { type EtatAbonnement, etatAbonnement } from '../socle/abonnement-etat.js';
import { AbonnementGardeService } from '../socle/abonnement-garde.service.js';
import { type ContexteTrace } from '../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';
import { CourrielService } from '../socle/courriel.service.js';
import { LIBELLES_MODULES } from '../socle/modules-offre.js';
import {
  courrielPaiementConfirme,
  courrielResiliationAnnulee,
  courrielResiliationDemandee,
} from './courriels.js';
import {
  type AttestationResiliation,
  type DonneesResiliation,
  rendreAttestationResiliation,
} from './document-resiliation.js';
import {
  calculerCreditPeriodes,
  calculerMontants,
  estMoyenPaiement,
  lireTransaction,
  type MoyenPaiement,
  type TransactionJeko,
  MOYENS_PAIEMENT,
  periodeFacturee,
  periodeReportee,
  prixPaquetsJusquAEcheance,
  sensChangement,
  signatureValide,
} from './facturation.js';
import { type DemandePaiement, JekoClient } from './jeko.client.js';
import { logoBurinfortDataUri, lireVendeur, type Vendeur } from './marque.js';
import { PaystackClient, signaturePaystackValide } from './paystack.client.js';

export interface FactureVue {
  id: string;
  numero: string | null;
  offre: string;
  periodicite: string;
  periodeDebut: string;
  periodeFin: string;
  montantHt: number;
  /** Prix catalogue avant déduction au prorata (montée en gamme). */
  montantCatalogueHt: number;
  remiseProrata: number;
  libelleRemise: string | null;
  /** ABONNEMENT : période d'abonnement ; PAQUETS : achat de paquets de biens jusqu'à l'échéance. */
  nature: 'ABONNEMENT' | 'PAQUETS';
  /** Paquets compris (abonnement) ou ajoutés (achat de paquets). */
  paquets: number;
  montantPaquetsHt: number;
  tauxTva: number;
  montantTva: number;
  montantTtc: number;
  statut: string;
  emiseLe: string;
  payeeLe: string | null;
}

export interface EtatAbonnementVue extends EtatAbonnement {
  offre: {
    code: string;
    libelle: string;
    plafondBiens: number | null;
    plafondUtilisateurs: number | null;
    prixMensuel: number | null;
    prixAnnuel: number | null;
    surDevis: boolean;
    /** Plafond de l'offre seule (sans biens accordés ni paquets). */
    plafondBiensOffre: number | null;
    /** Paquets de biens vendus en plus ; null si l'offre n'en propose pas. */
    paquet: { biens: number; prixMensuel: number; prixAnnuel: number } | null;
  };
  /** Paquets payés par le client, et biens qu'ils ajoutent au plafond. */
  paquets: number;
  biensAchetes: number;
  /** Biens accordés par Burinfort (geste commercial). */
  biensOfferts: number;
  /** Taux de TVA du pays du client (null : non paramétré). */
  tauxTva: number | null;
  periodicite: string;
  finEssai: string | null;
  prochaineEcheance: string | null;
  /** Date de la demande de résiliation, si une résiliation est en cours (voir finPrevue). */
  resiliationDemandeeLe: string | null;
  utilisation: { biens: number; utilisateurs: number };
  factures: FactureVue[];
  /** Modules optionnels : inclus ou non dans l'offre (le socle est toujours inclus). */
  modules: { code: string; libelle: string; inclus: boolean }[];
  paiementEnLigne: { disponible: boolean; mode: string; moyens: readonly string[]; modeTest: boolean };
}

export interface ResiliationVue {
  /** Date d'effet (YYYY-MM-DD) : aujourd'hui si immédiate (essai, suspendu, impayé). */
  effetLe: string;
  immediate: boolean;
}

export interface PaiementVue {
  id: string;
  statut: 'EN_ATTENTE' | 'REUSSI' | 'ECHOUE';
  montant: number;
  moyen: string;
  urlPaiement: string | null;
  motifEchec: string | null;
  factureId: string;
  numeroFacture: string | null;
}

/** Historique des transactions (tentatives de paiement, réussies ou non) du client connecté. */
export interface PaiementHistoriqueVue {
  id: string;
  creeLe: string;
  confirmeLe: string | null;
  montant: number;
  moyen: string;
  statut: 'EN_ATTENTE' | 'REUSSI' | 'ECHOUE';
  motifEchec: string | null;
  factureId: string;
  numeroFacture: string | null;
  offre: string;
  periodeDebut: string;
  periodeFin: string;
}

type Periodicite = 'MENSUELLE' | 'ANNUELLE';

@Injectable()
export class FacturationService {
  private readonly journal = new Logger('Facturation');

  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JekoClient) private readonly jeko: JekoClient,
    @Inject(PaystackClient) private readonly paystack: PaystackClient,
    @Inject(AbonnementGardeService) private readonly garde: AbonnementGardeService,
    @Inject(CourrielService) private readonly courriels: CourrielService,
  ) {}

  private parPaystack(): boolean {
    return this.jeko.configuration.mode === 'PAYSTACK';
  }

  /** Paystack identifie une demande par notre référence (SIGP-…), Jèko et la simulation par leur propre id. */
  private lireDemande(demandeId: string): Promise<DemandePaiement> {
    return demandeId.startsWith('SIGP-')
      ? this.paystack.lireDemande(demandeId)
      : this.jeko.lireDemande(demandeId);
  }

  private async groupe(client: PoolClient, entiteIds: string[]): Promise<string> {
    const r = await client.query<{ groupe_id: string }>(
      `SELECT groupe_id FROM referentiel.entite WHERE id = ANY ($1::uuid[]) ORDER BY cree_le LIMIT 1`,
      [entiteIds],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Entité introuvable.');
    return r.rows[0].groupe_id;
  }

  async etat(entiteIds: string[]): Promise<EtatAbonnementVue> {
    return this.base.avecEntites(entiteIds, async (client) => {
      const groupeId = await this.groupe(client, entiteIds);
      const a = await client.query<{
        statut: string;
        periodicite: string;
        fin_essai_le: Date | null;
        prochaine_echeance: Date | null;
        fin_prevue_le: Date | null;
        resiliation_demandee_le: Date | null;
        code: string;
        libelle: string;
        plafond_biens: number | null;
        plafond_utilisateurs: number | null;
        modules: string[];
        sur_devis: boolean;
        prix_mensuel: number | null;
        prix_annuel: number | null;
        plafond_offre: number | null;
        paquets: number;
        biens_supplementaires: number;
        paquet_biens: number | null;
        prix_paquet_mensuel: number | null;
        prix_paquet_annuel: number | null;
        taux_tva: number | null;
      }>(
        `SELECT a.statut, a.periodicite, a.fin_essai_le, a.prochaine_echeance, a.fin_prevue_le,
                a.resiliation_demandee_le, o.code, o.libelle,
                o.plafond_biens + a.biens_supplementaires + a.paquets * coalesce(o.paquet_biens, 0) AS plafond_biens,
                o.plafond_utilisateurs, o.modules, o.sur_devis,
                o.prix_mensuel_xof::float8 AS prix_mensuel, o.prix_annuel_xof::float8 AS prix_annuel,
                o.plafond_biens AS plafond_offre, a.paquets, a.biens_supplementaires, o.paquet_biens,
                o.prix_paquet_mensuel_xof::float8 AS prix_paquet_mensuel,
                o.prix_paquet_annuel_xof::float8 AS prix_paquet_annuel,
                (SELECT t.taux::float8 FROM saas.taux_tva t WHERE t.pays = coalesce(a.pays, 'CI')) AS taux_tva
         FROM saas.abonnement a JOIN saas.offre o ON o.code = a.offre_code
         WHERE a.groupe_id = $1`,
        [groupeId],
      );
      const ab = a.rows[0];
      if (!ab) {
        throw new ErreurMetier(
          'RESSOURCE_INTROUVABLE',
          'Aucun abonnement : espace hors offre SaaS (instance dédiée).',
        );
      }
      const utilisation = await client.query<{ biens: string; utilisateurs: string }>(
        `SELECT (SELECT count(*) FROM patrimoine.bien b JOIN referentiel.entite e ON e.id = b.entite_id
                  WHERE e.groupe_id = $1 AND b.statut <> 'SORTI')::text AS biens,
                (SELECT count(*) FROM identite.utilisateur u JOIN referentiel.entite e ON e.id = u.entite_rattachement_id
                  WHERE e.groupe_id = $1 AND u.statut NOT IN ('SUSPENDU', 'EXPIRE'))::text AS utilisateurs`,
        [groupeId],
      );
      const factures = await client.query<Record<string, unknown>>(
        `SELECT * FROM saas.facture WHERE groupe_id = $1 AND statut <> 'ANNULEE' ORDER BY emise_le DESC LIMIT 200`,
        [groupeId],
      );
      return {
        ...etatAbonnement(ab),
        offre: {
          code: ab.code,
          libelle: ab.libelle,
          plafondBiens: ab.plafond_biens,
          plafondUtilisateurs: ab.plafond_utilisateurs,
          prixMensuel: ab.prix_mensuel,
          prixAnnuel: ab.prix_annuel,
          surDevis: ab.sur_devis,
          plafondBiensOffre: ab.plafond_offre,
          paquet:
            ab.paquet_biens && ab.prix_paquet_mensuel && ab.prix_paquet_annuel
              ? {
                  biens: ab.paquet_biens,
                  prixMensuel: ab.prix_paquet_mensuel,
                  prixAnnuel: ab.prix_paquet_annuel,
                }
              : null,
        },
        paquets: ab.paquets,
        biensAchetes: ab.paquets * (ab.paquet_biens ?? 0),
        biensOfferts: ab.biens_supplementaires,
        tauxTva: ab.taux_tva,
        periodicite: ab.periodicite,
        finEssai: ab.fin_essai_le?.toISOString() ?? null,
        prochaineEcheance: ab.prochaine_echeance ? jour(ab.prochaine_echeance) : null,
        resiliationDemandeeLe: ab.resiliation_demandee_le?.toISOString() ?? null,
        utilisation: {
          biens: Number(utilisation.rows[0]?.biens ?? 0),
          utilisateurs: Number(utilisation.rows[0]?.utilisateurs ?? 0),
        },
        factures: factures.rows.map(versFacture),
        modules: Object.entries(LIBELLES_MODULES).map(([code, libelle]) => ({
          code,
          libelle,
          inclus: ab.modules.includes(code),
        })),
        paiementEnLigne: {
          disponible: this.parPaystack() ? this.paystack.configure() : this.jeko.configure(),
          mode: this.jeko.configuration.mode,
          // Paystack : le payeur choisit carte ou Mobile Money sur la page du prestataire.
          moyens: this.parPaystack() ? ['paystack'] : MOYENS_PAIEMENT,
          modeTest: this.parPaystack() && this.paystack.configuration.modeTest,
        },
      };
    });
  }

  /**
   * Historique des transactions du client (tentatives de paiement, réussies ou non), abonnement
   * passé comme actuel : chaque ligne porte la facture associée, téléchargeable séparément.
   */
  async historiquePaiements(entiteIds: string[]): Promise<PaiementHistoriqueVue[]> {
    return this.base.avecEntites(entiteIds, async (client) => {
      const r = await client.query<{
        id: string;
        cree_le: Date;
        confirme_le: Date | null;
        montant: string;
        moyen: string;
        statut: PaiementHistoriqueVue['statut'];
        motif_echec: string | null;
        facture_id: string;
        numero: string | null;
        offre_code: string;
        periode_debut: Date;
        periode_fin: Date;
      }>(
        `SELECT p.id, p.cree_le, p.confirme_le, p.montant::text, p.moyen, p.statut, p.motif_echec,
                p.facture_id, f.numero, f.offre_code, f.periode_debut, f.periode_fin
         FROM saas.paiement p JOIN saas.facture f ON f.id = p.facture_id
         ORDER BY p.cree_le DESC LIMIT 200`,
      );
      return r.rows.map((p) => ({
        id: p.id,
        creeLe: p.cree_le.toISOString(),
        confirmeLe: p.confirme_le?.toISOString() ?? null,
        montant: Number(p.montant),
        moyen: p.moyen,
        statut: p.statut,
        motifEchec: p.motif_echec,
        factureId: p.facture_id,
        numeroFacture: p.numero,
        offre: p.offre_code,
        periodeDebut: jour(p.periode_debut),
        periodeFin: jour(p.periode_fin),
      }));
    });
  }

  /**
   * Montant exact d'un achat de paquets en cours de période, calculé comme au paiement :
   * l'écran l'affiche tel quel, il ne peut pas différer de ce qui sera demandé au client.
   */
  async devisPaquets(
    entiteIds: string[],
    nombre: number,
  ): Promise<{
    nombre: number;
    ht: number;
    tauxTva: number;
    tva: number;
    ttc: number;
    jusquAu: string;
  } | null> {
    if (!Number.isInteger(nombre) || nombre < 1 || nombre > 1000) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Nombre de paquets : entre 1 et 1 000.');
    }
    return this.base.avecEntites(entiteIds, async (client) => {
      const groupeId = await this.groupe(client, entiteIds);
      const r = await client.query<{
        statut: string;
        periodicite: Periodicite;
        prochaine_echeance: Date | null;
        pays: string | null;
        prix_paquet_mensuel_xof: string | null;
        prix_paquet_annuel_xof: string | null;
        paquet_biens: number | null;
        taux: string | null;
      }>(
        `SELECT a.statut, a.periodicite, a.prochaine_echeance, a.pays, o.paquet_biens,
                o.prix_paquet_mensuel_xof::text, o.prix_paquet_annuel_xof::text,
                (SELECT t.taux::text FROM saas.taux_tva t WHERE t.pays = coalesce(a.pays, 'CI')) AS taux
         FROM saas.abonnement a JOIN saas.offre o ON o.code = a.offre_code
         WHERE a.groupe_id = $1`,
        [groupeId],
      );
      const a = r.rows[0];
      if (!a || a.statut !== 'ACTIF' || !a.prochaine_echeance || !a.paquet_biens || a.taux === null)
        return null;
      const prix = Number(
        (a.periodicite === 'ANNUELLE' ? a.prix_paquet_annuel_xof : a.prix_paquet_mensuel_xof) ?? 0,
      );
      const jusquAu = jour(a.prochaine_echeance);
      const ht = prixPaquetsJusquAEcheance(nombre, prix, a.periodicite, jusquAu);
      if (ht <= 0) return null;
      const taux = Number(a.taux);
      const m = calculerMontants(ht, taux);
      return { nombre, ht: m.ht, tauxTva: taux, tva: m.tva, ttc: m.ttc, jusquAu };
    });
  }

  /**
   * Prépare la facture (pro forma) et la demande au prestataire, puis renvoie l'URL de paiement.
   * L'appel au prestataire a lieu dans la transaction : s'il échoue, rien n'est conservé.
   */
  async initierPaiement(
    entiteIds: string[],
    acteurId: string,
    corps: { moyen: unknown; offre?: unknown; periodicite?: unknown; paquets?: unknown },
  ): Promise<PaiementVue> {
    const choix = corps.moyen;
    const moyenJeko: MoyenPaiement | null = !this.parPaystack() && estMoyenPaiement(choix) ? choix : null;
    if (!this.parPaystack() && !moyenJeko) {
      throw new ErreurMetier('REQUETE_INVALIDE', `Moyen de paiement : ${MOYENS_PAIEMENT.join(', ')}.`);
    }
    const moyen = moyenJeko ?? 'paystack';
    const config = this.jeko.configuration;
    if (config.mode === 'JEKO' && !config.urlApplication.startsWith('https://')) {
      throw new ErreurMetier('PAIEMENT_NON_CONFIGURE', 'SAAS_URL_APPLICATION doit être en HTTPS pour Jèko.');
    }

    return this.base.avecEntites(entiteIds, async (client) => {
      const groupeId = await this.groupe(client, entiteIds);
      const ab = await client.query<{
        statut: string;
        offre_code: string;
        periodicite: Periodicite;
        fin_essai_le: Date | null;
        prochaine_echeance: Date | null;
        fin_prevue_le: Date | null;
        pays: string | null;
        paquets: number;
        biens_supplementaires: number;
      }>(
        `SELECT statut, offre_code, periodicite, fin_essai_le, prochaine_echeance, fin_prevue_le, pays, paquets,
                biens_supplementaires
         FROM saas.abonnement WHERE groupe_id = $1 FOR UPDATE`,
        [groupeId],
      );
      const abonnement = ab.rows[0];
      if (!abonnement) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Aucun abonnement pour cet espace.');
      if (abonnement.statut === 'RESILIE') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Abonnement résilié : contactez le support.');
      }
      if (abonnement.fin_prevue_le !== null) {
        throw new ErreurMetier(
          'TRANSITION_INTERDITE',
          'Une résiliation est en cours : annulez-la pour payer ou changer d’offre.',
        );
      }
      const offreCode = typeof corps.offre === 'string' ? corps.offre.toUpperCase() : abonnement.offre_code;
      const periodicite: Periodicite =
        corps.periodicite === 'ANNUELLE' || corps.periodicite === 'MENSUELLE'
          ? corps.periodicite
          : abonnement.periodicite;

      const offres = await client.query<{
        code: string;
        libelle: string;
        prix_mensuel_xof: string | null;
        prix_annuel_xof: string | null;
        sur_devis: boolean;
        plafond_biens: number | null;
        plafond_utilisateurs: number | null;
        plafond_entites: number | null;
        pour_ce_client: boolean;
        paquet_biens: number | null;
        prix_paquet_mensuel_xof: string | null;
        prix_paquet_annuel_xof: string | null;
      }>(
        `SELECT code, libelle, prix_mensuel_xof::text, prix_annuel_xof::text, sur_devis,
                paquet_biens, prix_paquet_mensuel_xof::text, prix_paquet_annuel_xof::text,
                plafond_biens + coalesce((SELECT a.biens_supplementaires FROM saas.abonnement a
                                          WHERE a.groupe_id = $2), 0) AS plafond_biens,
                plafond_utilisateurs, plafond_entites,
                NOT EXISTS (SELECT 1 FROM referentiel.entite e
                            WHERE e.groupe_id = $2 AND e.type_organisation <> ALL (clientele)) AS pour_ce_client
         FROM saas.offre
         -- Une offre retirée de la vente reste payable par ceux qui l'ont déjà.
         WHERE code = ANY ($1::text[]) AND (publique OR code = $3)`,
        [[offreCode, abonnement.offre_code], groupeId, abonnement.offre_code],
      );
      const o = offres.rows.find((x) => x.code === offreCode);
      const actuelle = offres.rows.find((x) => x.code === abonnement.offre_code);
      if (!o || o.sur_devis) throw new ErreurMetier('REQUETE_INVALIDE', 'Offre non souscriptible en ligne.');
      if (offreCode !== abonnement.offre_code && !o.pour_ce_client) {
        throw new ErreurMetier(
          'REQUETE_INVALIDE',
          `L’offre ${o.libelle} ne correspond pas à votre type de compte. Contactez le support pour en changer.`,
        );
      }
      const memeOffre = offreCode === abonnement.offre_code;
      // Paquets de biens voulus après ce paiement : par défaut ceux en cours (même offre) ou aucun.
      let paquets = memeOffre ? abonnement.paquets : 0;
      if (corps.paquets !== undefined && corps.paquets !== null) {
        const n = corps.paquets;
        if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > 1000) {
          throw new ErreurMetier('REQUETE_INVALIDE', 'Nombre de paquets : entre 0 et 1 000.');
        }
        paquets = n;
      }
      const prixPaquet = Number(
        (periodicite === 'ANNUELLE' ? o.prix_paquet_annuel_xof : o.prix_paquet_mensuel_xof) ?? 0,
      );
      if (paquets > 0 && (!o.paquet_biens || prixPaquet <= 0)) {
        throw new ErreurMetier(
          'REQUETE_INVALIDE',
          `L’offre ${o.libelle} ne propose pas de paquets de biens : choisissez une offre supérieure.`,
        );
      }
      const prixOffre = Number(periodicite === 'ANNUELLE' ? o.prix_annuel_xof : o.prix_mensuel_xof);
      const montantPaquets = paquets * prixPaquet;
      let prixCatalogue = prixOffre + montantPaquets;
      let nature: 'ABONNEMENT' | 'PAQUETS' = 'ABONNEMENT';
      let paquetsFactures = paquets;

      // L'utilisation actuelle doit tenir dans les plafonds visés (offre changée ou paquets en moins).
      if (offreCode !== abonnement.offre_code || paquets < abonnement.paquets) {
        if (o.plafond_biens !== null) o.plafond_biens += paquets * (o.paquet_biens ?? 0);
        const usage = await client.query<{ biens: string; utilisateurs: string; entites: string }>(
          `SELECT (SELECT count(*) FROM patrimoine.bien b JOIN referentiel.entite e ON e.id = b.entite_id
                    WHERE e.groupe_id = $1 AND b.statut <> 'SORTI')::text AS biens,
                  (SELECT count(*) FROM identite.utilisateur u JOIN referentiel.entite e ON e.id = u.entite_rattachement_id
                    WHERE e.groupe_id = $1 AND u.statut NOT IN ('SUSPENDU', 'EXPIRE'))::text AS utilisateurs,
                  (SELECT count(*) FROM referentiel.entite e WHERE e.groupe_id = $1 AND e.statut = 'ACTIF')::text AS entites`,
          [groupeId],
        );
        const u = usage.rows[0]!;
        const depassements = [
          o.plafond_biens !== null && Number(u.biens) > o.plafond_biens
            ? `${u.biens} biens (max ${o.plafond_biens})`
            : null,
          o.plafond_utilisateurs !== null && Number(u.utilisateurs) > o.plafond_utilisateurs
            ? `${u.utilisateurs} utilisateurs (max ${o.plafond_utilisateurs})`
            : null,
          o.plafond_entites !== null && Number(u.entites) > o.plafond_entites
            ? `${u.entites} entités (max ${o.plafond_entites})`
            : null,
        ].filter(Boolean);
        if (depassements.length > 0) {
          throw new ErreurMetier(
            'QUOTA_OFFRE_ATTEINT',
            `Votre utilisation dépasse les plafonds de l’offre ${o.libelle} : ${depassements.join(', ')}.`,
          );
        }
      }

      const couvertJusquA =
        abonnement.statut === 'ACTIF' && abonnement.prochaine_echeance !== null
          ? jour(abonnement.prochaine_echeance)
          : null;
      if (memeOffre && paquets > abonnement.paquets && couvertJusquA && couvertJusquA > jour(new Date())) {
        // Achat de paquets en cours de période : seuls les jours restants sont dus ; l'échéance ne change pas.
        if (periodicite !== abonnement.periodicite) {
          throw new ErreurMetier(
            'REQUETE_INVALIDE',
            'Achetez vos paquets sans changer de périodicité ; la périodicité se change à l’échéance.',
          );
        }
        paquetsFactures = paquets - abonnement.paquets;
        const du = prixPaquetsJusquAEcheance(paquetsFactures, prixPaquet, periodicite, couvertJusquA);
        if (du <= 0) {
          throw new ErreurMetier(
            'REQUETE_INVALIDE',
            'Votre abonnement arrive à échéance : réglez la nouvelle période en ajoutant vos paquets.',
          );
        }
        nature = 'PAQUETS';
        prixCatalogue = du;
      }
      const sens = sensChangement(
        Number(actuelle?.prix_mensuel_xof ?? 0),
        Number(o.prix_mensuel_xof ?? 0),
        offreCode === abonnement.offre_code,
      );
      const aujourdhui = jour(new Date());
      const couvertureRestante =
        abonnement.statut === 'ACTIF' &&
        abonnement.prochaine_echeance !== null &&
        jour(abonnement.prochaine_echeance) > aujourdhui;

      let couverture: Date | null =
        abonnement.statut === 'ESSAI' ? abonnement.fin_essai_le : abonnement.prochaine_echeance;
      let remise = 0;
      let libelleRemise: string | null = null;
      if (couvertureRestante && sens === 'DESCENTE') {
        throw new ErreurMetier(
          'TRANSITION_INTERDITE',
          `Le passage à l’offre ${o.libelle} se fait à l’échéance du ${new Date(jour(abonnement.prochaine_echeance!)).toLocaleDateString('fr-FR')} : vous pourrez la régler à partir de cette date.`,
        );
      }
      if (couvertureRestante && sens === 'MONTEE') {
        // Montée en gamme immédiate : nouvelle période dès aujourd'hui, jours restants déduits au prorata.
        couverture = null;
        // Les factures réglées avant la dernière montée en gamme y ont déjà été déduites : les reprendre
        // créditerait le client deux fois. Cette dernière montée, elle, compte au prix catalogue.
        const payees = await client.query<{
          montant_catalogue_ht: string;
          periode_debut: Date;
          periode_fin: Date;
        }>(
          `SELECT montant_catalogue_ht::text, periode_debut, periode_fin FROM saas.facture
           WHERE groupe_id = $1 AND statut = 'PAYEE' AND periode_fin >= $2::date
             AND payee_le >= coalesce(
                   (SELECT max(m.emise_le) FROM saas.facture m
                     WHERE m.groupe_id = $1 AND m.statut = 'PAYEE' AND m.remise_prorata > 0),
                   '-infinity')
           ORDER BY periode_fin`,
          [groupeId, aujourdhui],
        );
        const credit = calculerCreditPeriodes(
          payees.rows.map((f) => ({
            montantCatalogueHt: Number(f.montant_catalogue_ht),
            debut: jour(f.periode_debut),
            fin: jour(f.periode_fin),
          })),
        );
        if (credit >= prixCatalogue) {
          // Rien à encaisser, et le surplus serait perdu : on ne facture pas, le client garde ses périodes.
          throw new ErreurMetier(
            'REQUETE_INVALIDE',
            `Vos périodes déjà payées (${FCFA.format(credit)} FCFA HT) couvrent le prix de cette formule. ` +
              (periodicite === 'MENSUELLE'
                ? 'Choisissez la périodicité annuelle pour les déduire, ou contactez le support.'
                : 'Contactez le support pour ce changement d’offre.'),
          );
        }
        if (credit > 0) {
          remise = credit;
          const fin = jour(payees.rows.at(-1)!.periode_fin);
          libelleRemise = `Déduction des jours payés non consommés (jusqu’au ${new Date(fin).toLocaleDateString('fr-FR')})`;
        }
      }
      const prixHt = prixCatalogue - remise;
      const pays = abonnement.pays ?? 'CI';
      const tva = await client.query<{ taux: string }>(
        `SELECT taux::text FROM saas.taux_tva WHERE pays = $1`,
        [pays],
      );
      if (!tva.rows[0])
        throw new ErreurMetier('REQUETE_INVALIDE', `TVA non paramétrée pour le pays ${pays}.`);
      const taux = Number(tva.rows[0].taux);
      const montants = calculerMontants(prixHt, taux);
      if (montants.ttc <= 0) {
        throw new ErreurMetier(
          'REQUETE_INVALIDE',
          'Montant nul : contactez le support pour ce changement d’offre.',
        );
      }
      const periode =
        nature === 'PAQUETS'
          ? {
              debut: jour(new Date()),
              fin: jour(new Date(Date.parse(`${couvertJusquA!}T00:00:00Z`) - 24 * 3600 * 1000)),
            }
          : periodeFacturee(couverture ? new Date(jour(couverture)) : null, periodicite);

      // Une seule facture pro forma ouverte à la fois : on annule l'éventuelle précédente non payée.
      await client.query(
        `UPDATE saas.facture SET statut = 'ANNULEE' WHERE groupe_id = $1 AND statut = 'A_PAYER'`,
        [groupeId],
      );
      const facture = await client.query<{ id: string }>(
        `INSERT INTO saas.facture
           (groupe_id, offre_code, periodicite, periode_debut, periode_fin, montant_ht, taux_tva, montant_tva,
            montant_ttc, client_raison_sociale, client_pays, montant_catalogue_ht, remise_prorata, libelle_remise,
            nature, paquets, montant_paquets_ht)
         SELECT $1, $2, $3, $4::date, $5::date, $6, $7, $8, $9, g.libelle, $10, $11, $12, $13, $14, $15, $16
         FROM referentiel.groupe g WHERE g.id = $1
         RETURNING id`,
        [
          groupeId,
          offreCode,
          periodicite,
          periode.debut,
          periode.fin,
          montants.ht,
          taux,
          montants.tva,
          montants.ttc,
          pays,
          prixCatalogue,
          remise,
          libelleRemise,
          nature,
          paquetsFactures,
          nature === 'PAQUETS' ? prixCatalogue : montantPaquets,
        ],
      );
      const factureId = facture.rows[0]!.id;
      const reference = `SIGP-${randomBytes(8).toString('hex').toUpperCase()}`;
      const paiement = await client.query<{ id: string }>(
        `INSERT INTO saas.paiement (groupe_id, facture_id, prestataire, reference, moyen, montant, initie_par)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
        [groupeId, factureId, config.mode, reference, moyen, montants.ttc, acteurId],
      );
      const paiementId = paiement.rows[0]!.id;
      const retour = `${config.urlApplication}/#abonnement?paiement=${paiementId}`;
      const demande = moyenJeko
        ? await this.jeko.creerDemande({
            reference,
            montantXof: montants.ttc,
            moyen: moyenJeko,
            urlSucces: retour,
            urlEchec: `${retour}&retour=echec`,
          })
        : await this.paystack.creerDemande({
            reference,
            montantXof: montants.ttc,
            email: await this.emailPayeur(client, groupeId, acteurId),
            // Paystack ajoute ses paramètres à l'URL : on passe par une route, pas par l'ancre (#).
            urlRetour: `${config.urlApplication}/api/v1/public/paiements/${paiementId}/retour`,
            urlAnnulation: `${config.urlApplication}/api/v1/public/paiements/${paiementId}/retour?annule=1`,
          });
      await client.query(
        `UPDATE saas.paiement SET demande_externe_id = $2, url_paiement = $3 WHERE id = $1`,
        [paiementId, demande.id, demande.urlPaiement],
      );
      this.journal.log(
        `Paiement ${reference} initié (${montants.ttc} XOF, ${moyen}, offre ${offreCode}, ${nature}, ${paquetsFactures} paquet(s))`,
      );
      return {
        id: paiementId,
        statut: 'EN_ATTENTE',
        montant: montants.ttc,
        moyen,
        urlPaiement: demande.urlPaiement,
        motifEchec: null,
        factureId,
        numeroFacture: null,
      };
    });
  }

  /** Paystack exige l'e-mail du payeur : celui de l'utilisateur qui paie, sinon celui de l'inscription. */
  private async emailPayeur(client: PoolClient, groupeId: string, acteurId: string): Promise<string> {
    const r = await client.query<{ e: string | null }>(
      `SELECT coalesce((SELECT email FROM identite.utilisateur WHERE id = $1), saas.email_du_client($2)) AS e`,
      [acteurId, groupeId],
    );
    const email = r.rows[0]?.e;
    if (!email) {
      throw new ErreurMetier(
        'REQUETE_INVALIDE',
        'Renseignez votre adresse e-mail dans votre profil pour payer.',
      );
    }
    return email;
  }

  /** Attestation à faire lire au client avant signature (empreinte à représenter telle quelle). */
  async apercuResiliation(entiteIds: string[], motif: string | null): Promise<AttestationResiliation> {
    return this.base.avecEntites(entiteIds, async (client) => {
      const groupeId = await this.groupe(client, entiteIds);
      return rendreAttestationResiliation(await this.donneesPourAttestation(client, groupeId, motif));
    });
  }

  /**
   * Résiliation sans remboursement : immédiate en essai/suspendu/retard de paiement,
   * sinon à effet à la prochaine échéance (le client garde l'usage jusque-là).
   * Exige la signature électronique simple de l'attestation lue au préalable (apercuResiliation) :
   * l'empreinte présentée doit être celle du contenu recalculé à l'instant, sinon le document a
   * changé entre-temps (même contrôle que la signature des PV de mouvement).
   */
  async demanderResiliation(
    entiteIds: string[],
    acteurId: string,
    corps: { motif: string | null; empreinte: unknown; attestationLecture: unknown },
    contexte: ContexteTrace,
  ): Promise<ResiliationVue> {
    if (typeof corps.empreinte !== 'string' || !/^[0-9a-f]{64}$/i.test(corps.empreinte)) {
      throw new ErreurMetier(
        'REQUETE_INVALIDE',
        'Empreinte de l’attestation à signer manquante ou invalide.',
      );
    }
    if (corps.attestationLecture !== true) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Confirmez avoir lu l’attestation avant de signer.');
    }
    const empreintePresentee = corps.empreinte.toLowerCase();
    return this.base.avecEntites(entiteIds, async (client) => {
      const groupeId = await this.groupe(client, entiteIds);
      const donnees = await this.donneesPourAttestation(client, groupeId, corps.motif);
      const attestation = rendreAttestationResiliation(donnees);
      if (attestation.empreinte !== empreintePresentee) {
        throw new ErreurMetier(
          'DOCUMENT_MODIFIE',
          'L’attestation a changé depuis son affichage : rouvrez-la et relisez-la avant de signer.',
          { complements: { empreinteAttendue: attestation.empreinte } },
        );
      }
      const r = await client.query<{ effet: Date }>(`SELECT saas.demander_resiliation($1, $2) AS effet`, [
        groupeId,
        corps.motif,
      ]);
      const effetLe = jour(r.rows[0]!.effet);
      const immediate = effetLe <= jour(new Date());
      this.garde.oublier();

      const entiteSignature = entiteIds[0]!;
      const agent = await client.query<{ agent_id: string | null }>(
        `SELECT agent_id FROM identite.utilisateur WHERE id = $1`,
        [acteurId],
      );
      await client.query(
        `INSERT INTO document.signature
           (entite_id, objet_type, objet_id, signataire_utilisateur_id, signataire_agent_id, qualite,
            mode_signature, empreinte_signee, preuve, cree_par)
         VALUES ($1, 'resiliation_abonnement', $2, $3, $4, 'ADMINISTRATEUR_ESPACE', 'SIMPLE_PORTAIL', $5, $6::jsonb, $3)`,
        [
          entiteSignature,
          groupeId,
          acteurId,
          agent.rows[0]?.agent_id ?? null,
          attestation.empreinte,
          JSON.stringify({
            recueilliPar: acteurId,
            adresseIp: contexte.adresseIp,
            agentUtilisateur: contexte.agentUtilisateur,
            empreintePresentee,
            attestationLecture: true,
            contenu: { html: attestation.html, motif: corps.motif, effetLe, immediate },
          }),
        ],
      );

      const destinataire = await client.query<{ e: string | null }>(`SELECT saas.email_du_client($1) AS e`, [
        groupeId,
      ]);
      if (destinataire.rows[0]?.e) {
        void this.courriels.envoyer(
          courrielResiliationDemandee({
            a: destinataire.rows[0].e,
            organisation: donnees.organisation,
            effetLe,
            immediate,
            urlAbonnement: `${this.jeko.configuration.urlApplication}/#abonnement`,
          }),
        );
      }
      this.journal.log(`Résiliation signée pour le groupe ${groupeId} (effet le ${effetLe}).`);
      return { effetLe, immediate };
    });
  }

  private async donneesPourAttestation(
    client: PoolClient,
    groupeId: string,
    motif: string | null,
  ): Promise<DonneesResiliation> {
    const r = await client.query<{ organisation: string; code: string; offre: string; effet: Date }>(
      `SELECT g.libelle AS organisation, g.code, o.libelle AS offre, saas.previsualiser_resiliation($1) AS effet
       FROM referentiel.groupe g
       JOIN saas.abonnement a ON a.groupe_id = g.id
       JOIN saas.offre o ON o.code = a.offre_code
       WHERE g.id = $1`,
      [groupeId],
    );
    const ligne = r.rows[0];
    if (!ligne) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Aucun abonnement pour cet espace.');
    const effetLe = jour(ligne.effet);
    return {
      organisation: ligne.organisation,
      codeClient: ligne.code,
      offre: ligne.offre,
      effetLe,
      immediate: effetLe <= jour(new Date()),
      motif,
    };
  }

  /** Annule une résiliation pas encore effective (le client change d'avis). */
  async annulerResiliation(entiteIds: string[]): Promise<void> {
    return this.base.avecEntites(entiteIds, async (client) => {
      const groupeId = await this.groupe(client, entiteIds);
      await client.query(`SELECT saas.annuler_resiliation($1)`, [groupeId]);
      this.garde.oublier();
      const destinataire = await client.query<{ e: string | null }>(`SELECT saas.email_du_client($1) AS e`, [
        groupeId,
      ]);
      const groupe = await client.query<{ libelle: string }>(
        `SELECT libelle FROM referentiel.groupe WHERE id = $1`,
        [groupeId],
      );
      if (destinataire.rows[0]?.e) {
        void this.courriels.envoyer(
          courrielResiliationAnnulee({
            a: destinataire.rows[0].e,
            organisation: groupe.rows[0]?.libelle ?? '',
            urlAbonnement: `${this.jeko.configuration.urlApplication}/#abonnement`,
          }),
        );
      }
      this.journal.log(`Résiliation annulée pour le groupe ${groupeId}.`);
    });
  }

  /** Retour du client sur l'application : lit la demande chez le prestataire si le webhook n'est pas encore arrivé. */
  async suivrePaiement(entiteIds: string[], paiementId: string): Promise<PaiementVue> {
    const entiteId = entiteIds[0]!;
    const p = await this.lirePaiement(entiteIds, paiementId);
    if (p.statut === 'EN_ATTENTE' && p.demandeExterneId) {
      await this.synchroniser(entiteId, paiementId, p.demandeExterneId, null, null);
      return this.vue(await this.lirePaiement(entiteIds, paiementId));
    }
    return this.vue(p);
  }

  /**
   * Filet de sécurité (relance horaire) : reprend les paiements EN_ATTENTE depuis plus de
   * dix minutes, au cas où le webhook se serait perdu et où le client ne serait jamais
   * revenu sur l'application pour déclencher suivrePaiement(). Relecture idempotente via
   * synchroniser() : sans effet si le paiement a déjà été confirmé entretemps.
   */
  async reconcilierPaiementsEnAttente(): Promise<number> {
    const enAttente = await this.base.avecEntites([], async (client) => {
      const r = await client.query<{ entite_id: string; paiement_id: string; demande_externe_id: string }>(
        `SELECT entite_id, paiement_id, demande_externe_id FROM saas.paiements_en_attente(10)`,
      );
      return r.rows;
    });
    let resolus = 0;
    for (const p of enAttente) {
      try {
        const resultat = await this.synchroniser(
          p.entite_id,
          p.paiement_id,
          p.demande_externe_id,
          null,
          null,
        );
        if (resultat === 'REUSSI' || resultat === 'ECHOUE') resolus++;
      } catch (erreur) {
        this.journal.error(
          `Réconciliation du paiement ${p.paiement_id} en échec : ${erreur instanceof Error ? erreur.message : String(erreur)}`,
        );
      }
    }
    if (enAttente.length > 0) {
      this.journal.log(
        `Réconciliation des paiements : ${resolus}/${enAttente.length} paiement(s) en attente résolu(s).`,
      );
    }
    return resolus;
  }

  /**
   * Webhook Jèko (route publique). Le corps brut est vérifié (HMAC-SHA256) avant toute lecture.
   * L'événement déclenche une relecture de la demande chez Jèko : le statut et le montant
   * retenus sont ceux de la demande que nous avons créée, pas ceux du message reçu.
   */
  async traiterWebhook(
    corpsBrut: Buffer,
    signature: string | undefined,
    evenement: string | undefined,
  ): Promise<{ statut: number; traitement: string }> {
    const valide = signatureValide(corpsBrut, this.jeko.configuration.secretWebhook, signature);
    let corps: unknown = null;
    try {
      corps = JSON.parse(corpsBrut.toString('utf8'));
    } catch {
      corps = null;
    }
    return this.traiterNotification({
      prestataire: this.jeko.configuration.mode === 'SIMULATION' ? 'SIMULATION' : 'JEKO',
      valide,
      evenement,
      paiementAbouti: evenement === 'TRANSACTION_COMPLETED',
      corps,
      transaction: lireTransaction(corps),
    });
  }

  /** Webhook Paystack (route publique) : même traitement, signature HMAC-SHA512 par la clé secrète. */
  async traiterWebhookPaystack(
    corpsBrut: Buffer,
    signature: string | undefined,
  ): Promise<{ statut: number; traitement: string }> {
    const valide = signaturePaystackValide(corpsBrut, this.paystack.configuration.cleSecrete, signature);
    type Evenement = { event?: unknown; data?: { reference?: unknown } | null } | null;
    let corps = null as Evenement;
    try {
      corps = JSON.parse(corpsBrut.toString('utf8')) as Evenement;
    } catch {
      corps = null;
    }
    const evenement = typeof corps?.event === 'string' ? corps.event : undefined;
    const reference = typeof corps?.data?.reference === 'string' ? corps.data.reference : null;
    return this.traiterNotification({
      prestataire: 'PAYSTACK',
      valide,
      evenement,
      paiementAbouti: evenement === 'charge.success',
      corps,
      // Identifiant et frais viennent de la relecture de la transaction, pas du message.
      transaction: { transactionId: null, reference, demandeId: reference, frais: null },
    });
  }

  private async traiterNotification(n: {
    prestataire: string;
    valide: boolean;
    evenement: string | undefined;
    paiementAbouti: boolean;
    corps: unknown;
    transaction: Pick<TransactionJeko, 'transactionId' | 'reference' | 'demandeId' | 'frais'>;
  }): Promise<{ statut: number; traitement: string }> {
    const { valide, evenement, corps, transaction } = n;
    const consigner = (traitement: string) =>
      this.base.avecEntites([], (client) =>
        client.query(
          `INSERT INTO saas.notification_paiement (prestataire, evenement, signature_valide, transaction_id, corps, traitement)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [
            n.prestataire,
            evenement ?? null,
            valide,
            transaction.transactionId,
            valide ? JSON.stringify(corps) : null,
            traitement,
          ],
        ),
      );

    if (!valide) {
      await consigner('SIGNATURE_INVALIDE');
      this.journal.warn('Webhook de paiement rejeté : signature invalide.');
      return { statut: 401, traitement: 'SIGNATURE_INVALIDE' };
    }
    if (!n.paiementAbouti) {
      await consigner('IGNORE');
      return { statut: 200, traitement: 'IGNORE' };
    }
    const entite = await this.base.avecEntites([], async (client) => {
      const r = await client.query<{ e: string | null }>(`SELECT saas.entite_du_paiement($1, $2) AS e`, [
        transaction.reference ?? '',
        transaction.demandeId ?? '',
      ]);
      return r.rows[0]?.e ?? null;
    });
    if (!entite) {
      await consigner('PAIEMENT_INCONNU');
      return { statut: 200, traitement: 'PAIEMENT_INCONNU' };
    }
    const paiement = await this.base.avecEntites([entite], async (client) => {
      const r = await client.query<{ id: string; demande_externe_id: string | null }>(
        `SELECT id, demande_externe_id FROM saas.paiement WHERE reference = $1 OR demande_externe_id = $2`,
        [transaction.reference ?? '', transaction.demandeId ?? ''],
      );
      return r.rows[0];
    });
    if (!paiement?.demande_externe_id) {
      await consigner('PAIEMENT_INCONNU');
      return { statut: 200, traitement: 'PAIEMENT_INCONNU' };
    }
    const resultat = await this.synchroniser(
      entite,
      paiement.id,
      paiement.demande_externe_id,
      transaction.transactionId,
      transaction.frais,
    );
    await consigner(resultat);
    return { statut: 200, traitement: resultat };
  }

  /** Lit la demande chez le prestataire et applique son statut (idempotent). */
  private async synchroniser(
    entiteId: string,
    paiementId: string,
    demandeId: string,
    transactionId: string | null,
    frais: number | null,
  ): Promise<string> {
    const demande = await this.lireDemande(demandeId);
    if (demande.statut === 'pending') return 'EN_ATTENTE';
    let confirmation: Parameters<typeof courrielPaiementConfirme>[0] | null = null;
    const resultat = await this.base.avecEntites([entiteId], async (client) => {
      const verrou = await client.query<{
        statut: string;
        facture_id: string;
        groupe_id: string;
        montant: string;
      }>(`SELECT statut, facture_id, groupe_id, montant::text FROM saas.paiement WHERE id = $1 FOR UPDATE`, [
        paiementId,
      ]);
      const p = verrou.rows[0];
      if (!p) return 'PAIEMENT_INCONNU';
      // Un échec n'est pas définitif : chez Paystack, le client peut réessayer sur la même page et réussir.
      const reussiApresEchec = p.statut === 'ECHOUE' && demande.statut === 'success';
      if (p.statut !== 'EN_ATTENTE' && !reussiApresEchec) return `DEJA_${p.statut}`;
      if (demande.statut === 'error') {
        await client.query(
          `UPDATE saas.paiement SET statut = 'ECHOUE', motif_echec = $2, confirme_le = now() WHERE id = $1`,
          [paiementId, demande.motifEchec ?? 'Paiement refusé ou abandonné.'],
        );
        return 'ECHOUE';
      }
      if (demande.regle && demande.regle.montantXof !== Number(p.montant)) {
        this.journal.error(
          `Paiement ${paiementId} non confirmé : ${demande.regle.montantXof ?? '?'} XOF reçus pour ${p.montant} attendus.`,
        );
        return 'MONTANT_INCOHERENT';
      }
      // Succès : numéro de facture définitif (sans trou), facture payée, abonnement actif.
      const annee = new Date().getUTCFullYear();
      const numero = await client.query<{ n: string }>(`SELECT saas.prochain_numero_facture($1) AS n`, [
        annee,
      ]);
      await client.query(
        `UPDATE saas.paiement SET statut = 'REUSSI', transaction_externe_id = coalesce($2, transaction_externe_id),
                frais = $3, moyen = coalesce($4, moyen), motif_echec = NULL, confirme_le = now() WHERE id = $1`,
        [
          paiementId,
          transactionId ?? demande.regle?.transactionId ?? null,
          frais ?? demande.regle?.frais ?? null,
          demande.regle?.moyen ?? null,
        ],
      );
      await this.reporterPaiementTardif(client, p.groupe_id, p.facture_id);
      const facture = await client.query<{
        offre_code: string;
        periodicite: string;
        periode_debut: Date;
        periode_fin: Date;
        montant_ttc: string;
        client_raison_sociale: string;
        nature: string;
        paquets: number;
      }>(
        `UPDATE saas.facture SET statut = 'PAYEE', numero = $2, payee_le = now() WHERE id = $1
         RETURNING offre_code, periodicite, periode_debut, periode_fin, montant_ttc::text, client_raison_sociale,
                   nature, paquets`,
        [p.facture_id, numero.rows[0]!.n],
      );
      // Les autres pro forma ouvertes ont été calculées avant ce règlement : elles ne sont plus à jour.
      await client.query(
        `UPDATE saas.facture SET statut = 'ANNULEE' WHERE groupe_id = $1 AND statut = 'A_PAYER'`,
        [p.groupe_id],
      );
      const destinataire = await client.query<{ e: string | null }>(`SELECT saas.email_du_client($1) AS e`, [
        p.groupe_id,
      ]);
      const fp = facture.rows[0]!;
      if (destinataire.rows[0]?.e) {
        confirmation = {
          a: destinataire.rows[0].e,
          organisation: fp.client_raison_sociale,
          numeroFacture: numero.rows[0]!.n,
          montantTtc: Number(fp.montant_ttc),
          periodeDebut: jour(fp.periode_debut),
          periodeFin: jour(fp.periode_fin),
          urlAbonnement: `${this.jeko.configuration.urlApplication}/#abonnement`,
        };
      }
      const f = facture.rows[0]!;
      if (f.nature === 'PAQUETS') {
        // Achat de paquets : la limite augmente tout de suite, l'échéance ne bouge pas.
        await client.query(
          `UPDATE saas.abonnement SET paquets = paquets + $2, modifie_le = now(), version = version + 1
            WHERE groupe_id = $1`,
          [p.groupe_id, f.paquets],
        );
      } else {
        await client.query(
          `UPDATE saas.abonnement
              SET statut = 'ACTIF', offre_code = $2, periodicite = $3, paquets = $5,
                  prochaine_echeance = $4::date + 1, modifie_le = now(), version = version + 1
            WHERE groupe_id = $1`,
          [p.groupe_id, f.offre_code, f.periodicite, jour(f.periode_fin), f.paquets],
        );
      }
      this.journal.log(`Paiement confirmé : facture ${numero.rows[0]!.n}`);
      return 'REUSSI';
    });
    if (resultat === 'REUSSI') {
      this.garde.oublier();
      if (confirmation) void this.courriels.envoyer(courrielPaiementConfirme(confirmation));
    }
    return resultat;
  }

  /**
   * Le client a réglé une page ouverte avant un autre paiement : offre, période et déductions de cette
   * facture ne correspondent plus à son abonnement. On la réécrit comme une prolongation de l'offre en
   * cours, pour ne jamais revenir à une ancienne offre ni perdre la somme versée.
   */
  private async reporterPaiementTardif(
    client: PoolClient,
    groupeId: string,
    factureId: string,
  ): Promise<void> {
    const abonnement = await client.query<{
      offre_code: string;
      periodicite: Periodicite;
      prochaine_echeance: Date | null;
      prix: string | null;
    }>(
      `SELECT a.offre_code, a.periodicite, a.prochaine_echeance,
              (CASE a.periodicite WHEN 'ANNUELLE' THEN o.prix_annuel_xof ELSE o.prix_mensuel_xof END)::text AS prix
       FROM saas.abonnement a JOIN saas.offre o ON o.code = a.offre_code
       WHERE a.groupe_id = $1 FOR UPDATE OF a`,
      [groupeId],
    );
    const tardive = await client.query<{ montant_ht: string }>(
      `SELECT f.montant_ht::text FROM saas.facture f
       WHERE f.id = $1 AND f.nature = 'ABONNEMENT' AND EXISTS (
         SELECT 1 FROM saas.facture g
         WHERE g.groupe_id = f.groupe_id AND g.id <> f.id AND g.statut = 'PAYEE' AND g.payee_le >= f.emise_le)`,
      [factureId],
    );
    const a = abonnement.rows[0];
    const montantHt = Number(tardive.rows[0]?.montant_ht ?? 0);
    if (!a || montantHt <= 0) return;
    const prix = Number(a.prix ?? 0);
    if (prix <= 0) {
      // Offre sur devis, sans tarif catalogue : conversion impossible, à traiter avec le client.
      throw new Error(`Paiement tardif sur une offre sans tarif (${a.offre_code}) : facture ${factureId}.`);
    }
    const periode = periodeReportee(
      montantHt,
      prix,
      a.periodicite,
      a.prochaine_echeance ? jour(a.prochaine_echeance) : null,
    );
    await client.query(
      `UPDATE saas.facture SET offre_code = $2, periodicite = $3, periode_debut = $4::date, periode_fin = $5::date,
              montant_catalogue_ht = montant_ht, remise_prorata = 0, libelle_remise = NULL
       WHERE id = $1`,
      [factureId, a.offre_code, a.periodicite, periode.debut, periode.fin],
    );
    this.journal.warn(
      `Paiement tardif : facture ${factureId} convertie en prolongation ${a.offre_code} jusqu’au ${periode.fin}.`,
    );
  }

  private async lirePaiement(entiteIds: string[], paiementId: string) {
    return this.base.avecEntites(entiteIds, async (client) => {
      const r = await client.query<{
        id: string;
        statut: PaiementVue['statut'];
        montant: string;
        moyen: string;
        url_paiement: string | null;
        motif_echec: string | null;
        facture_id: string;
        numero: string | null;
        demande_externe_id: string | null;
      }>(
        `SELECT p.id, p.statut, p.montant::text, p.moyen, p.url_paiement, p.motif_echec, p.facture_id,
                f.numero, p.demande_externe_id
         FROM saas.paiement p JOIN saas.facture f ON f.id = p.facture_id WHERE p.id = $1`,
        [paiementId],
      );
      if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Paiement introuvable.');
      return { ...r.rows[0], demandeExterneId: r.rows[0].demande_externe_id };
    });
  }

  private vue(p: Awaited<ReturnType<FacturationService['lirePaiement']>>): PaiementVue {
    return {
      id: p.id,
      statut: p.statut,
      montant: Number(p.montant),
      moyen: p.moyen,
      urlPaiement: p.statut === 'EN_ATTENTE' ? p.url_paiement : null,
      motifEchec: p.motif_echec,
      factureId: p.facture_id,
      numeroFacture: p.numero,
    };
  }

  /** Facture imprimable (HTML autonome ; « Imprimer → PDF » depuis le navigateur). */
  async factureHtml(entiteIds: string[], factureId: string): Promise<string> {
    const f = await this.base.avecEntites(entiteIds, async (client) => {
      const r = await client.query<Record<string, unknown>>(`SELECT * FROM saas.facture WHERE id = $1`, [
        factureId,
      ]);
      return r.rows[0];
    });
    if (!f) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Facture introuvable.');
    const vendeur = lireVendeur();
    if (vendeur.manquantes.length > 0) {
      this.journal.warn(
        `Facture émise sans mentions légales du vendeur : ${vendeur.manquantes.join(', ')} (SAAS_VENDEUR_*).`,
      );
    }
    return rendreFacture(
      versFacture(f),
      String(f['client_raison_sociale']),
      String(f['client_pays']),
      vendeur,
    );
  }
}

function jour(d: Date | string): string {
  if (typeof d === 'string') return d.slice(0, 10);
  // Les colonnes date sont lues à minuit heure locale du serveur : on recompose sans décalage UTC.
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function versFacture(f: Record<string, unknown>): FactureVue {
  const date = (v: unknown) => (v instanceof Date ? v.toISOString() : v === null ? null : String(v));
  return {
    id: String(f['id']),
    numero: (f['numero'] as string | null) ?? null,
    offre: String(f['offre_code']),
    periodicite: String(f['periodicite']),
    periodeDebut: jour(f['periode_debut'] as Date),
    periodeFin: jour(f['periode_fin'] as Date),
    montantHt: Number(f['montant_ht']),
    montantCatalogueHt: Number(f['montant_catalogue_ht'] ?? f['montant_ht']),
    remiseProrata: Number(f['remise_prorata'] ?? 0),
    libelleRemise: (f['libelle_remise'] as string | null) ?? null,
    nature: f['nature'] === 'PAQUETS' ? 'PAQUETS' : 'ABONNEMENT',
    paquets: Number(f['paquets'] ?? 0),
    montantPaquetsHt: Number(f['montant_paquets_ht'] ?? 0),
    tauxTva: Number(f['taux_tva']),
    montantTva: Number(f['montant_tva']),
    montantTtc: Number(f['montant_ttc']),
    statut: String(f['statut']),
    emiseLe: date(f['emise_le'])!,
    payeeLe: date(f['payee_le']),
  };
}

const FCFA = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
const echapper = (s: string) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const dateFr = (iso: string) =>
  new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

function lignesFacture(f: FactureVue): string {
  const periode = `<td>du ${dateFr(f.periodeDebut)} au ${dateFr(f.periodeFin)}</td>`;
  const paquets = `${f.paquets} paquet${f.paquets > 1 ? 's' : ''} de biens supplémentaires`;
  if (f.nature === 'PAQUETS') {
    return `<tr><td>${paquets} — offre ${echapper(f.offre)}<br><span class="produit">Jusqu’à la prochaine échéance de l’abonnement, au prorata des jours restants</span></td>
${periode}<td class="n">${FCFA.format(f.montantCatalogueHt)} FCFA</td></tr>`;
  }
  const abonnement = `<tr><td>Abonnement SIGP — offre ${echapper(f.offre)} (${f.periodicite === 'ANNUELLE' ? 'annuel' : 'mensuel'})<br><span class="produit">Logiciel de gestion du patrimoine et des immobilisations, en ligne</span></td>
${periode}<td class="n">${FCFA.format(f.montantCatalogueHt - f.montantPaquetsHt)} FCFA</td></tr>`;
  return f.paquets > 0 && f.montantPaquetsHt > 0
    ? `${abonnement}<tr><td>${paquets}</td>${periode}<td class="n">${FCFA.format(f.montantPaquetsHt)} FCFA</td></tr>`
    : abonnement;
}

export function rendreFacture(
  f: FactureVue,
  client: string,
  pays: string,
  vendeur: Vendeur = lireVendeur(),
  logo: string | null = logoBurinfortDataUri(),
): string {
  const titre = f.numero ? `Facture ${f.numero}` : 'Facture pro forma';
  const blocVendeur = `<div class="vendeur">
${logo ? `<img src="${logo}" alt="${echapper(vendeur.raisonSociale)}" class="logo">` : `<h1>${echapper(vendeur.raisonSociale)}</h1>`}
<div class="mentions"><strong>${echapper(vendeur.raisonSociale)}</strong> — ${echapper(vendeur.activite)}
${vendeur.mentions.map((m) => `<br>${echapper(m)}`).join('')}</div></div>`;
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${echapper(titre)}</title>
<style>
body{font-family:Inter,system-ui,sans-serif;color:#0b1f3a;max-width:780px;margin:40px auto;padding:0 24px}
h1{font-size:26px;margin:0}.entete{display:flex;justify-content:space-between;align-items:flex-start;gap:24px;margin-bottom:36px}
.logo{height:56px;width:auto;display:block;margin-bottom:10px}.mentions{font-size:12.5px;color:#475569;line-height:1.5}
.produit{font-size:12px;color:#64748b}
.muted{color:#64748b}table{width:100%;border-collapse:collapse;margin:24px 0}th,td{padding:10px;border-bottom:1px solid #e2e8f0;text-align:left}
td.n,th.n{text-align:right;white-space:nowrap}.total td{font-weight:700;font-size:17px;border-bottom:0}
.statut{display:inline-block;padding:4px 10px;border-radius:999px;font-size:13px;font-weight:600;background:${f.statut === 'PAYEE' ? '#dcfce7;color:#166534' : '#fef3c7;color:#92400e'}}
@media print{.imprimer{display:none}}
</style></head><body>
<div class="entete">${blocVendeur}
<div style="text-align:right"><h1>${echapper(titre)}</h1><div class="muted">Émise le ${dateFr(f.emiseLe)}</div>
<div style="margin-top:8px"><span class="statut">${f.statut === 'PAYEE' ? `Payée le ${dateFr(f.payeeLe ?? f.emiseLe)}` : 'À payer'}</span></div></div></div>
<p><strong>Client</strong><br>${echapper(client)}<br><span class="muted">Pays : ${echapper(pays)}</span></p>
<table><thead><tr><th>Désignation</th><th>Période</th><th class="n">Montant HT</th></tr></thead><tbody>
${lignesFacture(f)}
${f.remiseProrata > 0 ? `<tr><td colspan="2">${echapper(f.libelleRemise ?? 'Déduction au prorata')}</td><td class="n">− ${FCFA.format(f.remiseProrata)} FCFA</td></tr>` : ''}
</tbody><tfoot>
<tr><td colspan="2" class="n">Total HT</td><td class="n">${FCFA.format(f.montantHt)} FCFA</td></tr>
<tr><td colspan="2" class="n">TVA ${f.tauxTva} %</td><td class="n">${FCFA.format(f.montantTva)} FCFA</td></tr>
<tr class="total"><td colspan="2" class="n">Total TTC</td><td class="n">${FCFA.format(f.montantTtc)} FCFA</td></tr>
</tfoot></table>
<p class="muted">Paiement en ligne. Montants en francs CFA (XOF).</p>
<button class="imprimer" onclick="window.print()">Imprimer / enregistrer en PDF</button>
</body></html>`;
}
