/** Client des routes publiques de l'API (/api/v1/public/* et activation des comptes invités). */

export interface Offre {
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
  clientele: string[];
}

export type Fournisseur = 'google' | 'microsoft';

export interface Pays {
  code: string;
  libelle: string;
  devise: string;
}

export interface ResultatInscription {
  codeClient: string;
  identifiant: string;
  offre: string;
  finEssai: string;
}

export interface ErreurChamp {
  champ: string;
  message: string;
}

export class ErreurApi extends Error {
  constructor(
    message: string,
    readonly statut: number,
    readonly champs: ErreurChamp[] = [],
  ) {
    super(message);
  }
}

/** Adresse de l'application (connexion des clients). */
export const URL_APPLICATION = import.meta.env['VITE_URL_APPLICATION'] ?? 'http://localhost:5173';

async function appeler<T>(chemin: string, init?: RequestInit, base = '/api/v1/public'): Promise<T> {
  const reponse = await fetch(`${base}${chemin}`, {
    ...init,
    headers: { accept: 'application/json', 'content-type': 'application/json', ...init?.headers },
  });
  const corps = (await reponse.json().catch(() => ({}))) as {
    detail?: string;
    erreurs?: ErreurChamp[];
  };
  if (!reponse.ok) {
    if (reponse.status === 429) {
      throw new ErreurApi('Trop de tentatives. Réessayez dans une minute.', 429);
    }
    throw new ErreurApi(
      corps.detail ?? 'Le service est momentanément indisponible.',
      reponse.status,
      corps.erreurs,
    );
  }
  return corps as T;
}

export const api = {
  offres: () => appeler<Offre[]>('/offres'),
  pays: () => appeler<Pays[]>('/pays'),
  /** Comptes extérieurs proposés : google, microsoft. */
  connexions: () => appeler<{ fournisseurs: Fournisseur[] }>('/connexions'),
  /** Compte déjà prouvé par Google ou Microsoft (jeton reçu au retour). */
  compte: (jeton: string) =>
    appeler<{ email: string; prenom: string; nom: string }>('/inscriptions/compte', {
      method: 'POST',
      body: JSON.stringify({ jeton }),
    }),
  inscrire: (corps: Record<string, unknown>) =>
    appeler<ResultatInscription>('/inscriptions', { method: 'POST', body: JSON.stringify(corps) }),
  demanderDemo: (corps: Record<string, unknown>) =>
    appeler<{ recu: true }>('/demandes-demo', { method: 'POST', body: JSON.stringify(corps) }),
  /** Compte invité : définition du mot de passe avec le jeton d'invitation (route hors /public). */
  activerCompte: (corps: { identifiant: string; jeton: string; motDePasse: string; confirmation: string }) =>
    appeler<{ ok: true; identifiant: string }>(
      '/definir-mot-de-passe',
      { method: 'POST', body: JSON.stringify(corps) },
      '/api/v1/auth-mobile',
    ),
};

const FORMAT_XOF = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });

export function prix(montant: number): string {
  return `${FORMAT_XOF.format(montant)} FCFA`;
}

export function nombre(n: number): string {
  return FORMAT_XOF.format(n);
}
