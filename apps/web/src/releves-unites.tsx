import { useCallback, useEffect, useState } from 'react';

import { appeler, ErreurApi } from './api.js';

type Suivi = {
  unite: { code: string; libelle: string } | null;
  unitesTotales: string | null;
  unitesConsommees: string;
  releves: { id: string; dateReleve: string; unites: string; modifiable: boolean }[];
};

const nombre = (v: string | number) => Number(v).toLocaleString('fr-FR');

/**
 * Relevés d'usage d'un bien amorti par unités d'œuvre : chaque relevé donne les unités consommées
 * (km parcourus, heures…) depuis le précédent ; les amortissements suivent ces relevés.
 */
export function RelevesUnites({ entiteId, bienId }: { entiteId: string; bienId: string }) {
  const [suivi, setSuivi] = useState<Suivi | null>(null);
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [unites, setUnites] = useState('');
  const [message, setMessage] = useState<string | null>(null);

  const charger = useCallback(async () => {
    try {
      setSuivi(await appeler<Suivi>(`/api/v1/biens/${bienId}/releves-unites`, { entiteId }));
    } catch {
      setSuivi(null);
    }
  }, [bienId, entiteId]);

  useEffect(() => {
    void charger();
  }, [charger]);

  async function ajouter() {
    setMessage(null);
    try {
      setSuivi(
        await appeler<Suivi>(`/api/v1/biens/${bienId}/releves-unites`, {
          entiteId,
          method: 'POST',
          corps: { dateReleve: date, unites },
        }),
      );
      setUnites('');
      setMessage('Relevé enregistré : il sera pris en compte au prochain calcul des amortissements.');
    } catch (e: unknown) {
      setMessage(e instanceof ErreurApi ? e.message : 'Enregistrement impossible.');
    }
  }

  async function supprimer(id: string) {
    setMessage(null);
    try {
      setSuivi(
        await appeler<Suivi>(`/api/v1/biens/${bienId}/releves-unites/${id}`, { entiteId, method: 'DELETE' }),
      );
    } catch (e: unknown) {
      setMessage(e instanceof ErreurApi ? e.message : 'Suppression impossible.');
    }
  }

  if (!suivi?.unite) return null;
  const total = Number(suivi.unitesTotales ?? 0);
  const conso = Number(suivi.unitesConsommees);
  const pct = total > 0 ? Math.min(100, Math.round((conso / total) * 100)) : 0;
  return (
    <div style={{ marginTop: '1rem' }}>
      <h3>Relevés d’usage — {suivi.unite.libelle.toLowerCase()}</h3>
      <p>
        Ce bien s’amortit selon son usage : <strong>{nombre(conso)}</strong> sur{' '}
        <strong>{nombre(total)}</strong> attendus ({pct} %).
      </p>
      <div
        className="formulaire"
        style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-end', flexWrap: 'wrap' }}
      >
        <label>
          Date du relevé
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label>
          Consommé depuis le dernier relevé
          <input
            inputMode="decimal"
            value={unites}
            onChange={(e) => setUnites(e.target.value)}
            placeholder="ex. 4500"
          />
        </label>
        <button
          type="button"
          className="bouton bouton-primaire"
          onClick={() => void ajouter()}
          disabled={!unites.trim()}
        >
          Enregistrer le relevé
        </button>
      </div>
      {message && <p className="etat">{message}</p>}
      {suivi.releves.length > 0 && (
        <div className="table-wrap">
          <table className="tableau org-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Consommé</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {suivi.releves.map((r) => (
                <tr key={r.id}>
                  <td>{r.dateReleve}</td>
                  <td>{nombre(r.unites)}</td>
                  <td>
                    {r.modifiable ? (
                      <button
                        type="button"
                        className="bouton bouton-texte"
                        onClick={() => void supprimer(r.id)}
                      >
                        Supprimer
                      </button>
                    ) : (
                      <span className="etat">Pris en compte</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
