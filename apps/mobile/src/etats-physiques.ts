/* Copie de apps/web/src/etats-physiques.ts : garder les deux identiques. */
/** États physiques d'un bien (référentiel ETAT_PHYSIQUE), du meilleur au pire. */
export const ETATS_PHYSIQUES = [
  { code: 'NEUF', libelle: 'Neuf', ton: 'succes' },
  { code: 'BON', libelle: 'Bon', ton: 'succes' },
  { code: 'MOYEN', libelle: 'Moyen', ton: 'attente' },
  { code: 'MAUVAIS', libelle: 'Mauvais', ton: 'erreur' },
  { code: 'HORS_SERVICE', libelle: 'Hors service', ton: 'erreur' },
] as const;

/** État proposé par défaut au comptage : la plupart des biens comptés sont en bon état. */
export const ETAT_PAR_DEFAUT = 'BON';

/** Bien dont l'état n'a jamais été noté. */
export const NON_RENSEIGNE = 'NON_RENSEIGNE';

export function libelleEtat(code: string | null | undefined): string {
  if (!code || code === NON_RENSEIGNE) return 'Non noté';
  return ETATS_PHYSIQUES.find((e) => e.code === code)?.libelle ?? code;
}

/** Classe de badge (badge-ok, badge-warn, badge-danger) selon la gravité de l'état. */
export function classeEtat(code: string | null | undefined): string {
  const ton = ETATS_PHYSIQUES.find((e) => e.code === code)?.ton;
  return ton === 'succes'
    ? 'badge-ok'
    : ton === 'attente'
      ? 'badge-warn'
      : ton === 'erreur'
        ? 'badge-danger'
        : '';
}
