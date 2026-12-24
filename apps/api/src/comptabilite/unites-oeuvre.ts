/**
 * Amortissement par unités d'œuvre (SYSCOHADA révisé : méthode des unités de production).
 *
 * Dotation d'une période = montant à amortir × unités consommées dans la période ÷ unités attendues.
 * Le bien est soldé dès que les unités consommées atteignent le total attendu ; il ne peut jamais
 * être amorti au-delà de sa base.
 */
import { arrondir, type ModeArrondi } from './lineaire.js';

export interface SituationUnitesOeuvre {
  /** Montant à amortir depuis le début du plan : base − résiduelle − cumul repris au début du plan. */
  aAmortirDepuisDebutPlan: number;
  /** Unités restant à consommer au début du plan. */
  unitesRestantesDebutPlan: number;
  /** Unités consommées depuis le début du plan, avant la période. */
  unitesAvantPeriode: number;
  /** Unités consommées pendant la période. */
  unitesPeriode: number;
  /** Reste à amortir au début de la période. */
  resteAAmortir: number;
  decimales?: number;
  mode?: ModeArrondi;
}

export function dotationUnitesOeuvre(s: SituationUnitesOeuvre): number {
  const dec = s.decimales ?? 2;
  const reste = arrondir(s.resteAAmortir, dec);
  if (reste <= 0 || s.unitesPeriode <= 0 || s.unitesRestantesDebutPlan <= 0) return 0;
  // Total atteint ou dépassé : le bien est soldé.
  if (s.unitesAvantPeriode + s.unitesPeriode >= s.unitesRestantesDebutPlan) return reste;
  const dotation = (s.aAmortirDepuisDebutPlan * s.unitesPeriode) / s.unitesRestantesDebutPlan;
  return Math.min(reste, arrondir(dotation, dec, s.mode));
}

/**
 * Unités restant à consommer au début d'un plan. Pour un bien repris d'un ancien logiciel, l'usage
 * passé est déduit du cumul repris ; pour une révision, des unités relevées avant la révision.
 */
export function unitesRestantesDebutPlan(p: {
  unitesTotales: number;
  repris: boolean;
  amortissable: number;
  cumulInitial: number;
  unitesAvantPlan: number;
}): number {
  if (p.repris) {
    if (p.amortissable <= 0) return 0;
    return Math.max(0, p.unitesTotales * (1 - p.cumulInitial / p.amortissable));
  }
  return Math.max(0, p.unitesTotales - p.unitesAvantPlan);
}
