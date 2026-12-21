import { useEffect, useState } from 'react';

import { appeler, ErreurApi, type EtatDemarrage } from './api.js';
import { AlerteFlash } from './flash.js';
import { Picto } from './picto.js';

const CHOIX = [
  {
    simple: true,
    titre: 'Simple',
    picto: 'rapide',
    sous: 'Affecter, déplacer ou reprendre un bien est enregistré tout de suite. Une seule personne suffit, aussi pour un inventaire ou une réparation.',
  },
  {
    simple: false,
    titre: 'Contrôlée',
    picto: 'circuits',
    sous: 'Une personne prépare, une autre valide (choisie par son nom et prévenue), et celui qui reçoit le bien signe.',
  },
] as const;

/** Choix entre validation simple et contrôlée, pour toute l'organisation. */
export function ReglageValidation({ entiteId }: { entiteId: string }) {
  const [simple, setSimple] = useState<boolean | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    void appeler<EtatDemarrage>('/api/v1/demarrage', { entiteId })
      .then((d) => setSimple(d.validationSimple))
      .catch(() => setSimple(null));
  }, [entiteId]);

  async function choisir(valeur: boolean) {
    if (valeur === simple) return;
    setEnCours(true);
    setMessage(null);
    try {
      const d = await appeler<EtatDemarrage>('/api/v1/demarrage/validation', {
        entiteId,
        method: 'PUT',
        corps: { simple: valeur },
      });
      setSimple(d.validationSimple);
      setMessage(d.validationSimple ? 'Validation simple activée.' : 'Validation contrôlée activée.');
    } catch (e: unknown) {
      setMessage(e instanceof ErreurApi ? e.message : 'Le réglage n’a pas pu être enregistré.');
    } finally {
      setEnCours(false);
    }
  }

  if (simple === null) return null;
  return (
    <section className="rubrique-groupe">
      <h2>Validation des mouvements</h2>
      <AlerteFlash message={message} />
      <fieldset className="simple-choix deux" disabled={enCours}>
        <legend className="sr-only">Validation des mouvements</legend>
        {CHOIX.map((c) => (
          <label key={c.titre} className={simple === c.simple ? 'actif' : undefined}>
            <input
              type="radio"
              name="validation"
              checked={simple === c.simple}
              onChange={() => void choisir(c.simple)}
            />
            <Picto vue={c.picto} />
            <span>
              <strong>{c.titre}</strong>
              <small>{c.sous}</small>
            </span>
          </label>
        ))}
      </fieldset>
      <p className="simple-note">
        Dans les deux cas, vendre ou jeter un bien, clôturer les comptes et nommer un administrateur demandent
        deux personnes. L’historique garde toujours le nom de celui qui a agi.
      </p>
    </section>
  );
}
