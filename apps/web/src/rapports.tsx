import { useEffect, useState } from 'react';

import {
  appeler,
  ErreurApi,
  type BienResume,
  type DefinitionEtat,
  type Exercice,
  type PageBienResume,
  type PageExercice,
} from './api.js';
import { BoutonIcone } from './icones.js';
import { AlerteFlash } from './flash.js';
import { useActualisation } from './use-actualisation.js';

type Proprietes = {
  entiteId: string;
  filtresInitiaux?: Record<string, string>;
  onNaviguer?: (vue: string, filtres?: Record<string, string>) => void;
};

const CODES_TELECHARGEABLES = ['E01', 'E02', 'E03', 'E04', 'E05', 'E06', 'E09', 'E10', 'E19', 'E20', 'E21'];
/** États calculés sur un exercice : E02/E04 et notes 3A, 3C, 3D de la liasse SYSCOHADA. */
const CODES_PAR_EXERCICE = ['E02', 'E04', 'E19', 'E20', 'E21'];

/** Catalogue et production d’états (US-101 T1) — exercice / biens du système. */
export function Rapports({ entiteId, filtresInitiaux, onNaviguer }: Proprietes) {
  const [etats, setEtats] = useState<DefinitionEtat[]>([]);
  const [biens, setBiens] = useState<BienResume[]>([]);
  const [exercices, setExercices] = useState<Exercice[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [exercice, setExercice] = useState(filtresInitiaux?.exercice ?? '');
  const [bienId, setBienId] = useState(filtresInitiaux?.bienId ?? '');

  function chargerCatalogue() {
    return appeler<DefinitionEtat[]>('/api/v1/rapports', { entiteId }).then(setEtats);
  }

  useEffect(() => {
    void chargerCatalogue().catch((e: unknown) => {
      setMessage(e instanceof ErreurApi ? e.message : 'Chargement impossible.');
    });
    void appeler<PageBienResume>('/api/v1/biens?taille=50&statut=EN_SERVICE', { entiteId })
      .then((page) => {
        const liste = (page.donnees as BienResume[] | undefined) ?? [];
        setBiens(liste);
        setBienId((prev) => prev || filtresInitiaux?.bienId || liste[0]?.id || '');
      })
      .catch(() => undefined);
    void appeler<PageExercice>('/api/v1/exercices?taille=20', { entiteId })
      .then((page) => {
        const liste = (page.donnees as Exercice[] | undefined) ?? [];
        setExercices(liste);
        const ouvert = liste.find((e) => e.statut === 'OUVERT') ?? liste[0];
        setExercice(
          (prev) => prev || filtresInitiaux?.exercice || ouvert?.code || String(new Date().getFullYear()),
        );
      })
      .catch(() => undefined);
  }, [entiteId, filtresInitiaux?.bienId, filtresInitiaux?.exercice]);

  useEffect(() => {
    if (filtresInitiaux?.bienId) setBienId(filtresInitiaux.bienId);
    if (filtresInitiaux?.exercice) setExercice(filtresInitiaux.exercice);
  }, [filtresInitiaux?.bienId, filtresInitiaux?.exercice]);

  useEffect(() => {
    const code = filtresInitiaux?.code;
    if (!code || etats.length === 0) return;
    document.getElementById(`etat-${code}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [filtresInitiaux?.code, etats]);

  useActualisation(() => {
    void chargerCatalogue().catch(() => undefined);
  });

  async function telecharger(code: string) {
    setMessage(null);
    try {
      const params = new URLSearchParams({ format: 'csv' });
      if (CODES_PAR_EXERCICE.includes(code)) params.set('exercice', exercice);
      if (code === 'E03' || CODES_PAR_EXERCICE.includes(code)) params.set('plan', 'COMPTABLE');
      if (code === 'E03') {
        if (!bienId.trim()) {
          setMessage('Choisissez un bien pour E03 (ex. BIEN-000003 après révision de durée).');
          return;
        }
        params.set('bienId', bienId.trim());
      }
      const reponse = await fetch(`/api/v1/rapports/${code}?${params}`, {
        headers: { accept: 'text/csv', 'x-entite-id': entiteId },
      });
      if (!reponse.ok) {
        setMessage(`Échec ${reponse.status}`);
        return;
      }
      const blob = await reponse.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${code}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      setMessage(
        code === 'E03' || code === 'E02'
          ? `${code} téléchargé — reflète le plan courant (ex. 48 mois après révision).`
          : `${code} téléchargé.`,
      );
    } catch {
      setMessage('Téléchargement impossible.');
    }
  }

  return (
    <div className="contenu">
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>États</h1>
            <p>États réglementaires et de gestion de l’exercice, à exporter ou imprimer.</p>
          </div>
        </div>
        <div className="ak-card-body">
          <AlerteFlash message={message} />

          {onNaviguer && (
            <p className="etat" style={{ marginBottom: '1rem' }}>
              Parcours :{' '}
              <button
                type="button"
                className="bouton bouton-secondaire"
                onClick={() => onNaviguer('dotations')}
              >
                Amortissements
              </button>{' '}
              <button
                type="button"
                className="bouton bouton-secondaire"
                onClick={() => onNaviguer('ecritures')}
              >
                Écritures — lot CSV
              </button>{' '}
              <button
                type="button"
                className="bouton bouton-secondaire"
                onClick={() => onNaviguer('exercices')}
              >
                Exercices
              </button>
            </p>
          )}

          <div className="toolbar-inline" style={{ marginBottom: '1rem' }}>
            <label>
              Exercice
              <select value={exercice} onChange={(e) => setExercice(e.target.value)}>
                {exercices.length === 0 && (
                  <option value={exercice || String(new Date().getFullYear())}>
                    {exercice || new Date().getFullYear()}
                  </option>
                )}
                {exercices.map((ex) => (
                  <option key={ex.id} value={ex.code}>
                    {ex.code} ({ex.statut})
                  </option>
                ))}
              </select>
            </label>
            <label>
              Bien (E03)
              <select value={bienId} onChange={(e) => setBienId(e.target.value)}>
                {biens.length === 0 && <option value="">Aucun bien EN_SERVICE</option>}
                {biens.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.codeBien ?? b.id.slice(0, 8)} — {b.libelle}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {etats.length === 0 ? (
            <div className="empty-state">
              <strong>Aucun état</strong>
              <span>Le catalogue des états n’est pas encore disponible.</span>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="tableau tableau-hover org-table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Libellé</th>
                    <th>Formats</th>
                    <th className="col-actions">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {etats.map((e) => {
                    const continuite = e.code === 'E02' || e.code === 'E03';
                    const cible = filtresInitiaux?.code === e.code || (!filtresInitiaux?.code && continuite);
                    return (
                      <tr key={e.code} id={`etat-${e.code}`} className={cible ? 'ligne-active' : undefined}>
                        <td>
                          <code className="org-code">{e.code}</code>
                        </td>
                        <td>
                          <strong className="org-libelle">{e.libelle}</strong>
                          {continuite && <span className="etat"> · suite révision de durée</span>}
                        </td>
                        <td>{(e.formats ?? []).join(', ')}</td>
                        <td className="col-actions">
                          {CODES_TELECHARGEABLES.includes(e.code) ? (
                            <div className="org-actions" role="group" aria-label={`Actions ${e.code}`}>
                              <BoutonIcone
                                action="imprimer"
                                title="Télécharger CSV"
                                avecLibelle={continuite}
                                libelle={continuite ? 'CSV' : undefined}
                                onClick={() => void telecharger(e.code)}
                              />
                            </div>
                          ) : (
                            <span className="etat">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
