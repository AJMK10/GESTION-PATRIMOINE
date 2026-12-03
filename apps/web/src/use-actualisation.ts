import { useEffect } from 'react';

/**
 * Recharge automatiquement les données :
 * - à intervalle régulier
 * - au retour sur l’onglet / focus fenêtre
 */
export function useActualisation(charger: () => void | Promise<void>, intervalMs = 12_000): void {
  useEffect(() => {
    const executer = () => {
      void Promise.resolve(charger()).catch(() => undefined);
    };
    const surVisibilite = () => {
      if (document.visibilityState === 'visible') executer();
    };
    const timer = window.setInterval(executer, intervalMs);
    window.addEventListener('focus', executer);
    document.addEventListener('visibilitychange', surVisibilite);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', executer);
      document.removeEventListener('visibilitychange', surVisibilite);
    };
  }, [charger, intervalMs]);
}
