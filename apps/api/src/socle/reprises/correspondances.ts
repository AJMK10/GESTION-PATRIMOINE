/**
 * Rattache le texte d'un fichier client aux catégories et aux lieux de l'espace :
 * par code, par nom, par nom approché, puis par mots-clés du nom du bien.
 */
import { normaliser } from './lecture-fichier.js';

export interface CategorieConnue {
  id: string;
  code: string;
  libelle: string;
}

export interface LieuConnu {
  id: string;
  code: string;
  libelle: string;
}

/** Mots du nom d'un bien → mot présent dans le nom de la catégorie visée. */
const MOTS_CLES: [RegExp, string[]][] = [
  [
    /\b(?:ordinateur|laptop|pc|desktop|unite centrale|imprimante|scanner|serveur|ecran|moniteur|onduleur|clavier|souris|routeur|switch|disque|videoprojecteur|projecteur|macbook|imac|informatique)/,
    ['informatique'],
  ],
  [/\b(?:telephone|smartphone|iphone|samsung|tablette|ipad|mobile)/, ['telephone', 'tablette']],
  [
    /\b(?:chaise|fauteuil|table|bureau|armoire|etagere|placard|canape|meuble|caisson|commode|banc|tabouret|vestiaire|rayonnage|comptoir|lit)/,
    ['mobilier'],
  ],
  [
    /\b(?:vehicule|voiture|automobile|moto|camion|pick ?up|4x4|bus|minibus|tracteur|scooter|toyota|nissan|hyundai|peugeot)/,
    ['vehicule'],
  ],
  [
    /\b(?:climatiseur|clim|split|groupe electrogene|generateur|ventilateur|refrigerateur|congelateur)/,
    ['climatiseur', 'groupe'],
  ],
  [/\b(?:logiciel|licence|abonnement|antivirus|windows|office)/, ['logiciel', 'licence']],
  [/\b(?:photocopieu|copieur|destructeur|calculatrice|relieuse|plastifieuse|coffre)/, ['bureau']],
  [/\b(?:machine|outil|perceuse|compresseur|poste a souder|meuleuse|pompe)/, ['machine', 'outillage']],
  [/\b(?:terrain|parcelle|lot)/, ['terrain']],
  [/\b(?:batiment|immeuble|maison|villa|entrepot|hangar|local commercial)/, ['batiment']],
  [
    /\b(?:amenagement|installation|cloison|faux plafond|electricite|plomberie)/,
    ['amenagement', 'installation'],
  ],
];

const sansS = (mot: string) => (mot.length > 4 && mot.endsWith('s') ? mot.slice(0, -1) : mot);
const mots = (texte: string) =>
  texte
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((m) => m.length >= 4)
    .map(sansS);

function parNom<T extends { code: string; libelle: string }>(
  liste: T[],
  texte: string,
  motsCommuns = true,
): T | undefined {
  const cle = normaliser(texte);
  if (!cle) return undefined;
  const exact =
    liste.find((c) => normaliser(c.code) === cle) ?? liste.find((c) => normaliser(c.libelle) === cle);
  if (exact) return exact;
  if (cle.length >= 4) {
    const proche = liste.find((c) => {
      const lib = normaliser(c.libelle);
      return lib.includes(cle) || (lib.length >= 4 && cle.includes(lib));
    });
    if (proche) return proche;
  }
  if (!motsCommuns) return undefined;
  // Mots en commun (« Matériels informatiques » ↔ « Matériel informatique »).
  const m = new Set(mots(texte));
  let meilleur: T | undefined;
  let score = 0;
  for (const c of liste) {
    const commun = mots(c.libelle).filter((x) => m.has(x) && x !== 'materiel' && x !== 'autre').length;
    if (commun > score) {
      score = commun;
      meilleur = c;
    }
  }
  return meilleur;
}

/** Catégorie que suggère le texte (nom du bien, famille) : mots-clés, sinon « Autres… ». */
export function categorieModele(
  categories: CategorieConnue[],
  indiceTexte: string,
): CategorieConnue | undefined {
  const indice = indiceTexte.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  for (const [motif, cibles] of MOTS_CLES) {
    if (!motif.test(indice)) continue;
    const c = categories.find((x) => cibles.some((cible) => normaliser(x.libelle).includes(cible)));
    if (c) return c;
  }
  return categories.find((x) => normaliser(x.libelle).startsWith('autre')) ?? categories[0];
}

/**
 * Catégorie d'une ligne :
 * - écrite dans le fichier et reconnue (code ou nom, même approché) → celle-ci ;
 * - écrite mais inconnue → à créer, sur le modèle comptable de la plus proche (`modele`) ;
 * - absente → déduite du nom du bien (`approchee`, à vérifier).
 */
export function trouverCategorie(
  categories: CategorieConnue[],
  texteCategorie: string | null,
  libelleBien: string | null,
): { categorie?: CategorieConnue; aCreer?: string; modele?: CategorieConnue; approchee: boolean } {
  const texte = texteCategorie?.trim() ?? '';
  if (texte) {
    const c = parNom(categories, texte);
    if (c) return { categorie: c, approchee: false };
    const modele = categorieModele(categories, `${texte} ${libelleBien ?? ''}`);
    return { aCreer: texte.slice(0, 150), ...(modele ? { modele } : {}), approchee: false };
  }
  const c = categorieModele(categories, libelleBien ?? '');
  return c ? { categorie: c, approchee: true } : { approchee: true };
}

/** Lieu d'une ligne, par code ou par nom (approché). */
export function trouverLieu(lieux: LieuConnu[], texte: string | null): LieuConnu | undefined {
  // Pas de rapprochement par mot commun : « Bureau du DG » n'est pas « Bureau 101 ».
  return texte ? parNom(lieux, texte, false) : undefined;
}
