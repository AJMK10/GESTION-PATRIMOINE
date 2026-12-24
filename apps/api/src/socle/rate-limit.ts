import rateLimit from '@fastify/rate-limit';
import { Logger } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { FastifyRequest } from 'fastify';
import { Redis } from 'ioredis';

import { NOM_COOKIE } from './authentification/garde-authentification.js';
import { analyserCle, estPresentationDeCle } from './cles-api/format-cle.js';

/** Limites alignées sur docs/07-securite/exigences-securite-asvs.md §17. */
export const LIMITES_DEBIT = {
  apiGeneraleParMinute: 600,
  authMobileParMinute: 20,
  rechercheParMinute: 120,
  /** Site vitrine : lecture du catalogue (offres, pays). */
  publicLectureParMinute: 60,
  /** Site vitrine : inscriptions et demandes de démo (compteur séparé, par IP). */
  publicEcritureParMinute: 5,
  /** Logiciel tiers muni d'une clé d'accès : compteur propre à chaque clé. */
  cleApiParMinute: 300,
  /**
   * Agent SIGP des ordinateurs : tout un parc peut sortir par la même adresse (NAT) ; compteur
   * propre, par adresse. Chaque machine n'envoie qu'un relevé par heure.
   */
  agentSigpParMinute: 1200,
} as const;

/** Identifiant public de la clé présentée, si la requête en porte une bien formée. */
function prefixeDeCle(requete: { headers?: Record<string, unknown> }): string | null {
  const autorisation = requete.headers?.['authorization'];
  if (typeof autorisation !== 'string' || !estPresentationDeCle(autorisation)) return null;
  return analyserCle(autorisation.slice('Bearer '.length).trim())?.prefixe ?? null;
}

const PREFIXE_PUBLIC = '/api/v1/public/';
const PREFIXE_AUTH_MOBILE = '/api/v1/auth-mobile/';
/** Routes de l'agent SIGP (sans session) ; la gestion par l'organisation reste au régime général. */
const PREFIXE_AGENT_SIGP = '/api/v1/agent-sigp/';
const PREFIXE_GESTION_AGENT = '/api/v1/agent-sigp/gestion/';
const estRouteAgent = (chemin: string) =>
  chemin.startsWith(PREFIXE_AGENT_SIGP) && !chemin.startsWith(PREFIXE_GESTION_AGENT);

/** Webhooks des prestataires (une seule IP émettrice) : hors du compteur strict des formulaires. */
const PREFIXE_WEBHOOKS = '/api/v1/public/webhooks/';

/** Simple relecture d'un compte déjà prouvé (POST pour garder le jeton hors des journaux). */
const ROUTE_COMPTE_PROUVE = '/api/v1/public/inscriptions/compte';

/** Suivi des signalements sans compte : simple lecture (POST pour garder les codes hors des journaux). */
const ROUTE_SUIVI_SIGNALEMENTS = '/api/v1/public/signalements/suivi';

function estEcriturePublique(chemin: string, methode: string): boolean {
  return (
    chemin.startsWith(PREFIXE_PUBLIC) &&
    !chemin.startsWith(PREFIXE_WEBHOOKS) &&
    chemin !== ROUTE_COMPTE_PROUVE &&
    chemin !== ROUTE_SUIVI_SIGNALEMENTS &&
    methode !== 'GET' &&
    methode !== 'HEAD'
  );
}

export function rateLimitDesactive(): boolean {
  return (
    process.env['RATE_LIMIT_DISABLED'] === 'true' ||
    process.env['VITEST'] === 'true' ||
    process.env['NODE_ENV'] === 'test'
  );
}

export function maxPourRequete(
  requete: Pick<FastifyRequest, 'url' | 'method' | 'query'> & { headers?: Record<string, unknown> },
): number {
  const chemin = requete.url.split('?')[0] ?? '';
  if (!chemin.startsWith(PREFIXE_PUBLIC) && prefixeDeCle(requete)) return LIMITES_DEBIT.cleApiParMinute;
  if (chemin.startsWith(PREFIXE_AUTH_MOBILE)) {
    return LIMITES_DEBIT.authMobileParMinute;
  }
  if (estRouteAgent(chemin)) return LIMITES_DEBIT.agentSigpParMinute;
  if (chemin.startsWith(PREFIXE_WEBHOOKS)) return LIMITES_DEBIT.apiGeneraleParMinute;
  if (chemin.startsWith(PREFIXE_PUBLIC)) {
    return estEcriturePublique(chemin, requete.method)
      ? LIMITES_DEBIT.publicEcritureParMinute
      : LIMITES_DEBIT.publicLectureParMinute;
  }
  const query = (requete.query ?? {}) as Record<string, unknown>;
  if (
    chemin.includes('/recherches') ||
    (chemin === '/api/v1/biens' && requete.method === 'GET' && typeof query['q'] === 'string')
  ) {
    return LIMITES_DEBIT.rechercheParMinute;
  }
  return LIMITES_DEBIT.apiGeneraleParMinute;
}

/** Routes appelées sans session : le cookie n'y est pas vérifié, il ne peut donc pas servir de clé. */
const PREFIXES_NON_AUTHENTIFIES = ['/auth/', PREFIXE_PUBLIC] as const;

/**
 * Clé du compteur. Sur les routes non authentifiées, toujours l'IP : sinon un attaquant
 * enverrait un cookie aléatoire par requête pour repartir de zéro (force brute des jetons).
 * Les écritures publiques (inscriptions, démos) ont leur propre compteur, plus strict.
 */
export function cleDebit(
  requete: Pick<FastifyRequest, 'url' | 'ip'> & {
    method?: string;
    cookies?: Record<string, string | undefined>;
    headers?: Record<string, unknown>;
  },
): string {
  const chemin = requete.url.split('?')[0] ?? '';
  if (estEcriturePublique(chemin, requete.method ?? 'GET')) {
    return `ip-public-ecriture:${requete.ip}`;
  }
  // Compteur à part : l'application mobile présente un jeton, pas de cookie, donc ses appels courants
  // comptent par IP. Dans le même compteur, ils épuiseraient la limite stricte de la connexion.
  if (chemin.startsWith(PREFIXE_AUTH_MOBILE)) {
    return `ip-auth-mobile:${requete.ip}`;
  }
  if (estRouteAgent(chemin)) return `ip-agent-sigp:${requete.ip}`;
  if (PREFIXES_NON_AUTHENTIFIES.some((prefixe) => chemin.startsWith(prefixe))) {
    return `ip:${requete.ip}`;
  }
  const prefixeCle = prefixeDeCle(requete);
  if (prefixeCle) return `cle-api:${prefixeCle}`;
  const cookie = requete.cookies?.[NOM_COOKIE];
  if (typeof cookie === 'string' && cookie.length > 0) {
    return `session:${cookie}`;
  }
  return `ip:${requete.ip}`;
}

/**
 * Limitation de débit Fastify (ENF-API-01 / ASVS §17).
 * Stockage Valkey si `VALKEY_URL` / config fournie ; sinon mémoire process.
 */
export async function enregistrerRateLimit(
  application: NestFastifyApplication,
  valkeyUrl?: string,
): Promise<Redis | undefined> {
  if (rateLimitDesactive()) {
    return undefined;
  }

  let redis: Redis | undefined;
  if (valkeyUrl) {
    redis = new Redis(valkeyUrl, {
      maxRetriesPerRequest: 1,
      lazyConnect: true,
      enableOfflineQueue: false,
    });
    try {
      await redis.connect();
    } catch (erreur) {
      new Logger('RateLimit').warn(
        `Valkey injoignable (${erreur instanceof Error ? erreur.message : String(erreur)}) : ` +
          'compteurs en mémoire, propres à chaque instance.',
      );
      redis.disconnect();
      redis = undefined;
    }
  }

  await application.register(rateLimit, {
    global: true,
    timeWindow: '1 minute',
    hook: 'onRequest',
    enableDraftSpec: true,
    addHeadersOnExceeding: {
      'x-ratelimit-limit': true,
      'x-ratelimit-remaining': true,
      'x-ratelimit-reset': true,
    },
    addHeaders: {
      'x-ratelimit-limit': true,
      'x-ratelimit-remaining': true,
      'x-ratelimit-reset': true,
      'retry-after': true,
    },
    redis,
    nameSpace: 'sigp-rl:',
    keyGenerator: (requete) => cleDebit(requete as FastifyRequest),
    max: (requete) => maxPourRequete(requete as FastifyRequest),
    errorResponseBuilder: (_requete, contexte) => ({
      statusCode: 429,
      error: 'Too Many Requests',
      message: `Trop de demandes à la suite : réessayez dans ${Math.ceil(contexte.ttl / 1000)} s.`,
    }),
  });

  return redis;
}
