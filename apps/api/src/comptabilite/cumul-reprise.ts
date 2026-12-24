import { echeancierDegressif } from './degressif.js';
import { type ConventionProrata, echeancierLineaire } from './lineaire.js';

export interface RepriseAmortissement {
  base: number;
  dureeMois: number;
  methode: string;
  coefficient: number | null;
  /** Date de mise en service (AAAA-MM-JJ). */
  dateDebut: string;
  /** Début de la première période que les traitements de dotation calculeront (AAAA-MM-JJ). */
  premiereDotation: string;
  /** Convention de prorata du plan (mois entiers par défaut). */
  convention?: ConventionProrata;
}

/** Nombre de mois civils de `dateDebut` (mois compris) à `premiereDotation` (mois exclu). */
export function moisEcoules(dateDebut: string, premiereDotation: string): number {
  const rang = (d: string) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7));
  return Math.max(0, rang(premiereDotation) - rang(dateDebut));
}

/**
 * Amortissements déjà courus avant l'entrée du bien dans SIGP, avec les mêmes règles que les
 * traitements de dotation (prorata, arrondi au centime) : la suite du plan s'y raccorde.
 */
export function cumulAvantReprise(r: RepriseAmortissement): number {
  if (r.base <= 0 || r.dureeMois <= 0 || r.methode === 'NON_AMORTISSABLE') return 0;
  const mois = moisEcoules(r.dateDebut, r.premiereDotation);
  // Durée entièrement courue : le bien est totalement amorti, sans reste d'arrondi.
  if (mois >= r.dureeMois) return r.base;
  if (r.methode === 'DEGRESSIF') {
    // Même échéancier que les traitements : annuité par exercice civil, passage au linéaire.
    const avant = echeancierDegressif(r.base, r.dureeMois, r.coefficient ?? 1, r.dateDebut).filter(
      (l) => l.debut < r.premiereDotation,
    );
    return avant.at(-1)?.cumul ?? 0;
  }
  // Même échéancier que les traitements : prorata selon la convention, bien soldé en fin de plan.
  const avant = echeancierLineaire(r.base, r.dureeMois, r.dateDebut, r.convention ?? 'MOIS_ENTIERS').filter(
    (l) => l.fin < r.premiereDotation,
  );
  return avant.at(-1)?.cumul ?? 0;
}
