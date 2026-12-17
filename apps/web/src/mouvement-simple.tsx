import type { ReactNode } from 'react';

import type { Structure } from './api.js';

/** Service de tête : il représente toute l'organisation. */
export function structureRacine(structures: Structure[]): Structure | undefined {
  return structures.find((s) => !s.parentId) ?? structures[0];
}

/** Confirmation commune aux mouvements d'un bien faits en une page. */
export function SuccesMouvement({
  bienId,
  enregistre,
  libelleAutre,
  onAutre,
  onNaviguer,
  children,
}: {
  bienId: string;
  /** Faux : un responsable doit encore valider. */
  enregistre: boolean;
  libelleAutre: string;
  onAutre: () => void;
  onNaviguer: (vue: string, filtres?: Record<string, string>) => void;
  children: ReactNode;
}) {
  return (
    <section className="simple-page">
      <div className="simple-succes">
        <span className="simple-coche" aria-hidden>
          ✓
        </span>
        <h1>{enregistre ? 'C’est enregistré' : 'Demande envoyée'}</h1>
        <p>{children}</p>
        <div className="simple-suite">
          <button type="button" className="bouton" onClick={() => onNaviguer('biens', { bienId })}>
            Voir le bien
          </button>
          <button type="button" className="bouton bouton-secondaire" onClick={onAutre}>
            {libelleAutre}
          </button>
        </div>
      </div>
    </section>
  );
}
