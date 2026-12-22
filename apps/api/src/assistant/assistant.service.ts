import Anthropic from '@anthropic-ai/sdk';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';
import { estEnValidationSimple } from '../socle/validation-simple.js';
import { GUIDE_SIGP } from './connaissances.js';

/** Moteur retenu par Burinfort (modifiable dans Render sans redéveloppement). */
const MODELE = process.env['ASSISTANT_MODELE']?.trim() || 'claude-opus-5-5';
/** Profondeur de réflexion : « low » suffit pour expliquer l'application et coûte le moins. */
const EFFORT = (process.env['ASSISTANT_EFFORT']?.trim() || 'low') as 'low' | 'medium' | 'high';
const MAX_JETONS_REPONSE = 1500;

export const LONGUEUR_MAX_QUESTION = 1000;
const LONGUEUR_MAX_ECHANGE = 4000;
const ECHANGES_MAX = 6;
const PAGES_MAX = 120;

/** Quotas par offre : essai 20 par jour, Particulier 30 par mois, offres payantes 300 par mois. */
export function quotaPour(abonnement: { statut: string | null; offre: string | null }): {
  limite: number;
  parJour: boolean;
} {
  if (abonnement.statut === 'ESSAI') return { limite: 20, parJour: true };
  if (abonnement.offre === 'PARTICULIER') return { limite: 30, parJour: false };
  return { limite: 300, parJour: false };
}

/** Période du compteur : le jour (essai) ou le mois, à l'heure d'Abidjan (UTC). */
export function periodeDu(date: Date, parJour: boolean): string {
  const iso = date.toISOString();
  return parJour ? iso.slice(0, 10) : iso.slice(0, 7);
}

export interface EchangeAssistant {
  role: 'utilisateur' | 'assistant';
  texte: string;
}

export interface QuestionAssistant {
  question: string;
  /** Page ouverte (identifiant et titre affiché). */
  page: { vue: string; titre: string };
  /** Pages que la personne a le droit d'ouvrir : l'assistant ne propose qu'elles. */
  pages: { vue: string; titre: string }[];
  /** Derniers échanges de la conversation, gardés par le navigateur (jamais par le serveur). */
  historique: EchangeAssistant[];
}

export interface QuotaAssistant {
  limite: number;
  utilisees: number;
  restantes: number;
  parJour: boolean;
}

export interface ReponseAssistant {
  reponse: string;
  quota: QuotaAssistant;
}

/**
 * Consigne de l'assistant. Elle ne contient que le guide : identique pour tous les clients, elle
 * est mise en cache chez le fournisseur (relue ensuite environ dix fois moins cher).
 */
const CONSIGNE = `Tu es l'assistant d'aide de SIGP, une application de gestion du patrimoine (biens, étiquettes, inventaires, affectations, comptabilité des immobilisations) éditée par Burinfort SA, en Côte d'Ivoire.

Ton rôle : expliquer comment utiliser SIGP, à partir du guide ci-dessous et du contexte donné avec chaque question (page ouverte, rôle, offre, mode de validation, pages que la personne peut ouvrir).

Règles de réponse :
- Réponds toujours en français simple, à des personnes qui ne sont pas informaticiennes. Phrases courtes, pas de jargon technique.
- Quand il y a une démarche, donne des étapes numérotées (1., 2., 3.), avec le nom exact des boutons et des pages entre « guillemets ».
- Sois bref : 3 à 8 lignes en général. Utilise **gras** seulement pour un nom de bouton ou de page important.
- Pour envoyer la personne vers une page, écris son identifiant entre doubles crochets, par exemple [[affecter-bien]] : l'écran le transforme en bouton « Me montrer ». N'utilise que des identifiants de la liste des pages autorisées fournie avec la question. Au plus deux par réponse.
- Si l'action demandée n'est pas dans ses pages autorisées, dis que son rôle ne le permet pas et qu'il faut demander à l'administrateur de son espace.
- Tu ne vois pas les données de la personne (biens, noms, montants) : ne les invente jamais. Si on te demande une information sur ses données, explique où la trouver dans SIGP.
- Si tu ne sais pas, ou si le problème ressemble à une panne de l'application, dis-le franchement et conseille « Signaler un problème à Burinfort » (bouton en bas de cette fenêtre).
- Ne réponds pas aux questions sans rapport avec SIGP : ramène poliment vers l'utilisation de SIGP.
- Ne demande jamais de mot de passe ni d'information confidentielle.

<guide_sigp>
${GUIDE_SIGP}
</guide_sigp>`;

const LIBELLES_PROFILS: Record<string, string> = {
  ADMIN_SYSTEME: 'Administrateur',
  ADMIN_FONCTIONNEL: 'Administrateur fonctionnel',
  DIRECTEUR_PATRIMOINE: 'Directeur du patrimoine',
  GESTIONNAIRE_PATRIMOINE: 'Gestionnaire',
  RESPONSABLE_MAINTENANCE: 'Responsable maintenance',
  COMPTABLE: 'Comptable',
  DETENTEUR: 'Détenteur de biens',
  INVENTORISTE: 'Personne qui compte les biens',
};

/** Contexte joint à chaque question : uniquement la structure de l'application, jamais ses données. */
export function contexteQuestion(q: {
  page: { vue: string; titre: string };
  pages: { vue: string; titre: string }[];
  profils: string[];
  offre: string | null;
  essai: boolean;
  validationSimple: boolean;
}): string {
  const roles = q.profils.map((p) => LIBELLES_PROFILS[p] ?? p.toLowerCase().replace(/_/g, ' '));
  return [
    `Page ouverte : « ${q.page.titre} » [${q.page.vue}]`,
    `Rôle : ${roles.length > 0 ? roles.join(', ') : 'non précisé'}`,
    `Offre : ${q.offre ?? 'non précisée'}${q.essai ? ' (essai gratuit en cours)' : ''}`,
    `Validation : ${q.validationSimple ? 'simple (une seule personne suffit)' : 'contrôlée (un deuxième responsable valide)'}`,
    `Pages autorisées (identifiant : titre) :`,
    ...q.pages.map((p) => `- ${p.vue} : ${p.titre}`),
  ].join('\n');
}

@Injectable()
export class AssistantService {
  private readonly journal = new Logger('Assistant');
  private client: Anthropic | null = null;

  constructor(@Inject(BaseDeDonnees) private readonly base: BaseDeDonnees) {}

  /** Activé quand la clé du fournisseur est posée (ou en simulation pour les essais locaux). */
  private moteur(): Anthropic | null {
    if (this.client) return this.client;
    if (!process.env['ANTHROPIC_API_KEY']?.trim()) return null;
    this.client = new Anthropic();
    return this.client;
  }

  private async abonnement(
    client: PoolClient,
    entiteId: string,
  ): Promise<{ groupeId: string; statut: string | null; offre: string | null; libelleOffre: string | null }> {
    const r = await client.query<{
      groupe_id: string;
      statut: string | null;
      offre_code: string | null;
      libelle: string | null;
    }>(
      `SELECT e.groupe_id, a.statut, a.offre_code, o.libelle
       FROM referentiel.entite e
       LEFT JOIN saas.abonnement a ON a.groupe_id = e.groupe_id
       LEFT JOIN saas.offre o ON o.code = a.offre_code
       WHERE e.id = $1`,
      [entiteId],
    );
    const l = r.rows[0];
    if (!l) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Espace introuvable.');
    return { groupeId: l.groupe_id, statut: l.statut, offre: l.offre_code, libelleOffre: l.libelle };
  }

  private async lireQuota(
    client: PoolClient,
    groupeId: string,
    ab: { statut: string | null; offre: string | null },
  ): Promise<QuotaAssistant & { periode: string }> {
    const { limite, parJour } = quotaPour(ab);
    const periode = periodeDu(new Date(), parJour);
    const r = await client.query<{ questions: number }>(
      `SELECT questions FROM saas.assistant_compteur WHERE groupe_id = $1 AND periode = $2`,
      [groupeId, periode],
    );
    const utilisees = r.rows[0]?.questions ?? 0;
    return { limite, utilisees, restantes: Math.max(0, limite - utilisees), parJour, periode };
  }

  async quota(entiteId: string): Promise<QuotaAssistant & { actif: boolean }> {
    return this.base.avecEntites([entiteId], async (client) => {
      const ab = await this.abonnement(client, entiteId);
      const { periode: _periode, ...q } = await this.lireQuota(client, ab.groupeId, ab);
      return { ...q, actif: this.moteur() !== null || process.env['ASSISTANT_SIMULATION'] === '1' };
    });
  }

  async repondre(entiteId: string, profils: string[], demande: QuestionAssistant): Promise<ReponseAssistant> {
    const { ab, quota, simple } = await this.base.avecEntites([entiteId], async (client) => {
      const a = await this.abonnement(client, entiteId);
      return {
        ab: a,
        quota: await this.lireQuota(client, a.groupeId, a),
        simple: await estEnValidationSimple(client, entiteId),
      };
    });
    if (quota.restantes <= 0) {
      throw new ErreurMetier(
        'QUOTA_ASSISTANT_ATTEINT',
        quota.parJour
          ? `Vous avez utilisé les ${quota.limite} questions de la journée prévues pendant l’essai. L’assistant sera de nouveau disponible demain.`
          : `Vous avez utilisé les ${quota.limite} questions du mois prévues par votre offre. L’assistant sera de nouveau disponible le mois prochain.`,
      );
    }

    const contexte = contexteQuestion({
      page: demande.page,
      pages: demande.pages.slice(0, PAGES_MAX),
      profils,
      offre: ab.libelleOffre,
      essai: ab.statut === 'ESSAI',
      validationSimple: simple,
    });
    const reponse = await this.interroger(contexte, demande);

    // Seul le nombre de questions est gardé, jamais leur contenu.
    const apres = await this.base.avecEntites([entiteId], async (client) => {
      await client.query(
        `INSERT INTO saas.assistant_compteur (groupe_id, periode, questions) VALUES ($1, $2, 1)
         ON CONFLICT (groupe_id, periode)
         DO UPDATE SET questions = saas.assistant_compteur.questions + 1, modifie_le = now()`,
        [ab.groupeId, quota.periode],
      );
      const { periode: _p, ...q } = await this.lireQuota(client, ab.groupeId, ab);
      return q;
    });
    return { reponse, quota: apres };
  }

  private async interroger(contexte: string, demande: QuestionAssistant): Promise<string> {
    const moteur = this.moteur();
    if (!moteur) {
      if (process.env['ASSISTANT_SIMULATION'] === '1' && process.env['NODE_ENV'] !== 'production') {
        return `(Réponse de démonstration, sans IA.) Vous êtes sur « ${demande.page.titre} ».\n1. Ouvrez la page voulue.\n2. Suivez les étapes affichées.\n[[${demande.pages[0]?.vue ?? 'tutoriel'}]]`;
      }
      throw new ErreurMetier(
        'SERVICE_INDISPONIBLE',
        'L’assistant n’est pas encore activé. Utilisez le « Guide pas à pas » ou « Signaler un problème à Burinfort ».',
      );
    }

    // Conversation : le contexte de la page accompagne la question en cours ; les échanges
    // précédents (gardés par le navigateur) sont rejoués tels quels.
    const messages: Anthropic.Beta.BetaMessageParam[] = [];
    for (const e of demande.historique.slice(-ECHANGES_MAX)) {
      const role = e.role === 'assistant' ? 'assistant' : 'user';
      const precedent = messages[messages.length - 1];
      if (precedent?.role === role) continue;
      if (messages.length === 0 && role === 'assistant') continue;
      messages.push({ role, content: e.texte.slice(0, LONGUEUR_MAX_ECHANGE) });
    }
    if (messages[messages.length - 1]?.role === 'user') messages.pop();
    messages.push({
      role: 'user',
      content: `<contexte>\n${contexte}\n</contexte>\n\n${demande.question}`,
    });

    try {
      const r = await moteur.beta.messages.create({
        model: MODELE,
        max_tokens: MAX_JETONS_REPONSE,
        // Si le modèle principal décline, le fournisseur relance aussitôt sur son modèle de secours.
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: EFFORT },
        system: [{ type: 'text', text: CONSIGNE, cache_control: { type: 'ephemeral' } }],
        messages,
      });
      const texte = r.content
        .flatMap((b) => (b.type === 'text' ? [b.text] : []))
        .join('\n')
        .trim();
      this.journal.log(
        `réponse ${r.model} : ${r.usage.input_tokens} entrée, ${r.usage.cache_read_input_tokens ?? 0} cache, ${r.usage.output_tokens} sortie, fin ${r.stop_reason}`,
      );
      if (r.stop_reason === 'refusal' || !texte) {
        return 'Je ne peux pas répondre à cette question. Pour un problème dans SIGP, utilisez « Signaler un problème à Burinfort ».';
      }
      if (r.stop_reason === 'max_tokens')
        return `${texte}\n\n(Réponse raccourcie : posez une question plus précise.)`;
      return texte;
    } catch (erreur) {
      if (erreur instanceof Anthropic.RateLimitError) {
        throw new ErreurMetier(
          'LIMITE_DE_DEBIT_ATTEINTE',
          'L’assistant est très demandé : réessayez dans une minute.',
        );
      }
      if (erreur instanceof Anthropic.APIError) {
        this.journal.error(`assistant indisponible : ${erreur.status ?? '?'} ${erreur.name}`);
      } else {
        this.journal.error(`assistant indisponible : ${String(erreur)}`);
      }
      throw new ErreurMetier(
        'SERVICE_INDISPONIBLE',
        'L’assistant ne répond pas pour le moment. Réessayez dans quelques minutes.',
      );
    }
  }

  /** Avis 👍 / 👎 : seulement compté, sans la réponse concernée. */
  async avis(entiteId: string, utile: boolean): Promise<void> {
    await this.base.avecEntites([entiteId], async (client) => {
      const ab = await this.abonnement(client, entiteId);
      const { parJour } = quotaPour(ab);
      const periode = periodeDu(new Date(), parJour);
      await client.query(
        `INSERT INTO saas.assistant_compteur (groupe_id, periode, utiles, inutiles) VALUES ($1, $2, $3, $4)
         ON CONFLICT (groupe_id, periode)
         DO UPDATE SET utiles = saas.assistant_compteur.utiles + $3,
                       inutiles = saas.assistant_compteur.inutiles + $4, modifie_le = now()`,
        [ab.groupeId, periode, utile ? 1 : 0, utile ? 0 : 1],
      );
    });
  }
}
