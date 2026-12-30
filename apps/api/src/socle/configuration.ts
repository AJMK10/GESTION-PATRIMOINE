import { existsSync, readFileSync } from 'node:fs';

export interface Configuration {
  port: number;
  /** Origine du front (redirection après connexion). */
  origineWeb: string;
  baseDeDonnees: string;
  /**
   * Rôle PostgreSQL endossé à chaque transaction (SIGP_ROLE_BASE, ex. « sigp_app »). À poser quand
   * DATABASE_URL se connecte avec le propriétaire des tables (Render) : sans lui, la RLS ne
   * s'applique pas et l'isolation entre organisations ne tient qu'au code. Vide : rôle de connexion.
   */
  roleBase?: string | null;
  valkey: string;
  oidc: { emetteur: string; clientId: string; secret: string; uriRappel: string };
  /** Admin Keycloak (création compte + définition MDP première connexion). */
  keycloakAdmin: { baseUrl: string; realm: string; username: string; password: string };
  /**
   * SEC-01 : double authentification (TOTP) imposée aux profils sensibles et aux comptes mfa_force.
   * SIGP_MFA_PROFILS_SENSIBLES=true|false ; activée par défaut en production.
   */
  mfaProfilsSensibles: boolean;
}

/** Charge apps/api/.env sans dépendre d'une bibliothèque ; n'écrase pas les variables déjà posées. */
function chargerFichierEnv(): void {
  const chemin = new URL('../../.env', import.meta.url);
  if (!existsSync(chemin)) return;
  for (const ligne of readFileSync(chemin, 'utf8').split('\n')) {
    const correspondance = ligne.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (!correspondance) continue;
    const cle = correspondance[1] as string;
    // `=== undefined` (pas la vérité) : autorise OIDC_AUDIENCE= vide pour désactiver le contrôle aud.
    if (process.env[cle] === undefined) {
      process.env[cle] = correspondance[2] as string;
    }
  }
}

function exigee(nom: string): string {
  const valeur = process.env[nom];
  if (!valeur) throw new Error(`Variable d'environnement manquante : ${nom} (voir apps/api/.env.exemple).`);
  return valeur;
}

function roleBase(): string | null {
  const valeur = process.env['SIGP_ROLE_BASE']?.trim();
  if (!valeur) return null;
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(valeur)) {
    throw new Error(`SIGP_ROLE_BASE invalide : « ${valeur} » (nom de rôle PostgreSQL attendu).`);
  }
  return valeur;
}

export function lireConfiguration(): Configuration {
  chargerFichierEnv();
  return {
    port: Number(process.env['PORT'] ?? 3000),
    origineWeb: process.env['WEB_ORIGIN'] ?? 'http://localhost:5173',
    baseDeDonnees: exigee('DATABASE_URL'),
    roleBase: roleBase(),
    valkey: process.env['VALKEY_URL'] ?? 'redis://localhost:6379',
    oidc: {
      emetteur: exigee('OIDC_EMETTEUR'),
      clientId: exigee('OIDC_CLIENT_ID'),
      secret: exigee('OIDC_CLIENT_SECRET'),
      uriRappel: exigee('OIDC_URI_RAPPEL'),
    },
    keycloakAdmin: {
      baseUrl: (process.env['KEYCLOAK_URL'] ?? 'http://localhost:8080').replace(/\/$/, ''),
      realm: process.env['KEYCLOAK_REALM'] ?? 'sigp',
      username:
        process.env['NODE_ENV'] === 'production'
          ? exigee('KEYCLOAK_ADMIN_USER')
          : (process.env['KEYCLOAK_ADMIN_USER'] ?? 'admin'),
      password:
        process.env['NODE_ENV'] === 'production'
          ? exigee('KEYCLOAK_ADMIN_PASSWORD')
          : (process.env['KEYCLOAK_ADMIN_PASSWORD'] ?? 'admin_dev'),
    },
    mfaProfilsSensibles:
      (process.env['SIGP_MFA_PROFILS_SENSIBLES'] ??
        (process.env['NODE_ENV'] === 'production' ? 'true' : 'false')) === 'true',
  };
}

/**
 * Option Fastify `trustProxy` depuis TRUST_PROXY : absent/false = aucun proxy de confiance,
 * true = tous, entier = nombre de sauts, sinon liste d'IP/CIDR séparées par des virgules.
 * Requis derrière un reverse proxy, sinon `request.ip` = IP du proxy pour tous les clients.
 */
export function lireTrustProxy(
  valeur: string | undefined,
): boolean | string | ((adresse: string, saut: number) => boolean) {
  const v = valeur?.trim() ?? '';
  if (v === '' || v === 'false') return false;
  if (v === 'true') return true;
  if (/^\d+$/.test(v)) {
    const sauts = Number(v);
    return (_adresse, saut) => saut < sauts;
  }
  return v;
}

export const JETON_CONFIGURATION = Symbol('CONFIGURATION');
