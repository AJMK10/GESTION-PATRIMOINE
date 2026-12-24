import { useCallback, useEffect, useState } from 'react';

import { appeler, ErreurApi } from './api.js';

type Convention = 'JOURS_REELS' | 'TRENTE_360' | 'MOIS_ENTIERS';
type Arrondi = 'DEMI_SUPERIEUR' | 'DEMI_PAIR' | 'INFERIEUR' | 'SUPERIEUR';

type Regles = {
  conventionProrata: Convention;
  conventionProrataFiscal: Convention | null;
  modeArrondi: Arrondi;
};

type Etat = {
  courant: Regles & { choisi: boolean };
  enAttente: (Regles & { id: string; version: number; proposePar: string }) | null;
};

const CONVENTIONS: { code: Convention; libelle: string }[] = [
  { code: 'JOURS_REELS', libelle: 'Au jour près, calendrier réel (recommandé SYSCOHADA)' },
  { code: 'TRENTE_360', libelle: 'Au jour près, mois de 30 jours (année de 360 jours)' },
  { code: 'MOIS_ENTIERS', libelle: 'Par mois entier (le mois de mise en service compte en entier)' },
];

const ARRONDIS: { code: Arrondi; libelle: string }[] = [
  { code: 'DEMI_SUPERIEUR', libelle: 'Au plus proche (0,5 vers le haut)' },
  { code: 'DEMI_PAIR', libelle: 'Au plus proche (0,5 vers le pair)' },
  { code: 'INFERIEUR', libelle: 'Toujours vers le bas' },
  { code: 'SUPERIEUR', libelle: 'Toujours vers le haut' },
];

const libelle = (liste: { code: string; libelle: string }[], code: string | null) =>
  liste.find((x) => x.code === code)?.libelle ?? '—';

/**
 * Règles de calcul des amortissements de l'organisation : proposées par une personne, validées par
 * une autre ; elles s'appliquent aux biens enregistrés ensuite.
 */
export function ReglesAmortissement({ entiteId }: { entiteId: string }) {
  const [etat, setEtat] = useState<Etat | null>(null);
  const [convention, setConvention] = useState<Convention>('JOURS_REELS');
  const [arrondi, setArrondi] = useState<Arrondi>('DEMI_SUPERIEUR');
  const [message, setMessage] = useState<string | null>(null);

  const charger = useCallback(async () => {
    try {
      const e = await appeler<Etat>('/api/v1/regles-amortissement', { entiteId });
      setEtat(e);
      if (e.courant.choisi) {
        setConvention(e.courant.conventionProrata);
        setArrondi(e.courant.modeArrondi);
      }
    } catch {
      setEtat(null);
    }
  }, [entiteId]);

  useEffect(() => {
    void charger();
  }, [charger]);

  async function proposer() {
    setMessage(null);
    try {
      const e = await appeler<Etat>('/api/v1/regles-amortissement', {
        entiteId,
        method: 'PUT',
        corps: { conventionProrata: convention, modeArrondi: arrondi },
      });
      setEtat(e);
      setMessage('Proposition enregistrée : une autre personne habilitée doit maintenant la valider.');
    } catch (err: unknown) {
      setMessage(err instanceof ErreurApi ? err.message : 'Enregistrement impossible.');
    }
  }

  async function valider() {
    if (!etat?.enAttente) return;
    setMessage(null);
    try {
      const e = await appeler<Etat>(`/api/v1/regles-amortissement/${etat.enAttente.id}/validation`, {
        entiteId,
        method: 'POST',
        ifMatch: `"${etat.enAttente.version}"`,
        corps: {},
      });
      setEtat(e);
      setMessage('Règles validées : elles s’appliquent aux biens enregistrés à partir de maintenant.');
    } catch (err: unknown) {
      setMessage(err instanceof ErreurApi ? err.message : 'Validation impossible.');
    }
  }

  if (!etat) return null;
  return (
    <div className="ak-card" style={{ marginTop: '1rem' }}>
      <div className="ak-card-header">
        <div>
          <h2>Règles de calcul</h2>
          <p>
            Comment compter le temps et arrondir les montants. Les biens déjà enregistrés gardent leurs règles
            (permanence des méthodes) ; les nouvelles valent pour les biens enregistrés ensuite.
          </p>
        </div>
      </div>
      <p>
        En vigueur : <strong>{libelle(CONVENTIONS, etat.courant.conventionProrata)}</strong> ; arrondi{' '}
        <strong>{libelle(ARRONDIS, etat.courant.modeArrondi).toLowerCase()}</strong>, au franc près.
        {!etat.courant.choisi && (
          <span className="etat"> (règle par défaut : votre organisation n’a pas encore choisi)</span>
        )}
      </p>
      {etat.enAttente && (
        <p className="etat">
          En attente de validation : {libelle(CONVENTIONS, etat.enAttente.conventionProrata)} ; arrondi{' '}
          {libelle(ARRONDIS, etat.enAttente.modeArrondi).toLowerCase()}.{' '}
          <button type="button" className="bouton bouton-primaire" onClick={() => void valider()}>
            Valider
          </button>
        </p>
      )}
      <div className="formulaire">
        <label>
          Prorata du temps
          <select value={convention} onChange={(e) => setConvention(e.target.value as Convention)}>
            {CONVENTIONS.map((c) => (
              <option key={c.code} value={c.code}>
                {c.libelle}
              </option>
            ))}
          </select>
        </label>
        <label>
          Arrondi des montants
          <select value={arrondi} onChange={(e) => setArrondi(e.target.value as Arrondi)}>
            {ARRONDIS.map((a) => (
              <option key={a.code} value={a.code}>
                {a.libelle}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="bouton bouton-primaire" onClick={() => void proposer()}>
          Proposer ces règles
        </button>
      </div>
      {message && <p className="etat">{message}</p>}
    </div>
  );
}
