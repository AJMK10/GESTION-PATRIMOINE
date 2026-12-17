import { randomInt } from 'node:crypto';

import { ErreurMetier, type ErreurChamp } from '@sigp/shared-kernel';

import { validerMotDePasse } from '../socle/authentification/premiere-connexion.controller.js';

/**
 * Pays ouverts à l'inscription en libre-service : zone UEMOA (devise de tenue XOF).
 * Les autres pays (CEMAC/XAF…) passent par une demande de démo : 36 occurrences de 'XOF'
 * codées en dur dans l'API (écritures, amortissements, sorties) doivent d'abord être
 * remplacées par la devise de tenue de l'entité.
 */
export const PAYS: Readonly<Record<string, { libelle: string; devise: 'XOF' }>> = {
  CI: { libelle: 'Côte d’Ivoire', devise: 'XOF' },
  SN: { libelle: 'Sénégal', devise: 'XOF' },
  BF: { libelle: 'Burkina Faso', devise: 'XOF' },
  ML: { libelle: 'Mali', devise: 'XOF' },
  BJ: { libelle: 'Bénin', devise: 'XOF' },
  TG: { libelle: 'Togo', devise: 'XOF' },
  NE: { libelle: 'Niger', devise: 'XOF' },
  GW: { libelle: 'Guinée-Bissau', devise: 'XOF' },
};

/** PARTICULIER : une personne et son foyer ; PUBLIC : administration, association, ONG. */
export const TYPES_ORGANISATION = ['PARTICULIER', 'PRIVE', 'PUBLIC'] as const;
export type TypeOrganisation = (typeof TYPES_ORGANISATION)[number];

export interface DonneesInscription {
  organisation: string;
  typeOrganisation: TypeOrganisation;
  pays: string;
  prenom: string;
  nom: string;
  email: string;
  telephone: string | null;
  offre: string;
  periodicite: 'MENSUELLE' | 'ANNUELLE';
  /** null : compte déjà prouvé (Google, Microsoft), aucun mot de passe à créer. */
  motDePasse: string | null;
}

export interface DonneesDemandeDemo {
  nom: string;
  organisation: string;
  email: string;
  telephone: string | null;
  pays: string | null;
  nombreBiens: string | null;
  message: string | null;
  offre: string | null;
}

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function texteLibre(
  corps: Record<string, unknown>,
  champ: string,
  erreurs: ErreurChamp[],
  { min = 0, max, obligatoire = true }: { min?: number; max: number; obligatoire?: boolean },
): string | null {
  const brut = corps[champ];
  const valeur = typeof brut === 'string' ? brut.trim() : '';
  if (!valeur) {
    if (obligatoire) erreurs.push({ champ, code: 'OBLIGATOIRE', message: 'Champ obligatoire.' });
    return null;
  }
  if (valeur.length < min || valeur.length > max) {
    erreurs.push({ champ, code: 'LONGUEUR', message: `Entre ${min} et ${max} caractères.` });
  }
  // U+FFFD : corps reçu dans un autre encodage que l'UTF-8 (accents corrompus) — on refuse.
  if (valeur.includes('�')) {
    erreurs.push({ champ, code: 'ENCODAGE', message: 'Caractères illisibles : renvoyez le texte en UTF-8.' });
  }
  return valeur;
}

function objet(corps: unknown): Record<string, unknown> {
  if (typeof corps !== 'object' || corps === null || Array.isArray(corps)) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
  }
  return corps as Record<string, unknown>;
}

function echouerSi(erreurs: ErreurChamp[]): void {
  if (erreurs.length > 0) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'Formulaire incomplet ou invalide.', { erreurs });
  }
}

/** Champ piège invisible du formulaire : rempli uniquement par les robots. */
export function estRobot(corps: unknown): boolean {
  const site = (corps as Record<string, unknown> | null)?.['siteWeb'];
  return typeof site === 'string' && site.trim().length > 0;
}

/** `compte` : adresse déjà prouvée par une connexion ; celle du formulaire est alors ignorée. */
export function validerInscription(corps: unknown, compte?: { email: string }): DonneesInscription {
  const c = compte ? { ...objet(corps), email: compte.email } : objet(corps);
  const erreurs: ErreurChamp[] = [];
  const type = String(c['typeOrganisation'] ?? 'PRIVE').toUpperCase() as TypeOrganisation;
  if (!TYPES_ORGANISATION.includes(type)) {
    erreurs.push({
      champ: 'typeOrganisation',
      code: 'VALEUR',
      message: 'Choisissez particulier, entreprise ou organisation.',
    });
  }
  // L'espace d'un particulier porte son nom : aucune organisation à saisir.
  const organisation =
    type === 'PARTICULIER' ? null : texteLibre(c, 'organisation', erreurs, { min: 2, max: 150 });
  const prenom = texteLibre(c, 'prenom', erreurs, { min: 1, max: 80 });
  const nom = texteLibre(c, 'nom', erreurs, { min: 1, max: 80 });
  const email = texteLibre(c, 'email', erreurs, { max: 200 })?.toLowerCase() ?? null;
  if (email && !EMAIL.test(email))
    erreurs.push({ champ: 'email', code: 'FORMAT', message: 'E-mail invalide.' });
  const telephone = texteLibre(c, 'telephone', erreurs, { max: 30, obligatoire: false });
  const pays = String(c['pays'] ?? '').toUpperCase();
  if (!PAYS[pays]) erreurs.push({ champ: 'pays', code: 'VALEUR', message: 'Pays non proposé.' });
  const periodicite = String(c['periodicite'] ?? 'MENSUELLE').toUpperCase();
  if (periodicite !== 'MENSUELLE' && periodicite !== 'ANNUELLE') {
    erreurs.push({ champ: 'periodicite', code: 'VALEUR', message: 'MENSUELLE ou ANNUELLE.' });
  }
  const offre = String(c['offre'] ?? '').toUpperCase();
  if (!/^[A-Z_]{2,30}$/.test(offre))
    erreurs.push({ champ: 'offre', code: 'VALEUR', message: 'Offre inconnue.' });
  if (c['accepteConditions'] !== true) {
    erreurs.push({ champ: 'accepteConditions', code: 'OBLIGATOIRE', message: 'Acceptez les conditions.' });
  }
  const motDePasse = compte ? null : typeof c['motDePasse'] === 'string' ? c['motDePasse'] : '';
  try {
    if (motDePasse !== null) validerMotDePasse(motDePasse);
  } catch (erreur) {
    erreurs.push({
      champ: 'motDePasse',
      code: 'POLITIQUE',
      message: erreur instanceof Error ? erreur.message : 'Mot de passe trop faible.',
    });
  }
  echouerSi(erreurs);
  return {
    organisation: organisation ?? `${prenom} ${nom}`.slice(0, 150),
    typeOrganisation: type,
    pays,
    prenom: prenom!,
    nom: nom!,
    email: email!,
    telephone,
    offre,
    periodicite: periodicite as 'MENSUELLE' | 'ANNUELLE',
    motDePasse,
  };
}

export function validerDemandeDemo(corps: unknown): DonneesDemandeDemo {
  const c = objet(corps);
  const erreurs: ErreurChamp[] = [];
  const nom = texteLibre(c, 'nom', erreurs, { min: 2, max: 150 });
  const organisation = texteLibre(c, 'organisation', erreurs, { min: 2, max: 150 });
  const email = texteLibre(c, 'email', erreurs, { max: 200 })?.toLowerCase() ?? null;
  if (email && !EMAIL.test(email))
    erreurs.push({ champ: 'email', code: 'FORMAT', message: 'E-mail invalide.' });
  const telephone = texteLibre(c, 'telephone', erreurs, { max: 30, obligatoire: false });
  // Demande de démo : tout pays (code ISO à 2 lettres), y compris hors UEMOA.
  const paysBrut = typeof c['pays'] === 'string' ? c['pays'].toUpperCase() : '';
  const pays = /^[A-Z]{2}$/.test(paysBrut) ? paysBrut : null;
  const nombreBiens = texteLibre(c, 'nombreBiens', erreurs, { max: 30, obligatoire: false });
  const message = texteLibre(c, 'message', erreurs, { max: 2000, obligatoire: false });
  const offreBrute = typeof c['offre'] === 'string' ? c['offre'].toUpperCase() : '';
  echouerSi(erreurs);
  return {
    nom: nom!,
    organisation: organisation!,
    email: email!,
    telephone,
    pays,
    nombreBiens,
    message,
    offre: /^[A-Z_]{2,30}$/.test(offreBrute) ? offreBrute : null,
  };
}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sans I, O, 0, 1 (lisibilité)

/**
 * Code client (groupe et entité) : 2 à 6 lettres tirées du nom + 4 caractères aléatoires,
 * conforme à ^[A-Z0-9]{2,10}$ et unique en pratique (unicité garantie par la base).
 */
export function genererCodeClient(organisation: string, tirage: (n: number) => number = randomInt): string {
  const base =
    organisation
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 6) || 'CLIENT';
  let alea = '';
  for (let i = 0; i < 4; i++) alea += ALPHABET[tirage(ALPHABET.length)];
  return `${base}${alea}`;
}
