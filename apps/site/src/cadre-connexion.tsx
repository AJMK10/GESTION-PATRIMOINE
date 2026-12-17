import './connexion.css';

import { type ReactNode, useEffect, useRef } from 'react';

import { monterDefile } from './defile.js';

/** Page plein écran : formulaire à gauche, images défilantes à droite. Même décor que la connexion. */
export function CadreConnexion({ logo, children }: { logo: ReactNode; children: ReactNode }) {
  const zone = useRef<HTMLElement>(null);
  useEffect(
    () => (zone.current ? monterDefile(zone.current, '/connexion', '/burinfort-sa.png') : undefined),
    [],
  );
  return (
    <div className="sigp-page">
      <div className="sigp-cadre">
        <div className="sigp-formulaire">
          <a href="#/" className="cadre-retour">
            ← Retour au site
          </a>
          {logo}
          <div className="cadre-contenu">{children}</div>
          <footer className="cadre-pied">
            <img src="/burinfort-sa.png" alt="Une solution Burinfort SA" width={96} />
            <a href="#/cgu">Conditions</a>
            <a href="#/confidentialite">Confidentialité</a>
          </footer>
        </div>
        <aside className="sigp-defile" aria-label="Ce que fait SIGP" ref={zone} />
      </div>
    </div>
  );
}
