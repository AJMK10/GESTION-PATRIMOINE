import { useEffect, useState } from 'react';

import { appeler, type BienResume, type PageBienResume } from './api.js';

/** Recherche et choix d'un bien par son nom ou son code. */
export function ChoixBien({
  entiteId,
  statuts,
  bien,
  onChoisir,
}: {
  entiteId: string;
  /** Seuls les biens dans ces statuts sont proposés. */
  statuts: readonly string[];
  bien: BienResume | null;
  onChoisir: (bien: BienResume | null) => void;
}) {
  const [q, setQ] = useState('');
  const [resultats, setResultats] = useState<BienResume[] | null>(null);
  const filtreStatuts = statuts.map((s) => `&statut=${s}`).join('');

  useEffect(() => {
    if (bien) return;
    let actif = true;
    const attente = window.setTimeout(() => {
      const recherche = q.trim() ? `&q=${encodeURIComponent(q.trim())}` : '';
      appeler<PageBienResume>(`/api/v1/biens?taille=8${filtreStatuts}${recherche}`, { entiteId })
        .then((page) => actif && setResultats((page.donnees ?? []) as BienResume[]))
        .catch(() => actif && setResultats([]));
    }, 250);
    return () => {
      actif = false;
      window.clearTimeout(attente);
    };
  }, [q, bien, entiteId, filtreStatuts]);

  if (bien) {
    return (
      <div className="simple-champ">
        <span className="simple-libelle">Quel bien ?</span>
        <div className="choix-bien-retenu">
          <span>
            <strong>{bien.libelle}</strong>
            <small>
              {bien.codeBien}
              {bien.localisation?.libelle ? ` · ${bien.localisation.libelle}` : ''}
            </small>
          </span>
          <button type="button" className="bouton bouton-secondaire" onClick={() => onChoisir(null)}>
            Changer
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="simple-champ">
      <label>
        <span className="simple-libelle">Quel bien ?</span>
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Tapez le nom ou le code du bien"
          autoComplete="off"
        />
      </label>
      {resultats && resultats.length === 0 ? (
        <p className="etat">{q.trim() ? 'Aucun bien ne correspond.' : 'Aucun bien disponible.'}</p>
      ) : (
        <ul className="choix-bien-liste">
          {(resultats ?? []).map((b) => (
            <li key={b.id}>
              <button type="button" onClick={() => onChoisir(b)}>
                <strong>{b.libelle}</strong>
                <small>
                  {b.codeBien}
                  {b.localisation?.libelle ? ` · ${b.localisation.libelle}` : ''}
                </small>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
