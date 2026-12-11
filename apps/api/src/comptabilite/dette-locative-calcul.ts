/** ENT-03 : échéancier de dette locative IFRS 16 (côté lessee) — calcul pur, testable indépendamment. */

export type Periodicite = 'MENSUELLE' | 'TRIMESTRIELLE' | 'ANNUELLE';

const PERIODES_PAR_AN: Record<Periodicite, number> = {
  MENSUELLE: 12,
  TRIMESTRIELLE: 4,
  ANNUELLE: 1,
};

export type EcheanceCalculee = {
  rang: number;
  interet: string;
  principal: string;
  soldeApres: string;
};

function centimes(v: number): number {
  return Math.round(v * 100);
}

/** Nombre de périodes couvrant dureeMois selon la périodicité (arrondi au supérieur). */
export function nombreEcheances(dureeMois: number, periodicite: Periodicite): number {
  const moisParPeriode = 12 / PERIODES_PAR_AN[periodicite];
  return Math.ceil(dureeMois / moisParPeriode);
}

/**
 * Échéancier intérêt/principal (méthode du taux d'intérêt effectif, RG-CPT-11 / IFRS 16) :
 * intérêt(n) = solde(n-1) × taux de la période ; principal(n) = loyer − intérêt(n), plafonné au
 * solde restant. La dernière échéance solde intégralement la dette (le loyer contractuel n'étant
 * pas nécessairement l'annuité exacte de montantInitial au taux donné).
 */
export function genererEcheancier(p: {
  montantInitial: number;
  loyerPeriodique: number;
  tauxActualisationAnnuel: number;
  nbEcheances: number;
  periodicite: Periodicite;
}): EcheanceCalculee[] {
  const tauxPeriode = p.tauxActualisationAnnuel / 100 / PERIODES_PAR_AN[p.periodicite];
  const loyer = centimes(p.loyerPeriodique);
  let solde = centimes(p.montantInitial);
  const resultat: EcheanceCalculee[] = [];
  for (let rang = 1; rang <= p.nbEcheances; rang += 1) {
    const dernier = rang === p.nbEcheances;
    const interetTheorique = Math.round(solde * tauxPeriode);
    let principal = dernier ? solde : Math.min(Math.max(loyer - interetTheorique, 0), solde);
    const interet = dernier ? Math.max(loyer - principal, 0) : interetTheorique;
    if (principal > solde) principal = solde;
    solde = Math.max(solde - principal, 0);
    resultat.push({
      rang,
      interet: (interet / 100).toFixed(2),
      principal: (principal / 100).toFixed(2),
      soldeApres: (solde / 100).toFixed(2),
    });
  }
  return resultat;
}
