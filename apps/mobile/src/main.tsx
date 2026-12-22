import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './app.js';
import { MiseAJour, type ChargeurPermissions } from './mise-a-jour.js';
import { fetchApi, jetonCourant } from './session.js';
import { EspaceSignalement, jetonDeLAdresse } from './signalement.js';
import './styles.css';

/** Droits de la personne connectée (aucun pour un agent sans compte) : nouveautés qui la concernent. */
const chargerPermissions: ChargeurPermissions = async () => {
  const jeton = jetonCourant();
  if (!jeton) return null;
  const entetes = { accept: 'application/json', authorization: `Bearer ${jeton}` };
  const moi = await fetchApi('/api/v1/moi', { headers: entetes });
  if (!moi.ok) return null;
  const m = (await moi.json()) as { derniereEntiteId?: string; entites?: { id: string }[] };
  const entite = m.derniereEntiteId ?? m.entites?.[0]?.id;
  if (!entite) return [];
  const r = await fetchApi('/api/v1/moi/permissions', { headers: { ...entetes, 'x-entite-id': entite } });
  if (!r.ok) return null;
  return ((await r.json()) as { permissions: { permission: string }[] }).permissions.map((p) => p.permission);
};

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
    <MiseAJour chargerPermissions={chargerPermissions} />
  </StrictMode>,
);
