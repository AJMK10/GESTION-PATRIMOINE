import { Inject, Injectable, Logger } from '@nestjs/common';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';
import { CourrielService } from '../socle/courriel.service.js';
import type { Acteur } from '../socle/identite/acteur.js';
import { NotificationsService } from '../socle/notifications/notifications.service.js';
import { courrielReponseDemo, courrielReponseSignalement, courrielSignalementInterne } from './courriels.js';
import { urlApplication } from './saas.service.js';

const ACTEUR_PLATEFORME = '00000000-0000-0000-0000-000000000000';
const CATEGORIES = ['BLOCAGE', 'QUESTION', 'PAIEMENT', 'IDEE'] as const;
export const STATUTS_SIGNALEMENT = ['NOUVEAU', 'EN_COURS', 'RESOLU'] as const;
export const STATUTS_DEMANDE = ['NOUVELLE', 'CONTACTEE', 'GAGNEE', 'PERDUE'] as const;
/** Au-delà, on demande d'attendre : évite qu'un compte inonde l'équipe. */
const MAX_PAR_HEURE = 10;

export interface SignalementVue {
  id: string;
  categorie: string;
  objet: string;
  message: string;
  statut: string;
  creeLe: string;
  /** Suite de la conversation, du plus ancien au plus récent (sans les notes internes). */
  echanges: { id: string; auteur: 'CLIENT' | 'EQUIPE'; texte: string; creeLe: string }[];
}

export interface Traitement {
  /** null = inchangé. */
  statut: string | null;
  texte: string | null;
  /** Note gardée entre nous, jamais envoyée. */
  interne: boolean;
}

export interface NouveauSignalement {
  categorie: string;
  objet: string;
  message: string;
}

export function lireSignalement(corps: Record<string, unknown>): NouveauSignalement {
  const texte = (cle: string) => (typeof corps[cle] === 'string' ? (corps[cle] as string).trim() : '');
  const d = { categorie: texte('categorie'), objet: texte('objet'), message: texte('message') };
  if (!(CATEGORIES as readonly string[]).includes(d.categorie)) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'Choisissez de quoi il s’agit.');
  }
  if (d.objet.length < 3 || d.objet.length > 150) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'Le titre doit faire entre 3 et 150 caractères.');
  }
  if (d.message.length < 5 || d.message.length > 2000) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'Le message doit faire entre 5 et 2 000 caractères.');
  }
  return d;
}

/** Réponse (`reponse`), note interne (`note`) et / ou nouveau statut : au moins l'un des trois. */
export function lireTraitement(corps: Record<string, unknown>, statuts: readonly string[]): Traitement {
  const texte = (cle: string) => (typeof corps[cle] === 'string' ? (corps[cle] as string).trim() : '');
  const statut = texte('statut') || null;
  if (statut && !statuts.includes(statut)) {
    throw new ErreurMetier('REQUETE_INVALIDE', `Statut : ${statuts.join(', ')}.`);
  }
  const reponse = texte('reponse');
  const note = texte('note');
  if (reponse && note) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'Envoyez la réponse et la note séparément.');
  }
  const message = reponse || note;
  if (message.length === 1 || message.length > 2000) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'Le message doit faire entre 2 et 2 000 caractères.');
  }
  if (!statut && !message) throw new ErreurMetier('REQUETE_INVALIDE', 'Écrivez un message.');
  return { statut, texte: message || null, interne: note !== '' };
}

/** Adresse qui reçoit la réponse d'un prospect : celle de l'équipier, sinon celle de l'équipe. */
export function adresseDeReponse(admin: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  return admin.includes('@') ? admin : env['SAAS_EMAIL_COMMERCIAL']?.trim() || undefined;
}

/** Problèmes et questions des utilisateurs, traités par l'équipe d'exploitation. */
@Injectable()
export class AssistanceService {
  private readonly journal = new Logger('Assistance');

  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(CourrielService) private readonly courriels: CourrielService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  /** Messages de la personne connectée, et d'elle seule. */
  async lister(entiteId: string, utilisateurId: string): Promise<SignalementVue[]> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query<{
        id: string;
        categorie: string;
        objet: string;
        message: string;
        statut: string;
        cree_le: Date;
        echanges: SignalementVue['echanges'];
      }>(
        `SELECT s.id, s.categorie, s.objet, s.message, s.statut, s.cree_le,
                coalesce((SELECT jsonb_agg(jsonb_build_object('id', x.id, 'auteur', x.auteur, 'texte', x.texte,
                                                              'creeLe', x.cree_le) ORDER BY x.cree_le)
                            FROM saas.echange x
                           WHERE x.signalement_id = s.id AND x.auteur <> 'NOTE'), '[]'::jsonb) AS echanges
         FROM saas.signalement s WHERE s.entite_id = $1 AND s.utilisateur_id = $2
         ORDER BY s.cree_le DESC LIMIT 50`,
        [entiteId, utilisateurId],
      );
      return r.rows.map((s) => ({
        id: s.id,
        categorie: s.categorie,
        objet: s.objet,
        message: s.message,
        statut: s.statut,
        creeLe: s.cree_le.toISOString(),
        echanges: s.echanges,
      }));
    });
  }

  async signaler(entiteId: string, acteur: Acteur, d: NouveauSignalement): Promise<{ id: string }> {
    const id = await this.base.avecEntites([entiteId], async (client) => {
      await this.limiter(client, acteur.utilisateurId);
      const r = await client.query<{ id: string }>(
        `INSERT INTO saas.signalement (entite_id, utilisateur_id, categorie, objet, message)
         VALUES ($1,$2,$3,$4,$5) RETURNING id`,
        [entiteId, acteur.utilisateurId, d.categorie, d.objet, d.message],
      );
      return r.rows[0]!.id;
    });
    this.alerterEquipe(entiteId, acteur, d.objet, d.message);
    return { id };
  }

  /** Suite donnée par le client : le problème revient dans la liste à traiter, même s'il était résolu. */
  async poursuivre(
    entiteId: string,
    acteur: Acteur,
    id: string,
    corps: Record<string, unknown>,
  ): Promise<void> {
    const message = typeof corps['message'] === 'string' ? corps['message'].trim() : '';
    if (message.length < 2 || message.length > 2000) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Le message doit faire entre 2 et 2 000 caractères.');
    }
    const objet = await this.base.avecEntites([entiteId], async (client) => {
      await this.limiter(client, acteur.utilisateurId);
      const r = await client.query<{ objet: string }>(
        `UPDATE saas.signalement SET statut = 'NOUVEAU'
         WHERE id = $1 AND entite_id = $2 AND utilisateur_id = $3 RETURNING objet`,
        [id, entiteId, acteur.utilisateurId],
      );
      if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Message introuvable.');
      await client.query(
        `INSERT INTO saas.echange (signalement_id, auteur, auteur_nom, texte) VALUES ($1, 'CLIENT', $2, $3)`,
        [id, acteur.nomComplet, message],
      );
      return r.rows[0].objet;
    });
    this.alerterEquipe(entiteId, acteur, objet, message);
  }

  private async limiter(client: PoolClient, utilisateurId: string): Promise<void> {
    const recents = await client.query<{ n: number }>(
      `SELECT ((SELECT count(*) FROM saas.signalement
                 WHERE utilisateur_id = $1 AND cree_le > now() - interval '1 hour')
             + (SELECT count(*) FROM saas.echange x JOIN saas.signalement s ON s.id = x.signalement_id
                 WHERE s.utilisateur_id = $1 AND x.auteur = 'CLIENT'
                   AND x.cree_le > now() - interval '1 hour'))::int AS n`,
      [utilisateurId],
    );
    if ((recents.rows[0]?.n ?? 0) >= MAX_PAR_HEURE) {
      throw new ErreurMetier(
        'REQUETE_INVALIDE',
        'Vous avez envoyé beaucoup de messages : réessayez dans une heure.',
      );
    }
  }

  private alerterEquipe(entiteId: string, acteur: Acteur, objet: string, message: string): void {
    const equipe = process.env['SAAS_EMAIL_COMMERCIAL']?.trim();
    if (!equipe) return;
    void this.courriels.envoyer(
      courrielSignalementInterne({
        a: equipe,
        organisation: acteur.entites.find((e) => e.id === entiteId)?.raisonSociale ?? '—',
        nom: acteur.nomComplet,
        email: acteur.email,
        objet,
        message,
        urlConsole: `${urlApplication()}/#problemes`,
      }),
    );
  }

  /**
   * Équipe d'exploitation : répond, note ou change l'état. Une réponse reste lisible dans l'espace
   * du client même si l'e-mail ne part pas ; `courrielEnvoye` le dit (null = aucun e-mail à envoyer).
   */
  async traiter(id: string, admin: string, d: Traitement): Promise<{ courrielEnvoye: boolean | null }> {
    const reponse = d.interne ? null : d.texte;
    const statut = d.statut ?? (reponse ? 'EN_COURS' : null);
    const auteur = await this.base.avecEntites([], async (client) => {
      const r = await client.query<{
        entite_id: string;
        utilisateur_id: string;
        email: string;
        prenom: string;
        objet: string;
      }>(`SELECT * FROM saas.console_traiter_signalement($1, $2, $3, $4, $5)`, [
        id,
        statut,
        d.texte,
        d.interne,
        admin,
      ]);
      return r.rows[0];
    });
    if (!auteur) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Message introuvable.');
    this.journal.log(`${admin} : signalement ${id} → ${statut ?? 'note interne'}`);
    if (!reponse) return { courrielEnvoye: null };
    try {
      await this.base.avecEntites([auteur.entite_id], (client) =>
        this.notifications.emettreInApp(client, {
          entiteId: auteur.entite_id,
          destinataireId: auteur.utilisateur_id,
          typeEvenement: 'ASSISTANCE_REPONSE',
          titre: 'L’équipe SIGP vous a répondu',
          message: auteur.objet,
          objetType: 'signalement',
          objetId: id,
          creePar: ACTEUR_PLATEFORME,
        }),
      );
    } catch (erreur) {
      // La réponse est enregistrée : la cloche n'est qu'un rappel.
      this.journal.error(`Notification de réponse en échec : ${String(erreur)}`);
    }
    return {
      courrielEnvoye: await this.courriels.envoyer(
        courrielReponseSignalement({
          a: auteur.email,
          prenom: auteur.prenom,
          objet: auteur.objet,
          reponse,
          resolu: statut === 'RESOLU',
          urlApplication: `${urlApplication()}/#assistance`,
        }),
      ),
    };
  }

  /**
   * Demande de démo : la personne n'a pas d'espace, l'e-mail est le seul moyen de la joindre.
   * S'il ne part pas, rien n'est enregistré et l'équipe le sait.
   */
  async traiterDemande(
    id: string,
    admin: string,
    d: Traitement,
  ): Promise<{ courrielEnvoye: boolean | null }> {
    const reponse = d.interne ? null : d.texte;
    const demande = await this.base.avecEntites([], async (client) => {
      const r = await client.query<{ nom: string; email: string; statut: string }>(
        `SELECT nom, email, statut FROM saas.demande_demo WHERE id = $1`,
        [id],
      );
      return r.rows[0];
    });
    if (!demande) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Demande introuvable.');
    if (reponse) {
      const parti = await this.courriels.envoyer(
        courrielReponseDemo({
          a: demande.email,
          nom: demande.nom,
          reponse,
          repondreA: adresseDeReponse(admin),
        }),
      );
      if (!parti) {
        throw new ErreurMetier('ERREUR_INTERNE', 'L’e-mail n’est pas parti. Réessayez dans un instant.');
      }
    }
    const statut = d.statut ?? (reponse && demande.statut === 'NOUVELLE' ? 'CONTACTEE' : null);
    await this.base.avecEntites([], (client) =>
      client.query(`SELECT saas.console_traiter_demande($1, $2, $3, $4, $5)`, [
        id,
        statut,
        d.texte,
        d.interne,
        admin,
      ]),
    );
    this.journal.log(`${admin} : demande de démo ${id} → ${statut ?? 'message'}`);
    return { courrielEnvoye: reponse ? true : null };
  }
}
