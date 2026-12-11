/**
 * Identité légale de l'éditeur, affichée dans les pages légales du site.
 * Les champs vides apparaissent comme « [à compléter] » : à renseigner (variables VITE_EDITEUR_*)
 * avant toute mise en ligne publique.
 */
const env = import.meta.env;
const lire = (cle: string): string => {
  const v = env[cle] as string | undefined;
  return v && v.trim() ? v.trim() : '';
};

export const EDITEUR = {
  raisonSociale: lire('VITE_EDITEUR_RAISON_SOCIALE') || 'Burinfort SA',
  formeCapital: lire('VITE_EDITEUR_FORME_CAPITAL'),
  adresse: lire('VITE_EDITEUR_ADRESSE'),
  rccm: lire('VITE_EDITEUR_RCCM'),
  ncc: lire('VITE_EDITEUR_NCC'),
  telephone: lire('VITE_EDITEUR_TELEPHONE'),
  email: lire('VITE_EDITEUR_EMAIL'),
  emailDonnees: lire('VITE_EDITEUR_EMAIL_DONNEES'),
  directeurPublication: lire('VITE_EDITEUR_DIRECTEUR_PUBLICATION'),
  hebergeur: lire('VITE_EDITEUR_HEBERGEUR'),
  declarationArtci: lire('VITE_EDITEUR_DECLARATION_ARTCI'),
};

export function ouACompleter(valeur: string): string {
  return valeur || '[à compléter]';
}
