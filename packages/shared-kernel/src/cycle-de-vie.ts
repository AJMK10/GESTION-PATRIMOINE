import { ErreurMetier } from './erreurs.js';

/** Statuts du bien (CDC p. 16, modele-domaine.md §2). */
export const STATUTS_BIEN = [
  'RECEPTIONNE',
  'EN_STOCK',
  'EN_SERVICE',
  'EN_TRANSIT',
  'EN_PRET',
  'EN_MAINTENANCE',
  'MANQUANT',
  'PROPOSE_REFORME',
  'REFORME',
  'SORTI',
] as const;

export type StatutBien = (typeof STATUTS_BIEN)[number];

export type Lot = 'L1' | 'L2';

export interface Transition {
  code: string;
  de: StatutBien | null;
  vers: StatutBien;
  lot: Lot;
  modeSortieRequis?: string;
}

/**
 * Table des transitions (modele-domaine.md §2.1). Elle doit rester identique à
 * patrimoine.transition_statut (migrations V004, V014 et V056) : un test le vérifie.
 */
export const TRANSITIONS: readonly Transition[] = [
  { code: 'T01', de: null, vers: 'RECEPTIONNE', lot: 'L1' },
  { code: 'T02', de: 'RECEPTIONNE', vers: 'EN_STOCK', lot: 'L1' },
  { code: 'T03', de: 'EN_STOCK', vers: 'EN_SERVICE', lot: 'L1' },
  { code: 'T04', de: 'EN_SERVICE', vers: 'EN_STOCK', lot: 'L1' },
  { code: 'T05', de: 'EN_SERVICE', vers: 'EN_TRANSIT', lot: 'L1' },
  { code: 'T06', de: 'EN_TRANSIT', vers: 'EN_SERVICE', lot: 'L1' },
  { code: 'T07', de: 'EN_SERVICE', vers: 'EN_PRET', lot: 'L2' },
  { code: 'T08', de: 'EN_PRET', vers: 'EN_SERVICE', lot: 'L2' },
  { code: 'T09', de: 'EN_SERVICE', vers: 'EN_MAINTENANCE', lot: 'L2' },
  { code: 'T10', de: 'EN_MAINTENANCE', vers: 'EN_SERVICE', lot: 'L2' },
  { code: 'T11', de: 'EN_SERVICE', vers: 'MANQUANT', lot: 'L1' },
  { code: 'T12', de: 'MANQUANT', vers: 'EN_SERVICE', lot: 'L1' },
  { code: 'T13', de: 'EN_SERVICE', vers: 'PROPOSE_REFORME', lot: 'L1' },
  { code: 'T14', de: 'EN_MAINTENANCE', vers: 'PROPOSE_REFORME', lot: 'L2' },
  { code: 'T15', de: 'PROPOSE_REFORME', vers: 'EN_SERVICE', lot: 'L1' },
  { code: 'T16', de: 'PROPOSE_REFORME', vers: 'EN_MAINTENANCE', lot: 'L2' },
  { code: 'T17', de: 'PROPOSE_REFORME', vers: 'REFORME', lot: 'L1' },
  { code: 'T18', de: 'REFORME', vers: 'SORTI', lot: 'L1' },
  { code: 'T19', de: 'MANQUANT', vers: 'SORTI', lot: 'L1' },
  { code: 'T20', de: 'EN_STOCK', vers: 'EN_TRANSIT', lot: 'L1' },
  { code: 'T21', de: 'EN_TRANSIT', vers: 'EN_STOCK', lot: 'L1' },
  { code: 'T22', de: 'EN_TRANSIT', vers: 'SORTI', lot: 'L1', modeSortieRequis: 'TRANSFERT_SORTANT' },
  { code: 'T23', de: 'EN_STOCK', vers: 'MANQUANT', lot: 'L1' },
  { code: 'T24', de: 'EN_TRANSIT', vers: 'MANQUANT', lot: 'L1' },
  { code: 'T25', de: 'MANQUANT', vers: 'EN_STOCK', lot: 'L1' },
  { code: 'T31', de: 'EN_PRET', vers: 'MANQUANT', lot: 'L1' },
  { code: 'T26', de: 'EN_STOCK', vers: 'PROPOSE_REFORME', lot: 'L1' },
  { code: 'T27', de: 'PROPOSE_REFORME', vers: 'EN_STOCK', lot: 'L1' },
  { code: 'T29', de: 'EN_SERVICE', vers: 'SORTI', lot: 'L1', modeSortieRequis: 'RESTITUTION' },
  { code: 'T30', de: 'EN_STOCK', vers: 'SORTI', lot: 'L1', modeSortieRequis: 'RESTITUTION' },
];

export interface ContexteTransition {
  /** Lots activés dans l'instance ; L1 seul au pilote. */
  lotsActifs?: readonly Lot[];
  modeSortie?: string;
}

/** Renvoie la transition autorisée, ou lève BIEN_TRANSITION_INTERDITE (RG-CYC-01). */
export function verifierTransition(
  de: StatutBien | null,
  vers: StatutBien,
  contexte: ContexteTransition = {},
): Transition {
  const lots = contexte.lotsActifs ?? ['L1'];
  const transition = TRANSITIONS.find(
    (t) =>
      t.de === de &&
      t.vers === vers &&
      lots.includes(t.lot) &&
      (t.modeSortieRequis === undefined || t.modeSortieRequis === contexte.modeSortie),
  );
  if (!transition) {
    throw new ErreurMetier('BIEN_TRANSITION_INTERDITE', `Transition ${de ?? '∅'} → ${vers} interdite.`, {
      regle: 'RG-CYC-01',
    });
  }
  return transition;
}

export function transitionsPossibles(de: StatutBien, lotsActifs: readonly Lot[] = ['L1']): Transition[] {
  return TRANSITIONS.filter((t) => t.de === de && lotsActifs.includes(t.lot));
}
