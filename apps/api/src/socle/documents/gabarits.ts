import { createHash } from 'node:crypto';

import { ErreurMetier } from '@sigp/shared-kernel';

/**
 * Modèles de documents personnalisables (WKF-04, F-WKF-03, US-093).
 *
 * Langage volontairement minimal, sans code exécutable :
 *   {{chemin.champ}}              valeur échappée (HTML) ;
 *   {{#chemin}} … {{/chemin}}     liste : répété pour chaque élément ; objet ou valeur vraie : affiché une fois ;
 *   {{^chemin}} … {{/chemin}}     affiché si la valeur est vide, fausse ou absente.
 * Dans une section, les champs de l'élément courant s'écrivent sans préfixe ({{code}} dans {{#biens}}).
 */

export type Valeur = string | number | boolean | null | undefined | Donnees | Donnees[];
export interface Donnees {
  [cle: string]: Valeur;
}

type Noeud =
  | { type: 'texte'; valeur: string }
  | { type: 'variable'; chemin: string }
  | { type: 'section'; chemin: string; inverse: boolean; enfants: Noeud[] };

const BALISE = /\{\{\s*([#^/]?)\s*([A-Za-z_][\w.]*)\s*\}\}/g;

/** Contenu actif interdit dans un gabarit (le rendu s'affiche dans le navigateur des utilisateurs). */
const INTERDITS: { motif: RegExp; libelle: string }[] = [
  {
    motif: /<\s*(script|iframe|object|embed|link|meta|base|form|frame|frameset|applet)\b/i,
    libelle: 'balise active',
  },
  { motif: /\son[a-z]+\s*=/i, libelle: 'gestionnaire d’événement (on…=)' },
  { motif: /(javascript|vbscript)\s*:/i, libelle: 'lien javascript:' },
  { motif: /expression\s*\(|@import/i, libelle: 'CSS actif' },
];

export const TAILLE_MAX_GABARIT = 100_000;

function analyser(gabarit: string): Noeud[] {
  const racine: Noeud[] = [];
  const pile: { chemin: string; enfants: Noeud[] }[] = [{ chemin: '', enfants: racine }];
  let curseur = 0;
  for (const m of gabarit.matchAll(BALISE)) {
    const courant = pile[pile.length - 1]!;
    if (m.index! > curseur) courant.enfants.push({ type: 'texte', valeur: gabarit.slice(curseur, m.index) });
    curseur = m.index! + m[0].length;
    const [, signe, chemin] = m as unknown as [string, string, string];
    if (signe === '#' || signe === '^') {
      const section: Noeud = { type: 'section', chemin, inverse: signe === '^', enfants: [] };
      courant.enfants.push(section);
      pile.push({ chemin, enfants: section.enfants });
    } else if (signe === '/') {
      if (pile.length === 1 || courant.chemin !== chemin) {
        throw new ErreurMetier(
          'REQUETE_INVALIDE',
          `Gabarit : fermeture {{/${chemin}}} sans ouverture correspondante.`,
        );
      }
      pile.pop();
    } else {
      courant.enfants.push({ type: 'variable', chemin });
    }
  }
  if (pile.length > 1) {
    throw new ErreurMetier(
      'REQUETE_INVALIDE',
      `Gabarit : section {{#${pile[pile.length - 1]!.chemin}}} non fermée.`,
    );
  }
  if (curseur < gabarit.length) racine.push({ type: 'texte', valeur: gabarit.slice(curseur) });
  return racine;
}

export function echapperHtml(v: string): string {
  return v.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
}

function chercher(portees: Valeur[], chemin: string): Valeur {
  const [tete, ...suite] = chemin.split('.');
  for (let i = portees.length - 1; i >= 0; i -= 1) {
    const p = portees[i];
    if (p && typeof p === 'object' && !Array.isArray(p) && tete! in p) {
      let v: Valeur = p[tete!];
      for (const cle of suite) {
        v = v && typeof v === 'object' && !Array.isArray(v) ? v[cle] : undefined;
      }
      return v;
    }
  }
  return undefined;
}

function vide(v: Valeur): boolean {
  return v === undefined || v === null || v === false || v === '' || (Array.isArray(v) && v.length === 0);
}

function rendreNoeuds(noeuds: Noeud[], portees: Valeur[]): string {
  let sortie = '';
  for (const n of noeuds) {
    if (n.type === 'texte') sortie += n.valeur;
    else if (n.type === 'variable') {
      const v = chercher(portees, n.chemin);
      if (v !== undefined && v !== null && typeof v !== 'object') sortie += echapperHtml(String(v));
    } else {
      const v = chercher(portees, n.chemin);
      if (n.inverse) {
        if (vide(v)) sortie += rendreNoeuds(n.enfants, portees);
      } else if (Array.isArray(v)) {
        for (const element of v) sortie += rendreNoeuds(n.enfants, [...portees, element]);
      } else if (!vide(v)) {
        sortie += rendreNoeuds(n.enfants, typeof v === 'object' ? [...portees, v] : portees);
      }
    }
  }
  return sortie;
}

/** Rendu d'un gabarit (le gabarit doit avoir été contrôlé par controlerGabarit). */
export function rendreGabarit(gabarit: string, donnees: Donnees): string {
  return rendreNoeuds(analyser(gabarit), [donnees]);
}

/**
 * Contrôle d'un gabarit avant enregistrement : syntaxe, contenu actif interdit et variables connues
 * du type de document. Lève REQUETE_INVALIDE avec la liste des erreurs.
 */
export function controlerGabarit(gabarit: string, variables: readonly string[]): void {
  if (gabarit.length > TAILLE_MAX_GABARIT) {
    throw new ErreurMetier(
      'REQUETE_INVALIDE',
      `Gabarit trop long (${TAILLE_MAX_GABARIT} caractères au plus).`,
    );
  }
  const erreurs: { champ: string; code: string; message: string }[] = [];
  for (const { motif, libelle } of INTERDITS) {
    if (motif.test(gabarit))
      erreurs.push({ champ: 'gabarit', code: 'CONTENU_INTERDIT', message: `Interdit : ${libelle}.` });
  }
  const connues = new Set(variables);
  const parcourir = (noeuds: Noeud[], sections: string[]): void => {
    for (const n of noeuds) {
      if (n.type === 'texte') continue;
      const valide = connues.has(n.chemin) || sections.some((s) => connues.has(`${s}.${n.chemin}`));
      if (!valide) {
        erreurs.push({
          champ: 'gabarit',
          code: 'VARIABLE_INCONNUE',
          message: `Variable inconnue : {{${n.chemin}}}.`,
        });
      }
      if (n.type === 'section') parcourir(n.enfants, [...sections, n.chemin]);
    }
  };
  parcourir(analyser(gabarit), []);
  if (erreurs.length > 0) {
    const uniques = [...new Map(erreurs.map((e) => [e.message, e])).values()];
    throw new ErreurMetier('REQUETE_INVALIDE', uniques.map((e) => e.message).join(' '), { erreurs: uniques });
  }
}

/** Empreinte SHA-256 du contenu signé (rendu sans bloc de signatures, sans horodatage). */
export function empreinteContenu(contenu: string): string {
  return createHash('sha256').update(contenu, 'utf8').digest('hex');
}

const STYLE_A4 = `
@page { size: A4; margin: 18mm 16mm 20mm; }
* { box-sizing: border-box; }
body { font-family: "Segoe UI", Arial, sans-serif; color: #1f2937; font-size: 11pt; line-height: 1.45; margin: 0; }
.document { max-width: 178mm; margin: 0 auto; padding: 8mm 0; }
.entete { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #1f2937; padding-bottom: 8px; margin-bottom: 18px; }
.entete .ref { text-align: right; font-size: 10pt; }
h1 { font-size: 16pt; text-align: center; margin: 12px 0 18px; text-transform: uppercase; letter-spacing: .04em; }
h2 { font-size: 12pt; margin: 16px 0 6px; }
h3 { font-size: 10.5pt; margin: 0 0 6px; }
table { width: 100%; border-collapse: collapse; margin: 10px 0; font-size: 10pt; }
th, td { border: 1px solid #9ca3af; padding: 5px 6px; text-align: left; vertical-align: top; }
th { background: #f3f4f6; }
.signatures { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-top: 26px; }
.signatures > div { border: 1px solid #9ca3af; min-height: 32mm; padding: 8px; }
.signe { color: #065f46; font-size: 9.5pt; }
.a-signer { color: #6b7280; }
.mentions { font-size: 8.5pt; color: #6b7280; margin-top: 18px; }
.logo-organisation { max-width: 178mm; margin: 0 auto 6px; padding-top: 8mm; }
.logo-organisation img { max-height: 18mm; max-width: 60mm; object-fit: contain; display: block; }
.logo-organisation + .document { padding-top: 2mm; }
.sigp-pied { max-width: 178mm; margin: 18px auto 0; border-top: 1px solid #d1d5db; padding-top: 6px; font-size: 8pt; color: #6b7280; }
@media print { .sigp-pied { position: fixed; bottom: 0; left: 0; right: 0; } }
`;

/** Document HTML imprimable (A4) : corps rendu + pied de page de traçabilité. */
export function envelopper(p: {
  titre: string;
  corps: string;
  empreinte: string;
  modele: string;
  genereLe: Date;
  /** Logo de l'organisation (image « data: » PNG ou JPEG), imprimé en tête du document. */
  logo?: string | null;
}): string {
  const horodatage = p.genereLe.toLocaleString('fr-FR', { timeZone: 'Africa/Abidjan' });
  const logo =
    p.logo && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(p.logo)
      ? `<header class="logo-organisation"><img src="${p.logo}" alt="Logo de l’organisation"></header>`
      : '';
  return `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><title>${echapperHtml(p.titre)}</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
<style>${STYLE_A4}</style></head>
<body>${logo}<main class="document">${p.corps}</main>
<footer class="sigp-pied">Document généré par SIGP le ${echapperHtml(horodatage)} — modèle ${echapperHtml(p.modele)} — empreinte SHA-256 du contenu : ${p.empreinte}</footer>
</body></html>`;
}
