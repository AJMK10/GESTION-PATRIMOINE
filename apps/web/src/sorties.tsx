import { useCallback, useEffect, useState } from 'react';

import { appeler, ErreurApi } from './api.js';
import { BoutonIcone } from './icones.js';
import { AlerteFlash } from './flash.js';
import { useActualisation } from './use-actualisation.js';

type BienSorti = { bienId: string; codeBien: string; libelle: string };

type SortieEnregistree = {
  id: string;
  numero: string | null;
  statut: string;
  modeSortie: string;
  dateSortie: string;
  dossierId: string;
  dossierNumero: string | null;
  ordreSortie: string | null;
  biens: BienSorti[];
  version: number;
  valideLe: string | null;
};

type PageSorties = {
  donnees: SortieEnregistree[];
  page: number;
  taille: number;
  total: number;
};

type Proprietes = {
  entiteId: string;
  onNaviguer?: (vue: string, filtres?: Record<string, string>) => void;
};

function formaterDateSortie(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  const d = new Date(iso);
  if (!Number.isNaN(d.getTime())) {
    return d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }
  return iso;
}

function libelleMode(mode: string): string {
  if (mode === 'PERTE') return 'Perte';
  if (mode === 'VOL') return 'Vol';
  if (mode === 'DESTRUCTION') return 'Destruction';
  if (mode === 'CESSION') return 'Cession';
  if (mode === 'DON') return 'Don';
  return mode.replaceAll('_', ' ');
}

function ModeSortieBadge({ mode }: { mode: string }) {
  const perteOuVol = mode === 'PERTE' || mode === 'VOL';
  return (
    <span
      className={`mode-sortie ${perteOuVol ? 'mode-sortie-perte' : 'mode-sortie-autre'}`}
      title={libelleMode(mode)}
    >
      {perteOuVol ? (
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden
        >
          <circle cx="12" cy="12" r="10" />
          <line x1="15" y1="9" x2="9" y2="15" />
          <line x1="9" y1="9" x2="15" y2="15" />
        </svg>
      ) : (
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden
        >
          <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
          <polyline points="16 17 21 12 16 7" />
          <line x1="21" y1="12" x2="9" y2="12" />
        </svg>
      )}
      <span>{libelleMode(mode)}</span>
    </span>
  );
}

/** Registre des sorties exécutées (US-082). */
export function Sorties({ entiteId, onNaviguer }: Proprietes) {
  const [sorties, setSorties] = useState<SortieEnregistree[]>([]);
  const [filtre, setFiltre] = useState<'TOUTES' | 'VALIDEE' | 'SOUMISE' | 'BROUILLON'>('TOUTES');
  const [message, setMessage] = useState<string | null>(null);
  const [total, setTotal] = useState(0);

  const charger = useCallback(async () => {
    const qs = new URLSearchParams({ taille: '50' });
    if (filtre !== 'TOUTES') qs.set('statut', filtre);
    const page = await appeler<PageSorties>(`/api/v1/executions-sortie?${qs}`, { entiteId });
    setSorties(page.donnees ?? []);
    setTotal(page.total ?? 0);
  }, [entiteId, filtre]);

  useEffect(() => {
    void charger().catch((e: unknown) => {
      setMessage(e instanceof ErreurApi ? e.message : 'Chargement impossible.');
    });
  }, [charger]);

  useActualisation(charger);

  return (
    <div className="contenu">
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Sorties</h1>
            <p>Registre des exécutions (US-082) — biens sortis après réforme ou perte / vol.</p>
          </div>
          <label className="filtre-inline">
            Statut
            <select value={filtre} onChange={(e) => setFiltre(e.target.value as typeof filtre)}>
              <option value="TOUTES">Toutes</option>
              <option value="VALIDEE">Validées (SORTI)</option>
              <option value="SOUMISE">Soumises (attente DAF)</option>
              <option value="BROUILLON">Brouillons</option>
            </select>
          </label>
        </div>

        <div className="ak-card-body">
          <AlerteFlash message={message} />
          {onNaviguer && (
            <p className="etat" style={{ marginBottom: '1rem' }}>
              Amont / aval :{' '}
              <button
                type="button"
                className="bouton bouton-secondaire"
                onClick={() => onNaviguer('dossiers-sortie')}
              >
                Réforme
              </button>{' '}
              <button
                type="button"
                className="bouton bouton-secondaire"
                onClick={() => onNaviguer('declarations-perte')}
              >
                Perte / vol
              </button>{' '}
              <button
                type="button"
                className="bouton bouton-secondaire"
                onClick={() => onNaviguer('rapports', { code: 'E06' })}
              >
                État E06 sorties
              </button>{' '}
              <button type="button" className="bouton bouton-secondaire" onClick={() => onNaviguer('gmao')}>
                GMAO
              </button>
            </p>
          )}
          <p className="etat muted">
            {total} exécution{total > 1 ? 's' : ''}.
          </p>

          {sorties.length === 0 ? (
            <div className="empty-state">
              <strong>Aucune sortie enregistrée</strong>
              <span>
                Créez un dossier de réforme, exécutez-le puis validez-le (DAF) — les sorties validées
                apparaissent ici.
              </span>
              {onNaviguer && (
                <BoutonIcone
                  action="ouvrir"
                  avecLibelle
                  libelle="Aller à Réforme"
                  onClick={() => onNaviguer('dossiers-sortie')}
                />
              )}
            </div>
          ) : (
            <div className="table-wrap">
              <table className="tableau tableau-hover org-table">
                <thead>
                  <tr>
                    <th>N° exécution</th>
                    <th>Ordre</th>
                    <th>Dossier</th>
                    <th>Mode</th>
                    <th>Date sortie</th>
                    <th>Biens</th>
                    <th>Statut</th>
                  </tr>
                </thead>
                <tbody>
                  {sorties.map((s) => (
                    <tr key={s.id}>
                      <td>
                        <code>{s.numero ?? s.id.slice(0, 8)}</code>
                      </td>
                      <td>{s.ordreSortie ? <code>{s.ordreSortie}</code> : '—'}</td>
                      <td>
                        <code>{s.dossierNumero ?? s.dossierId.slice(0, 8)}</code>
                      </td>
                      <td>
                        <ModeSortieBadge mode={s.modeSortie} />
                      </td>
                      <td>
                        <time dateTime={s.dateSortie}>{formaterDateSortie(s.dateSortie)}</time>
                      </td>
                      <td>
                        {s.biens.length === 0
                          ? '—'
                          : s.biens.map((b) => (
                              <div key={b.bienId}>
                                <code>{b.codeBien}</code> {b.libelle}
                              </div>
                            ))}
                      </td>
                      <td>
                        <span
                          className={`badge ${
                            s.statut === 'VALIDEE'
                              ? 'badge-ok'
                              : s.statut === 'SOUMISE'
                                ? 'badge-warn'
                                : 'badge-info'
                          }`}
                        >
                          {s.statut}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
