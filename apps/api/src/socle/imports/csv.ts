/** Analyse un CSV texte (séparateur `;` ou `,`, en-tête obligatoire). */

export interface LigneCsv {
  numero: number;
  valeurs: Record<string, string>;
}

export function analyserCsv(contenu: string): { colonnes: string[]; lignes: LigneCsv[] } {
  const lignesBrutes = contenu
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.length > 0);
  if (lignesBrutes.length === 0) {
    return { colonnes: [], lignes: [] };
  }
  const separateur = lignesBrutes[0]!.includes(';') ? ';' : ',';
  const colonnes = decouper(lignesBrutes[0]!, separateur).map((c) => normaliserCle(c));
  const lignes: LigneCsv[] = [];
  for (let i = 1; i < lignesBrutes.length; i += 1) {
    const cellules = decouper(lignesBrutes[i]!, separateur);
    const valeurs: Record<string, string> = {};
    for (let c = 0; c < colonnes.length; c += 1) {
      valeurs[colonnes[c]!] = (cellules[c] ?? '').trim();
    }
    lignes.push({ numero: i + 1, valeurs });
  }
  return { colonnes, lignes };
}

function normaliserCle(valeur: string): string {
  return valeur
    .trim()
    .replace(/^"|"$/g, '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

function decouper(ligne: string, separateur: string): string[] {
  const cellules: string[] = [];
  let courant = '';
  let dansGuillemets = false;
  for (let i = 0; i < ligne.length; i += 1) {
    const car = ligne[i]!;
    if (car === '"') {
      if (dansGuillemets && ligne[i + 1] === '"') {
        courant += '"';
        i += 1;
      } else {
        dansGuillemets = !dansGuillemets;
      }
    } else if (car === separateur && !dansGuillemets) {
      cellules.push(courant);
      courant = '';
    } else {
      courant += car;
    }
  }
  cellules.push(courant);
  return cellules.map((c) => c.replace(/^"|"$/g, '').trim());
}

export function champ(valeurs: Record<string, string>, ...alias: string[]): string {
  for (const a of alias) {
    const cle = a
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '');
    if (valeurs[cle] !== undefined && valeurs[cle] !== '') return valeurs[cle]!;
  }
  return '';
}
