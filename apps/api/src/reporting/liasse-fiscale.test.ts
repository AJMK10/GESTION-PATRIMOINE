import { describe, expect, it } from 'vitest';

import {
  calculerNote3A,
  calculerNote3C,
  calculerNote3D,
  centimes,
  type LigneBienLiasse,
  montant,
  note3ACsv,
  posteSyscohada,
} from './liasse-fiscale.js';

const DEBUT = '2026-01-01';
const FIN = '2026-12-31';

function bien(partiel: Partial<LigneBienLiasse>): LigneBienLiasse {
  return {
    compte: '2441',
    code_bien: 'B-001',
    libelle: 'Bien',
    mode_entree: 'ACHAT',
    date_entree: '2024-03-01',
    valeur_origine: '1000000',
    date_sortie: null,
    mode_sortie: null,
    sortie_valeur_brute: null,
    sortie_cumul_amortissements: null,
    sortie_vnc: null,
    sortie_prix_cession: null,
    sortie_calcul_resultat: null,
    cumul_initial: '0',
    dotations_avant: '0',
    dotations_exercice: '0',
    ...partiel,
  };
}

/** Jeu couvrant les cas : présent toute l'année, entré, cédé avec PV, transféré, repris. */
const JEU: LigneBienLiasse[] = [
  // Présent toute l'année
  bien({ code_bien: 'A', dotations_avant: '300000', dotations_exercice: '200000' }),
  // Acheté dans l'exercice
  bien({ code_bien: 'B', date_entree: '2026-06-15', valeur_origine: '500000', dotations_exercice: '50000' }),
  // Ancien, cédé dans l'exercice avec plus-value
  bien({
    code_bien: 'C',
    compte: '2451',
    valeur_origine: '2000000',
    dotations_avant: '1500000',
    dotations_exercice: '100000',
    date_sortie: '2026-09-30',
    mode_sortie: 'CESSION',
    sortie_valeur_brute: '2000000',
    sortie_cumul_amortissements: '1600000',
    sortie_vnc: '400000',
    sortie_prix_cession: '650000',
    sortie_calcul_resultat: true,
  }),
  // Transfert sortant : diminue 3A/3C mais hors 3D
  bien({
    code_bien: 'D',
    valeur_origine: '100000',
    dotations_avant: '40000',
    date_sortie: '2026-02-01',
    mode_sortie: 'TRANSFERT_SORTANT',
    sortie_valeur_brute: '100000',
    sortie_cumul_amortissements: '40000',
    sortie_vnc: '60000',
    sortie_prix_cession: '0',
    sortie_calcul_resultat: false,
  }),
  // Reprise initiale entrée dans l'exercice avec cumul repris
  bien({
    code_bien: 'E',
    mode_entree: 'REPRISE_INITIALE',
    date_entree: '2026-01-10',
    valeur_origine: '800000',
    cumul_initial: '320000',
    dotations_exercice: '80000',
  }),
  // Hors périmètre : sorti l'an dernier, acheté l'an prochain
  bien({ code_bien: 'X', date_sortie: '2025-05-01', sortie_calcul_resultat: true }),
  bien({ code_bien: 'Y', date_entree: '2027-01-02' }),
  // Catégorie sans compte paramétré
  bien({ code_bien: 'Z', compte: null, valeur_origine: '10000' }),
];

describe('liasse fiscale SYSCOHADA', () => {
  it('convertit les montants sans erreur de flottant', () => {
    expect(centimes('0.1')).toBe(10);
    expect(centimes('1234.56')).toBe(123456);
    expect(centimes(null)).toBe(0);
    expect(montant(123456)).toBe('1234.56');
    expect(montant(-5)).toBe('-0.05');
    expect(montant(centimes('0.1') + centimes('0.2'))).toBe('0.30');
  });

  it('classe les comptes dans les postes DSF', () => {
    expect(posteSyscohada('2131')).toBe('Brevets, licences, logiciels et droits similaires');
    expect(posteSyscohada('2451')).toBe('Matériel de transport');
    expect(posteSyscohada('2441')).toBe('Matériel, mobilier et actifs biologiques');
    expect(posteSyscohada('2311')).toBe('Bâtiments');
    expect(posteSyscohada('2341')).toBe('Aménagements, agencements et installations');
    expect(posteSyscohada('221')).toBe('Terrains');
    expect(posteSyscohada(null)).toBe('Compte non paramétré');
  });

  it('note 3A : ouverture + augmentations − diminutions = clôture, par compte', () => {
    const note = calculerNote3A(JEU, DEBUT, FIN);
    const c2441 = note.find((l) => l.compte === '2441')!;
    // A (1 000 000) + D (100 000) présents à l'ouverture ; B (500 000) + E (800 000) entrés ; D sorti.
    expect(c2441.ouverture).toBe(centimes('1100000'));
    expect(c2441.augmentations).toBe(centimes('1300000'));
    expect(c2441.diminutions).toBe(centimes('100000'));
    expect(c2441.cloture).toBe(centimes('2300000'));

    const c2451 = note.find((l) => l.compte === '2451')!;
    expect(c2451).toMatchObject({
      ouverture: 200000000,
      augmentations: 0,
      diminutions: 200000000,
      cloture: 0,
    });

    expect(note.find((l) => l.compte === 'NON_PARAMETRE')?.cloture).toBe(centimes('10000'));
    // Les biens hors exercice (X, Y) n'apparaissent pas : 3 comptes seulement.
    expect(note.map((l) => l.compte)).toEqual(['2441', '2451', 'NON_PARAMETRE']);
  });

  it('note 3C : le cumul repris et les sorties équilibrent le tableau', () => {
    const note = calculerNote3C(JEU, DEBUT, FIN);
    const c2441 = note.find((l) => l.compte === '2441')!;
    // Ouverture : A 300 000 + D 40 000. Repris : E 320 000. Dotations : A 200 000 + B 50 000 + E 80 000.
    expect(c2441.ouverture).toBe(centimes('340000'));
    expect(c2441.cumulRepris).toBe(centimes('320000'));
    expect(c2441.dotations).toBe(centimes('330000'));
    expect(c2441.diminutions).toBe(centimes('40000'));
    expect(c2441.cloture).toBe(centimes('950000'));

    const c2451 = note.find((l) => l.compte === '2451')!;
    expect(c2451).toMatchObject({
      ouverture: 150000000,
      dotations: 10000000,
      diminutions: 160000000,
      cloture: 0,
    });
  });

  it('note 3D : seules les sorties avec résultat, plus ou moins-value séparées', () => {
    const note = calculerNote3D(JEU, DEBUT, FIN);
    expect(note).toHaveLength(1);
    expect(note[0]).toMatchObject({
      code_bien: 'C',
      poste: 'Matériel de transport',
      valeurBrute: centimes('2000000'),
      amortissements: centimes('1600000'),
      vnc: centimes('400000'),
      prixCession: centimes('650000'),
      plusValue: centimes('250000'),
      moinsValue: 0,
    });

    const moinsValue = calculerNote3D(
      [
        bien({
          date_sortie: '2026-03-01',
          sortie_calcul_resultat: true,
          sortie_vnc: '300000',
          sortie_prix_cession: '100000',
        }),
      ],
      DEBUT,
      FIN,
    );
    expect(moinsValue[0]).toMatchObject({ plusValue: 0, moinsValue: centimes('200000') });
  });

  it('produit un CSV avec une ligne de total', () => {
    const contenu = note3ACsv(calculerNote3A(JEU, DEBUT, FIN), 2026);
    const lignes = contenu.trim().split('\n');
    expect(lignes[0]).toBe('poste;compte;brut_ouverture;augmentations;diminutions;brut_cloture;exercice');
    expect(lignes.at(-1)).toBe('TOTAL;;3110000.00;1300000.00;2100000.00;2310000.00;2026');
  });
});
