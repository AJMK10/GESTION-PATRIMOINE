/**
 * État effectif d'un abonnement SaaS (fonction pure, partagée par la garde d'API et le module SaaS).
 *
 *  - ESSAI          : essai en cours (joursRestants)
 *  - ESSAI_EXPIRE   : essai terminé sans paiement → lecture seule
 *  - ACTIF          : période payée en cours
 *  - A_RENOUVELER   : échéance dépassée, dans le délai de grâce → encore modifiable
 *  - IMPAYE         : délai de grâce dépassé → lecture seule
 *  - SUSPENDU / RESILIE → lecture seule
 *
 * Lecture seule : l'espace reste consultable et exportable (réversibilité), seules les
 * modifications sont refusées, sauf le paiement lui-même.
 */
export const DELAI_GRACE_JOURS = 7;

export type EtatEffectif =
  'ESSAI' | 'ESSAI_EXPIRE' | 'ACTIF' | 'A_RENOUVELER' | 'IMPAYE' | 'SUSPENDU' | 'RESILIE';

export interface AbonnementBrut {
  statut: string;
  fin_essai_le: Date | string | null;
  /** Premier jour non couvert par la dernière période payée (YYYY-MM-DD). */
  prochaine_echeance: Date | string | null;
  /** Résiliation demandée par le client, à effet à cette date (NULL = aucune en cours). */
  fin_prevue_le?: Date | string | null;
}

export interface EtatAbonnement {
  etat: EtatEffectif;
  lectureSeule: boolean;
  /** Jours avant la fin de l'essai ou de la période (négatif si dépassée). */
  joursRestants: number | null;
  /** Date d'effet d'une résiliation demandée (YYYY-MM-DD), passée ou à venir ; NULL sinon. */
  finPrevue: string | null;
}

const JOUR = 24 * 3600 * 1000;

function enDate(v: Date | string | null | undefined): Date | null {
  if (v === null || v === undefined) return null;
  return v instanceof Date ? v : new Date(v.length === 10 ? `${v}T00:00:00Z` : v);
}

function enJour(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function etatAbonnement(a: AbonnementBrut, maintenant: Date = new Date()): EtatAbonnement {
  const finPrevue = enDate(a.fin_prevue_le);
  const finPrevueVue = finPrevue ? enJour(finPrevue) : null;
  if (finPrevue && maintenant >= finPrevue) {
    return { etat: 'RESILIE', lectureSeule: true, joursRestants: null, finPrevue: finPrevueVue };
  }
  if (a.statut === 'SUSPENDU' || a.statut === 'RESILIE') {
    return { etat: a.statut, lectureSeule: true, joursRestants: null, finPrevue: finPrevueVue };
  }
  if (a.statut === 'ESSAI') {
    const fin = enDate(a.fin_essai_le);
    const jours = fin ? Math.ceil((fin.getTime() - maintenant.getTime()) / JOUR) : null;
    if (fin && maintenant > fin) {
      return { etat: 'ESSAI_EXPIRE', lectureSeule: true, joursRestants: jours, finPrevue: finPrevueVue };
    }
    return { etat: 'ESSAI', lectureSeule: false, joursRestants: jours, finPrevue: finPrevueVue };
  }
  const echeance = enDate(a.prochaine_echeance);
  if (!echeance) return { etat: 'ACTIF', lectureSeule: false, joursRestants: null, finPrevue: finPrevueVue };
  const jours = Math.ceil((echeance.getTime() - maintenant.getTime()) / JOUR);
  if (maintenant < echeance) {
    return { etat: 'ACTIF', lectureSeule: false, joursRestants: jours, finPrevue: finPrevueVue };
  }
  if (maintenant.getTime() < echeance.getTime() + DELAI_GRACE_JOURS * JOUR) {
    return { etat: 'A_RENOUVELER', lectureSeule: false, joursRestants: jours, finPrevue: finPrevueVue };
  }
  return { etat: 'IMPAYE', lectureSeule: true, joursRestants: jours, finPrevue: finPrevueVue };
}

/** Routes d'écriture autorisées même en lecture seule (payer, se déconnecter, préférences). */
export function ecritureAutoriseeEnLectureSeule(chemin: string): boolean {
  return (
    chemin.startsWith('/api/v1/abonnement') ||
    chemin.startsWith('/api/v1/plateforme') ||
    chemin.startsWith('/api/v1/assistance') ||
    chemin.startsWith('/auth/') ||
    chemin.startsWith('/api/v1/moi')
  );
}
