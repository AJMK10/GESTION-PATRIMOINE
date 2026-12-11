/**
 * Export des écritures au format FEC (Fichier des Écritures Comptables, art. A47 A-1 du LPF) :
 * 18 colonnes, en-tête obligatoire, séparateur tabulation ou « | », dates AAAAMMJJ,
 * montants avec virgule décimale.
 *
 * Usage SIGP : format d'échange importable par Sage 100 (modèle d'import FEC livré par Sage)
 * et par la plupart des logiciels comptables. Points d'attention connus :
 *  - Sage refuse les comptes dont la longueur diffère de celle paramétrée dans le dossier
 *    → option `longueurCompte` (complétion à droite par des zéros) ;
 *  - Sage recommande un fichier ANSI → option `encodage`.
 */

export interface LigneEcritureFec {
  journal: string;
  numero: string;
  date_comptable: string; // YYYY-MM-DD
  compte: string;
  code_tiers: string | null;
  libelle: string;
  debit: string;
  credit: string;
  date_validation: string; // YYYY-MM-DD
  devise: string;
}

export interface OptionsFec {
  /** Longueur cible des comptes généraux (complétés par des zéros à droite). */
  longueurCompte?: number;
  separateur?: 'TAB' | 'PIPE';
  /** Devise de tenue de l'entité : Montantdevise / Idevise ne sont remplis que pour les autres. */
  deviseTenue: string;
}

export const ENTETE_FEC = [
  'JournalCode',
  'JournalLib',
  'EcritureNum',
  'EcritureDate',
  'CompteNum',
  'CompteLib',
  'CompAuxNum',
  'CompAuxLib',
  'PieceRef',
  'PieceDate',
  'EcritureLib',
  'Debit',
  'Credit',
  'EcritureLet',
  'DateLet',
  'ValidDate',
  'Montantdevise',
  'Idevise',
] as const;

const LIBELLES_JOURNAUX: Record<string, string> = {
  OD: 'Opérations diverses',
  ACH: 'Achats',
  VT: 'Ventes',
  VTE: 'Ventes',
  BQ: 'Banque',
  CA: 'Caisse',
  AN: 'A nouveaux',
  IMMO: 'Immobilisations',
};

/** Libellés de comptes par préfixe (classe 2 et comptes utilisés par les schémas SIGP). */
const LIBELLES_COMPTES: ReadonlyArray<readonly [string, string]> = [
  ['28', 'Amortissements des immobilisations'],
  ['29', 'Dépréciations des immobilisations'],
  ['21', 'Immobilisations incorporelles'],
  ['22', 'Terrains'],
  ['23', 'Bâtiments, installations techniques et agencements'],
  ['245', 'Matériel de transport'],
  ['24', 'Matériel, mobilier et actifs biologiques'],
  ['25', 'Avances et acomptes versés sur immobilisations'],
  ['40', 'Fournisseurs'],
  ['48', 'Créances et dettes hors activités ordinaires'],
  ['68', 'Dotations aux amortissements'],
  ['81', 'Valeurs comptables des cessions d’immobilisations'],
  ['82', 'Produits des cessions d’immobilisations'],
];

export class ErreurExportFec extends Error {}

export function libelleJournal(code: string): string {
  return LIBELLES_JOURNAUX[code.toUpperCase()] ?? code;
}

export function libelleCompte(compte: string): string {
  const trouve = LIBELLES_COMPTES.find(([prefixe]) => compte.startsWith(prefixe));
  return trouve ? trouve[1] : `Compte ${compte}`;
}

export function normaliserCompte(compte: string, longueur?: number): string {
  const brut = compte.trim();
  if (!longueur) return brut;
  if (brut.length > longueur) {
    throw new ErreurExportFec(
      `Le compte ${brut} dépasse ${longueur} caractères : augmentez longueurCompte ou corrigez le paramétrage.`,
    );
  }
  return brut.padEnd(longueur, '0');
}

/** "1234.5" → "1234,50" (virgule décimale, sans séparateur de milliers). */
export function montantFec(valeur: string): string {
  const cts = Math.round(Number(valeur || '0') * 100);
  const abs = Math.abs(cts);
  const signe = cts < 0 ? '-' : '';
  return `${signe}${Math.trunc(abs / 100)},${String(abs % 100).padStart(2, '0')}`;
}

export function dateFec(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}/.test(iso)) throw new ErreurExportFec(`Date invalide : ${iso}`);
  return iso.slice(0, 10).replaceAll('-', '');
}

/** Retire séparateurs et retours à la ligne des zones texte (séparateur « unique et non équivoque »). */
function zone(valeur: string): string {
  return valeur.replace(/[\t|\r\n]+/g, ' ').trim();
}

export function genererFec(lignes: LigneEcritureFec[], options: OptionsFec): string {
  const sep = options.separateur === 'PIPE' ? '|' : '\t';
  const corps = lignes.map((l) => {
    const etrangere = l.devise !== options.deviseTenue;
    const montantDevise = etrangere ? montantFec(String(Number(l.debit) || Number(l.credit))) : '';
    const compte = normaliserCompte(l.compte, options.longueurCompte);
    return [
      zone(l.journal),
      zone(libelleJournal(l.journal)),
      zone(l.numero),
      dateFec(l.date_comptable),
      compte,
      zone(libelleCompte(l.compte)),
      zone(l.code_tiers ?? ''),
      zone(l.code_tiers ?? ''),
      zone(l.numero),
      dateFec(l.date_comptable),
      zone(l.libelle),
      montantFec(l.debit),
      montantFec(l.credit),
      '',
      '',
      dateFec(l.date_validation),
      montantDevise,
      etrangere ? l.devise : '',
    ].join(sep);
  });
  return `${[ENTETE_FEC.join(sep), ...corps].join('\r\n')}\r\n`;
}

/** Encodage du fichier : UTF-8 (défaut) ou ANSI (Latin-1, recommandé pour l'import Sage). */
export function encoderFec(contenu: string, encodage: 'UTF8' | 'ANSI'): Buffer {
  if (encodage === 'UTF8') return Buffer.from(contenu, 'utf8');
  // Caractères hors Latin-1 (ex. ’ typographique) remplacés pour ne pas corrompre l'import.
  const latin1 = Array.from(contenu.replaceAll('’', "'"), (c) =>
    (c.codePointAt(0) ?? 0) > 0xff ? '?' : c,
  ).join('');
  return Buffer.from(latin1, 'latin1');
}

/** Nom réglementaire : <identifiant>FEC<AAAAMMJJ de clôture>.txt */
export function nomFichierFec(identifiant: string, dateCloture: string): string {
  return `${identifiant.replace(/[^A-Za-z0-9]/g, '')}FEC${dateFec(dateCloture)}.txt`;
}
