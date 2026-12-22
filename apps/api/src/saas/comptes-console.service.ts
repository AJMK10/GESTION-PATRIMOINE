import { Inject, Injectable, Logger } from '@nestjs/common';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { type ContexteTrace, JournalService } from '../socle/audit/journal.service.js';
import {
  type EtatCompteConnexion,
  KeycloakAdminService,
} from '../socle/authentification/keycloak-admin.service.js';
import { genererJetonPremiereConnexion } from '../socle/authentification/premiere-connexion.controller.js';
import { SessionService } from '../socle/authentification/session.service.js';
import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';
import { CourrielService } from '../socle/courriel.service.js';
import { adresseDeReponse } from './assistance.service.js';
import type { DemandeAction, ModificationCompte } from './comptes-console.js';
import {
  courrielCompteModifie,
  courrielCompteReactive,
  courrielCompteSuspendu,
  courrielDoubleAuthentificationRetiree,
  courrielInvitation,
} from './courriels.js';
import { urlApplication } from './saas.service.js';

/** Auteur des lignes du journal d'audit du client : l'équipe n'est pas un utilisateur de son espace. */
const ACTEUR_PLATEFORME = '00000000-0000-0000-0000-000000000000';

interface Compte {
  id: string;
  entite_id: string;
  identifiant: string | null;
  prenoms: string;
  nom: string;
  email: string;
  telephone: string | null;
  organisation: string;
  type_client: string;
  proprietaire: boolean;
  statut: string;
  suspendu_par_burinfort: boolean;
  mot_de_passe_a_definir: boolean;
  derniere_connexion_le: Date | null;
  cree_le: Date;
  version: number;
}

export interface FicheCompte extends Compte {
  /** null : pas encore de compte de connexion ; 'INDISPONIBLE' : Keycloak ne répond pas. */
  connexion: Omit<EtatCompteConnexion, 'id'> | null | 'INDISPONIBLE';
  historique: {
    action: string;
    fait_par: string;
    motif: string | null;
    avant: Record<string, string | null> | null;
    apres: Record<string, string | null> | null;
    cree_le: Date;
  }[];
}

export interface ResultatAction {
  message: string;
  /** false : l'action est faite, mais l'e-mail à la personne n'est pas parti. */
  courrielEnvoye: boolean | null;
}

const LIBELLES_CHAMPS: Record<string, string> = {
  prenoms: 'prénom',
  nom: 'nom',
  email: 'adresse e-mail',
  telephone: 'téléphone',
};

/**
 * Comptes des clients vus par l'équipe Burinfort : corriger, suspendre, débloquer.
 * Chaque action passe par une fonction saas.console_* (aucune lecture des tables du client),
 * est gardée dans l'historique de la console ET dans le journal d'audit du client.
 */
@Injectable()
export class ComptesConsoleService {
  private readonly journalApplicatif = new Logger('Console');

  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(KeycloakAdminService) private readonly keycloak: KeycloakAdminService,
    @Inject(SessionService) private readonly sessions: SessionService,
    @Inject(CourrielService) private readonly courriels: CourrielService,
    @Inject(JournalService) private readonly journal: JournalService,
  ) {}

  async lire(id: string): Promise<FicheCompte> {
    const { compte, historique } = await this.base.avecEntites([], async (client) => ({
      compte: await this.charger(client, id),
      historique: (
        await client.query<FicheCompte['historique'][number]>(
          `SELECT * FROM saas.console_compte_historique($1, 30)`,
          [id],
        )
      ).rows,
    }));
    let connexion: FicheCompte['connexion'];
    try {
      const etat = await this.keycloak.etatCompte(compte.identifiant, compte.email);
      connexion = etat
        ? {
            emailVerifie: etat.emailVerifie,
            motDePasse: etat.motDePasse,
            doubleAuthentification: etat.doubleAuthentification,
            bloque: etat.bloque,
          }
        : null;
    } catch {
      connexion = 'INDISPONIBLE';
    }
    return { ...compte, connexion, historique };
  }

  async modifier(
    id: string,
    admin: string,
    d: ModificationCompte,
    contexte: ContexteTrace,
  ): Promise<ResultatAction> {
    const { avant, changements } = await this.base.avecEntites([], async (client) => {
      const avant = await this.charger(client, id);
      const champs = (['prenoms', 'nom', 'email', 'telephone'] as const).filter(
        (c) => (avant[c] ?? null) !== d[c],
      );
      if (champs.length === 0) return { avant, changements: [] as string[] };
      try {
        await client.query(`SELECT saas.console_modifier_compte($1, $2, $3, $4, $5, $6, $7)`, [
          id,
          d.version,
          admin,
          d.prenoms,
          d.nom,
          d.email,
          d.telephone,
        ]);
      } catch (erreur) {
        if ((erreur as { code?: string }).code === '23505') {
          throw new ErreurMetier('DOUBLON', 'Cette adresse est déjà celle d’un autre compte SIGP.');
        }
        throw erreur;
      }
      await this.tracerAudit(
        client,
        avant,
        Object.fromEntries(champs.map((c) => [c, avant[c]])),
        Object.fromEntries(champs.map((c) => [c, d[c]])),
        admin,
        contexte,
      );
      // En dernier : si Keycloak refuse, rien n'est enregistré dans SIGP non plus.
      const compteId = await this.keycloak.idDuCompte(avant.identifiant, avant.email);
      if (compteId) {
        await this.keycloak.modifierCompte(compteId, { prenom: d.prenoms, nom: d.nom, email: d.email });
      }
      return {
        avant,
        changements: champs.map((c) => `${LIBELLES_CHAMPS[c]} : ${avant[c] ?? '—'} → ${d[c] ?? '—'}`),
      };
    });
    if (changements.length === 0) return { message: 'Rien n’a changé.', courrielEnvoye: null };
    this.journalApplicatif.log(`${admin} : compte ${id} modifié`);
    const nouvelleAdresse = avant.email !== d.email ? d.email : null;
    const courrielEnvoye = await this.courriels.envoyer(
      courrielCompteModifie({
        a: avant.email,
        prenom: d.prenoms,
        changements,
        nouvelleAdresse,
        repondreA: adresseDeReponse(admin),
      }),
    );
    return {
      message: nouvelleAdresse
        ? 'Compte modifié. L’ancienne adresse est prévenue ; la nouvelle sera confirmée à la prochaine connexion.'
        : 'Compte modifié.',
      courrielEnvoye,
    };
  }

  async agir(id: string, admin: string, d: DemandeAction, contexte: ContexteTrace): Promise<ResultatAction> {
    const resultat = await this.executer(id, admin, d, contexte);
    this.journalApplicatif.log(`${admin} : ${d.action} sur le compte ${id}`);
    return resultat;
  }

  private async executer(
    id: string,
    admin: string,
    d: DemandeAction,
    contexte: ContexteTrace,
  ): Promise<ResultatAction> {
    const repondreA = adresseDeReponse(admin);
    switch (d.action) {
      case 'SUSPENDRE': {
        const compte = await this.changerStatut(id, admin, d, contexte, 'saas.console_suspendre_compte');
        await this.deconnecter(compte);
        const courrielEnvoye = d.prevenir
          ? await this.courriels.envoyer(
              courrielCompteSuspendu({
                a: compte.email,
                prenom: compte.prenoms,
                organisation: compte.organisation,
                repondreA,
              }),
            )
          : null;
        return { message: `${nomDe(compte)} ne peut plus se connecter.`, courrielEnvoye };
      }
      case 'REACTIVER': {
        const compte = await this.changerStatut(id, admin, d, contexte, 'saas.console_reactiver_compte');
        const compteId = await this.keycloak.idDuCompte(compte.identifiant, compte.email);
        if (compteId) await this.keycloak.debloquer(compteId).catch(() => undefined);
        const courrielEnvoye = d.prevenir
          ? await this.courriels.envoyer(
              courrielCompteReactive({
                a: compte.email,
                prenom: compte.prenoms,
                urlApplication: urlApplication(),
              }),
            )
          : null;
        return { message: `${nomDe(compte)} peut de nouveau se connecter.`, courrielEnvoye };
      }
      case 'SUPPRIMER': {
        const avant = await this.base.avecEntites([], (client) => this.charger(client, id));
        // La connexion d'abord : si Keycloak ne répond pas, rien n'est supprimé dans SIGP.
        const compteId = await this.keycloak.idDuCompte(avant.identifiant, avant.email);
        if (compteId) await this.keycloak.deconnecterPartout(compteId).catch(() => undefined);
        if (avant.identifiant) await this.sessions.fermerToutes(avant.identifiant);
        await this.base.avecEntites([], async (client) => {
          await client.query(`SELECT saas.console_supprimer_compte($1, $2, $3, $4)`, [
            id,
            d.version,
            admin,
            d.motif,
          ]);
          await this.tracerAudit(
            client,
            avant,
            { statut: avant.statut },
            { statut: 'SUPPRIME' },
            admin,
            contexte,
          );
        });
        let message = `${nomDe(avant)} est supprimé : il ne peut plus se connecter et son adresse e-mail est libre.`;
        if (compteId) {
          try {
            await this.keycloak.supprimerCompte(compteId);
          } catch {
            message += ' Son compte de connexion n’a pas pu être effacé : il est déjà sans accès à SIGP.';
          }
        }
        return { message, courrielEnvoye: null };
      }
      case 'INVITER': {
        const invitation = genererJetonPremiereConnexion();
        const compte = await this.base.avecEntites([], async (client) => {
          const compte = await this.charger(client, id);
          await client.query(`SELECT saas.console_inviter_compte($1, $2, $3, $4, $5)`, [
            id,
            d.version,
            admin,
            invitation.hash,
            invitation.expireLe.toISOString(),
          ]);
          return compte;
        });
        if (!compte.identifiant) {
          throw new ErreurMetier('TRANSITION_INTERDITE', 'Ce compte n’a pas d’identifiant de connexion.');
        }
        const site = (process.env['SAAS_URL_SITE'] ?? 'http://localhost:5174').replace(/\/$/, '');
        const courrielEnvoye = await this.courriels.envoyer(
          courrielInvitation({
            a: compte.email,
            prenom: compte.prenoms,
            organisation: compte.organisation,
            inviteur: 'L’équipe SIGP',
            identifiant: compte.identifiant,
            jeton: invitation.jeton,
            expireLe: invitation.expireLe.toISOString(),
            urlActivation: `${site}/#/activation?${new URLSearchParams({
              identifiant: compte.identifiant,
              jeton: invitation.jeton,
            }).toString()}`,
          }),
        );
        if (!courrielEnvoye) {
          throw new ErreurMetier(
            'ERREUR_INTERNE',
            'L’invitation n’est pas partie. Réessayez dans un instant.',
          );
        }
        return { message: `Nouvelle invitation envoyée à ${compte.email}.`, courrielEnvoye: true };
      }
      case 'LIEN_MOT_DE_PASSE':
      case 'CONFIRMER_EMAIL':
      case 'DECONNECTER':
      case 'RETIRER_DOUBLE_AUTHENTIFICATION':
        return this.agirSurLaConnexion(id, admin, d, repondreA);
    }
  }

  /** Actions faites chez Keycloak seulement : SIGP n'en garde que la trace. */
  private async agirSurLaConnexion(
    id: string,
    admin: string,
    d: DemandeAction,
    repondreA: string | undefined,
  ): Promise<ResultatAction> {
    const compte = await this.base.avecEntites([], (client) => this.charger(client, id));
    const etat = await this.keycloak.etatCompte(compte.identifiant, compte.email);
    if (!etat) {
      throw new ErreurMetier(
        'TRANSITION_INTERDITE',
        'Cette personne n’a pas encore activé son compte : renvoyez-lui plutôt l’invitation.',
      );
    }
    let resultat: ResultatAction;
    if (d.action === 'LIEN_MOT_DE_PASSE') {
      if (compte.statut !== 'ACTIF') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Réactivez d’abord ce compte.');
      }
      await this.keycloak.envoyerLien(etat.id, 'MOT_DE_PASSE');
      resultat = {
        message: `Lien envoyé à ${compte.email}, valable 24 heures. Le compte est aussi débloqué.`,
        courrielEnvoye: true,
      };
    } else if (d.action === 'CONFIRMER_EMAIL') {
      if (etat.emailVerifie)
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Cette adresse est déjà confirmée.');
      await this.keycloak.envoyerLien(etat.id, 'CONFIRMER_EMAIL');
      resultat = { message: `Lien de confirmation envoyé à ${compte.email}.`, courrielEnvoye: true };
    } else if (d.action === 'DECONNECTER') {
      await this.deconnecter(compte);
      resultat = {
        message: `${nomDe(compte)} est déconnecté partout. Il devra se reconnecter.`,
        courrielEnvoye: null,
      };
    } else {
      if ((await this.keycloak.retirerDoubleAuthentification(etat.id)) === 0) {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Ce compte n’a pas de code à 6 chiffres.');
      }
      resultat = {
        message: 'Code à 6 chiffres retiré. Il pourra en enregistrer un nouveau à sa prochaine connexion.',
        courrielEnvoye: await this.courriels.envoyer(
          courrielDoubleAuthentificationRetiree({
            a: compte.email,
            prenom: compte.prenoms,
            urlApplication: urlApplication(),
            repondreA,
          }),
        ),
      };
    }
    await this.base.avecEntites([], (client) =>
      client.query(`SELECT saas.console_tracer_compte($1, $2, $3, $4)`, [id, d.action, admin, d.motif]),
    );
    return resultat;
  }

  private async changerStatut(
    id: string,
    admin: string,
    d: DemandeAction,
    contexte: ContexteTrace,
    fonction: 'saas.console_suspendre_compte' | 'saas.console_reactiver_compte',
  ): Promise<Compte> {
    return this.base.avecEntites([], async (client) => {
      const avant = await this.charger(client, id);
      await client.query(`SELECT ${fonction}($1, $2, $3, $4)`, [id, d.version, admin, d.motif]);
      const apres = await this.charger(client, id);
      await this.tracerAudit(
        client,
        avant,
        { statut: avant.statut },
        { statut: apres.statut },
        admin,
        contexte,
      );
      return apres;
    });
  }

  /** Sessions web de SIGP et connexions Keycloak (téléphone compris). */
  private async deconnecter(compte: Compte): Promise<void> {
    if (compte.identifiant) await this.sessions.fermerToutes(compte.identifiant);
    const compteId = await this.keycloak.idDuCompte(compte.identifiant, compte.email);
    if (compteId) await this.keycloak.deconnecterPartout(compteId);
  }

  /** Le client voit, dans son propre journal, que l'équipe a touché à ce compte. */
  private async tracerAudit(
    client: PoolClient,
    compte: Compte,
    avant: Record<string, unknown>,
    apres: Record<string, unknown>,
    admin: string,
    contexte: ContexteTrace,
  ): Promise<void> {
    await this.journal.insererModification(
      client,
      compte.entite_id,
      ACTEUR_PLATEFORME,
      'utilisateur',
      compte.id,
      avant,
      apres,
      contexte,
      `Équipe Burinfort (${admin})`,
    );
  }

  private async charger(client: PoolClient, id: string): Promise<Compte> {
    const r = await client.query<Compte>(`SELECT * FROM saas.console_compte($1)`, [id]);
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Compte introuvable.');
    return r.rows[0];
  }
}

function nomDe(c: Compte): string {
  return `${c.prenoms} ${c.nom}`.trim();
}
