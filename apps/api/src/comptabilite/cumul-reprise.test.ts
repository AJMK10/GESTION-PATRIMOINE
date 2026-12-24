import { describe, expect, it } from 'vitest';

import { cumulAvantReprise, moisEcoules } from './cumul-reprise.js';

const lineaire = { base: 360_000, dureeMois: 36, methode: 'LINEAIRE', coefficient: null };
const premiereDotation = '2026-01-01';

describe('moisEcoules', () => {
  it('compte le mois d’acquisition et exclut celui de la première dotation', () => {
    expect(moisEcoules('2025-11-20', premiereDotation)).toBe(2);
  });

  it('vaut 0 pour un bien acquis pendant ou après la première période', () => {
    expect(moisEcoules('2026-01-15', premiereDotation)).toBe(0);
    expect(moisEcoules('2026-06-15', premiereDotation)).toBe(0);
  });
});

describe('cumulAvantReprise', () => {
  it('ne reprend rien pour un bien acheté dans l’exercice', () => {
    expect(cumulAvantReprise({ ...lineaire, dateDebut: '2026-03-10', premiereDotation })).toBe(0);
  });

  it('reprend les mensualités déjà courues', () => {
    expect(cumulAvantReprise({ ...lineaire, dateDebut: '2025-01-01', premiereDotation })).toBe(120_000);
  });

  it('considère totalement amorti un bien plus ancien que sa durée, sans reste d’arrondi', () => {
    expect(cumulAvantReprise({ ...lineaire, base: 100_000, dateDebut: '2015-05-01', premiereDotation })).toBe(
      100_000,
    );
  });

  it('ne dépasse jamais la base en dégressif', () => {
    const cumul = cumulAvantReprise({
      base: 1_000_000,
      dureeMois: 60,
      methode: 'DEGRESSIF',
      coefficient: 2,
      dateDebut: '2024-01-01',
      premiereDotation,
    });
    // 2024 : 400 000 ; 2025 : 600 000 × 40 % = 240 000.
    expect(cumul).toBe(640_000);
  });

  it('ignore les biens non amortissables', () => {
    expect(
      cumulAvantReprise({
        ...lineaire,
        methode: 'NON_AMORTISSABLE',
        dateDebut: '2010-01-01',
        premiereDotation,
      }),
    ).toBe(0);
  });
});
