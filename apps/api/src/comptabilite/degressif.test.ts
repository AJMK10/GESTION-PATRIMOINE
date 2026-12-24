import { describe, expect, it } from 'vitest';

import { dotationDegressive, echeancierDegressif } from './degressif.js';

/** Total des dotations par année civile. */
function parAnnee(lignes: { debut: string; dotation: number }[]): Record<string, number> {
  const t: Record<string, number> = {};
  for (const l of lignes) {
    const a = l.debut.slice(0, 4);
    t[a] = Math.round(((t[a] ?? 0) + l.dotation) * 100) / 100;
  }
  return t;
}

describe('amortissement dégressif', () => {
  it('bien de 10 000 000 sur 5 ans, coefficient 2, mis en service le 1er janvier', () => {
    const lignes = echeancierDegressif(10_000_000, 60, 2, '2026-01-01');
    // Taux 40 % ; passage au linéaire la 4e année (2 160 000 ÷ 2 > 2 160 000 × 40 %).
    expect(parAnnee(lignes)).toEqual({
      '2026': 4_000_000,
      '2027': 2_400_000,
      '2028': 1_440_000,
      '2029': 1_080_000,
      '2030': 1_080_000,
    });
    expect(lignes.at(-1)!.cumul).toBe(10_000_000);
    expect(lignes).toHaveLength(60);
    // Annuité répartie à parts égales dans l'année.
    expect(lignes[0]!.dotation).toBe(333_333.33);
    expect(lignes[11]!.dotation).toBe(333_333.37);
  });

  it('mise en service le 15 avril : 9 mois la première année, fin au 31 décembre de la 5e année', () => {
    const lignes = echeancierDegressif(10_000_000, 60, 2, '2026-04-15');
    expect(parAnnee(lignes)).toEqual({
      '2026': 3_000_000,
      '2027': 2_800_000,
      '2028': 1_680_000,
      '2029': 1_260_000,
      '2030': 1_260_000,
    });
    expect(lignes.at(-1)).toMatchObject({ fin: '2030-12-31', cumul: 10_000_000 });
  });

  it('montant qui ne tombe pas juste : le bien finit exactement amorti', () => {
    const lignes = echeancierDegressif(1_234_567, 48, 1.5, '2025-07-01');
    expect(lignes.at(-1)!.cumul).toBe(1_234_567);
    expect(lignes.every((l) => l.dotation >= 0)).toBe(true);
  });

  it('tient compte de ce qui est déjà amorti (reprise d’un bien en cours)', () => {
    // 3e exercice d'un bien du 1er janvier 2026 ; 6 400 000 déjà amortis avant 2028.
    const d = dotationDegressive({
      amortissable: 10_000_000,
      dureeMois: 60,
      coefficient: 2,
      dateDebutPlan: '2026-01-01',
      debutExercice: '2028-01-01',
      finExercice: '2028-12-31',
      debutPeriode: '2028-03-01',
      finPeriode: '2028-03-31',
      cumulAvantExercice: 6_400_000,
      dejaDansExercice: 240_000,
    });
    expect(d).toBe(120_000);
  });
});
