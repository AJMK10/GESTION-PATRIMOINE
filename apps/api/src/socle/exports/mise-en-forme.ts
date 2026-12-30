/**
 * Mise en forme des exports pour des personnes (Excel et PDF) : titres de colonnes en français,
 * valeurs lisibles (dates, montants, situations), en-tête avec le logo et le nom de l'organisation,
 * totaux, pagination. Les CSV restent bruts : ils servent aux logiciels qui les relisent.
 */
import { deflateRawSync, crc32 } from 'node:zlib';

import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib';

import type { LogoOrganisation } from '../documents/logo-organisation.js';

export type TypeColonne = 'texte' | 'nombre' | 'date' | 'dateheure';

export interface Colonne {
  cle: string;
  libelle: string;
  type: TypeColonne;
  decimales: number;
  /** Additionnée sur la ligne « Total ». */
  somme: boolean;
}

export interface Section {
  titre?: string;
  colonnes: Colonne[];
  /** Valeurs brutes (dates ISO, nombres « 1234.50 », codes) : la mise en forme se fait au rendu. */
  lignes: string[][];
}

export interface DocumentExport {
  titre: string;
  sousTitre?: string;
  organisation: string;
  logo: LogoOrganisation | null;
  sections: Section[];
  genereLe?: Date;
}

// ---------------------------------------------------------------------------------------------
// Colonnes : libellés et types
// ---------------------------------------------------------------------------------------------

const LIBELLES: Record<string, string> = {
  code_bien: 'Code du bien',
  libelle: 'Désignation',
  statut: 'Situation',
  nature: 'Nature',
  valeur_origine: 'Valeur d’origine',
  date_acquisition: 'Date d’acquisition',
  type_plan: 'Plan',
  duree_mois: 'Durée (mois)',
  base_amortissable: 'Base amortissable',
  cumul: 'Cumul des amortissements',
  vnc: 'Valeur nette comptable',
  exercice: 'Exercice',
  numero: 'Numéro',
  priorite: 'Priorité',
  cree_le: 'Créé le',
  cout_maintenance: 'Coût de maintenance',
  nb_ot: 'Interventions',
  tco: 'Coût total de possession',
  immatriculation: 'Immatriculation',
  date: 'Date',
  litres: 'Litres',
  montant: 'Montant',
  compteur_km: 'Compteur (km)',
  l_aux_100: 'L/100 km',
  alerte: 'Alerte',
  type: 'Type',
  numero_piece: 'N° de pièce',
  quantite: 'Quantité',
  comptable_matieres: 'Comptable des matières',
  categorie: 'Catégorie',
  existant_debut: 'Existant au début',
  entrees: 'Entrées',
  sorties: 'Sorties',
  existant_fin: 'Existant à la fin',
  comptables_matieres: 'Comptables des matières',
  indicateur: 'Indicateur',
  valeur: 'Valeur',
  date_debut: 'Du',
  date_fin: 'Au',
  base: 'Base',
  dotation: 'Dotation',
  campagne: 'Campagne',
  type_ecart: 'Type d’écart',
  decision: 'Décision',
  valeur_reference: 'Valeur de référence',
  code_provisoire: 'Code provisoire',
  cumul_amortissements: 'Cumul des amortissements',
  localisation: 'Code du lieu',
  libelle_localisation: 'Lieu',
  site: 'Site',
  detenteur: 'Responsable',
  matricule: 'Matricule',
  source_financement: 'Source de financement',
  bailleur: 'Bailleur',
  projet: 'Projet',
  nb_biens: 'Nombre de biens',
  valeur_brute: 'Valeur brute',
  horodatage: 'Date et heure',
  utilisateur: 'Utilisateur',
  action: 'Action',
  objet_type: 'Objet',
  objet_id: 'Identifiant',
  motif: 'Motif',
  mode_entree: 'Mode d’entrée',
  fournisseur: 'Fournisseur',
  piece_entree: 'Pièce d’entrée',
  execution: 'Exécution',
  date_sortie: 'Date de sortie',
  mode_sortie: 'Mode de sortie',
  prix_cession: 'Prix de cession',
  resultat: 'Résultat',
  centre_cout: 'Centre de coût',
  periode_debut: 'Période du',
  periode_fin: 'Au',
  total_dotations: 'Total des dotations',
  // export de la liste des biens
  codeBien: 'Code du bien',
  valeurOrigine: 'Valeur d’origine',
  statutEtiquetage: 'Étiquette',
};

/** Colonnes de codes : jamais lues comme des nombres (« 2026 » reste « 2026 », pas « 2 026 »). */
const TOUJOURS_TEXTE = new Set([
  'code_bien',
  'codeBien',
  'numero',
  'numero_piece',
  'matricule',
  'immatriculation',
  'exercice',
  'objet_id',
  'code_provisoire',
  'piece_entree',
  'campagne',
  'projet',
  'localisation',
  'centre_cout',
]);

/** Additionner ces colonnes a un sens (le cumul d'un tableau d'amortissement, non). */
const SOMMABLES = new Set([
  'valeur_origine',
  'valeurOrigine',
  'vnc',
  'cout_maintenance',
  'tco',
  'montant',
  'litres',
  'quantite',
  'entrees',
  'sorties',
  'cumul_amortissements',
  'cumul',
  'base_amortissable',
  'base',
  'existant_debut',
  'existant_fin',
  'valeur_brute',
  'prix_cession',
  'resultat',
  'dotation',
  'total_dotations',
  'nb_biens',
  'nb_ot',
]);

/** Codes techniques à traduire (le reste : « EN_COURS » → « En cours »). */
const VALEURS: Record<string, string> = {
  RECEPTIONNE: 'Réceptionné',
  EN_STOCK: 'En stock',
  EN_SERVICE: 'En service',
  EN_TRANSIT: 'En transit',
  EN_PRET: 'En prêt',
  EN_MAINTENANCE: 'En maintenance',
  MANQUANT: 'Manquant',
  PROPOSE_REFORME: 'Proposé à la réforme',
  REFORME: 'Réformé',
  SORTI: 'Sorti de l’actif',
  IMMOBILISATION: 'Immobilisation',
  CHARGE: 'Charge',
  NON_IMPRIMEE: 'Non imprimée',
  IMPRIMEE: 'Imprimée',
  CONFIRMEE: 'Posée',
  SANS_ETIQUETTE: 'Sans étiquette',
  COMPTABLE: 'Comptable',
  FISCAL: 'Fiscal',
  ACHAT: 'Achat',
  DON: 'Don',
  REPRISE: 'Reprise',
  CESSION: 'Cession',
  MISE_AU_REBUT: 'Mise au rebut',
  VOL: 'Vol',
  PERTE: 'Perte',
  VALIDE: 'Validé',
  VALIDEE: 'Validée',
  BROUILLON: 'Brouillon',
  TERMINE: 'Terminé',
  TERMINEE: 'Terminée',
  EN_COURS: 'En cours',
  EN_ATTENTE: 'En attente',
  ANNULE: 'Annulé',
  ANNULEE: 'Annulée',
  HAUTE: 'Haute',
  NORMALE: 'Normale',
  BASSE: 'Basse',
  URGENTE: 'Urgente',
  CREATION: 'Création',
  MODIFICATION: 'Modification',
  SUPPRESSION: 'Suppression',
  CONNEXION: 'Connexion',
  OUI: 'Oui',
  NON: 'Non',
  true: 'Oui',
  false: 'Non',
};

const CODE_TECHNIQUE = /^[A-Z][A-Z0-9]*(_[A-Z0-9]+)*$/;
const DATE_ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATE_HEURE_ISO = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/;
const NOMBRE = /^-?\d+(\.\d+)?$/;

/** « EN_COURS » → « En cours » ; codes connus traduits avec leurs accents. */
export function lisible(valeur: string): string {
  const connu = VALEURS[valeur];
  if (connu) return connu;
  if (CODE_TECHNIQUE.test(valeur) && valeur.length > 3 && /[A-Z]{3}/.test(valeur) && valeur.includes('_')) {
    const t = valeur.replaceAll('_', ' ').toLowerCase();
    return t.charAt(0).toUpperCase() + t.slice(1);
  }
  return valeur;
}

function libelleColonne(cle: string): string {
  if (LIBELLES[cle]) return LIBELLES[cle];
  const t = cle
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replaceAll('_', ' ')
    .toLowerCase();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** Colonne déclarée à la main (exports qui ne viennent pas d'un CSV). */
export function colonne(
  cle: string,
  libelle: string,
  type: TypeColonne = 'texte',
  options: { decimales?: number; somme?: boolean } = {},
): Colonne {
  return { cle, libelle, type, decimales: options.decimales ?? 0, somme: options.somme ?? false };
}

/** Déduit le type de chaque colonne d'après ses valeurs. */
export function colonnesDe(entetes: string[], lignes: string[][]): Colonne[] {
  return entetes.map((cle, i) => {
    const valeurs = lignes.map((l) => (l[i] ?? '').trim()).filter((v) => v !== '');
    let type: TypeColonne = 'texte';
    let decimales = 0;
    if (valeurs.length && !TOUJOURS_TEXTE.has(cle)) {
      if (valeurs.every((v) => DATE_ISO.test(v))) type = 'date';
      else if (valeurs.every((v) => DATE_HEURE_ISO.test(v))) type = 'dateheure';
      else if (valeurs.every((v) => NOMBRE.test(v))) {
        type = 'nombre';
        decimales = valeurs.some((v) => /\.\d*[1-9]/.test(v)) ? 2 : 0;
      }
    }
    return {
      cle,
      libelle: libelleColonne(cle),
      type,
      decimales,
      somme: type === 'nombre' && SOMMABLES.has(cle),
    };
  });
}

/** Lit un CSV produit par SIGP (« ; » ou « , », guillemets doublés). */
export function lireCsv(contenu: string): string[][] {
  const texte = contenu.replace(/^\uFEFF/, '');
  const premiere = texte.slice(0, texte.indexOf('\n') >= 0 ? texte.indexOf('\n') : texte.length);
  const sep = premiere.includes(';') ? ';' : ',';
  const lignes: string[][] = [];
  let ligne: string[] = [];
  let courant = '';
  let guillemets = false;
  for (let i = 0; i < texte.length; i++) {
    const c = texte[i]!;
    if (guillemets) {
      if (c === '"') {
        if (texte[i + 1] === '"') {
          courant += '"';
          i++;
        } else guillemets = false;
      } else courant += c;
    } else if (c === '"') guillemets = true;
    else if (c === sep) {
      ligne.push(courant);
      courant = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && texte[i + 1] === '\n') i++;
      ligne.push(courant);
      if (ligne.some((v) => v !== '')) lignes.push(ligne);
      ligne = [];
      courant = '';
    } else courant += c;
  }
  ligne.push(courant);
  if (ligne.some((v) => v !== '')) lignes.push(ligne);
  return lignes;
}

/** Section prête à rendre à partir d'un CSV SIGP. */
export function sectionDepuisCsv(contenu: string, titre?: string): Section {
  const [entetes = [], ...lignes] = lireCsv(contenu);
  return { ...(titre ? { titre } : {}), colonnes: colonnesDe(entetes, lignes), lignes };
}

// ---------------------------------------------------------------------------------------------
// Valeurs affichées
// ---------------------------------------------------------------------------------------------

const formateurs = new Map<number, Intl.NumberFormat>();
export function nombreFr(n: number, decimales: number): string {
  let f = formateurs.get(decimales);
  if (!f) {
    f = new Intl.NumberFormat('fr-FR', {
      minimumFractionDigits: decimales,
      maximumFractionDigits: decimales,
    });
    formateurs.set(decimales, f);
  }
  return f.format(n).replace(/[\u202f\u00a0]/g, ' ');
}

function texteAffiche(valeur: string, colonne: Colonne): string {
  const v = valeur.trim();
  if (!v) return '';
  if (colonne.type === 'nombre' && NOMBRE.test(v)) return nombreFr(Number(v), colonne.decimales);
  if (colonne.type === 'date') {
    const m = DATE_ISO.exec(v);
    if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  }
  if (colonne.type === 'dateheure') {
    const m = DATE_HEURE_ISO.exec(v);
    if (m) return `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}`;
  }
  return lisible(v);
}

function totaux(section: Section): (number | null)[] | null {
  if (section.lignes.length < 2 || !section.colonnes.some((c) => c.somme)) return null;
  return section.colonnes.map((c, i) =>
    c.somme ? section.lignes.reduce((s, l) => s + (Number(l[i]) || 0), 0) : null,
  );
}

function horodatage(d: Date): string {
  return d
    .toLocaleString('fr-FR', {
      timeZone: 'Africa/Abidjan',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
    .replace(' ', ' à ');
}

// ---------------------------------------------------------------------------------------------
// Excel (.xlsx)
// ---------------------------------------------------------------------------------------------

function xml(v: string): string {
  return v
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .split('')
    .filter((c) => {
      // Caractères de contrôle interdits en XML (sauf tabulation et retours à la ligne).
      const code = c.charCodeAt(0);
      return code >= 0x20 || code === 0x09 || code === 0x0a || code === 0x0d;
    })
    .join('');
}

function lettreColonne(i: number): string {
  let n = i + 1;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function serieExcel(annee: number, mois: number, jour: number, h = 0, min = 0): number {
  return (Date.UTC(annee, mois - 1, jour, h, min) - Date.UTC(1899, 11, 30)) / 86_400_000;
}

/** Styles (index de cellXfs) : voir STYLES_XLSX. */
const S = {
  titre: 1,
  sousTitre: 2,
  entete: 3,
  texte: 4,
  entier: 5,
  decimal: 6,
  date: 7,
  dateHeure: 8,
  totalLibelle: 9,
  totalEntier: 10,
  totalDecimal: 11,
} as const;

const STYLES_XLSX = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="3"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy hh:mm"/><numFmt numFmtId="166" formatCode="#,##0.00"/></numFmts>
<fonts count="5">
<font><sz val="10"/><name val="Arial"/></font>
<font><b/><sz val="15"/><color rgb="FF0B1F3A"/><name val="Arial"/></font>
<font><sz val="10"/><color rgb="FF64748B"/><name val="Arial"/></font>
<font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Arial"/></font>
<font><b/><sz val="10"/><name val="Arial"/></font>
</fonts>
<fills count="4">
<fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF1D4ED8"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFEEF2F7"/><bgColor indexed="64"/></patternFill></fill>
</fills>
<borders count="3">
<border><left/><right/><top/><bottom/><diagonal/></border>
<border><left/><right/><top/><bottom style="thin"><color rgb="FFE2E8F0"/></bottom><diagonal/></border>
<border><left/><right/><top style="medium"><color rgb="FF1D4ED8"/></top><bottom/><diagonal/></border>
</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="12">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="3" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="3" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment vertical="top"/></xf>
<xf numFmtId="166" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment vertical="top"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="top"/></xf>
<xf numFmtId="165" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="top"/></xf>
<xf numFmtId="0" fontId="4" fillId="3" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="3" fontId="4" fillId="3" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="166" fontId="4" fillId="3" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

function celluleTexte(ref: string, texte: string, style: number): string {
  if (!texte) return `<c r="${ref}" s="${style}"/>`;
  return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xml(texte)}</t></is></c>`;
}

function celluleNombre(ref: string, n: number, style: number): string {
  return `<c r="${ref}" s="${style}"><v>${Number.isFinite(n) ? n : 0}</v></c>`;
}

function celluleExcel(ref: string, valeur: string, colonne: Colonne): string {
  const v = valeur.trim();
  if (colonne.type === 'nombre' && NOMBRE.test(v)) {
    return celluleNombre(ref, Number(v), colonne.decimales ? S.decimal : S.entier);
  }
  if (colonne.type === 'date') {
    const m = DATE_ISO.exec(v);
    if (m) return celluleNombre(ref, serieExcel(+m[1]!, +m[2]!, +m[3]!), S.date);
  }
  if (colonne.type === 'dateheure') {
    const m = DATE_HEURE_ISO.exec(v);
    if (m) return celluleNombre(ref, serieExcel(+m[1]!, +m[2]!, +m[3]!, +m[4]!, +m[5]!), S.dateHeure);
  }
  return celluleTexte(ref, texteAffiche(v, colonne), S.texte);
}

/** Largeur de colonne (en caractères) d'après le titre et les valeurs. */
function largeurs(section: Section): number[] {
  return section.colonnes.map((c, i) => {
    let max = Math.max(...c.libelle.split(' ').map((m) => m.length), Math.min(c.libelle.length, 18));
    for (const l of section.lignes.slice(0, 2000)) {
      max = Math.max(max, texteAffiche(l[i] ?? '', c).length);
    }
    return Math.min(60, Math.max(9, max + 2));
  });
}

/** Classeur Excel (.xlsx) d'une section, avec en-tête, filtres, volets figés et totaux. */
export function classeurXlsx(doc: DocumentExport, nomFeuille = 'Données'): Buffer {
  const section = doc.sections[0] ?? { colonnes: [], lignes: [] };
  const nbCol = Math.max(1, section.colonnes.length);
  const derniere = lettreColonne(nbCol - 1);
  const rangs: string[] = [];
  let r = 1;
  if (doc.logo) {
    rangs.push(`<row r="${r}" ht="48" customHeight="1"/>`);
    r++;
  }
  rangs.push(`<row r="${r}" ht="24" customHeight="1">${celluleTexte(`A${r}`, doc.titre, S.titre)}</row>`);
  r++;
  const infos = [
    doc.organisation,
    doc.sousTitre,
    `Édité le ${horodatage(doc.genereLe ?? new Date())}`,
    `${nombreFr(section.lignes.length, 0)} ligne${section.lignes.length > 1 ? 's' : ''}`,
  ].filter(Boolean) as string[];
  rangs.push(`<row r="${r}">${celluleTexte(`A${r}`, infos.join('  ·  '), S.sousTitre)}</row>`);
  r += 2;
  const ligneEntete = r;
  rangs.push(
    `<row r="${r}" ht="30" customHeight="1">${section.colonnes
      .map((c, i) => celluleTexte(`${lettreColonne(i)}${r}`, c.libelle, S.entete))
      .join('')}</row>`,
  );
  r++;
  const premiereDonnee = r;
  for (const l of section.lignes) {
    rangs.push(
      `<row r="${r}">${section.colonnes
        .map((c, i) => celluleExcel(`${lettreColonne(i)}${r}`, l[i] ?? '', c))
        .join('')}</row>`,
    );
    r++;
  }
  const tot = totaux(section);
  if (tot) {
    const derniereDonnee = r - 1;
    const premiereTexte = section.colonnes.findIndex((c) => !c.somme);
    rangs.push(
      `<row r="${r}">${section.colonnes
        .map((c, i) => {
          const ref = `${lettreColonne(i)}${r}`;
          if (c.somme) {
            const col = lettreColonne(i);
            return `<c r="${ref}" s="${c.decimales ? S.totalDecimal : S.totalEntier}"><f>SUM(${col}${premiereDonnee}:${col}${derniereDonnee})</f><v>${tot[i]}</v></c>`;
          }
          return celluleTexte(ref, i === Math.max(0, premiereTexte) ? 'Total' : '', S.totalLibelle);
        })
        .join('')}</row>`,
    );
  }
  const largeursCol = largeurs(section);
  const cols = largeursCol
    .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
    .join('');
  const filtre =
    section.lignes.length > 0
      ? `<autoFilter ref="A${ligneEntete}:${derniere}${ligneEntete + section.lignes.length}"/>`
      : '';
  const feuille = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
<dimension ref="A1:${derniere}${Math.max(r, 1)}"/>
<sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane ySplit="${ligneEntete}" topLeftCell="A${ligneEntete + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A${ligneEntete + 1}" sqref="A${ligneEntete + 1}"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="15"/>
<cols>${cols}</cols>
<sheetData>${rangs.join('')}</sheetData>
${filtre}
<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.6" header="0.3" footer="0.3"/>
<pageSetup paperSize="9" orientation="${nbCol >= 6 ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/>
<headerFooter><oddFooter>&amp;L${xml(doc.organisation)} · SIGP&amp;RPage &amp;P / &amp;N</oddFooter></headerFooter>
${doc.logo ? '<drawing r:id="rId1"/>' : ''}
</worksheet>`;

  const nomSur = xml(nomFeuille.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Données');
  const fichiers: { nom: string; contenu: Buffer }[] = [
    {
      nom: '[Content_Types].xml',
      contenu: Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Default Extension="png" ContentType="image/png"/>
<Default Extension="jpeg" ContentType="image/jpeg"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
${doc.logo ? '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>' : ''}
</Types>`),
    },
    {
      nom: '_rels/.rels',
      contenu: Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    },
    {
      nom: 'xl/workbook.xml',
      contenu: Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets><sheet name="${nomSur}" sheetId="1" r:id="rId1"/></sheets>
<definedNames>${
        section.lignes.length > 0
          ? `<definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'${nomSur.replaceAll("'", "''")}'!$A$${ligneEntete}:$${derniere}$${ligneEntete + section.lignes.length}</definedName>`
          : ''
      }<definedName name="_xlnm.Print_Titles" localSheetId="0">'${nomSur.replaceAll("'", "''")}'!$${ligneEntete}:$${ligneEntete}</definedName></definedNames>
</workbook>`),
    },
    {
      nom: 'xl/_rels/workbook.xml.rels',
      contenu: Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`),
    },
    { nom: 'xl/styles.xml', contenu: Buffer.from(STYLES_XLSX) },
    { nom: 'xl/worksheets/sheet1.xml', contenu: Buffer.from(feuille) },
  ];
  if (doc.logo) {
    const ext = doc.logo.typeMime === 'image/png' ? 'png' : 'jpeg';
    const { largeur, hauteur } = dimensionsImage(doc.logo);
    // Logo tenu dans 220 × 56 px (1 px = 9525 EMU).
    const echelle = Math.min(220 / largeur, 56 / hauteur, 1);
    const cx = Math.round(largeur * echelle * 9525);
    const cy = Math.round(hauteur * echelle * 9525);
    fichiers.push(
      {
        nom: 'xl/worksheets/_rels/sheet1.xml.rels',
        contenu: Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/></Relationships>`),
      },
      {
        nom: 'xl/drawings/drawing1.xml',
        contenu: Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<xdr:oneCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>38100</xdr:rowOff></xdr:from><xdr:ext cx="${cx}" cy="${cy}"/>
<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="Logo"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>
<xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>
<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic>
<xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>`),
      },
      {
        nom: 'xl/drawings/_rels/drawing1.xml.rels',
        contenu: Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/logo.${ext}"/></Relationships>`),
      },
      { nom: `xl/media/logo.${ext}`, contenu: doc.logo.octets },
    );
  }
  return zip(fichiers);
}

/** Largeur et hauteur en pixels d'un PNG ou d'un JPEG (sans bibliothèque d'image). */
export function dimensionsImage(logo: LogoOrganisation): { largeur: number; hauteur: number } {
  const b = logo.octets;
  if (logo.typeMime === 'image/png' && b.length > 24) {
    return { largeur: b.readUInt32BE(16) || 1, hauteur: b.readUInt32BE(20) || 1 };
  }
  // JPEG : premier segment SOF (C0 à CF, sauf C4, C8, CC).
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) {
      i++;
      continue;
    }
    const marqueur = b[i + 1]!;
    const longueur = b.readUInt16BE(i + 2);
    if (marqueur >= 0xc0 && marqueur <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marqueur)) {
      return { hauteur: b.readUInt16BE(i + 5) || 1, largeur: b.readUInt16BE(i + 7) || 1 };
    }
    i += 2 + longueur;
  }
  return { largeur: 300, hauteur: 100 };
}

/** Archive ZIP (méthode « deflate ») : un classeur .xlsx n'est rien d'autre. */
function zip(fichiers: { nom: string; contenu: Buffer }[]): Buffer {
  const morceaux: Buffer[] = [];
  const central: Buffer[] = [];
  let decalage = 0;
  for (const f of fichiers) {
    const nom = Buffer.from(f.nom, 'utf8');
    const compresse = deflateRawSync(f.contenu);
    const crc = crc32(f.contenu) >>> 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // noms en UTF-8
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0x21, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compresse.length, 18);
    local.writeUInt32LE(f.contenu.length, 22);
    local.writeUInt16LE(nom.length, 26);
    local.writeUInt16LE(0, 28);
    morceaux.push(local, nom, compresse);
    const entree = Buffer.alloc(46);
    entree.writeUInt32LE(0x02014b50, 0);
    entree.writeUInt16LE(20, 4);
    entree.writeUInt16LE(20, 6);
    entree.writeUInt16LE(0x0800, 8);
    entree.writeUInt16LE(8, 10);
    entree.writeUInt16LE(0, 12);
    entree.writeUInt16LE(0x21, 14);
    entree.writeUInt32LE(crc, 16);
    entree.writeUInt32LE(compresse.length, 20);
    entree.writeUInt32LE(f.contenu.length, 24);
    entree.writeUInt16LE(nom.length, 28);
    entree.writeUInt32LE(decalage, 42);
    central.push(entree, nom);
    decalage += local.length + nom.length + compresse.length;
  }
  const tailleCentral = central.reduce((s, b) => s + b.length, 0);
  const fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0);
  fin.writeUInt16LE(fichiers.length, 8);
  fin.writeUInt16LE(fichiers.length, 10);
  fin.writeUInt32LE(tailleCentral, 12);
  fin.writeUInt32LE(decalage, 16);
  return Buffer.concat([...morceaux, ...central, fin]);
}

// ---------------------------------------------------------------------------------------------
// PDF
// ---------------------------------------------------------------------------------------------

const BLEU = rgb(0.114, 0.306, 0.847);
const ENCRE = rgb(0.06, 0.09, 0.16);
const GRIS = rgb(0.39, 0.45, 0.55);
const TRAIT = rgb(0.886, 0.91, 0.94);
const ZEBRE = rgb(0.973, 0.98, 0.99);
const FOND_TOTAL = rgb(0.933, 0.949, 0.969);

const MARGE = 32;
const TAILLE = 8;
const INTERLIGNE = 10;
const PADDING = 4;
const MAX_LIGNES_CELLULE = 3;

/** Remplace les caractères que la police PDF standard ne sait pas écrire. */
function nettoyeur(police: PDFFont): (t: string) => string {
  const cache = new Map<string, string>();
  return (texte: string) =>
    Array.from(texte.replace(/[\u202f\u2009]/g, ' '))
      .map((c) => {
        let r = cache.get(c);
        if (r === undefined) {
          try {
            police.widthOfTextAtSize(c, 8);
            r = c;
          } catch {
            const sansAccent = c.normalize('NFD').replace(/\p{M}/gu, '');
            try {
              police.widthOfTextAtSize(sansAccent, 8);
              r = sansAccent;
            } catch {
              r = '?';
            }
          }
          cache.set(c, r);
        }
        return r;
      })
      .join('');
}

function couper(texte: string, police: PDFFont, taille: number, largeur: number, max: number): string[] {
  if (!texte) return [''];
  const lignes: string[] = [];
  for (const paragraphe of texte.split('\n')) {
    let courante = '';
    for (const mot of paragraphe.split(/\s+/)) {
      const essai = courante ? `${courante} ${mot}` : mot;
      if (police.widthOfTextAtSize(essai, taille) <= largeur) {
        courante = essai;
        continue;
      }
      if (courante) lignes.push(courante);
      // Mot plus long que la colonne : coupé par caractères.
      let reste = mot;
      while (police.widthOfTextAtSize(reste, taille) > largeur && reste.length > 1) {
        let n = reste.length - 1;
        while (n > 1 && police.widthOfTextAtSize(reste.slice(0, n), taille) > largeur) n--;
        lignes.push(reste.slice(0, n));
        reste = reste.slice(n);
      }
      courante = reste;
    }
    lignes.push(courante);
  }
  if (lignes.length > max) {
    const gardees = lignes.slice(0, max);
    let derniere = `${gardees[max - 1]}…`;
    while (derniere.length > 1 && police.widthOfTextAtSize(derniere, taille) > largeur) {
      derniere = `${derniere.slice(0, -2)}…`;
    }
    gardees[max - 1] = derniere;
    return gardees;
  }
  return lignes;
}

/** PDF en tableaux : en-tête avec logo, colonnes ajustées, pages numérotées, totaux. */
export async function documentPdf(doc: DocumentExport): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(doc.titre);
  pdf.setAuthor(doc.organisation);
  pdf.setCreator('SIGP');
  const police = await pdf.embedFont(StandardFonts.Helvetica);
  const gras = await pdf.embedFont(StandardFonts.HelveticaBold);
  const propre = nettoyeur(police);
  const propreGras = nettoyeur(gras);
  let logo: PDFImage | null = null;
  if (doc.logo) {
    try {
      logo =
        doc.logo.typeMime === 'image/png'
          ? await pdf.embedPng(doc.logo.octets)
          : await pdf.embedJpg(doc.logo.octets);
    } catch {
      logo = null;
    }
  }
  const maxColonnes = Math.max(1, ...doc.sections.map((s) => s.colonnes.length));
  const format: [number, number] = maxColonnes >= 6 ? [841.89, 595.28] : [595.28, 841.89];
  const [L, H] = format;
  const utile = L - 2 * MARGE;
  const genereLe = doc.genereLe ?? new Date();

  let page!: PDFPage;
  let y = 0;

  const nouvellePage = (premiere: boolean) => {
    page = pdf.addPage(format);
    y = H - MARGE;
    if (premiere) {
      let x = MARGE;
      if (logo) {
        const e = Math.min(130 / logo.width, 46 / logo.height, 1);
        const lw = logo.width * e;
        const lh = logo.height * e;
        page.drawImage(logo, { x: MARGE, y: y - lh, width: lw, height: lh });
        x = MARGE + lw + 14;
      }
      page.drawText(propreGras(doc.organisation), { x, y: y - 10, size: 10, font: gras, color: BLEU });
      page.drawText(propreGras(doc.titre), { x, y: y - 28, size: 15, font: gras, color: ENCRE });
      const infos = [doc.sousTitre, `Édité le ${horodatage(genereLe)}`].filter(Boolean).join('  ·  ');
      page.drawText(propre(infos), { x, y: y - 42, size: 8.5, font: police, color: GRIS });
      y -= 52;
    } else {
      page.drawText(propreGras(doc.titre), { x: MARGE, y: y - 9, size: 9, font: gras, color: ENCRE });
      const org = propre(doc.organisation);
      page.drawText(org, {
        x: L - MARGE - police.widthOfTextAtSize(org, 8),
        y: y - 9,
        size: 8,
        font: police,
        color: GRIS,
      });
      y -= 16;
    }
    page.drawLine({ start: { x: MARGE, y }, end: { x: L - MARGE, y }, thickness: 1.5, color: BLEU });
    y -= 10;
  };

  nouvellePage(true);

  for (const section of doc.sections) {
    const cols = section.colonnes;
    const lignesTexte = section.lignes.map((l) => cols.map((c, i) => propre(texteAffiche(l[i] ?? '', c))));
    const tot = totaux(section);
    const ligneTotal = tot
      ? cols.map((c, i) => {
          if (c.somme) return propre(nombreFr(tot[i] ?? 0, c.decimales));
          return i ===
            Math.max(
              0,
              cols.findIndex((x) => !x.somme),
            )
            ? 'Total'
            : '';
        })
      : null;
    const entetes = cols.map((c) => propreGras(c.libelle));

    // Largeurs : titre et contenu (90e centile), puis ajustées à la page.
    const souhaits = cols.map((c, i) => {
      const titre = Math.max(...entetes[i]!.split(' ').map((m) => gras.widthOfTextAtSize(m, TAILLE)));
      const mesures = lignesTexte
        .slice(0, 500)
        .map((l) => police.widthOfTextAtSize(l[i] ?? '', TAILLE))
        .sort((a, b) => a - b);
      const p90 = mesures.length ? mesures[Math.floor(mesures.length * 0.9)]! : 0;
      const totalLargeur = ligneTotal ? gras.widthOfTextAtSize(ligneTotal[i] ?? '', TAILLE) : 0;
      return Math.min(c.type === 'texte' ? 230 : 120, Math.max(titre, p90, totalLargeur, 28)) + 2 * PADDING;
    });
    const somme = souhaits.reduce((s, w) => s + w, 0);
    const largeursCol = souhaits.map((w) => (w * utile) / somme);
    const xs = largeursCol.reduce<number[]>((acc, w, i) => [...acc, (acc[i] ?? MARGE) + w], [MARGE]);

    const dessinerEntete = () => {
      const lignes = entetes.map((t, i) => couper(t, gras, TAILLE, largeursCol[i]! - 2 * PADDING, 2));
      const h = Math.max(...lignes.map((l) => l.length)) * INTERLIGNE + 2 * PADDING + 2;
      page.drawRectangle({ x: MARGE, y: y - h, width: utile, height: h, color: BLEU });
      lignes.forEach((ls, i) => {
        ls.forEach((t, k) => {
          const w = gras.widthOfTextAtSize(t, TAILLE);
          const x = cols[i]!.type === 'nombre' ? xs[i]! + largeursCol[i]! - PADDING - w : xs[i]! + PADDING;
          page.drawText(t, {
            x,
            y: y - PADDING - 8 - k * INTERLIGNE,
            size: TAILLE,
            font: gras,
            color: rgb(1, 1, 1),
          });
        });
      });
      y -= h;
    };

    const placeRestante = () => y - (MARGE + 18);

    if (section.titre) {
      if (placeRestante() < 60) nouvellePage(false);
      y -= 6;
      page.drawText(propreGras(section.titre), { x: MARGE, y: y - 10, size: 11, font: gras, color: ENCRE });
      y -= 18;
    }
    if (!cols.length) continue;
    if (placeRestante() < 40) nouvellePage(false);
    dessinerEntete();
    if (!lignesTexte.length) {
      page.drawText(propre('Aucune donnée.'), {
        x: MARGE + PADDING,
        y: y - 14,
        size: 9,
        font: police,
        color: GRIS,
      });
      y -= 24;
      continue;
    }

    const dessinerLigne = (valeurs: string[], index: number, estTotal: boolean) => {
      const f = estTotal ? gras : police;
      const contenus = valeurs.map((t, i) =>
        cols[i]!.type === 'nombre' || cols[i]!.type === 'date'
          ? [t]
          : couper(t, f, TAILLE, largeursCol[i]! - 2 * PADDING, MAX_LIGNES_CELLULE),
      );
      const h = Math.max(...contenus.map((l) => l.length)) * INTERLIGNE + 2 * PADDING;
      if (placeRestante() < h) {
        nouvellePage(false);
        dessinerEntete();
      }
      if (estTotal) {
        page.drawRectangle({ x: MARGE, y: y - h, width: utile, height: h, color: FOND_TOTAL });
        page.drawLine({ start: { x: MARGE, y }, end: { x: L - MARGE, y }, thickness: 1.2, color: BLEU });
      } else if (index % 2 === 1) {
        page.drawRectangle({ x: MARGE, y: y - h, width: utile, height: h, color: ZEBRE });
      }
      contenus.forEach((ls, i) => {
        ls.forEach((t, k) => {
          const w = f.widthOfTextAtSize(t, TAILLE);
          const droite = cols[i]!.type === 'nombre';
          const x = droite ? xs[i]! + largeursCol[i]! - PADDING - w : xs[i]! + PADDING;
          page.drawText(t, { x, y: y - PADDING - 7 - k * INTERLIGNE, size: TAILLE, font: f, color: ENCRE });
        });
      });
      y -= h;
      if (!estTotal) {
        page.drawLine({ start: { x: MARGE, y }, end: { x: L - MARGE, y }, thickness: 0.4, color: TRAIT });
      }
    };

    lignesTexte.forEach((l, i) => dessinerLigne(l, i, false));
    if (ligneTotal) dessinerLigne(ligneTotal, 0, true);
    y -= 14;
  }

  // Pied de page : auteur, date, numéro de page.
  const pages = pdf.getPages();
  const pied = propre(`${doc.organisation} · Édité par SIGP le ${horodatage(genereLe)}`);
  pages.forEach((p, i) => {
    p.drawText(pied, { x: MARGE, y: MARGE - 14, size: 7.5, font: police, color: GRIS });
    const num = `Page ${i + 1} / ${pages.length}`;
    p.drawText(num, {
      x: L - MARGE - police.widthOfTextAtSize(num, 7.5),
      y: MARGE - 14,
      size: 7.5,
      font: police,
      color: GRIS,
    });
  });
  return Buffer.from(await pdf.save());
}
