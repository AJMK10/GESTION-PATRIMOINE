/**
 * Amortissement dégressif (méthode fiscale admise par le SYSCOHADA révisé).
 *
 * - Taux dégressif = taux linéaire (1 / nombre d'années) × coefficient.
 * - Annuité calculée une fois par exercice : valeur restante au début de l'exercice × taux.
 * - Dès que l'annuité linéaire (valeur restante ÷ années restantes, exercice en cours compris)
 *   est plus forte, on la retient : c'est le passage au linéaire.
 * - Premier exercice au prorata des mois, le mois de mise en service compté en entier ; un
 *   exercice plus long ou plus court que 12 mois reçoit une annuité à proportion de sa durée.
 * - Le plan se termine à la fin du N-ième exercice (N = nombre d'années) : la dernière annuité
 *   solde la valeur restante, le bien est totalement amorti.
 * - L'annuité est répartie à parts égales sur les mois de l'exercice ; le dernier mois absorbe les
 *   arrondis, pour que la somme des mois égale exactement l'annuité.
 */

import { arrondir } from './lineaire.js';

/** Mois absolu (année × 12 + mois) d'une date « AAAA-MM-JJ ». */
function mois(date: string): number {
  const [a, m] = date.split('-').map(Number);
  return a! * 12 + (m! - 1);
}

export interface SituationDegressive {
  /** Base amortissable diminuée de la valeur résiduelle. */
  amortissable: number;
  dureeMois: number;
  coefficient: number;
  /** Date de début du plan (mise en service). */
  dateDebutPlan: string;
  /** Début et fin de l'exercice qui contient la période. */
  debutExercice: string;
  finExercice: string;
  /** Début et fin de la période à amortir (un mois en général). */
  debutPeriode: string;
  finPeriode: string;
  /** Cumul amorti avant le début de l'exercice (reprise comprise). */
  cumulAvantExercice: number;
  /** Déjà amorti dans l'exercice, avant cette période. */
  dejaDansExercice: number;
  /**
   * Rang de l'exercice dans le plan (1 = celui de la mise en service), quand les exercices sont
   * connus ; sinon il est déduit des dates, en supposant des exercices de même durée.
   */
  rang?: number;
  /** Décimales de la devise : 0 pour le XOF (RG-T05) ; 2 par défaut. */
  decimales?: number;
}

export function nombreAnnees(dureeMois: number): number {
  return Math.max(1, Math.ceil(dureeMois / 12));
}

export function tauxDegressif(dureeMois: number, coefficient: number): number {
  return Math.min(1, coefficient / nombreAnnees(dureeMois));
}

/** Annuité de l'exercice et rang de cet exercice dans le plan (1 = premier). */
export function annuiteDegressive(
  s: Omit<SituationDegressive, 'debutPeriode' | 'finPeriode' | 'dejaDansExercice'>,
): {
  annuite: number;
  rang: number;
  moisDansExercice: number;
} {
  const n = nombreAnnees(s.dureeMois);
  const debutEx = mois(s.debutExercice);
  const finEx = mois(s.finExercice);
  const longueurEx = finEx - debutEx + 1;
  const debutPlan = mois(s.dateDebutPlan);
  // Rang de l'exercice : les exercices ont la longueur de l'exercice courant (12 mois en général).
  const rang = s.rang ?? (debutPlan >= debutEx ? 1 : Math.floor((debutEx - debutPlan - 1) / longueurEx) + 2);
  const premierMois = Math.max(debutEx, debutPlan);
  const moisDansExercice = Math.max(0, finEx - premierMois + 1);
  const vncDebut = Math.max(0, s.amortissable - s.cumulAvantExercice);
  const dec = s.decimales ?? 2;
  if (vncDebut <= 0 || moisDansExercice === 0) return { annuite: 0, rang, moisDansExercice };
  if (rang >= n) return { annuite: arrondir(vncDebut, dec), rang, moisDansExercice };
  const parDegressif = vncDebut * tauxDegressif(s.dureeMois, s.coefficient);
  const parLineaire = vncDebut / (n - rang + 1);
  let annuite = Math.max(parDegressif, parLineaire);
  // Annuité au prorata de la durée réelle d'amortissement dans l'exercice, rapportée à 12 mois :
  // 9/12 la première année pour un bien du 15 avril, 18/12 pour un exercice de 18 mois.
  annuite = (annuite * moisDansExercice) / 12;
  return { annuite: arrondir(Math.min(annuite, vncDebut), dec), rang, moisDansExercice };
}

/** Dotation de la période. */
export function dotationDegressive(s: SituationDegressive): number {
  const { annuite, moisDansExercice } = annuiteDegressive(s);
  if (annuite <= 0) return 0;
  const dec = s.decimales ?? 2;
  const restantExercice = arrondir(annuite - s.dejaDansExercice, dec);
  if (restantExercice <= 0) return 0;
  const debutPlan = mois(s.dateDebutPlan);
  const debutPer = Math.max(mois(s.debutPeriode), debutPlan, mois(s.debutExercice));
  const finPer = mois(s.finPeriode);
  if (finPer < debutPer) return 0;
  // Dernière période de l'exercice : elle solde l'annuité (arrondis compris).
  if (finPer >= mois(s.finExercice)) return restantExercice;
  const moisPeriode = finPer - debutPer + 1;
  return Math.min(restantExercice, arrondir((annuite * moisPeriode) / moisDansExercice, dec));
}

export interface MoisEcheancier {
  debut: string;
  fin: string;
  dotation: number;
  cumul: number;
}

function dateMois(m: number, dernierJour: boolean): string {
  const a = Math.floor(m / 12);
  const mm = (m % 12) + 1;
  const jour = dernierJour ? new Date(Date.UTC(a, mm, 0)).getUTCDate() : 1;
  return `${a}-${String(mm).padStart(2, '0')}-${String(jour).padStart(2, '0')}`;
}

/**
 * Échéancier mensuel complet, exercices de 12 mois commençant au mois `moisDebutExercice`
 * (1 = janvier, cas général en OHADA). Sert à la simulation et aux tests.
 */
export function echeancierDegressif(
  amortissable: number,
  dureeMois: number,
  coefficient: number,
  dateDebutPlan: string,
  moisDebutExercice = 1,
  decimales = 2,
): MoisEcheancier[] {
  const lignes: MoisEcheancier[] = [];
  const debutPlan = mois(dateDebutPlan);
  // Début de l'exercice qui contient la mise en service.
  let debutEx = Math.floor(debutPlan / 12) * 12 + (moisDebutExercice - 1);
  if (debutEx > debutPlan) debutEx -= 12;
  let cumul = 0;
  for (let rang = 1; rang <= nombreAnnees(dureeMois) && cumul < amortissable; rang++, debutEx += 12) {
    const cumulAvantExercice = cumul;
    let deja = 0;
    for (let m = Math.max(debutEx, debutPlan); m <= debutEx + 11; m++) {
      const dotation = dotationDegressive({
        amortissable,
        dureeMois,
        coefficient,
        dateDebutPlan,
        debutExercice: dateMois(debutEx, false),
        finExercice: dateMois(debutEx + 11, true),
        debutPeriode: dateMois(m, false),
        finPeriode: dateMois(m, true),
        cumulAvantExercice,
        dejaDansExercice: deja,
        decimales,
      });
      deja = arrondir(deja + dotation, decimales);
      cumul = arrondir(cumul + dotation, decimales);
      lignes.push({ debut: dateMois(m, false), fin: dateMois(m, true), dotation, cumul });
    }
  }
  return lignes;
}
