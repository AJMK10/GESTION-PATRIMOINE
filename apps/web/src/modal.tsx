import type { ReactNode } from 'react';

type Proprietes = {
  titre: string;
  sousTitre?: string;
  ouvert: boolean;
  onFermer: () => void;
  children: ReactNode;
  largeur?: 'md' | 'lg';
};

/** Fenêtre modale réutilisable pour les formulaires de création / édition. */
export function Modal({ titre, sousTitre, ouvert, onFermer, children, largeur = 'md' }: Proprietes) {
  if (!ouvert) return null;
  return (
    <div className="modal-backdrop" role="presentation" onClick={onFermer}>
      <div
        className={`modal-panel${largeur === 'lg' ? ' modal-panel-lg' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-titre"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ak-card-header">
          <div>
            <h2 id="modal-titre">{titre}</h2>
            {sousTitre && <p>{sousTitre}</p>}
          </div>
          <button type="button" className="bouton bouton-secondaire" onClick={onFermer}>
            Fermer
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}
