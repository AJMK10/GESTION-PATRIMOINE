import { describe, expect, it } from 'vitest';
import { dotationUnitesOeuvre, unitesRestantesDebutPlan } from './unites-oeuvre.js';

describe('amortissement par unités d’œuvre', () => {
  // Camion 30 000 000 F, résiduelle 0, 300 000 km attendus : 100 F par km.
  const base = {
    aAmortirDepuisDebutPlan: 30_000_000,
    unitesRestantesDebutPlan: 300_000,
    decimales: 0,
  };

  it('dote au prorata des unités consommées', () => {
    expect(
      dotationUnitesOeuvre({
        ...base,
        unitesAvantPeriode: 0,
        unitesPeriode: 4_500,
        resteAAmortir: 30_000_000,
      }),
    ).toBe(450_000);
  });

  it('ne dote rien sans relevé dans la période', () => {
    expect(
      dotationUnitesOeuvre({
        ...base,
        unitesAvantPeriode: 10_000,
        unitesPeriode: 0,
        resteAAmortir: 29_000_000,
      }),
    ).toBe(0);
  });

  it('solde le bien quand le total d’unités est atteint, sans dépasser la base', () => {
    expect(
      dotationUnitesOeuvre({
        ...base,
        unitesAvantPeriode: 295_000,
        unitesPeriode: 12_000,
        resteAAmortir: 500_000,
      }),
    ).toBe(500_000);
  });

  it('arrondit au franc et ne dépasse jamais le reste', () => {
    expect(
      dotationUnitesOeuvre({
        ...base,
        unitesAvantPeriode: 0,
        unitesPeriode: 333.3,
        resteAAmortir: 30_000_000,
      }),
    ).toBe(33_330);
    expect(
      dotationUnitesOeuvre({ ...base, unitesAvantPeriode: 0, unitesPeriode: 50_000, resteAAmortir: 1_000 }),
    ).toBe(1_000);
  });

  it('bien repris : l’usage passé est déduit du cumul repris', () => {
    // Moitié amortie à la reprise : il reste 150 000 km ; 15 000 000 F à amortir.
    const restantes = unitesRestantesDebutPlan({
      unitesTotales: 300_000,
      repris: true,
      amortissable: 30_000_000,
      cumulInitial: 15_000_000,
      unitesAvantPlan: 0,
    });
    expect(restantes).toBe(150_000);
    expect(
      dotationUnitesOeuvre({
        aAmortirDepuisDebutPlan: 15_000_000,
        unitesRestantesDebutPlan: restantes,
        unitesAvantPeriode: 0,
        unitesPeriode: 1_000,
        resteAAmortir: 15_000_000,
        decimales: 0,
      }),
    ).toBe(100_000);
  });

  it('révision : les unités relevées avant la révision sont déduites', () => {
    expect(
      unitesRestantesDebutPlan({
        unitesTotales: 300_000,
        repris: false,
        amortissable: 30_000_000,
        cumulInitial: 12_000_000,
        unitesAvantPlan: 120_000,
      }),
    ).toBe(180_000);
  });
});
