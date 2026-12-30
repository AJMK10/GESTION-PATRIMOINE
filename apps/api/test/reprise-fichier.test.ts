import { deflateRawSync } from 'node:zlib';

import { describe, expect, it } from 'vitest';

import { trouverCategorie, trouverLieu } from '../src/socle/reprises/correspondances.js';
import {
  associerColonnes,
  lireFichierReprise,
  normaliserDate,
  normaliserMontant,
} from '../src/socle/reprises/lecture-fichier.js';

/** Archive ZIP minimale (méthode deflate) pour fabriquer un .xlsx de test. */
function zip(fichiers: Record<string, string>): Buffer {
  const locaux: Buffer[] = [];
  const centraux: Buffer[] = [];
  let decalage = 0;
  for (const [nom, contenu] of Object.entries(fichiers)) {
    const brut = Buffer.from(contenu, 'utf8');
    const comp = deflateRawSync(brut);
    const n = Buffer.from(nom, 'utf8');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(brut.length, 22);
    local.writeUInt16LE(n.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(comp.length, 20);
    central.writeUInt32LE(brut.length, 24);
    central.writeUInt16LE(n.length, 28);
    central.writeUInt32LE(decalage, 42);
    locaux.push(local, n, comp);
    centraux.push(central, n);
    decalage += 30 + n.length + comp.length;
  }
  const cd = Buffer.concat(centraux);
  const fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0);
  fin.writeUInt16LE(Object.keys(fichiers).length, 8);
  fin.writeUInt16LE(Object.keys(fichiers).length, 10);
  fin.writeUInt32LE(cd.length, 12);
  fin.writeUInt32LE(decalage, 16);
  return Buffer.concat([...locaux, cd, fin]);
}

const CATEGORIES = [
  { id: '1', code: 'INFO', libelle: 'Matériel informatique' },
  { id: '2', code: 'MOB', libelle: 'Mobilier' },
  { id: '3', code: 'CLIM', libelle: 'Climatiseurs et groupes électrogènes' },
  { id: '4', code: 'VEH', libelle: 'Véhicules' },
  { id: '5', code: 'TEL', libelle: 'Téléphones et tablettes' },
  { id: '6', code: 'DIV', libelle: 'Autres équipements' },
];

describe('import des biens depuis le fichier du client', () => {
  it('reconnaît les colonnes sous leurs noms courants', () => {
    const a = associerColonnes([
      'N° inventaire',
      'Désignation',
      'Famille',
      'Emplacement',
      "Date d'achat",
      "Prix d'achat (FCFA)",
    ]);
    expect(a).toEqual({
      ancienCode: 0,
      libelle: 1,
      categorie: 2,
      localisation: 3,
      dateAcquisition: 4,
      valeur: 5,
    });
  });

  it('reconnaît aussi les en-têtes plus rares (dénomination, service, valeur brute…)', () => {
    const a = associerColonnes([
      'Dénomination',
      'Sous-catégorie',
      'Service',
      'N° d’inventaire',
      'Date de mise en service',
      'Valeur brute',
      'Situation',
    ]);
    expect(a).toEqual({
      libelle: 0,
      categorie: 1,
      localisation: 2,
      ancienCode: 3,
      dateAcquisition: 4,
      valeur: 5,
      statut: 6,
    });
  });

  it('remet les dates et les montants au bon format', () => {
    expect(normaliserDate('15/06/2025')).toBe('2025-06-15');
    expect(normaliserDate('2021')).toBe('2021-01-01');
    expect(normaliserDate('45823')).toBe('2025-06-15');
    expect(normaliserDate('31/02/2025')).toBeNull();
    expect(normaliserMontant('250 000 FCFA')).toBe('250000');
    expect(normaliserMontant('95.000')).toBe('95000');
    expect(normaliserMontant('1.234,50')).toBe('1234.5');
    expect(normaliserMontant('250,000')).toBe('250000');
  });

  it('trouve la catégorie par son nom, ou à partir du nom du bien', () => {
    expect(trouverCategorie(CATEGORIES, 'MOB', null).categorie?.code).toBe('MOB');
    expect(trouverCategorie(CATEGORIES, 'Informatique', null).categorie?.code).toBe('INFO');
    expect(trouverCategorie(CATEGORIES, 'Mobiliers', null).categorie?.code).toBe('MOB');
    expect(trouverCategorie(CATEGORIES, '', 'Table de réunion').categorie?.code).toBe('MOB');
    expect(trouverCategorie(CATEGORIES, null, 'Automobile Toyota').categorie?.code).toBe('VEH');
    expect(trouverCategorie(CATEGORIES, null, 'Bouilloire').categorie?.code).toBe('DIV');
  });

  it('prévoit de créer une catégorie inconnue sur le modèle comptable le plus proche', () => {
    const clim = trouverCategorie(CATEGORIES, 'Climatisation', 'Climatiseur split 1,5 CV');
    expect(clim.categorie).toBeUndefined();
    expect(clim.aCreer).toBe('Climatisation');
    expect(clim.modele?.code).toBe('CLIM');
    expect(trouverCategorie(CATEGORIES, 'Divers', 'Bouilloire').modele?.code).toBe('DIV');
  });

  it('ne confond pas deux lieux qui partagent un mot', () => {
    const lieux = [{ id: '1', code: 'A-101', libelle: 'Bureau 101' }];
    expect(trouverLieu(lieux, 'Bureau du DG')).toBeUndefined();
    expect(trouverLieu(lieux, 'bureau 101')?.code).toBe('A-101');
  });

  it('lit un classeur Excel avec un titre au-dessus du tableau', async () => {
    const feuille = `<worksheet><sheetData>
      <row r="1"><c r="A1" t="s"><v>0</v></c></row>
      <row r="3"><c r="A3" t="s"><v>1</v></c><c r="B3" t="s"><v>2</v></c><c r="C3" t="s"><v>3</v></c></row>
      <row r="4"><c r="A4" t="inlineStr"><is><t>Ordinateur &amp; écran</t></is></c><c r="B4"><v>45823</v></c><c r="C4"><v>650000</v></c></row>
    </sheetData></worksheet>`;
    const partages = `<sst><si><t>INVENTAIRE 2025</t></si><si><t>Désignation</t></si><si><t>Date d'achat</t></si><si><r><t>Valeur</t></r><r><t> (FCFA)</t></r></si></sst>`;
    const { lignes, colonnesReconnues } = await lireFichierReprise(
      zip({ 'xl/worksheets/sheet1.xml': feuille, 'xl/sharedStrings.xml': partages }),
      'biens.xlsx',
    );
    expect(colonnesReconnues.sort()).toEqual(['dateAcquisition', 'libelle', 'valeur']);
    expect(lignes).toEqual([
      { numero: 4, champs: { libelle: 'Ordinateur & écran', dateAcquisition: '45823', valeur: '650000' } },
    ]);
  });

  it('lit un CSV Excel en Windows-1252 avec point-virgule', async () => {
    const csv = Buffer.from('Désignation;Catégorie\r\nChaise;Mobilier\r\n', 'latin1');
    const { lignes } = await lireFichierReprise(csv, 'biens.csv');
    expect(lignes[0]!.champs).toEqual({ libelle: 'Chaise', categorie: 'Mobilier' });
  });
});
