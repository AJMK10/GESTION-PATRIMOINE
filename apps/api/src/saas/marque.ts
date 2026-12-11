import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Identité de l'éditeur de la plateforme (vendeur sur les factures SaaS) : Burinfort SA.
 * Les mentions légales viennent de la configuration et ne sont affichées que si elles sont
 * renseignées (aucune valeur inventée) — une facture n'est conforme qu'une fois complétées.
 */
export interface Vendeur {
  raisonSociale: string;
  activite: string;
  /** Lignes de mentions légales renseignées (forme et capital, adresse, NCC, RCCM, contact). */
  mentions: string[];
  /** Mentions obligatoires encore absentes de la configuration. */
  manquantes: string[];
}

export function lireVendeur(env: NodeJS.ProcessEnv = process.env): Vendeur {
  // [variable, préfixe affiché, libellé si manquante, obligatoire]
  const champs: Array<[string, string, string, boolean]> = [
    ['SAAS_VENDEUR_FORME_CAPITAL', '', 'Forme et capital', true],
    ['SAAS_VENDEUR_ADRESSE', '', 'Adresse du siège', true],
    ['SAAS_VENDEUR_NCC', 'NCC : ', 'N° de compte contribuable (NCC)', true],
    ['SAAS_VENDEUR_RCCM', 'RCCM : ', 'RCCM', true],
    ['SAAS_VENDEUR_CONTACT', '', 'Contact facturation', false],
  ];
  const mentions: string[] = [];
  const manquantes: string[] = [];
  for (const [variable, prefixe, libelle, obligatoire] of champs) {
    const valeur = env[variable]?.trim();
    if (valeur) mentions.push(`${prefixe}${valeur}`);
    else if (obligatoire) manquantes.push(libelle);
  }
  return {
    raisonSociale: env['SAAS_VENDEUR_RAISON_SOCIALE']?.trim() || 'Burinfort SA',
    activite: 'Intégrateur de solutions IT',
    mentions,
    manquantes,
  };
}

let logoEnCache: Buffer | null | undefined;

/** Logo Burinfort SA (PNG). null si introuvable. */
export function logoBurinfort(): Buffer | null {
  if (logoEnCache !== undefined) return logoEnCache;
  const ici = dirname(fileURLToPath(import.meta.url));
  const cwd = process.cwd();
  const chemin = [
    join(ici, 'assets', 'burinfort-sa.png'),
    join(cwd, 'src', 'saas', 'assets', 'burinfort-sa.png'),
    join(cwd, 'apps', 'api', 'src', 'saas', 'assets', 'burinfort-sa.png'),
  ].find((c) => existsSync(c));
  logoEnCache = chemin ? readFileSync(chemin) : null;
  return logoEnCache;
}

/** Logo en data URI (facture HTML autonome). */
export function logoBurinfortDataUri(): string | null {
  const logo = logoBurinfort();
  return logo ? `data:image/png;base64,${logo.toString('base64')}` : null;
}
