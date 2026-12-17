import { randomUUID } from 'node:crypto';

import { Inject, Injectable, Logger } from '@nestjs/common';
import { ErreurMetier } from '@sigp/shared-kernel';

import { KeycloakAdminService } from '../socle/authentification/keycloak-admin.service.js';
import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';
import { CourrielService } from '../socle/courriel.service.js';
import { courrielAccuseDemo, courrielBienvenue, courrielDemoInterne } from './courriels.js';
import {
  type DonneesDemandeDemo,
  type DonneesInscription,
  genererCodeClient,
  PAYS,
  type TypeOrganisation,
} from './inscription.js';

/** Acteurs techniques de l'amorçage (même convention que l'amorçage de développement). */
const ACTEUR_PLATEFORME = '00000000-0000-0000-0000-000000000000';
const APPROBATEUR_PLATEFORME = '00000000-0000-0000-0000-000000000001';

/**
 * Profils du premier utilisateur d'un client : ensemble, ils ouvrent toutes les fonctions.
 * Les opérations à deux personnes restent contrôlées action par action.
 */
const PROFILS_PROPRIETAIRE = [
  'ADMIN_SYSTEME',
  'ADMIN_FONCTIONNEL',
  'DIRECTEUR_PATRIMOINE',
  'GESTIONNAIRE_PATRIMOINE',
  'DETENTEUR',
  'COMPTABLE',
  'DIRECTEUR_FINANCIER',
  'RESPONSABLE_MAINTENANCE',
  'GESTIONNAIRE_PARC_AUTO',
  'MEMBRE_COMMISSION',
] as const;

export const DUREE_ESSAI_JOURS = 14;

/**
 * TEMPORAIRE (17/12/2026) : essai de 5 minutes tant que le paiement n'est pas réel, pour tester la
 * fin d'essai. Avec une clé Paystack sk_live_, l'essai est toujours de 14 jours.
 * SAAS_ESSAI_MINUTES=0 rétablit les 14 jours sans attendre.
 */
const ESSAI_TEST_MINUTES = 5;

export function dureeEssaiMs(env: NodeJS.ProcessEnv = process.env): number {
  const quatorzeJours = DUREE_ESSAI_JOURS * 24 * 3600 * 1000;
  if ((env['PAYSTACK_SECRET_KEY'] ?? '').trim().startsWith('sk_live_')) return quatorzeJours;
  const minutes = Number(env['SAAS_ESSAI_MINUTES']?.trim() || ESSAI_TEST_MINUTES);
  return minutes > 0 ? minutes * 60 * 1000 : quatorzeJours;
}

export interface OffrePublique {
  code: string;
  libelle: string;
  accroche: string;
  prixMensuel: number | null;
  prixAnnuel: number | null;
  plafondBiens: number | null;
  plafondUtilisateurs: number | null;
  plafondEntites: number | null;
  modules: string[];
  avantages: string[];
  surDevis: boolean;
  miseEnAvant: boolean;
  clientele: TypeOrganisation[];
}

export interface ResultatInscription {
  codeClient: string;
  identifiant: string;
  offre: string;
  finEssai: string;
}

@Injectable()
export class SaasService {
  private readonly journal = new Logger('Saas');

  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(KeycloakAdminService) private readonly keycloak: KeycloakAdminService,
    @Inject(CourrielService) private readonly courriels: CourrielService,
  ) {}

  async offres(): Promise<OffrePublique[]> {
    // Table de plateforme sans RLS : aucune entité requise.
    return this.base.avecEntites([], async (client) => {
      const r = await client.query<{
        code: string;
        libelle: string;
        accroche: string;
        prix_mensuel_xof: string | null;
        prix_annuel_xof: string | null;
        plafond_biens: number | null;
        plafond_utilisateurs: number | null;
        plafond_entites: number | null;
        modules: string[];
        avantages: string[];
        sur_devis: boolean;
        mise_en_avant: boolean;
        clientele: TypeOrganisation[];
      }>(
        `SELECT code, libelle, accroche, prix_mensuel_xof::text, prix_annuel_xof::text, plafond_biens,
                plafond_utilisateurs, plafond_entites, modules, avantages, sur_devis, mise_en_avant, clientele
         FROM saas.offre WHERE publique ORDER BY ordre`,
      );
      return r.rows.map((o) => ({
        code: o.code,
        libelle: o.libelle,
        accroche: o.accroche,
        prixMensuel: o.prix_mensuel_xof === null ? null : Number(o.prix_mensuel_xof),
        prixAnnuel: o.prix_annuel_xof === null ? null : Number(o.prix_annuel_xof),
        plafondBiens: o.plafond_biens,
        plafondUtilisateurs: o.plafond_utilisateurs,
        plafondEntites: o.plafond_entites,
        modules: o.modules,
        avantages: o.avantages,
        surDevis: o.sur_devis,
        miseEnAvant: o.mise_en_avant,
        clientele: o.clientele,
      }));
    });
  }

  /**
   * Inscription en libre-service : crée l'espace client (groupe, entité, structure racine),
   * le premier utilisateur avec ses profils, l'abonnement d'essai et le compte de connexion.
   * Le compte Keycloak est créé en dernier, dans la transaction : s'il échoue, rien n'est gardé.
   */
  async inscrire(d: DonneesInscription): Promise<ResultatInscription> {
    const pays = PAYS[d.pays];
    if (!pays) throw new ErreurMetier('REQUETE_INVALIDE', 'Pays non ouvert à l’inscription en ligne.');

    const groupeId = randomUUID();
    const entiteId = randomUUID();
    const structureId = randomUUID();
    const agentId = randomUUID();
    const utilisateurId = randomUUID();
    const finEssai = new Date(Date.now() + dureeEssaiMs());
    const debutExercice = `${new Date().getFullYear()}-01-01`;
    let libelleOffre = d.offre;

    for (let tentative = 1; tentative <= 3; tentative++) {
      const code = genererCodeClient(d.organisation);
      try {
        await this.base.avecEntites([entiteId], async (client) => {
          const offre = await client.query<{ sur_devis: boolean; libelle: string; clientele: string[] }>(
            `SELECT sur_devis, libelle, clientele FROM saas.offre WHERE code = $1 AND publique`,
            [d.offre],
          );
          if (!offre.rows[0]) throw new ErreurMetier('REQUETE_INVALIDE', 'Offre inconnue.');
          libelleOffre = offre.rows[0].libelle;
          if (offre.rows[0].sur_devis) {
            throw new ErreurMetier(
              'REQUETE_INVALIDE',
              'Cette offre est sur devis : demandez une démonstration.',
            );
          }
          if (!offre.rows[0].clientele.includes(d.typeOrganisation)) {
            throw new ErreurMetier(
              'REQUETE_INVALIDE',
              d.typeOrganisation === 'PARTICULIER'
                ? 'Cette offre est réservée aux entreprises et aux organisations.'
                : 'Cette offre est réservée aux particuliers.',
            );
          }
          const existe = await client.query(`SELECT 1 FROM identite.utilisateur WHERE lower(email) = $1`, [
            d.email,
          ]);
          if (existe.rowCount) {
            throw new ErreurMetier('DOUBLON', 'Un compte existe déjà avec cet e-mail. Connectez-vous.');
          }

          await client.query(`SELECT saas.creer_espace_client($1,$2,$3,$4,$5,$6,$7,$8::date,$9)`, [
            groupeId,
            entiteId,
            structureId,
            code,
            d.organisation,
            d.typeOrganisation,
            pays.devise,
            debutExercice,
            ACTEUR_PLATEFORME,
          ]);
          await client.query(
            `INSERT INTO referentiel.agent
               (id, entite_id, matricule, nom, prenoms, structure_id, email_professionnel, cree_par)
             VALUES ($1,$2,'M0001',$3,$4,$5,$6,$7)`,
            [agentId, entiteId, d.nom.toUpperCase(), d.prenom, structureId, d.email, ACTEUR_PLATEFORME],
          );
          await client.query(
            `INSERT INTO identite.utilisateur (id, agent_id, entite_rattachement_id, identifiant_externe, email, cree_par)
             VALUES ($1,$2,$3,$4,$4,$5)`,
            [utilisateurId, agentId, entiteId, d.email, ACTEUR_PLATEFORME],
          );
          const attributions = await client.query<{ id: string }>(
            `INSERT INTO identite.attribution_profil
               (utilisateur_id, profil_id, statut, demande_par, approuve_par, approuve_le, motif, cree_par)
             SELECT $1, p.id, 'ACTIVE', $2, $3, now(), 'Inscription SaaS (propriétaire de l''espace)', $2
             FROM identite.profil p WHERE p.code = ANY ($4::text[])
             RETURNING id`,
            [utilisateurId, ACTEUR_PLATEFORME, APPROBATEUR_PLATEFORME, PROFILS_PROPRIETAIRE],
          );
          if (attributions.rowCount !== PROFILS_PROPRIETAIRE.length) {
            throw new ErreurMetier(
              'ERREUR_INTERNE',
              'Profils de référence manquants (migrations V015 et V068).',
            );
          }
          await client.query(
            `INSERT INTO identite.perimetre_attribution (attribution_id, type_element, element_id, entite_id, cree_par)
             SELECT a, 'ENTITE', $2, $2, $3 FROM unnest($1::uuid[]) AS a`,
            [attributions.rows.map((r) => r.id), entiteId, ACTEUR_PLATEFORME],
          );
          await client.query(
            `INSERT INTO saas.abonnement (groupe_id, offre_code, periodicite, statut, fin_essai_le, pays)
             VALUES ($1,$2,$3,'ESSAI',$4,$5)`,
            [groupeId, d.offre, d.periodicite, finEssai.toISOString(), d.pays],
          );
          await client.query(
            `INSERT INTO saas.inscription
               (organisation, type_organisation, pays, email, telephone, offre_code, groupe_id, entite_id)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
            [d.organisation, d.typeOrganisation, d.pays, d.email, d.telephone, d.offre, groupeId, entiteId],
          );

          // Dernière étape, toujours dans la transaction : un échec IdP annule l'espace.
          // Compte Google ou Microsoft : il existe déjà et son adresse est prouvée.
          if (d.motDePasse !== null) {
            await this.keycloak.creerCompteAvecMotDePasse({
              identifiant: d.email,
              email: d.email,
              prenom: d.prenom,
              nom: d.nom,
              motDePasse: d.motDePasse,
            });
          }
        });
        this.journal.log(
          `Nouvel espace client ${code} (offre ${d.offre}, essai jusqu’au ${finEssai.toISOString()})`,
        );
        void this.courriels.envoyer(
          courrielBienvenue({
            a: d.email,
            prenom: d.prenom,
            organisation: d.organisation,
            offre: libelleOffre,
            finEssai: finEssai.toISOString(),
            urlApplication: urlApplication(),
            urlMobile: urlMobile(),
            codeClient: code,
          }),
        );
        return { codeClient: code, identifiant: d.email, offre: d.offre, finEssai: finEssai.toISOString() };
      } catch (erreur) {
        // Collision du code client (unique) : on retire un autre suffixe aléatoire.
        const pg = erreur as { code?: string; constraint?: string };
        if (pg.code === '23505' && /ux_(groupe|entite)_code/.test(pg.constraint ?? '') && tentative < 3)
          continue;
        if (pg.code === '23505') {
          throw new ErreurMetier('DOUBLON', 'Un compte existe déjà avec cet e-mail. Connectez-vous.');
        }
        throw erreur;
      }
    }
    throw new ErreurMetier('ERREUR_INTERNE', 'Impossible d’attribuer un code client.');
  }

  async demanderDemo(d: DonneesDemandeDemo): Promise<void> {
    await this.base.avecEntites([], async (client) => {
      await client.query(
        `INSERT INTO saas.demande_demo (nom, organisation, email, telephone, pays, nombre_biens, message, offre_code)
         VALUES ($1,$2,$3,$4,$5,$6,$7,(SELECT code FROM saas.offre WHERE code = $8))`,
        [d.nom, d.organisation, d.email, d.telephone, d.pays, d.nombreBiens, d.message, d.offre],
      );
    });
    this.journal.log(`Demande de démo : ${d.organisation}`);
    const commercial = process.env['SAAS_EMAIL_COMMERCIAL']?.trim();
    if (commercial) {
      void this.courriels.envoyer(courrielDemoInterne({ a: commercial, ...d }));
    } else {
      this.journal.warn(
        'SAAS_EMAIL_COMMERCIAL non renseigné : l’équipe commerciale n’est pas prévenue des demandes de démo.',
      );
    }
    void this.courriels.envoyer(courrielAccuseDemo({ a: d.email, nom: d.nom }));
  }
}

/** URL publique de l'application mobile d'inventaire (lien de l'e-mail de bienvenue). */
export function urlMobile(env: NodeJS.ProcessEnv = process.env): string {
  return (env['SAAS_URL_MOBILE'] ?? 'http://localhost:5175').replace(/\/$/, '');
}

/** URL publique de l'application (liens des e-mails). */
export function urlApplication(env: NodeJS.ProcessEnv = process.env): string {
  return (env['SAAS_URL_APPLICATION'] ?? env['WEB_ORIGIN'] ?? 'http://localhost:5173').replace(/\/$/, '');
}
