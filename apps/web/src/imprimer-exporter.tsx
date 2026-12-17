import { useState } from 'react';

import { Modal } from './modal.js';

const ETATS = [
  { code: 'E01', titre: 'Liste de tous les biens', sous: 'Code, nom, lieu, responsable, valeur' },
  {
    code: 'E02',
    titre: 'Amortissements de l’année',
    sous: 'Valeur d’achat, usure et valeur actuelle',
    exercice: true,
  },
  { code: 'E05', titre: 'Biens achetés', sous: 'Toutes les entrées' },
  { code: 'E06', titre: 'Biens sortis', sous: 'Vendus, donnés ou jetés' },
];

/** Les états les plus utiles, en un clic ; le catalogue complet reste dans « Rapports ». */
export function ImprimerExporter({
  entiteId,
  ouvert,
  onFermer,
  onTousLesRapports,
}: {
  entiteId: string;
  ouvert: boolean;
  onFermer: () => void;
  onTousLesRapports?: (() => void) | undefined;
}) {
  const [message, setMessage] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);

  async function produire(etat: (typeof ETATS)[number], format: 'pdf' | 'xlsx') {
    setEnCours(true);
    setMessage(null);
    try {
      const params = new URLSearchParams({ format });
      if (etat.exercice) {
        params.set('exercice', String(new Date().getFullYear()));
        params.set('plan', 'COMPTABLE');
      }
      const reponse = await fetch(`/api/v1/rapports/${etat.code}?${params}`, {
        headers: { 'x-entite-id': entiteId },
      });
      if (!reponse.ok) {
        const probleme = (await reponse.json().catch(() => ({}))) as { detail?: string };
        setMessage(probleme.detail ?? 'Ce document n’a pas pu être préparé.');
        return;
      }
      const url = URL.createObjectURL(await reponse.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = `${etat.titre.replaceAll('’', '-')}.${format}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setMessage('Ce document n’a pas pu être préparé.');
    } finally {
      setEnCours(false);
    }
  }

  return (
    <Modal titre="Imprimer ou exporter" ouvert={ouvert} onFermer={onFermer}>
      {message && <p role="alert">{message}</p>}
      <ul className="exports-liste">
        {ETATS.map((e) => (
          <li key={e.code}>
            <span>
              <strong>{e.titre}</strong>
              <small>{e.sous}</small>
            </span>
            <span className="exports-formats">
              <button
                type="button"
                className="bouton bouton-secondaire"
                disabled={enCours}
                aria-label={`${e.titre} en PDF`}
                onClick={() => void produire(e, 'pdf')}
              >
                PDF
              </button>
              <button
                type="button"
                className="bouton bouton-secondaire"
                disabled={enCours}
                aria-label={`${e.titre} pour Excel`}
                onClick={() => void produire(e, 'xlsx')}
              >
                Excel
              </button>
            </span>
          </li>
        ))}
      </ul>
      {onTousLesRapports && (
        <button type="button" className="lien" onClick={onTousLesRapports}>
          Voir tous les rapports
        </button>
      )}
    </Modal>
  );
}
