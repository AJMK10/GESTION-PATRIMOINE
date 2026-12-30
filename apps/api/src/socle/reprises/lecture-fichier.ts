/**
 * Lecture « tolérante » d'un fichier de reprise : CSV ou Excel (.xlsx), colonnes reconnues par
 * leur nom sous toutes leurs formes courantes, dates et montants remis au format attendu.
 * Le but : un client charge le fichier qu'il a déjà, sans le retoucher.
 */
import { ErreurMetier } from '@sigp/shared-kernel';

import { analyserCsv } from '../imports/csv.js';
import { lireXlsx } from './xlsx.js';

export type ChampReprise =
  | 'libelle'
  | 'categorie'
  | 'localisation'
  | 'ancienCode'
  | 'dateAcquisition'
  | 'valeur'
  | 'cumul'
  | 'duree'
  | 'statut';

export interface LigneReprise {
  numero: number;
  champs: Partial<Record<ChampReprise, string>>;
}

/** Noms de colonnes reconnus (déjà normalisés : minuscules, sans accents ni espaces). */
const ALIAS: Record<ChampReprise, string[]> = {
  libelle: [
    'libelle',
    'designation',
    'intitule',
    'nom',
    'nomdubien',
    'nombien',
    'bien',
    'article',
    'materiel',
    'equipement',
    'objet',
    'description',
    'libellebien',
    'designationdubien',
    'denomination',
    'nomdumateriel',
    'designationdumateriel',
    'produit',
  ],
  categorie: [
    'codecategorie',
    'categorie',
    'categoriedebien',
    'famille',
    'sousfamille',
    'typedebien',
    'typebien',
    'type',
    'rubrique',
    'classe',
    'nature',
    'groupe',
    'souscategorie',
    'categoriedubien',
    'typedemateriel',
    'familledebien',
  ],
  localisation: [
    'codelocalisation',
    'localisation',
    'lieu',
    'emplacement',
    'site',
    'bureau',
    'salle',
    'local',
    'batiment',
    'adresse',
    'piece',
    'magasin',
    'agence',
    'lieudaffectation',
    'service',
    'direction',
    'departement',
    'zone',
    'ville',
  ],
  ancienCode: [
    'anciencode',
    'code',
    'codebien',
    'reference',
    'ref',
    'numeroinventaire',
    'ninventaire',
    'noinventaire',
    'numinventaire',
    'codeinventaire',
    'matricule',
    'numero',
    'immatriculation',
    'numerodinventaire',
    'ndinventaire',
    'nodinventaire',
    'identifiant',
  ],
  dateAcquisition: [
    'dateacquisition',
    'datedacquisition',
    'datedachat',
    'dateachat',
    'date',
    'dateacq',
    'datemiseenservice',
    'dateentree',
    'anneedachat',
    'anneeacquisition',
    'annee',
    'datedemiseenservice',
    'datemiseservice',
    'datefacture',
    'datedefacture',
  ],
  valeur: [
    'valeurorigine',
    'valeur',
    'valeurdachat',
    'valeurachat',
    'valeuracquisition',
    'valeurdacquisition',
    'prix',
    'prixdachat',
    'prixachat',
    'montant',
    'cout',
    'coutdacquisition',
    'prixunitaire',
    'valeurht',
    'montantht',
    'valeurfcfa',
    'prixfcfa',
    'montantfcfa',
    'valeurbrute',
    'valeurinitiale',
    'coutdachat',
    'prixdacquisition',
    'valeurdentree',
  ],
  cumul: ['cumulamortissements', 'cumul', 'amortissementscumules', 'cumuldesamortissements'],
  duree: ['dureerestantemois', 'duree', 'dureerestante', 'dureedevie'],
  statut: ['statutcible', 'statut', 'etat', 'etatdubien', 'situation'],
};

export function normaliser(valeur: string): string {
  return valeur
    .trim()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

/**
 * Associe chaque colonne du fichier à un champ. Correspondance exacte d'abord, puis « contient »
 * (« Valeur d'achat (FCFA) » → valeur). Une colonne ne sert qu'à un seul champ.
 */
export function associerColonnes(entetes: string[]): Partial<Record<ChampReprise, number>> {
  const cles = entetes.map(normaliser);
  const resultat: Partial<Record<ChampReprise, number>> = {};
  const prises = new Set<number>();
  for (const passe of ['exact', 'contient'] as const) {
    for (const champ of Object.keys(ALIAS) as ChampReprise[]) {
      if (resultat[champ] !== undefined) continue;
      for (const alias of ALIAS[champ]) {
        const i = cles.findIndex(
          (c, idx) =>
            !prises.has(idx) &&
            c !== '' &&
            (passe === 'exact' ? c === alias : alias.length >= 4 && c.includes(alias)),
        );
        if (i >= 0) {
          resultat[champ] = i;
          prises.add(i);
          break;
        }
      }
    }
  }
  return resultat;
}

/** Date lisible en AAAA-MM-JJ : 15/06/2025, 15-06-2025, 2025-06-15, 2025, n° de série Excel. */
export function normaliserDate(valeur: string): string | null {
  const v = valeur.trim();
  if (!v) return null;
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(v);
  if (m) return dateValide(+m[1]!, +m[2]!, +m[3]!);
  m = /^(\d{1,2})[/.\-\s](\d{1,2})[/.\-\s](\d{2,4})$/.exec(v);
  if (m) {
    const annee = m[3]!.length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    return dateValide(annee, +m[2]!, +m[1]!);
  }
  if (/^\d{4}$/.test(v)) return dateValide(Number(v), 1, 1);
  if (/^\d{4,5}(\.\d+)?$/.test(v)) {
    // Numéro de série Excel (jours depuis le 30/12/1899).
    const jours = Math.floor(Number(v));
    if (jours > 3000 && jours < 80000) {
      const d = new Date(Date.UTC(1899, 11, 30) + jours * 86_400_000);
      return d.toISOString().slice(0, 10);
    }
  }
  return null;
}

function dateValide(annee: number, mois: number, jour: number): string | null {
  if (annee < 1900 || annee > 2100 || mois < 1 || mois > 12 || jour < 1 || jour > 31) return null;
  const d = new Date(Date.UTC(annee, mois - 1, jour));
  if (d.getUTCMonth() !== mois - 1) return null;
  return d.toISOString().slice(0, 10);
}

/** Montant en nombre : « 250 000 FCFA », « 1.234,50 », « 1,234.50 » → 250000, 1234.5… */
export function normaliserMontant(valeur: string): string | null {
  let v = valeur.replace(/[\s\u00a0\u202f]/g, '').replace(/[^0-9.,-]/g, '');
  if (!v || !/\d/.test(v)) return null;
  const derniereVirgule = v.lastIndexOf(',');
  const dernierPoint = v.lastIndexOf('.');
  if (derniereVirgule >= 0 && dernierPoint >= 0) {
    // Le dernier séparateur est le séparateur décimal.
    v = derniereVirgule > dernierPoint ? v.replace(/\./g, '').replace(',', '.') : v.replace(/,/g, '');
  } else if (derniereVirgule >= 0) {
    // « 250,000 » ou « 1,250,000 » = milliers ; « 1,5 » = décimale.
    v = /^-?\d{1,3}(,\d{3})+$/.test(v) ? v.replace(/,/g, '') : v.replace(',', '.');
  } else if (dernierPoint >= 0 && /^-?\d{1,3}(\.\d{3})+$/.test(v)) {
    v = v.replace(/\./g, '');
  }
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? String(n) : null;
}

/** Lit le fichier déposé et renvoie les lignes avec les champs reconnus. */
export async function lireFichierReprise(
  fichier: Buffer,
  nomFichier: string,
): Promise<{ lignes: LigneReprise[]; colonnesReconnues: ChampReprise[] }> {
  const nom = nomFichier.toLowerCase();
  let tableau: { numero: number; cellules: string[] }[];
  if (nom.endsWith('.xlsx') || nom.endsWith('.xlsm')) {
    tableau = await lireExcel(fichier);
  } else if (nom.endsWith('.csv') || nom.endsWith('.txt')) {
    tableau = lireCsv(fichier);
  } else if (nom.endsWith('.xls')) {
    throw new ErreurMetier(
      'FICHIER_REFUSE',
      'Ancien format Excel (.xls) : dans Excel, faites « Enregistrer sous » au format .xlsx, puis déposez-le.',
    );
  } else {
    throw new ErreurMetier('FICHIER_REFUSE', 'Déposez un fichier Excel (.xlsx) ou CSV.');
  }

  // Ligne d'en-tête : parmi les 15 premières, celle qui contient le plus de noms de colonnes connus.
  let meilleure = -1;
  let colonnes: Partial<Record<ChampReprise, number>> = {};
  for (let i = 0; i < Math.min(15, tableau.length); i += 1) {
    const a = associerColonnes(tableau[i]!.cellules);
    if (Object.keys(a).length > Object.keys(colonnes).length) {
      colonnes = a;
      meilleure = i;
    }
  }
  if (meilleure < 0 || colonnes.libelle === undefined) {
    throw new ErreurMetier(
      'FICHIER_REFUSE',
      'Colonne du nom des biens introuvable. Ajoutez en haut du tableau une colonne « Nom » ou « Désignation ».',
    );
  }

  const lignes: LigneReprise[] = [];
  for (const rang of tableau.slice(meilleure + 1)) {
    if (rang.cellules.every((c) => !c.trim())) continue;
    const champs: Partial<Record<ChampReprise, string>> = {};
    for (const [champ, idx] of Object.entries(colonnes) as [ChampReprise, number][]) {
      const v = (rang.cellules[idx] ?? '').trim();
      if (v) champs[champ] = v;
    }
    lignes.push({ numero: rang.numero, champs });
  }
  return { lignes, colonnesReconnues: Object.keys(colonnes) as ChampReprise[] };
}

function lireCsv(fichier: Buffer): { numero: number; cellules: string[] }[] {
  let texte = fichier.toString('utf8');
  // Fichier enregistré par Excel en « CSV (séparateur : point-virgule) » : souvent en Windows-1252.
  if (texte.includes('�')) texte = fichier.toString('latin1');
  const { colonnes, lignes } = analyserCsv(texte);
  // analyserCsv normalise l'en-tête : on garde ses clés comme cellules de la 1re ligne.
  return [
    { numero: 1, cellules: colonnes },
    ...lignes.map((l) => ({ numero: l.numero, cellules: colonnes.map((c) => l.valeurs[c] ?? '') })),
  ];
}

async function lireExcel(fichier: Buffer): Promise<{ numero: number; cellules: string[] }[]> {
  try {
    return lireXlsx(fichier);
  } catch {
    throw new ErreurMetier(
      'FICHIER_REFUSE',
      'Fichier Excel illisible. Vérifiez qu’il s’ouvre bien dans Excel.',
    );
  }
}
