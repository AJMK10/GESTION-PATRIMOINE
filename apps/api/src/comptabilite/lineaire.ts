/**
 * Amortissement linéaire (SYSCOHADA révisé, art. 45 et suivants de l'AUDCIF).
 *
 * - Base amortissable = valeur d'origine − valeur résiduelle (− amortissements déjà pratiqués).
 * - Prorata temporis selon la convention de l'organisation :
 *   - MOIS_ENTIERS : le mois de mise en service compte en entier ;
 *   - JOURS_REELS : au jour près, sur le calendrier réel ;
 *   - TRENTE_360 : au jour près, mois de 30 jours.
 * - Chaque période reçoit le reste à amortir réparti sur le temps restant du plan : les montants
 *   sont égaux d'une période à l'autre, les centimes d'arrondi ne s'accumulent pas, et le bien est
 *   exactement amorti à la fin du plan. Après une révision (durée, dépréciation, réévaluation),
 *   la valeur nette restante est répartie sur la durée restante, comme le veut la norme.
 */

export type ConventionProrata = 'MOIS_ENTIERS' | 'JOURS_REELS' | 'TRENTE_360';
export type ModeArrondi = 'DEMI_SUPERIEUR' | 'DEMI_PAIR' | 'INFERIEUR' | 'SUPERIEUR';

/** Arrondi d'une ligne au nombre de décimales de la devise (0 pour le XOF), selon le mode choisi. */
export function arrondir(x: number, decimales = 2, mode: ModeArrondi = 'DEMI_SUPERIEUR'): number {
  const f = 10 ** decimales;
  const v = Number((x * f).toFixed(6));
  let n: number;
  if (mode === 'INFERIEUR') n = Math.floor(v);
  else if (mode === 'SUPERIEUR') n = Math.ceil(v);
  else if (mode === 'DEMI_PAIR' && Math.abs(v - Math.trunc(v)) === 0.5) {
    n = Math.trunc(v) % 2 === 0 ? Math.trunc(v) : Math.trunc(v) + Math.sign(v);
  } else n = Math.round(v);
  return n / f;
}

const JOUR = 24 * 3600 * 1000;

function enDate(iso: string): Date {
  return new Date(`${iso.slice(0, 10)}T00:00:00Z`);
}

function iso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function lendemain(dateIso: string): string {
  return iso(new Date(enDate(dateIso).getTime() + JOUR));
}

function rangMois(dateIso: string): number {
  return Number(dateIso.slice(0, 4)) * 12 + Number(dateIso.slice(5, 7)) - 1;
}

/** Dernier jour du plan : début + durée en mois − 1 jour. */
export function finDuPlan(dateDebut: string, dureeMois: number): string {
  // Même quantième N mois plus tard (borné à la fin du mois : 31/01 + 1 mois = 28 ou 29/02), moins un jour.
  const r = rangMois(dateDebut) + dureeMois;
  const annee = Math.floor(r / 12);
  const mois = r % 12;
  const dernierJour = new Date(Date.UTC(annee, mois + 1, 0)).getUTCDate();
  const jourCible = Math.min(Number(dateDebut.slice(8, 10)), dernierJour);
  return iso(new Date(Date.UTC(annee, mois, jourCible) - JOUR));
}

/** Écart en jours « 30/360 » (méthode européenne) entre deux dates, la seconde exclue. */
function ecart360(a: string, b: string): number {
  const ya = Number(a.slice(0, 4));
  const ma = Number(a.slice(5, 7));
  const da = Math.min(30, Number(a.slice(8, 10)));
  const yb = Number(b.slice(0, 4));
  const mb = Number(b.slice(5, 7));
  const db = Math.min(30, Number(b.slice(8, 10)));
  return (yb - ya) * 360 + (mb - ma) * 30 + (db - da);
}

/** Durée de [debut, fin] (bornes comprises) dans l'unité de la convention. */
function duree(convention: ConventionProrata, debut: string, fin: string): number {
  if (fin < debut) return 0;
  if (convention === 'MOIS_ENTIERS') return rangMois(fin) - rangMois(debut) + 1;
  if (convention === 'TRENTE_360') return Math.max(0, ecart360(debut, lendemain(fin)));
  return Math.round((enDate(fin).getTime() - enDate(debut).getTime()) / JOUR) + 1;
}

export interface SituationLineaire {
  /** Reste à amortir au début de la période : base − résiduelle − cumul déjà pratiqué. */
  resteAAmortir: number;
  /** Début du plan (mise en service, ou date d'effet d'une révision). */
  dateDebutPlan: string;
  dureeMois: number;
  convention: ConventionProrata;
  debutPeriode: string;
  finPeriode: string;
  /** Décimales de la devise : 0 pour le XOF (RG-T05). */
  decimales?: number;
  mode?: ModeArrondi;
}

/** Dotation linéaire d'une période. */
export function dotationLineaire(s: SituationLineaire): number {
  const dec = s.decimales ?? 2;
  const reste = arrondir(s.resteAAmortir, dec);
  if (reste <= 0 || s.dureeMois <= 0) return 0;
  const finPlan = finDuPlan(s.dateDebutPlan, s.dureeMois);
  if (s.finPeriode < s.dateDebutPlan) return 0;
  // Plan échu mais pas soldé (reprise approximative, arrondis) : le reste est passé en une fois.
  if (s.debutPeriode > finPlan) return reste;
  // En mois entiers, le mois de mise en service compte en entier.
  const debutPlanCompte =
    s.convention === 'MOIS_ENTIERS' ? `${s.dateDebutPlan.slice(0, 7)}-01` : s.dateDebutPlan;
  const debut = s.debutPeriode > debutPlanCompte ? s.debutPeriode : debutPlanCompte;
  const fin = s.finPeriode < finPlan ? s.finPeriode : finPlan;
  const dansPeriode = duree(s.convention, debut, fin);
  const restant =
    s.convention === 'MOIS_ENTIERS'
      ? rangMois(s.dateDebutPlan) + s.dureeMois - rangMois(debut)
      : duree(s.convention, debut, finPlan);
  if (dansPeriode <= 0) return 0;
  if (restant <= dansPeriode) return reste;
  return Math.min(reste, arrondir((reste * dansPeriode) / restant, dec, s.mode));
}

export interface LigneEcheancier {
  debut: string;
  fin: string;
  dotation: number;
  cumul: number;
}

/** Échéancier mensuel (mois civils) d'un plan linéaire, de la mise en service à la fin. */
export function echeancierLineaire(
  amortissable: number,
  dureeMois: number,
  dateDebut: string,
  convention: ConventionProrata,
  decimales = 2,
  mode: ModeArrondi = 'DEMI_SUPERIEUR',
): LigneEcheancier[] {
  const lignes: LigneEcheancier[] = [];
  let cumul = 0;
  const premier = rangMois(dateDebut);
  for (let i = 0; i <= dureeMois + 1 && cumul < arrondir(amortissable, decimales); i++) {
    const r = premier + i;
    const annee = Math.floor(r / 12);
    const mois = (r % 12) + 1;
    const debutMois = `${annee}-${String(mois).padStart(2, '0')}-01`;
    const finMois = iso(new Date(Date.UTC(annee, mois, 0)));
    const dotation = dotationLineaire({
      resteAAmortir: amortissable - cumul,
      dateDebutPlan: dateDebut,
      dureeMois,
      convention,
      debutPeriode: debutMois,
      finPeriode: finMois,
      decimales,
      mode,
    });
    if (dotation <= 0) continue;
    cumul = arrondir(cumul + dotation, decimales);
    lignes.push({ debut: debutMois < dateDebut ? dateDebut : debutMois, fin: finMois, dotation, cumul });
  }
  return lignes;
}

/** Nombre de mois du plan restant à courir à `dateEffet` (au moins 1). */
export function moisRestants(dateEffet: string, finPrevue: string | null): number | null {
  if (!finPrevue) return null;
  return Math.max(1, rangMois(finPrevue) - rangMois(dateEffet) + 1);
}
