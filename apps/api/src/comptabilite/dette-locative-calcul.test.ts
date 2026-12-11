import { describe, expect, it } from 'vitest';

import { genererEcheancier, nombreEcheances } from './dette-locative-calcul.js';

describe('nombreEcheances (ENT-03)', () => {
  it('36 mois mensuel → 36 échéances', () => {
    expect(nombreEcheances(36, 'MENSUELLE')).toBe(36);
  });
  it('36 mois trimestriel → 12 échéances', () => {
    expect(nombreEcheances(36, 'TRIMESTRIELLE')).toBe(12);
  });
  it('30 mois mensuel → 30 échéances (pas d’arrondi excessif)', () => {
    expect(nombreEcheances(30, 'MENSUELLE')).toBe(30);
  });
});

describe('genererEcheancier (ENT-03, IFRS 16)', () => {
  it('amortit intégralement la dette : solde nul après la dernière échéance', () => {
    const echeances = genererEcheancier({
      montantInitial: 1_000_000,
      loyerPeriodique: 35_000,
      tauxActualisationAnnuel: 6,
      nbEcheances: 36,
      periodicite: 'MENSUELLE',
    });
    expect(echeances).toHaveLength(36);
    expect(echeances.at(-1)!.soldeApres).toBe('0.00');
  });

  it('chaque échéance vérifie loyer = intérêt + principal, pour un loyer égal à l’annuité exacte', () => {
    // Annuité constante amortissant exactement 1 000 000 sur 36 mois à 0,5 %/mois (6 %/an) :
    // loyer = PV × r / (1 − (1+r)^-n).
    const pv = 1_000_000;
    const r = 0.06 / 12;
    const n = 36;
    const loyer = Math.round(((pv * r) / (1 - (1 + r) ** -n)) * 100) / 100;
    const echeances = genererEcheancier({
      montantInitial: pv,
      loyerPeriodique: loyer,
      tauxActualisationAnnuel: 6,
      nbEcheances: n,
      periodicite: 'MENSUELLE',
    });
    for (const e of echeances.slice(0, -1)) {
      expect(Number(e.interet) + Number(e.principal)).toBeCloseTo(loyer, 1);
    }
    expect(echeances.at(-1)!.soldeApres).toBe('0.00');
  });

  it('la somme des principaux égale le montant initial', () => {
    const echeances = genererEcheancier({
      montantInitial: 1_000_000,
      loyerPeriodique: 35_000,
      tauxActualisationAnnuel: 6,
      nbEcheances: 36,
      periodicite: 'MENSUELLE',
    });
    const totalPrincipal = echeances.reduce((s, e) => s + Number(e.principal), 0);
    expect(totalPrincipal).toBeCloseTo(1_000_000, 2);
  });

  it('intérêt décroissant et principal croissant au fil de l’échéancier (taux non nul)', () => {
    const echeances = genererEcheancier({
      montantInitial: 1_000_000,
      loyerPeriodique: 35_000,
      tauxActualisationAnnuel: 6,
      nbEcheances: 36,
      periodicite: 'MENSUELLE',
    });
    expect(Number(echeances[0]!.interet)).toBeGreaterThan(Number(echeances[10]!.interet));
    expect(Number(echeances[0]!.principal)).toBeLessThan(Number(echeances[10]!.principal));
  });

  it('taux à 0 % : principal constant égal au loyer, intérêt nul', () => {
    const echeances = genererEcheancier({
      montantInitial: 120_000,
      loyerPeriodique: 10_000,
      tauxActualisationAnnuel: 0,
      nbEcheances: 12,
      periodicite: 'MENSUELLE',
    });
    for (const e of echeances) {
      expect(e.interet).toBe('0.00');
      expect(e.principal).toBe('10000.00');
    }
    expect(echeances.at(-1)!.soldeApres).toBe('0.00');
  });

  it('une seule échéance solde tout le principal avec le solde d’intérêt correct', () => {
    const echeances = genererEcheancier({
      montantInitial: 100_000,
      loyerPeriodique: 110_000,
      tauxActualisationAnnuel: 10,
      nbEcheances: 1,
      periodicite: 'ANNUELLE',
    });
    expect(echeances).toHaveLength(1);
    expect(echeances[0]!.principal).toBe('100000.00');
    expect(echeances[0]!.soldeApres).toBe('0.00');
  });
});
