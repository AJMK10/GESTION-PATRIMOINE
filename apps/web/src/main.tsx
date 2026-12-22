import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { Application } from './application.js';
import { FlashProvider } from './flash.js';
import { MiseAJour, type ChargeurPermissions } from './mise-a-jour.js';
import './styles.css';

/** Droits de la personne connectée, pour ne lui annoncer que les nouveautés qui la concernent. */
const chargerPermissions: ChargeurPermissions = async () => {
  const moi = await fetch('/api/v1/moi', { headers: { accept: 'application/json' } });
  if (!moi.ok) return null;
  const m = (await moi.json()) as { derniereEntiteId?: string; entites?: { id: string }[] };
  const entite = m.derniereEntiteId ?? m.entites?.[0]?.id;
  if (!entite) return [];
  const r = await fetch('/api/v1/moi/permissions', {
    headers: { accept: 'application/json', 'x-entite-id': entite },
  });
  if (!r.ok) return null;
  return ((await r.json()) as { permissions: { permission: string }[] }).permissions.map((p) => p.permission);
};

createRoot(document.getElementById('racine')!).render(
  <StrictMode>
    <FlashProvider>
      <Application />
      <MiseAJour chargerPermissions={chargerPermissions} />
    </FlashProvider>
  </StrictMode>,
);
