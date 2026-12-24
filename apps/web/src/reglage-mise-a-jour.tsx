import { useState } from 'react';

import { rechercherMiseAJour, VERSION_SIGP, type ResultatRecherche } from './mise-a-jour.js';

const MESSAGES: Record<'repos' | 'recherche' | ResultatRecherche, string> = {
  repos: 'SIGP vérifie tout seul toutes les 15 minutes. Vous pouvez aussi vérifier maintenant.',
  recherche: 'Recherche d’une nouvelle version…',
  'a-jour': '✓ Vous avez la dernière version de SIGP.',
  disponible:
    'Une nouvelle version est prête : regardez ce qui change, puis mettez à jour quand vous voulez.',
  impossible: 'Vérification impossible pour le moment : vérifiez votre connexion internet, puis réessayez.',
};

/** Réglages : version installée et recherche d'une mise à jour à la demande. */
export function ReglageMiseAJour() {
  const [etat, setEtat] = useState<'repos' | 'recherche' | ResultatRecherche>('repos');

  async function rechercher() {
    setEtat('recherche');
    setEtat(await rechercherMiseAJour().catch((): ResultatRecherche => 'impossible'));
  }

  return (
    <section className="rubrique-groupe">
      <h2>Mise à jour de SIGP</h2>
      <div className={`reglage-maj${etat === 'a-jour' ? ' a-jour' : ''}`}>
        <span className="reglage-maj-icone" aria-hidden="true">
          ⟳
        </span>
        <span className="reglage-maj-texte">
          <strong>Version installée : {VERSION_SIGP}</strong>
          <small role="status">{MESSAGES[etat]}</small>
        </span>
        <button
          type="button"
          className="bouton"
          disabled={etat === 'recherche'}
          onClick={() => void rechercher()}
        >
          {etat === 'recherche'
            ? 'Recherche…'
            : etat === 'disponible'
              ? 'Voir ce qui change'
              : 'Rechercher une mise à jour'}
        </button>
      </div>
    </section>
  );
}
