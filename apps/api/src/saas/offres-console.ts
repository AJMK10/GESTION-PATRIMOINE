import { ErreurMetier } from '@sigp/shared-kernel';

import { LIBELLES_MODULES } from '../socle/modules-offre.js';

/** Modules que l'équipe peut ouvrir ou fermer dans une offre ; le socle est toujours inclus. */
export const MODULES_AU_CHOIX: readonly string[] = Object.keys(LIBELLES_MODULES);

export interface ModificationOffre {
  version: number;
  libelle: string;
  accroche: string;
  /** null pour une offre sur devis (la base garde alors l'absence de prix). */
  prixMensuel: number | null;
  prixAnnuel: number | null;
  /** null = sans limite. */
  plafondBiens: number | null;
  plafondUtilisateurs: number | null;
  plafondEntites: number | null;
  modules: string[];
  avantages: string[];
  miseEnAvant: boolean;
  publique: boolean;
  /** Paquets de biens vendus en plus : absent = inchangé ; taille null = pas de paquets. */
  paquets?: { taille: number | null; prixMensuel: number | null; prixAnnuel: number | null };
}

const MAX_ENTIER = 1_000_000_000;

export function lireModificationOffre(c: Record<string, unknown>): ModificationOffre {
  const refuser = (message: string): never => {
    throw new ErreurMetier('REQUETE_INVALIDE', message);
  };
  const texte = (cle: string, nom: string, min: number, max: number): string => {
    const v = typeof c[cle] === 'string' ? (c[cle] as string).trim() : '';
    return v.length < min || v.length > max ? refuser(`${nom} : entre ${min} et ${max} caractères.`) : v;
  };
  const entier = (cle: string, nom: string): number | null => {
    const v = c[cle];
    if (v === null) return null;
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > MAX_ENTIER) {
      return refuser(`${nom} : indiquez un nombre entier, au moins 1.`);
    }
    return v;
  };
  const booleen = (cle: string, nom: string): boolean => {
    const v = c[cle];
    return typeof v === 'boolean' ? v : refuser(`${nom} : valeur manquante.`);
  };
  const liste = (cle: string, nom: string): string[] => {
    const v = c[cle];
    return Array.isArray(v) && v.every((x) => typeof x === 'string')
      ? (v as string[])
      : refuser(`${nom} : valeur manquante.`);
  };

  const version = c['version'];
  if (typeof version !== 'number' || !Number.isInteger(version)) refuser('Rechargez la page et recommencez.');
  const prixMensuel = entier('prixMensuel', 'Prix par mois');
  const prixAnnuel = entier('prixAnnuel', 'Prix par an');
  if ((prixMensuel === null) !== (prixAnnuel === null))
    refuser('Indiquez le prix par mois et le prix par an.');
  const modules = liste('modules', 'Fonctions');
  if (modules.some((m) => !MODULES_AU_CHOIX.includes(m))) refuser('Fonction inconnue.');
  const avantages = liste('avantages', 'Points affichés')
    .map((a) => a.trim())
    .filter(Boolean);
  if (avantages.length < 1 || avantages.length > 12 || avantages.some((a) => a.length > 120)) {
    refuser('Points affichés : de 1 à 12 lignes, 120 caractères au plus chacune.');
  }
  let paquets: ModificationOffre['paquets'];
  if (c['paquetBiens'] !== undefined) {
    const taille = entier('paquetBiens', 'Biens par paquet');
    const pm = taille === null ? null : entier('prixPaquetMensuel', 'Prix du paquet par mois');
    const pa = taille === null ? null : entier('prixPaquetAnnuel', 'Prix du paquet par an');
    if (taille !== null && (pm === null || pa === null)) {
      refuser('Indiquez le prix du paquet par mois et par an.');
    }
    paquets = { taille, prixMensuel: pm, prixAnnuel: pa };
  }
  return {
    ...(paquets ? { paquets } : {}),
    version: version as number,
    libelle: texte('libelle', 'Nom', 2, 60),
    accroche: texte('accroche', 'Phrase de présentation', 5, 160),
    prixMensuel,
    prixAnnuel,
    plafondBiens: entier('plafondBiens', 'Nombre de biens'),
    plafondUtilisateurs: entier('plafondUtilisateurs', 'Nombre d’utilisateurs'),
    plafondEntites: entier('plafondEntites', 'Nombre de sociétés'),
    // Ordre fixe : le même choix ne crée pas une fausse modification dans l'historique.
    modules: MODULES_AU_CHOIX.filter((m) => modules.includes(m)),
    avantages,
    miseEnAvant: booleen('miseEnAvant', 'Mise en avant'),
    publique: booleen('publique', 'Visible sur le site'),
  };
}
