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
  calculerMontants,
  calculerRemiseProrata,
  estMoyenPaiement,
  lireTransaction,
  type MoyenPaiement,
  MOYENS_PAIEMENT,
  periodeFacturee,
  sensChangement,
  signatureValide,
} from './facturation.js';
import { JekoClient } from './jeko.client.js';
import { logoBurinfortDataUri, lireVendeur, type Vendeur } from './marque.js';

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
  tauxTva: number;
  montantTva: number;
  montantTtc: number;
  statut: string;
  emiseLe: string;
  payeeLe: string | null;
}

export interface EtatAbonnementVue extends EtatAbonnement {
  offre: { code: string; libelle: string; plafondBiens: number | null; plafondUtilisateurs: number | null };
  periodicite: string;
  finEssai: string | null;
  prochaineEcheance: string | null;
  /** Date de la demande de résiliation, si une résiliation est en cours (voir finPrevue). */
  resiliationDemandeeLe: string | null;
  utilisation: { biens: number; utilisateurs: number };
  factures: FactureVue[];
  /** Modules optionnels : inclus ou non dans l'offre (le socle est toujours inclus). */
  modules: { code: string; libelle: string; inclus: boolean }[];
  paiementEnLigne: { disponible: boolean; mode: string; moyens: readonly string[] };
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
    @Inject(AbonnementGardeService) private readonly garde: AbonnementGardeService,
    @Inject(CourrielService) private readonly courriels: CourrielService,
  ) {}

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
      }>(
        `SELECT a.statut, a.periodicite, a.fin_essai_le, a.prochaine_echeance, a.fin_prevue_le,
                a.resiliation_demandee_le, o.code, o.libelle, o.plafond_biens, o.plafond_utilisateurs, o.modules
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
                  WHERE e.groupe_id = $1 AND u.statut <> 'SUSPENDU')::text AS utilisateurs`,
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
        },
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
          disponible: this.jeko.configure(),
          mode: this.jeko.configuration.mode,
          moyens: MOYENS_PAIEMENT,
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
   * Prépare la facture (pro forma) et la demande Jèko, puis renvoie l'URL de paiement.
   * L'appel au prestataire a lieu dans la transaction : s'il échoue, rien n'est conservé.
   */
  async initierPaiement(
    entiteIds: string[],
    acteurId: string,
    corps: { moyen: unknown; offre?: unknown; periodicite?: unknown },
  ): Promise<PaiementVue> {
    if (!estMoyenPaiement(corps.moyen)) {
      throw new ErreurMetier('REQUETE_INVALIDE', `Moyen de paiement : ${MOYENS_PAIEMENT.join(', ')}.`);
    }
    const moyen: MoyenPaiement = corps.moyen;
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
      }>(
        `SELECT statut, offre_code, periodicite, fin_essai_le, prochaine_echeance, fin_prevue_le, pays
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
      }>(
        `SELECT code, libelle, prix_mensuel_xof::text, prix_annuel_xof::text, sur_devis,
                plafond_biens, plafond_utilisateurs, plafond_entites
         FROM saas.offre WHERE code = ANY ($1::text[])`,
        [[offreCode, abonnement.offre_code]],
      );
      const o = offres.rows.find((x) => x.code === offreCode);
      const actuelle = offres.rows.find((x) => x.code === abonnement.offre_code);
      if (!o || o.sur_devis) throw new ErreurMetier('REQUETE_INVALIDE', 'Offre non souscriptible en ligne.');
      const prixCatalogue = Number(periodicite === 'ANNUELLE' ? o.prix_annuel_xof : o.prix_mensuel_xof);

      // L'utilisation actuelle doit tenir dans les plafonds de l'offre visée.
      if (offreCode !== abonnement.offre_code) {
        const usage = await client.query<{ biens: string; utilisateurs: string; entites: string }>(
          `SELECT (SELECT count(*) FROM patrimoine.bien b JOIN referentiel.entite e ON e.id = b.entite_id
                    WHERE e.groupe_id = $1 AND b.statut <> 'SORTI')::text AS biens,
                  (SELECT count(*) FROM identite.utilisateur u JOIN referentiel.entite e ON e.id = u.entite_rattachement_id
                    WHERE e.groupe_id = $1 AND u.statut <> 'SUSPENDU')::text AS utilisateurs,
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
        const derniere = await client.query<{
          montant_ht: string;
          periode_debut: Date;
          periode_fin: Date;
          offre_code: string;
        }>(
          `SELECT montant_ht::text, periode_debut, periode_fin, offre_code FROM saas.facture
           WHERE groupe_id = $1 AND statut = 'PAYEE' ORDER BY periode_fin DESC LIMIT 1`,
          [groupeId],
        );
        const f = derniere.rows[0];
        if (f) {
          remise = Math.min(
            prixCatalogue,
            calculerRemiseProrata(Number(f.montant_ht), jour(f.periode_debut), jour(f.periode_fin)),
          );
          libelleRemise = `Déduction des jours non consommés de l’offre ${actuelle?.libelle ?? f.offre_code} (jusqu’au ${new Date(jour(f.periode_fin)).toLocaleDateString('fr-FR')})`;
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
      const periode = periodeFacturee(couverture ? new Date(jour(couverture)) : null, periodicite);

      // Une seule facture pro forma ouverte à la fois : on annule l'éventuelle précédente non payée.
      await client.query(
        `UPDATE saas.facture SET statut = 'ANNULEE' WHERE groupe_id = $1 AND statut = 'A_PAYER'`,
        [groupeId],
      );
      const facture = await client.query<{ id: string }>(
        `INSERT INTO saas.facture
           (groupe_id, offre_code, periodicite, periode_debut, periode_fin, montant_ht, taux_tva, montant_tva,
            montant_ttc, client_raison_sociale, client_pays, montant_catalogue_ht, remise_prorata, libelle_remise)
         SELECT $1, $2, $3, $4::date, $5::date, $6, $7, $8, $9, g.libelle, $10, $11, $12, $13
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
        ],
      );
      const factureId = facture.rows[0]!.id;
      const reference = `SIGP-${randomBytes(8).toString('hex').toUpperCase()}`;
      const paiement = await client.query<{ id: string }>(
        `INSERT INTO saas.paiement (groupe_id, facture_id, prestataire, reference, moyen, montant, initie_par)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
        [
          groupeId,
          factureId,
          config.mode === 'JEKO' ? 'JEKO' : 'SIMULATION',
          reference,
          moyen,
          montants.ttc,
          acteurId,
        ],
      );
      const paiementId = paiement.rows[0]!.id;
      const retour = `${config.urlApplication}/#abonnement?paiement=${paiementId}`;
      const demande = await this.jeko.creerDemande({
        reference,
        montantXof: montants.ttc,
        moyen,
        urlSucces: retour,
        urlEchec: `${retour}&retour=echec`,
      });
      await client.query(
        `UPDATE saas.paiement SET demande_externe_id = $2, url_paiement = $3 WHERE id = $1`,
        [paiementId, demande.id, demande.urlPaiement],
      );
      this.journal.log(`Paiement ${reference} initié (${montants.ttc} XOF, ${moyen}, offre ${offreCode})`);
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

  /** Retour du client sur l'application : lit la demande chez Jèko si le webhook n'est pas encore arrivé. */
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
   * dix minutes, au cas où le webhook Jèko se serait perdu et où le client ne serait jamais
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
        `Réconciliation Jèko : ${resolus}/${enAttente.length} paiement(s) en attente résolu(s).`,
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
    const transaction = lireTransaction(corps);
    const consigner = (traitement: string) =>
      this.base.avecEntites([], (client) =>
        client.query(
          `INSERT INTO saas.notification_paiement (prestataire, evenement, signature_valide, transaction_id, corps, traitement)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [
            this.jeko.configuration.mode,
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
    if (evenement !== 'TRANSACTION_COMPLETED') {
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
    const demande = await this.jeko.lireDemande(demandeId);
    if (demande.statut === 'pending') return 'EN_ATTENTE';
    let confirmation: Parameters<typeof courrielPaiementConfirme>[0] | null = null;
    const resultat = await this.base.avecEntites([entiteId], async (client) => {
      const verrou = await client.query<{ statut: string; facture_id: string; groupe_id: string }>(
        `SELECT statut, facture_id, groupe_id FROM saas.paiement WHERE id = $1 FOR UPDATE`,
        [paiementId],
      );
      const p = verrou.rows[0];
      if (!p) return 'PAIEMENT_INCONNU';
      if (p.statut !== 'EN_ATTENTE') return `DEJA_${p.statut}`;
      if (demande.statut === 'error') {
        await client.query(
          `UPDATE saas.paiement SET statut = 'ECHOUE', motif_echec = $2, confirme_le = now() WHERE id = $1`,
          [paiementId, demande.motifEchec ?? 'Paiement refusé ou abandonné.'],
        );
        return 'ECHOUE';
      }
      // Succès : numéro de facture définitif (sans trou), facture payée, abonnement actif.
      const annee = new Date().getUTCFullYear();
      const numero = await client.query<{ n: string }>(`SELECT saas.prochain_numero_facture($1) AS n`, [
        annee,
      ]);
      await client.query(
        `UPDATE saas.paiement SET statut = 'REUSSI', transaction_externe_id = coalesce($2, transaction_externe_id),
                frais = $3, confirme_le = now() WHERE id = $1`,
        [paiementId, transactionId, frais],
      );
      const facture = await client.query<{
        offre_code: string;
        periodicite: string;
        periode_debut: Date;
        periode_fin: Date;
        montant_ttc: string;
        client_raison_sociale: string;
      }>(
        `UPDATE saas.facture SET statut = 'PAYEE', numero = $2, payee_le = now() WHERE id = $1
         RETURNING offre_code, periodicite, periode_debut, periode_fin, montant_ttc::text, client_raison_sociale`,
        [p.facture_id, numero.rows[0]!.n],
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
      await client.query(
        `UPDATE saas.abonnement
            SET statut = 'ACTIF', offre_code = $2, periodicite = $3,
                prochaine_echeance = $4::date + 1, modifie_le = now(), version = version + 1
          WHERE groupe_id = $1`,
        [p.groupe_id, f.offre_code, f.periodicite, jour(f.periode_fin)],
      );
      this.journal.log(`Paiement confirmé : facture ${numero.rows[0]!.n}`);
      return 'REUSSI';
    });
    if (resultat === 'REUSSI') {
      this.garde.oublier();
      if (confirmation) void this.courriels.envoyer(courrielPaiementConfirme(confirmation));
    }
    return resultat;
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
<tr><td>Abonnement SIGP — offre ${echapper(f.offre)} (${f.periodicite === 'ANNUELLE' ? 'annuel' : 'mensuel'})<br><span class="produit">Logiciel de gestion du patrimoine et des immobilisations, en ligne</span></td>
<td>du ${dateFr(f.periodeDebut)} au ${dateFr(f.periodeFin)}</td><td class="n">${FCFA.format(f.montantCatalogueHt)} FCFA</td></tr>
${f.remiseProrata > 0 ? `<tr><td colspan="2">${echapper(f.libelleRemise ?? 'Déduction au prorata')}</td><td class="n">− ${FCFA.format(f.remiseProrata)} FCFA</td></tr>` : ''}
</tbody><tfoot>
<tr><td colspan="2" class="n">Total HT</td><td class="n">${FCFA.format(f.montantHt)} FCFA</td></tr>
<tr><td colspan="2" class="n">TVA ${f.tauxTva} %</td><td class="n">${FCFA.format(f.montantTva)} FCFA</td></tr>
<tr class="total"><td colspan="2" class="n">Total TTC</td><td class="n">${FCFA.format(f.montantTtc)} FCFA</td></tr>
</tfoot></table>
<p class="muted">Paiement via Jèko (Mobile Money). Montants en francs CFA (XOF).</p>
<button class="imprimer" onclick="window.print()">Imprimer / enregistrer en PDF</button>
</body></html>`;
}
