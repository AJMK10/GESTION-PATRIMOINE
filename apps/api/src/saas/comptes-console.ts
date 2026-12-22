import { ErreurMetier } from '@sigp/shared-kernel';

/** Actions de l'équipe Burinfort sur le compte d'une personne (jamais sur ce qu'elle gère). */
export const ACTIONS_COMPTE = [
  'SUSPENDRE',
  'REACTIVER',
  'LIEN_MOT_DE_PASSE',
  'INVITER',
  'CONFIRMER_EMAIL',
  'DECONNECTER',
  'RETIRER_DOUBLE_AUTHENTIFICATION',
  'SUPPRIMER',
] as const;
export type ActionCompte = (typeof ACTIONS_COMPTE)[number];

/** Celles qui changent le compte dans SIGP : elles exigent la version lue, contre les doubles clics. */
export const ACTIONS_VERSIONNEES: readonly ActionCompte[] = [
  'SUSPENDRE',
  'REACTIVER',
  'INVITER',
  'SUPPRIMER',
];

export interface ModificationCompte {
  version: number;
  prenoms: string;
  nom: string;
  email: string;
  telephone: string | null;
}

export interface DemandeAction {
  action: ActionCompte;
  version: number | null;
  motif: string | null;
  /** Prévenir la personne par e-mail (suspension, réactivation). */
  prevenir: boolean;
}

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const TELEPHONE = /^\+?[0-9 ().-]{6,30}$/;

const refuser = (message: string): never => {
  throw new ErreurMetier('REQUETE_INVALIDE', message);
};
const texte = (c: Record<string, unknown>, cle: string) =>
  typeof c[cle] === 'string' ? (c[cle] as string).trim().replace(/\s+/g, ' ') : '';

function lireVersion(c: Record<string, unknown>): number {
  const v = c['version'];
  return typeof v === 'number' && Number.isInteger(v) && v >= 0
    ? v
    : refuser('Fermez la fenêtre et recommencez.');
}

export function lireModificationCompte(c: Record<string, unknown>): ModificationCompte {
  const version = lireVersion(c);
  const prenoms = texte(c, 'prenoms');
  const nom = texte(c, 'nom');
  const email = texte(c, 'email').toLowerCase();
  const telephone = texte(c, 'telephone');
  if (prenoms.length < 1 || prenoms.length > 100) refuser('Prénom : entre 1 et 100 caractères.');
  if (nom.length < 1 || nom.length > 100) refuser('Nom : entre 1 et 100 caractères.');
  if (email.length > 254 || !EMAIL.test(email)) refuser('Adresse e-mail invalide.');
  if (telephone && !TELEPHONE.test(telephone))
    refuser('Téléphone invalide : chiffres, espaces et + seulement.');
  return { version, prenoms, nom, email, telephone: telephone || null };
}

export function lireActionCompte(c: Record<string, unknown>): DemandeAction {
  const action = texte(c, 'action');
  if (!(ACTIONS_COMPTE as readonly string[]).includes(action)) refuser('Action inconnue.');
  const a = action as ActionCompte;
  const motif = texte(c, 'motif');
  if (motif.length > 500) refuser('Le motif fait au plus 500 caractères.');
  if (a === 'SUSPENDRE' && motif.length < 3) refuser('Indiquez pourquoi vous suspendez ce compte.');
  if (a === 'SUPPRIMER' && motif.length < 3) refuser('Indiquez pourquoi vous supprimez ce compte.');
  return {
    action: a,
    version: ACTIONS_VERSIONNEES.includes(a) ? lireVersion(c) : null,
    motif: motif || null,
    prevenir: c['prevenir'] !== false,
  };
}
