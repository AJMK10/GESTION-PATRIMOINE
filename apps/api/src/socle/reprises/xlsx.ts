/**
 * Lecteur minimal de classeur Excel (.xlsx) sans dépendance : un .xlsx est une archive ZIP de
 * fichiers XML. On lit la feuille la plus remplie et on renvoie ses cellules en texte.
 * Les dates Excel restent des numéros de série (convertis ensuite par normaliserDate).
 */
import { inflateRawSync } from 'node:zlib';

/** Fichiers de l'archive ZIP (nom → contenu décompressé), filtrés par `garder`. */
function lireZip(archive: Buffer, garder: (nom: string) => boolean): Map<string, Buffer> {
  // Fin du répertoire central : signature 0x06054b50, cherchée depuis la fin.
  let fin = -1;
  for (let i = archive.length - 22; i >= Math.max(0, archive.length - 65_557); i -= 1) {
    if (archive.readUInt32LE(i) === 0x06054b50) {
      fin = i;
      break;
    }
  }
  if (fin < 0) throw new Error('archive ZIP invalide');
  const nbEntrees = archive.readUInt16LE(fin + 10);
  let p = archive.readUInt32LE(fin + 16);
  const fichiers = new Map<string, Buffer>();
  for (let n = 0; n < nbEntrees; n += 1) {
    if (archive.readUInt32LE(p) !== 0x02014b50) throw new Error('répertoire ZIP invalide');
    const methode = archive.readUInt16LE(p + 10);
    const tailleCompressee = archive.readUInt32LE(p + 20);
    const longueurNom = archive.readUInt16LE(p + 28);
    const longueurExtra = archive.readUInt16LE(p + 30);
    const longueurCommentaire = archive.readUInt16LE(p + 32);
    const decalageLocal = archive.readUInt32LE(p + 42);
    const nom = archive.toString('utf8', p + 46, p + 46 + longueurNom);
    p += 46 + longueurNom + longueurExtra + longueurCommentaire;
    if (!garder(nom)) continue;
    const debut =
      decalageLocal +
      30 +
      archive.readUInt16LE(decalageLocal + 26) +
      archive.readUInt16LE(decalageLocal + 28);
    const donnees = archive.subarray(debut, debut + tailleCompressee);
    fichiers.set(nom, methode === 8 ? inflateRawSync(donnees) : Buffer.from(donnees));
  }
  return fichiers;
}

function decoderXml(t: string): string {
  return t
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&');
}

/** Texte de toutes les balises <t> d'un fragment (texte enrichi compris). */
function textes(fragment: string): string {
  let r = '';
  for (const m of fragment.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) r += decoderXml(m[1]!);
  return r;
}

/** « BC12 » → 54 (index de colonne, à partir de 0). */
function indexColonne(reference: string): number {
  let n = 0;
  for (const car of reference.replace(/\d+$/, '')) n = n * 26 + (car.charCodeAt(0) - 64);
  return n - 1;
}

export function lireXlsx(fichier: Buffer): { numero: number; cellules: string[] }[] {
  const fichiers = lireZip(
    fichier,
    (nom) => nom === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(nom),
  );
  const partages: string[] = [];
  const sst = fichiers.get('xl/sharedStrings.xml')?.toString('utf8') ?? '';
  for (const m of sst.matchAll(/<si>([\s\S]*?)<\/si>/g)) partages.push(textes(m[1]!));

  let meilleure: { numero: number; cellules: string[] }[] = [];
  for (const [nom, contenu] of fichiers) {
    if (!nom.startsWith('xl/worksheets/')) continue;
    const xml = contenu.toString('utf8');
    const rangs: { numero: number; cellules: string[] }[] = [];
    for (const r of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const numero = Number(/\br="(\d+)"/.exec(r[1]!)?.[1] ?? rangs.length + 1);
      const cellules: string[] = [];
      for (const c of (r[2] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attributs = c[1]!;
        const interieur = c[2] ?? '';
        const ref = /\br="([A-Z]+\d+)"/.exec(attributs)?.[1];
        const col = ref ? indexColonne(ref) : cellules.length;
        const type = /\bt="(\w+)"/.exec(attributs)?.[1];
        const v = /<v>([\s\S]*?)<\/v>/.exec(interieur)?.[1];
        let texte = '';
        if (type === 's' && v !== undefined) texte = partages[Number(v)] ?? '';
        else if (type === 'inlineStr') texte = textes(interieur);
        else if (v !== undefined) texte = decoderXml(v);
        cellules[col] = texte;
      }
      if (cellules.some((x) => x && x.trim())) {
        rangs.push({ numero, cellules: Array.from(cellules, (x) => x ?? '') });
      }
    }
    if (rangs.length > meilleure.length) meilleure = rangs;
  }
  return meilleure;
}
