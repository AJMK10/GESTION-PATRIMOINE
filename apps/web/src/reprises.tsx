import { useCallback, useEffect, useState } from 'react';

import { appeler, ErreurApi, type PageReprise, type Reprise, type TacheAsynchrone } from './api.js';
import { Modal } from './modal.js';

type Proprietes = {
  entiteId: string;
  peutExecuter: boolean;
  peutValiderTotaux: boolean;
};

/** Reprise patrimoniale (US-031). */
export function Reprises({ entiteId, peutExecuter, peutValiderTotaux }: Proprietes) {
  const [reprises, setReprises] = useState<Reprise[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [modalDepot, setModalDepot] = useState(false);
  const [dateReprise, setDateReprise] = useState(() => new Date().toISOString().slice(0, 10));
  const [fichier, setFichier] = useState<File | null>(null);
  const [notif, setNotif] = useState<{
    titre: string;
    detail: string;
    type: 'succes' | 'info';
  } | null>(null);
  const [selection, setSelection] = useState<Reprise | null>(null);
  const [rapport, setRapport] = useState<{
    lignesValides: number;
    rejets: { ligne: number; colonne?: string; message: string }[];
  } | null>(null);

  const charger = useCallback(async () => {
    const page = await appeler<PageReprise>('/api/v1/reprises?taille=30', { entiteId });
    const liste = (page.donnees as Reprise[] | undefined) ?? [];
    setReprises(liste);
    setSelection((prev) => (prev ? (liste.find((r) => r.id === prev.id) ?? null) : null));
  }, [entiteId]);

  useEffect(() => {
    void charger().catch((e: unknown) => {
      setMessage(e instanceof ErreurApi ? e.message : 'Chargement impossible.');
    });
  }, [charger]);

  useEffect(() => {
    if (!selection?.id) {
      setRapport(null);
      return;
    }
    void appeler<{
      lignesValides: number;
      rejets: { ligne: number; colonne?: string; message: string }[];
    }>(`/api/v1/reprises/${selection.id}/rapport`, { entiteId })
      .then(setRapport)
      .catch(() => setRapport(null));
  }, [entiteId, selection?.id, selection?.statut]);

  useEffect(() => {
    const enAttente = reprises.some((r) => r.statut === 'DEPOSEE' && r.tacheAsynchroneId);
    if (!enAttente) return;
    const timer = window.setInterval(() => {
      void charger().catch(() => undefined);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [reprises, charger]);

  async function deposer() {
    if (!fichier) {
      setMessage('Choisissez un fichier CSV.');
      return;
    }
    setMessage(null);
    try {
      const corps = new FormData();
      corps.append('fichier', fichier);
      corps.append('dateReprise', dateReprise);
      const reponse = await fetch('/api/v1/reprises', {
        method: 'POST',
        headers: {
          'x-entite-id': entiteId,
          'idempotency-key': crypto.randomUUID(),
        },
        body: corps,
      });
      if (!reponse.ok) {
        setMessage(`Dépôt refusé (${reponse.status}).`);
        return;
      }
      const tache = (await reponse.json()) as TacheAsynchrone;
      setFichier(null);
      setModalDepot(false);
      setNotif({
        titre: 'Dépôt accepté',
        detail: tache.message ?? `Lot déposé pour la date ${dateReprise}.`,
        type: 'succes',
      });
      await charger();
    } catch {
      setMessage('Dépôt impossible.');
    }
  }

  async function controler(r: Reprise) {
    setMessage(null);
    try {
      await appeler<TacheAsynchrone>(`/api/v1/reprises/${r.id}/controle-a-blanc`, {
        entiteId,
        method: 'POST',
        ifMatch: `"${r.version}"`,
        cleIdempotence: crypto.randomUUID(),
      });
      setNotif({
        titre: 'Contrôle à blanc lancé',
        detail: `Reprise ${r.numero ?? r.id.slice(0, 8)} — vérification des lignes en cours.`,
        type: 'info',
      });
      await charger();
    } catch (e: unknown) {
      setMessage(e instanceof ErreurApi ? e.message : 'Contrôle refusé.');
    }
  }

  async function valider(r: Reprise) {
    setMessage(null);
    try {
      await appeler<Reprise>(`/api/v1/reprises/${r.id}/validation-totaux`, {
        entiteId,
        method: 'POST',
        ifMatch: `"${r.version}"`,
      });
      setNotif({
        titre: 'Totaux validés',
        detail: `Reprise ${r.numero ?? r.id.slice(0, 8)} prête pour le chargement.`,
        type: 'succes',
      });
      await charger();
    } catch (e: unknown) {
      setMessage(e instanceof ErreurApi ? e.message : 'Validation refusée.');
    }
  }

  async function chargerLot(r: Reprise) {
    setMessage(null);
    try {
      await appeler<TacheAsynchrone>(`/api/v1/reprises/${r.id}/chargement`, {
        entiteId,
        method: 'POST',
        ifMatch: `"${r.version}"`,
        cleIdempotence: crypto.randomUUID(),
      });
      setNotif({
        titre: 'Chargement lancé',
        detail: `Import définitif de la reprise ${r.numero ?? r.id.slice(0, 8)}.`,
        type: 'succes',
      });
      await charger();
    } catch (e: unknown) {
      setMessage(e instanceof ErreurApi ? e.message : 'Chargement refusé.');
    }
  }

  function badgeStatut(statut: string): string {
    switch (statut) {
      case 'CHARGEE':
      case 'TOTAUX_VALIDES':
        return 'badge-ok';
      case 'CONTROLEE':
      case 'DEPOSEE':
        return 'badge-warn';
      case 'REJETEE':
      case 'ERREUR':
        return 'badge-danger';
      default:
        return 'badge-info';
    }
  }

  function libelleStatut(statut: string): string {
    const map: Record<string, string> = {
      DEPOSEE: 'Déposée',
      CONTROLEE: 'Contrôlée',
      TOTAUX_VALIDES: 'Totaux validés',
      CHARGEE: 'Chargée',
      REJETEE: 'Rejetée',
      ERREUR: 'Erreur',
    };
    return map[statut] ?? statut;
  }

  return (
    <div className="contenu">
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Reprise patrimoniale</h1>
            <p>Import du patrimoine existant — US-031.</p>
          </div>
          {peutExecuter && (
            <button type="button" className="bouton" onClick={() => setModalDepot(true)}>
              Nouveau dépôt
            </button>
          )}
        </div>
        <div className="ak-card-body">
          {message && <p className="alerte">{message}</p>}

          {reprises.length === 0 ? (
            <div className="empty-state">
              <strong>Aucune reprise</strong>
              <span>Déposez un fichier CSV pour démarrer une reprise patrimoniale.</span>
              {peutExecuter && (
                <button type="button" className="bouton" onClick={() => setModalDepot(true)}>
                  Nouveau dépôt
                </button>
              )}
            </div>
          ) : (
            <table className="tableau tableau-hover">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>N°</th>
                  <th>Statut</th>
                  <th>Lignes</th>
                  <th>Valides</th>
                  <th>Rejets</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {reprises.map((r) => (
                  <tr
                    key={r.id}
                    style={{ cursor: 'pointer' }}
                    className={selection?.id === r.id ? 'selectionnee' : undefined}
                    onClick={() => setSelection(r)}
                  >
                    <td>{r.dateReprise}</td>
                    <td>{r.numero ?? '—'}</td>
                    <td>
                      <span className={`badge ${badgeStatut(r.statut)}`}>{libelleStatut(r.statut)}</span>
                    </td>
                    <td>{r.nombreLignes ?? 0}</td>
                    <td>{r.lignesValides ?? 0}</td>
                    <td>{r.lignesRejetees ?? 0}</td>
                    <td className="actions-ligne" onClick={(e) => e.stopPropagation()}>
                      {peutExecuter && r.statut === 'DEPOSEE' && (
                        <button
                          type="button"
                          className="bouton bouton-info"
                          onClick={() => void controler(r)}
                        >
                          Contrôler
                        </button>
                      )}
                      {peutValiderTotaux && r.statut === 'CONTROLEE' && (
                        <button
                          type="button"
                          className="bouton bouton-warning"
                          onClick={() => void valider(r)}
                        >
                          Valider totaux
                        </button>
                      )}
                      {peutExecuter && r.statut === 'TOTAUX_VALIDES' && (
                        <button
                          type="button"
                          className="bouton bouton-succes"
                          onClick={() => void chargerLot(r)}
                        >
                          Charger
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {selection && (
            <div style={{ marginTop: '1.5rem' }}>
              <h2>
                Détail · {selection.numero ?? selection.id.slice(0, 8)}{' '}
                <span className={`badge ${badgeStatut(selection.statut)}`}>
                  {libelleStatut(selection.statut)}
                </span>
              </h2>
              <p className="etat">
                {selection.lignesValides ?? 0} valides · {selection.lignesRejetees ?? 0} rejets ·{' '}
                {selection.nombreLignes ?? 0} lignes · date {selection.dateReprise}
              </p>
              {rapport && rapport.rejets.length > 0 ? (
                <div className="table-wrap">
                  <table className="tableau tableau-hover">
                    <thead>
                      <tr>
                        <th>Ligne</th>
                        <th>Colonne</th>
                        <th>Message</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rapport.rejets.slice(0, 50).map((r, i) => (
                        <tr key={`${r.ligne}-${i}`}>
                          <td>{r.ligne}</td>
                          <td>{r.colonne ?? '—'}</td>
                          <td>{r.message}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="etat">
                  {selection.statut === 'DEPOSEE'
                    ? 'Lancez le contrôle à blanc pour produire le rapport de rejets.'
                    : 'Aucun rejet listé pour ce lot.'}
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      <Modal
        ouvert={modalDepot}
        onFermer={() => setModalDepot(false)}
        titre="Nouveau dépôt"
        sousTitre="Fichier CSV de reprise patrimoniale"
      >
        <div className="formulaire">
          <label>
            Date de reprise
            <input
              type="date"
              value={dateReprise}
              onChange={(e) => setDateReprise(e.target.value)}
              required
            />
          </label>
          <label>
            Fichier CSV
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => setFichier(e.target.files?.[0] ?? null)}
              required
            />
          </label>
          <button type="button" className="bouton" onClick={() => void deposer()} disabled={!fichier}>
            Déposer
          </button>
        </div>
      </Modal>

      <Modal ouvert={notif != null} onFermer={() => setNotif(null)} titre={notif?.titre ?? ''}>
        {notif && (
          <div className="avancement-panel">
            <div className={notif.type === 'succes' ? 'notif-succes' : 'notif-info'}>
              <strong>{notif.titre}</strong>
              <span>{notif.detail}</span>
            </div>
            <button type="button" className="bouton" onClick={() => setNotif(null)}>
              Fermer
            </button>
          </div>
        )}
      </Modal>
    </div>
  );
}
