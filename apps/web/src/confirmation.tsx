import { useState, type ReactNode } from 'react';

import { BoutonIcone } from './icones.js';

export type DemandeConfirmation = {
  titre: string;
  message: string;
  /** Libellé du bouton de confirmation (défaut : Confirmer). */
  libelleConfirmer?: string;
  onConfirmer: () => void | Promise<void>;
};

type ProprietesDialogue = {
  ouvert: boolean;
  titre: string;
  message: string;
  libelleConfirmer?: string;
  enCours?: boolean;
  onAnnuler: () => void;
  onConfirmer: () => void;
};

/** Modale de confirmation avant suppression / désactivation. */
export function ConfirmationDialog({
  ouvert,
  titre,
  message,
  libelleConfirmer = 'Confirmer',
  enCours = false,
  onAnnuler,
  onConfirmer,
}: ProprietesDialogue) {
  if (!ouvert) return null;
  return (
    <div className="modal-backdrop" role="presentation" onClick={enCours ? undefined : onAnnuler}>
      <div
        className="modal-panel modal-confirm"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-titre"
        aria-describedby="confirm-message"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ak-card-header">
          <div>
            <h2 id="confirm-titre">{titre}</h2>
          </div>
        </div>
        <div className="modal-body">
          <p id="confirm-message" className="confirm-message">
            {message}
          </p>
          <div className="confirm-actions">
            <button type="button" className="bouton bouton-secondaire" disabled={enCours} onClick={onAnnuler}>
              Annuler
            </button>
            <BoutonIcone
              action="supprimer"
              avecLibelle
              libelle={enCours ? 'Traitement…' : libelleConfirmer}
              disabled={enCours}
              onClick={onConfirmer}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Hook : ouvre une confirmation avant une action destructive. */
export function useConfirmation(): {
  demander: (demande: DemandeConfirmation) => void;
  dialogue: ReactNode;
} {
  const [demande, setDemande] = useState<DemandeConfirmation | null>(null);
  const [enCours, setEnCours] = useState(false);

  return {
    demander(d) {
      setDemande(d);
    },
    dialogue: (
      <ConfirmationDialog
        ouvert={demande !== null}
        titre={demande?.titre ?? ''}
        message={demande?.message ?? ''}
        libelleConfirmer={demande?.libelleConfirmer}
        enCours={enCours}
        onAnnuler={() => {
          if (!enCours) setDemande(null);
        }}
        onConfirmer={() => {
          if (!demande || enCours) return;
          setEnCours(true);
          void Promise.resolve(demande.onConfirmer())
            .then(() => setDemande(null))
            .catch(() => undefined)
            .finally(() => setEnCours(false));
        }}
      />
    ),
  };
}
