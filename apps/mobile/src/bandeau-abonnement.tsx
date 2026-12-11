import type { AbonnementMoi } from './app.js';

/** Bandeau d'essai / d'abonnement de l'application mobile (état fourni par /api/v1/moi). */

const URL_ESPACE_WEB = ((import.meta.env['VITE_URL_APPLICATION'] as string | undefined) ?? '').replace(
  /\/$/,
  '',
);

export function messageAbonnement(
  a: AbonnementMoi | undefined,
): { niveau: 'info' | 'alerte' | 'critique'; texte: string } | null {
  if (!a) return null;
  const j = a.joursRestants ?? 0;
  switch (a.etat) {
    case 'ESSAI':
      if (j <= 1) return { niveau: 'critique', texte: 'Dernier jour d’essai gratuit.' };
      if (j <= 3) return { niveau: 'alerte', texte: `Essai gratuit : plus que ${j} jours.` };
      return { niveau: 'info', texte: `Essai gratuit : ${j} jours restants.` };
    case 'ESSAI_EXPIRE':
      return {
        niveau: 'critique',
        texte: 'Essai terminé : consultation seule, les inventaires ne sont plus envoyés.',
      };
    case 'A_RENOUVELER':
      return { niveau: 'alerte', texte: 'Échéance dépassée : abonnement à régler sous 7 jours.' };
    case 'IMPAYE':
    case 'SUSPENDU':
    case 'RESILIE':
      return {
        niveau: 'critique',
        texte: 'Abonnement à régulariser : les inventaires ne sont plus envoyés.',
      };
    default:
      return null;
  }
}

export function BandeauAbonnement({ abonnement }: { abonnement: AbonnementMoi | undefined }) {
  const m = messageAbonnement(abonnement);
  if (!m) return null;
  return (
    <div className={`bandeau-abonnement ${m.niveau}`} role={m.niveau === 'info' ? 'status' : 'alert'}>
      <span>{m.texte}</span>
      {URL_ESPACE_WEB ? (
        <a href={`${URL_ESPACE_WEB}/#abonnement`} target="_blank" rel="noopener">
          Gérer l’abonnement
        </a>
      ) : (
        <small>Abonnement : depuis l’espace web SIGP.</small>
      )}
    </div>
  );
}
