import { inflateRawSync } from 'node:zlib';

import { ErreurMetier } from '@sigp/shared-kernel';

import { analyserCsv, type LigneCsv } from './csv.js';

/** Convertit CSV / SpreadsheetML / XLSX (OOXML) en lignes tabulaires. */
export function analyserTableau(
  fichier: Buffer,
  nomFichier: string,
): { colonnes: string[]; lignes: LigneCsv[] } {
  const nom = nomFichier.toLowerCase();
  if (nom.endsWith('.csv') || nom.endsWith('.txt')) {
    return analyserCsv(fichier.toString('utf8'));
  }
  if (nom.endsWith('.xls') || nom.endsWith('.xlsx') || nom.endsWith('.xml')) {
    const texte = fichier.toString('utf8');
    if (texte.includes('Workbook') && texte.includes('ss:Type')) {
      return analyserSpreadsheetMl(texte);
    }
    if (fichier[0] === 0x50 && fichier[1] === 0x4b) {
      return analyserXlsxZip(fichier);
    }
    // Tentative CSV si l’extension est trompeuse.
    if (texte.includes(';') || texte.includes(',')) {
      return analyserCsv(texte);
    }
  }
  throw new ErreurMetier(
    'FICHIER_REFUSE',
    'Formats acceptés : CSV, SpreadsheetML (.xls/.xml) ou XLSX (OOXML).',
  );
}

function analyserSpreadsheetMl(xml: string): { colonnes: string[]; lignes: LigneCsv[] } {
  const rows = [...xml.matchAll(/<Row\b[^>]*>([\s\S]*?)<\/Row>/gi)].map((m) => m[1] ?? '');
  if (rows.length === 0) {
    throw new ErreurMetier('FICHIER_REFUSE', 'Aucune ligne détectée dans le classeur.');
  }
  const cellules = (rowXml: string) =>
    [...rowXml.matchAll(/<Data\b[^>]*>([\s\S]*?)<\/Data>/gi)].map((m) => decoderXml((m[1] ?? '').trim()));
  const enTete = cellules(rows[0]!);
  const colonnes = enTete.map((c) => normaliserCle(c));
  const lignes: LigneCsv[] = [];
  for (let i = 1; i < rows.length; i++) {
    const vals = cellules(rows[i]!);
    if (vals.every((v) => !v)) continue;
    const valeurs: Record<string, string> = {};
    for (let c = 0; c < colonnes.length; c++) {
      valeurs[colonnes[c]!] = vals[c] ?? '';
    }
    lignes.push({ numero: i + 1, valeurs });
  }
  return { colonnes, lignes };
}

function analyserXlsxZip(fichier: Buffer): { colonnes: string[]; lignes: LigneCsv[] } {
  const fichiers = extraireZip(fichier);
  const shared = fichiers.get('xl/sharedStrings.xml')?.toString('utf8') ?? '';
  const sheet =
    fichiers.get('xl/worksheets/sheet1.xml')?.toString('utf8') ??
    [...fichiers.entries()]
      .find(([k]) => k.startsWith('xl/worksheets/sheet') && k.endsWith('.xml'))?.[1]
      ?.toString('utf8');
  if (!sheet) {
    throw new ErreurMetier('FICHIER_REFUSE', 'Feuille sheet1 introuvable dans le XLSX.');
  }
  const sharedStrings = [...shared.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/gi)].map((m) => {
    const texts = [...(m[1] ?? '').matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/gi)].map((t) =>
      decoderXml(t[1] ?? ''),
    );
    return texts.join('');
  });

  const rowsXml = [...sheet.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/gi)];
  if (rowsXml.length === 0) {
    throw new ErreurMetier('FICHIER_REFUSE', 'Aucune ligne dans la feuille XLSX.');
  }
  const lireLigne = (rowXml: string): string[] => {
    const cells = [...rowXml.matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>|<c\b([^>]*)\/>/gi)];
    const map = new Map<number, string>();
    let maxCol = -1;
    for (const cell of cells) {
      const attrs = cell[1] ?? cell[3] ?? '';
      const corps = cell[2] ?? '';
      const ref = /r="([A-Z]+)\d+"/i.exec(attrs)?.[1] ?? '';
      const col = ref ? colonneExcel(ref) : maxCol + 1;
      maxCol = Math.max(maxCol, col);
      const type = /t="([^"]+)"/.exec(attrs)?.[1];
      const v = /<v>([\s\S]*?)<\/v>/i.exec(corps)?.[1] ?? '';
      if (type === 's') {
        map.set(col, sharedStrings[Number(v)] ?? '');
      } else if (type === 'inlineStr') {
        const t = /<t\b[^>]*>([\s\S]*?)<\/t>/i.exec(corps)?.[1] ?? '';
        map.set(col, decoderXml(t));
      } else {
        map.set(col, decoderXml(v));
      }
    }
    const out: string[] = [];
    for (let i = 0; i <= maxCol; i++) out.push(map.get(i) ?? '');
    return out;
  };

  const enTete = lireLigne(rowsXml[0]![1] ?? rowsXml[0]![0] ?? '');
  // rowsXml match groups: full match; for <row>...</row> group 1 is inner
  const premiere = lireLigne(
    rowsXml[0]![0]!.replace(/^<row\b[^>]*>/i, '').replace(/<\/row>$/i, '') || rowsXml[0]![1] || '',
  );
  const colonnesSource = enTete.length ? enTete : premiere;
  // Fix: use inner content properly
  const cellulesLigne = (full: string) => {
    const inner = /<row\b[^>]*>([\s\S]*?)<\/row>/i.exec(full)?.[1] ?? full;
    return lireLigne(inner);
  };
  const header = cellulesLigne(rowsXml[0]![0]!);
  const colonnes = header.map((c) => normaliserCle(c));
  const lignes: LigneCsv[] = [];
  for (let i = 1; i < rowsXml.length; i++) {
    const vals = cellulesLigne(rowsXml[i]![0]!);
    if (vals.every((v) => !v)) continue;
    const valeurs: Record<string, string> = {};
    for (let c = 0; c < colonnes.length; c++) {
      valeurs[colonnes[c]!] = vals[c] ?? '';
    }
    lignes.push({ numero: i + 1, valeurs });
  }
  void colonnesSource;
  return { colonnes, lignes };
}

function colonneExcel(ref: string): number {
  let n = 0;
  for (const car of ref.toUpperCase()) {
    n = n * 26 + (car.charCodeAt(0) - 64);
  }
  return n - 1;
}

function extraireZip(buf: Buffer): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  let offset = 0;
  while (offset + 30 <= buf.length) {
    if (buf.readUInt32LE(offset) !== 0x04034b50) break;
    const method = buf.readUInt16LE(offset + 8);
    const compSize = buf.readUInt32LE(offset + 18);
    const uncompSize = buf.readUInt32LE(offset + 22);
    const nameLen = buf.readUInt16LE(offset + 26);
    const extraLen = buf.readUInt16LE(offset + 28);
    const name = buf.subarray(offset + 30, offset + 30 + nameLen).toString('utf8');
    const dataStart = offset + 30 + nameLen + extraLen;
    const data = buf.subarray(dataStart, dataStart + compSize);
    let contenu: Buffer;
    if (method === 0) contenu = Buffer.from(data);
    else if (method === 8) contenu = inflateRawSync(data);
    else {
      offset = dataStart + compSize;
      continue;
    }
    if (uncompSize && contenu.length !== uncompSize && method === 0) {
      /* ignore size mismatch for store */
    }
    out.set(name.replace(/\\/g, '/'), contenu);
    offset = dataStart + compSize;
  }
  return out;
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

function decoderXml(valeur: string): string {
  return valeur
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}
