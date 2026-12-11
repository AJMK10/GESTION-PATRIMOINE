import { describe, expect, it } from 'vitest';

import {
  dateFec,
  encoderFec,
  ENTETE_FEC,
  ErreurExportFec,
  genererFec,
  type LigneEcritureFec,
  montantFec,
  nomFichierFec,
  normaliserCompte,
} from './export-fec.js';

const ECRITURE: LigneEcritureFec[] = [
  {
    journal: 'OD',
    numero: 'ECR-2026-000001',
    date_comptable: '2026-03-15',
    compte: '2441',
    code_tiers: null,
    libelle: 'Entrée patrimoine',
    debit: '850000.00',
    credit: '0.00',
    date_validation: '2026-03-16',
    devise: 'XOF',
  },
  {
    journal: 'OD',
    numero: 'ECR-2026-000001',
    date_comptable: '2026-03-15',
    compte: '4812',
    code_tiers: 'FRS-DELL',
    libelle: 'Fournisseur\td’immobilisations',
    debit: '0',
    credit: '850000',
    date_validation: '2026-03-16',
    devise: 'XOF',
  },
];

describe('export FEC', () => {
  it('formate montants et dates selon l’article A47 A-1', () => {
    expect(montantFec('850000')).toBe('850000,00');
    expect(montantFec('0.1')).toBe('0,10');
    expect(montantFec('-12.5')).toBe('-12,50');
    expect(dateFec('2026-03-15')).toBe('20260315');
    expect(() => dateFec('15/03/2026')).toThrow(ErreurExportFec);
  });

  it('complète les comptes à la longueur Sage et refuse un compte trop long', () => {
    expect(normaliserCompte('2441', 8)).toBe('24410000');
    expect(normaliserCompte('2441')).toBe('2441');
    expect(() => normaliserCompte('244100001', 8)).toThrow(/dépasse 8/);
  });

  it('produit 18 colonnes, en-tête compris, sans séparateur parasite', () => {
    const fec = genererFec(ECRITURE, { deviseTenue: 'XOF', longueurCompte: 8 });
    // Pas de trimEnd : il supprimerait les tabulations des colonnes finales vides.
    expect(fec.endsWith('\r\n')).toBe(true);
    const lignes = fec.slice(0, -2).split('\r\n');
    expect(lignes).toHaveLength(3);
    expect(lignes[0]).toBe(ENTETE_FEC.join('\t'));
    for (const ligne of lignes) expect(ligne.split('\t')).toHaveLength(18);

    const credit = lignes[2]!.split('\t');
    expect(credit[0]).toBe('OD');
    expect(credit[1]).toBe('Opérations diverses');
    expect(credit[3]).toBe('20260315');
    expect(credit[4]).toBe('48120000');
    expect(credit[6]).toBe('FRS-DELL');
    expect(credit[10]).toBe('Fournisseur d’immobilisations'); // tabulation retirée
    expect(credit[11]).toBe('0,00');
    expect(credit[12]).toBe('850000,00');
    expect(credit[15]).toBe('20260316');
    expect(credit[16]).toBe(''); // devise de tenue : pas de montant en devise
    expect(credit[17]).toBe('');
  });

  it('renseigne le montant en devise pour une écriture hors devise de tenue', () => {
    const fec = genererFec([{ ...ECRITURE[0]!, devise: 'EUR', debit: '1295.80' }], {
      deviseTenue: 'XOF',
      separateur: 'PIPE',
    });
    const zones = fec.slice(0, -2).split('\r\n')[1]!.split('|');
    expect(zones).toHaveLength(18);
    expect(zones[16]).toBe('1295,80');
    expect(zones[17]).toBe('EUR');
  });

  it('encode en ANSI (Latin-1) pour l’import Sage', () => {
    const ansi = encoderFec('Opérations d’entrée €', 'ANSI');
    expect(ansi.toString('latin1')).toBe("Opérations d'entrée ?");
    expect(ansi.includes(0xe9)).toBe(true); // « é » sur un octet
    expect(encoderFec('é', 'UTF8')).toEqual(Buffer.from('é', 'utf8'));
  });

  it('nomme le fichier <identifiant>FEC<AAAAMMJJ>.txt', () => {
    expect(nomFichierFec('PILOTE-LOT-2026-0001', '2026-12-31')).toBe('PILOTELOT20260001FEC20261231.txt');
  });
});
