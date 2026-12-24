import { describe, expect, it } from 'vitest';
import { arrondir, dotationLineaire, echeancierLineaire, finDuPlan, moisRestants } from './lineaire.js';

const total = (l: { dotation: number }[]) => Math.round(l.reduce((s, x) => s + x.dotation, 0) * 100) / 100;

describe('amortissement linéaire', () => {
  it('déduit la valeur résiduelle et solde exactement le bien', () => {
    // Véhicule 12 000 000, résiduelle 2 000 000, 5 ans : 10 000 000 à amortir.
    const l = echeancierLineaire(10_000_000, 60, '2026-01-01', 'MOIS_ENTIERS');
    expect(l).toHaveLength(60);
    expect(l[0]!.dotation).toBe(166_666.67);
    expect(total(l)).toBe(10_000_000);
    expect(l.at(-1)!.fin).toBe('2030-12-31');
    // Aucun centime d'écart qui s'accumule : chaque mois entre 166 666,66 et 166 666,67.
    expect(l.every((x) => Math.abs(x.dotation - 166_666.67) < 0.015)).toBe(true);
  });

  it('mois entiers : le mois de mise en service compte en entier', () => {
    const l = echeancierLineaire(1_200_000, 12, '2026-04-15', 'MOIS_ENTIERS');
    expect(l).toHaveLength(12);
    expect(l[0]!.dotation).toBe(100_000);
    expect(l.at(-1)!.fin).toBe('2027-03-31');
    expect(total(l)).toBe(1_200_000);
  });

  it('jours réels : prorata au jour près, la première et la dernière période partielles', () => {
    // 365 jours du 15/04/2026 au 14/04/2027 ; avril 2026 = 16 jours.
    expect(finDuPlan('2026-04-15', 12)).toBe('2027-04-14');
    const l = echeancierLineaire(3_650_000, 12, '2026-04-15', 'JOURS_REELS');
    expect(l[0]!.dotation).toBe(160_000);
    expect(l[1]!.dotation).toBe(310_000); // mai : 31 jours
    expect(l.at(-1)!.fin).toBe('2027-04-30');
    expect(l.at(-1)!.dotation).toBe(140_000); // 14 jours d'avril 2027
    expect(total(l)).toBe(3_650_000);
  });

  it('30/360 : chaque mois plein vaut 30 jours', () => {
    const l = echeancierLineaire(3_600_000, 12, '2026-04-15', 'TRENTE_360');
    expect(l[0]!.dotation).toBe(160_000); // 16 jours sur 360
    expect(l[1]!.dotation).toBe(300_000);
    expect(total(l)).toBe(3_600_000);
  });

  it('après révision, répartit la valeur nette restante sur la durée restante', () => {
    // Reste 6 000 000 sur 24 mois à compter du 01/07/2027 → 250 000 par mois.
    expect(
      dotationLineaire({
        resteAAmortir: 6_000_000,
        dateDebutPlan: '2027-07-01',
        dureeMois: 24,
        convention: 'MOIS_ENTIERS',
        debutPeriode: '2027-07-01',
        finPeriode: '2027-07-31',
      }),
    ).toBe(250_000);
    expect(moisRestants('2027-07-01', '2030-12-31')).toBe(42);
  });

  it('période annuelle : douze mois d\u2019un coup', () => {
    expect(
      dotationLineaire({
        resteAAmortir: 10_000_000,
        dateDebutPlan: '2026-01-01',
        dureeMois: 60,
        convention: 'MOIS_ENTIERS',
        debutPeriode: '2026-01-01',
        finPeriode: '2026-12-31',
      }),
    ).toBe(2_000_000);
  });

  it('plan échu mais non soldé : le reste passe en une fois', () => {
    expect(
      dotationLineaire({
        resteAAmortir: 0.03,
        dateDebutPlan: '2020-01-01',
        dureeMois: 12,
        convention: 'MOIS_ENTIERS',
        debutPeriode: '2026-01-01',
        finPeriode: '2026-01-31',
      }),
    ).toBe(0.03);
  });

  it('franc CFA : lignes en francs entiers, bien soldé exactement', () => {
    const l = echeancierLineaire(10_000_000, 60, '2026-01-01', 'MOIS_ENTIERS', 0);
    expect(l[0]!.dotation).toBe(166_667);
    expect(l.every((x) => Number.isInteger(x.dotation))).toBe(true);
    expect(total(l)).toBe(10_000_000);
    expect(l).toHaveLength(60);
  });

  it('fin de plan correcte pour une mise en service un 31', () => {
    expect(finDuPlan('2026-01-31', 1)).toBe('2026-02-27');
    expect(finDuPlan('2024-01-31', 1)).toBe('2024-02-28');
    expect(finDuPlan('2026-03-31', 11)).toBe('2027-02-27');
    expect(finDuPlan('2026-12-15', 60)).toBe('2031-12-14');
  });

  it('modes d\u2019arrondi de l\u2019organisation', () => {
    expect(arrondir(166_666.5, 0, 'DEMI_SUPERIEUR')).toBe(166_667);
    expect(arrondir(166_666.5, 0, 'DEMI_PAIR')).toBe(166_666);
    expect(arrondir(166_667.5, 0, 'DEMI_PAIR')).toBe(166_668);
    expect(arrondir(166_666.2, 0, 'SUPERIEUR')).toBe(166_667);
    expect(arrondir(166_666.8, 0, 'INFERIEUR')).toBe(166_666);
    const l = echeancierLineaire(1_000_000, 3, '2026-01-01', 'MOIS_ENTIERS', 0, 'INFERIEUR');
    expect(l.map((x) => x.dotation)).toEqual([333_333, 333_333, 333_334]);
  });
});
