import { useCallback, useEffect, useState } from 'react';

import { appeler, ErreurApi, type PageTache, type Tache } from './api.js';
import { useConfirmation } from './confirmation.js';
import { BoutonIcone } from './icones.js';
import { AlerteFlash } from './flash.js';

interface Proprietes {
  entiteId: string;
  surChange?: () => void;
}

/** Corbeille de tâches / parcours (US-091). */
export function Taches({ entiteId, surChange }: Proprietes) {
  const { demander, dialogue } = useConfirmation();
  const [page, setPage] = useState<PageTache | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [motif, setMotif] = useState('');
  const [selection, setSelection] = useState<Tache | null>(null);

  const charger = useCallback(async () => {
    setMessage(null);
    try {
      const data = await appeler<PageTache>('/api/v1/taches?page=1&taille=50', { entiteId });
      setPage(data);
      setSelection((prev) => {
        if (!prev) return null;
        const liste = (data.donnees ?? []) as Tache[];
        return liste.find((t) => t.id === prev.id) ?? null;
      });
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Chargement impossible.');
    }
  }, [entiteId]);

  useEffect(() => {
    void charger();
  }, [charger]);

  async function action(t: Tache, chemin: string, corps?: Record<string, unknown>) {
    setMessage(null);
    try {
      await appeler(`/api/v1/taches/${t.id}/${chemin}`, {
        entiteId,
        method: 'POST',
        ifMatch: `"${t.version}"`,
        ...(corps ? { corps } : { corps: {} }),
      });
      await charger();
      surChange?.();
      setMotif('');
      setMessage('Action enregistrée.');
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Action refusée.');
    }
  }

  const elements = (page?.donnees ?? []) as Tache[];

  function confirmerRejet(t: Tache) {
    if (motif.trim().length < 3) {
      setMessage('Saisissez un motif de rejet (3 caractères minimum).');
      return;
    }
    const libelle = t.libelle ?? t.objetType;
    demander({
      titre: 'Confirmer le rejet',
      message: `Rejeter la tâche « ${libelle} » ? Motif : ${motif.trim()}`,
      libelleConfirmer: 'Rejeter',
      onConfirmer: async () => {
        await action(t, 'rejet', { motif: motif.trim() });
      },
    });
  }

  function peutDecider(t: Tache): boolean {
    return t.statut === 'A_TRAITER' || t.statut === 'EN_ATTENTE_AVIS' || t.statut === 'DELEGUEE';
  }

  return (
    <div className="contenu">
      {dialogue}
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Mes tâches</h1>
            <p>Corbeille de tâches et parcours d’approbation (US-091).</p>
          </div>
        </div>
        <div className="ak-card-body">
          <AlerteFlash message={message} />

          {!page ? (
            <p className="etat">Chargement…</p>
          ) : elements.length === 0 ? (
            <div className="empty-state">
              <strong>Aucune tâche</strong>
              <span>Aucune tâche en attente pour le moment.</span>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="tableau tableau-hover org-table">
                <thead>
                  <tr>
                    <th>Libellé</th>
                    <th>Objet</th>
                    <th>Statut</th>
                    <th>Créée le</th>
                    <th className="col-actions">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {elements.map((t) => (
                    <tr
                      key={t.id}
                      style={{ cursor: 'pointer' }}
                      className={selection?.id === t.id ? 'selectionnee' : undefined}
                      onClick={() => setSelection(t)}
                    >
                      <td>
                        <strong className="org-libelle">{t.libelle ?? t.objetType}</strong>
                      </td>
                      <td>
                        {t.objetType}
                        {t.objetId ? ` · ${t.objetId.slice(0, 8)}` : ''}
                      </td>
                      <td>
                        <span className="badge">{t.statut}</span>
                      </td>
                      <td>{new Date(t.creeLe).toLocaleString('fr-FR')}</td>
                      <td className="col-actions" onClick={(e) => e.stopPropagation()}>
                        <div
                          className="org-actions"
                          role="group"
                          aria-label={`Actions ${t.libelle ?? t.objetType}`}
                        >
                          <BoutonIcone action="voir" title="Détail" onClick={() => setSelection(t)} />
                          {t.statut === 'A_TRAITER' && (
                            <BoutonIcone
                              action="ouvrir"
                              title="Prendre en charge"
                              onClick={() => void action(t, 'prise-en-charge')}
                            />
                          )}
                          {peutDecider(t) && (
                            <BoutonIcone
                              action="valider"
                              title="Approuver"
                              onClick={() => void action(t, 'approbation')}
                            />
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {selection && (
        <div className="ak-card" style={{ marginTop: '1rem' }}>
          <div className="ak-card-header">
            <div>
              <h2>{selection.libelle ?? selection.objetType}</h2>
              <p>
                <span className="badge">{selection.statut}</span>
                {` · ${selection.objetType}`}
                {selection.objetId ? ` · ${selection.objetId}` : ''}
              </p>
            </div>
          </div>
          <div className="ak-card-body">
            <dl className="fiche-dl">
              <div>
                <dt>Créée le</dt>
                <dd>{new Date(selection.creeLe).toLocaleString('fr-FR')}</dd>
              </div>
              <div>
                <dt>Échéance</dt>
                <dd>{selection.echeance ? new Date(selection.echeance).toLocaleString('fr-FR') : '—'}</dd>
              </div>
              <div>
                <dt>Étape</dt>
                <dd>
                  {selection.etapeLibelle ?? '—'}
                  {selection.etapeOrdre != null ? ` · n° ${selection.etapeOrdre}` : ''}
                </dd>
              </div>
              <div>
                <dt>N° objet</dt>
                <dd>{selection.numeroObjet ?? selection.objetId.slice(0, 8)}</dd>
              </div>
            </dl>

            {peutDecider(selection) && (
              <>
                <label style={{ display: 'block', marginTop: '1rem' }}>
                  Motif (rejet / renvoi)
                  <input
                    value={motif}
                    onChange={(e) => setMotif(e.target.value)}
                    placeholder="Motif obligatoire pour rejeter ou renvoyer"
                    style={{ width: '100%' }}
                  />
                </label>
                <div className="org-actions" style={{ marginTop: '0.85rem' }}>
                  {selection.statut === 'A_TRAITER' && (
                    <BoutonIcone
                      action="ouvrir"
                      avecLibelle
                      libelle="Prendre en charge"
                      onClick={() => void action(selection, 'prise-en-charge')}
                    />
                  )}
                  <BoutonIcone
                    action="valider"
                    avecLibelle
                    libelle="Approuver"
                    onClick={() => void action(selection, 'approbation')}
                  />
                  <BoutonIcone
                    action="supprimer"
                    avecLibelle
                    libelle="Rejeter"
                    onClick={() => confirmerRejet(selection)}
                  />
                  <BoutonIcone
                    action="modifier"
                    avecLibelle
                    libelle="Renvoyer"
                    onClick={() => {
                      if (motif.trim().length < 3) {
                        setMessage('Saisissez un motif de renvoi (3 caractères minimum).');
                        return;
                      }
                      void action(selection, 'renvoi', { motif: motif.trim() });
                    }}
                  />
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
