/** Bandeau d'essai / d'abonnement affiché sur tous les écrans (état fourni par /api/v1/moi). */

export type AbonnementMoi = {
  etat: 'ESSAI' | 'ESSAI_EXPIRE' | 'ACTIF' | 'A_RENOUVELER' | 'IMPAYE' | 'SUSPENDU' | 'RESILIE';
  lectureSeule: boolean;
  joursRestants: number | null;
} | null;

export type NiveauBandeau = 'info' | 'alerte' | 'critique';

/** Message selon l'état ; null quand rien n'est à signaler (abonnement actif, espace sans abonnement). */
export function messageAbonnement(
  a: AbonnementMoi | undefined,
): { niveau: NiveauBandeau; texte: string; action: string } | null {
  if (!a) return null;
  const j = a.joursRestants ?? 0;
  switch (a.etat) {
    case 'ESSAI':
      if (j <= 1)
        return {
          niveau: 'critique',
          texte: 'Dernier jour de votre essai gratuit.',
          action: 'Souscrire maintenant',
        };
      if (j <= 3)
        return { niveau: 'alerte', texte: `Essai gratuit : plus que ${j} jours.`, action: 'Souscrire' };
      return { niveau: 'info', texte: `Essai gratuit : ${j} jours restants.`, action: 'Voir les offres' };
    case 'ESSAI_EXPIRE':
      return {
        niveau: 'critique',
        texte: 'Essai terminé : votre espace est en lecture seule (consultation et exports possibles).',
        action: 'Souscrire',
      };
    case 'A_RENOUVELER':
      return {
        niveau: 'alerte',
        texte: 'Échéance dépassée : réglez votre abonnement sous 7 jours.',
        action: 'Régler',
      };
    case 'IMPAYE':
    case 'SUSPENDU':
    case 'RESILIE':
      return {
        niveau: 'critique',
        texte: 'Abonnement à régulariser : votre espace est en lecture seule.',
        action: 'Régler',
      };
    default:
      return null;
  }
}

export function BandeauAbonnement({
  abonnement,
  onAction,
}: {
  abonnement: AbonnementMoi | undefined;
  /** Absent pour les utilisateurs qui ne gèrent pas l'abonnement : simple information. */
  onAction?: (() => void) | undefined;
}) {
  const m = messageAbonnement(abonnement);
  if (!m) return null;
  return (
    <div className={`bandeau-abonnement ${m.niveau}`} role={m.niveau === 'info' ? 'status' : 'alert'}>
      <span>
        {m.texte}
        {!onAction && ' Contactez l’administrateur de votre espace.'}
      </span>
      {onAction && (
        <button type="button" onClick={onAction}>
          {m.action}
        </button>
      )}
    </div>
  );
}
