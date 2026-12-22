import type { Acteur } from './identite/acteur.js';

/**
 * Équipe d'exploitation de la plateforme SaaS (Burinfort SA) : identifiants (preferred_username)
 * listés dans SAAS_ADMINS_PLATEFORME=a,b,c. Un compte listé n'ouvre QUE la console : aucune entité,
 * aucun droit dans les espaces clients, même s'il en avait un auparavant.
 */
export function estAdminPlateforme(identifiant: string, env: NodeJS.ProcessEnv = process.env): boolean {
  const liste = (env['SAAS_ADMINS_PLATEFORME'] ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return identifiant !== '' && liste.includes(identifiant.toLowerCase());
}

/**
 * Identifiant d'exploitation correspondant à la connexion présentée, ou `null`.
 * L'adresse vérifiée fait foi. Un identifiant en forme d'adresse ne suffit pas s'il diffère de
 * l'adresse vérifiée : n'importe qui peut le choisir en créant son compte chez le fournisseur.
 * `emailVerifie` indéfini = session déjà contrôlée à son ouverture.
 */
export function identifiantPlateforme(
  identifiant: string,
  emailVerifie?: string | null,
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  if (emailVerifie && estAdminPlateforme(emailVerifie, env)) return emailVerifie.toLowerCase();
  if (!estAdminPlateforme(identifiant, env)) return null;
  return emailVerifie === undefined || !identifiant.includes('@') ? identifiant : null;
}

/** Acteur de l'équipe d'exploitation : ni utilisateur d'un client, ni entité, ni permission. */
export function acteurPlateforme(identifiant: string): Acteur {
  return {
    plateforme: true,
    utilisateurId: '00000000-0000-0000-0000-000000000000',
    agentId: '00000000-0000-0000-0000-000000000000',
    identifiant,
    nomComplet: identifiant,
    email: identifiant,
    profils: [],
    entites: [],
    derniereEntiteId: null,
    permissions: [],
    mfaExigee: true,
  };
}

/** Seules routes ouvertes à l'équipe d'exploitation : toute autre adresse de l'API lui est refusée. */
export function routeDeLaPlateforme(url: string): boolean {
  const chemin = url.split('?')[0] ?? '';
  return chemin === '/api/v1/moi' || chemin.startsWith('/api/v1/plateforme/');
}

/** Adresse publique de l'application mobile (lien d'installation, QR de signalement des étiquettes). */
export function urlMobile(env: NodeJS.ProcessEnv = process.env): string {
  return (env['SAAS_URL_MOBILE'] ?? 'http://localhost:5175').replace(/\/$/, '');
}
