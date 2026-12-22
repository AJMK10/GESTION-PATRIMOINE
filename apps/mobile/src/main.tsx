import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './app.js';
import { MiseAJour } from './mise-a-jour.js';
import { jetonCourant } from './session.js';
import { EspaceSignalement, jetonDeLAdresse } from './signalement.js';
import './styles.css';

/** Choix « Se connecter » retenu sur ce téléphone : l'écran de connexion s'ouvre directement. */
const CLE_MODE_GESTION = 'sigp-mode-gestion';

/**
 * Sans session, l'application s'ouvre sur le signalement sans compte (agents) ; « Se connecter »
 * mène à l'inventaire (gestionnaires). Un QR de signalement ouvre toujours le signalement.
 */
function Racine() {
  const [signalement, setSignalement] = useState(
    () => Boolean(jetonDeLAdresse()) || (!jetonCourant() && localStorage.getItem(CLE_MODE_GESTION) !== '1'),
  );
  return signalement ? (
    <EspaceSignalement
      onConnexion={() => {
        localStorage.setItem(CLE_MODE_GESTION, '1');
        setSignalement(false);
      }}
    />
  ) : (
    <App
      onSignaler={() => {
        localStorage.removeItem(CLE_MODE_GESTION);
        setSignalement(true);
      }}
    />
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Racine />
    <MiseAJour />
  </StrictMode>,
);
