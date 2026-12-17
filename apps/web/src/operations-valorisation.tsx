import { useCallback, useEffect, useState } from 'react';

import {
  appeler,
  ErreurApi,
  type BienResume,
  type OperationValorisation,
  type PageBienResume,
  type PageOperationValorisation,
} from './api.js';
import { BoutonIcone } from './icones.js';
import { Modal } from './modal.js';
import { AlerteFlash } from './flash.js';
import { useActualisation } from './use-actualisation.js';

type Proprietes = {
  entiteId: string;
  peutCreer: boolean;
  peutValider?: boolean;
  filtresInitiaux?: Record<string, string>;
  onNaviguer?: (vue: string, filtres?: Record<string, string>) => void;
};

/** Opérations de valorisation — révision de durée (US-054 T1). */
export function OperationsValorisation({
  entiteId,
  peutCreer,
  peutValider = false,
  filtresInitiaux,
  onNaviguer,
}: Proprietes) {
  const [operations, setOperations] = useState<OperationValorisation[]>([]);
  const [biens, setBiens] = useState<BienResume[]>([]);
  const [bienId, setBienId] = useState('');
  const [duree, setDuree] = useState('48');
  const [justification, setJustification] = useState('Révision durée suite à usage intensif');
  const [message, setMessage] = useState<string | null>(null);
  const [modalOuvert, setModalOuvert] = useState(false);
  const [operationCibleId, setOperationCibleId] = useState<string | null>(
    filtresInitiaux?.operationId ?? null,
  );

  const charger = useCallback(async () => {
    const page = await appeler<PageOperationValorisation>('/api/v1/operations-valorisation?taille=50', {
      entiteId,
    });
    setOperations((page.donnees as OperationValorisation[] | undefined) ?? []);
  }, [entiteId]);

  useEffect(() => {
    void charger().catch((e: unknown) => {
      setMessage(e instanceof ErreurApi ? e.message : 'Chargement impossible.');
    });
    void appeler<PageBienResume>('/api/v1/biens?taille=50&statut=EN_SERVICE', { entiteId })
      .then((page) => {
        const liste = (page.donnees as BienResume[] | undefined) ?? [];
        setBiens(liste);
        if (liste[0]) setBienId(liste[0].id);
      })
      .catch(() => undefined);
  }, [charger, entiteId]);

  useActualisation(charger);

  useEffect(() => {
    setOperationCibleId(filtresInitiaux?.operationId ?? null);
  }, [filtresInitiaux?.operationId]);

  useEffect(() => {
    if (!operationCibleId || operations.length === 0) return;
    document.getElementById(`valorisation-${operationCibleId}`)?.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    });
  }, [operationCibleId, operations]);

  function libelleBien(id: string): string {
    const b = biens.find((x) => x.id === id);
    return b ? `${b.codeBien ?? id.slice(0, 8)} — ${b.libelle}` : id.slice(0, 8);
  }

  async function creerEtSoumettre() {
    setMessage(null);
    if (!bienId || !justification.trim()) {
      setMessage('Bien et justification requis.');
      return;
    }
    try {
      let op = await appeler<OperationValorisation>('/api/v1/operations-valorisation', {
        entiteId,
        method: 'POST',
        corps: {
          bienId,
          type: 'REVISION_DUREE',
          dateEffet: new Date().toISOString().slice(0, 10),
          nouvelleDureeMois: Number.parseInt(duree, 10),
          justification: justification.trim(),
          typePlans: ['COMPTABLE'],
        },
      });
      op = await appeler<OperationValorisation>(`/api/v1/operations-valorisation/${op.id}/soumission`, {
        entiteId,
        method: 'POST',
        ifMatch: `"${op.version}"`,
        corps: {},
      });
      setMessage(`Opération soumise (${op.statut}) — à valider par la DAF (m.ouedraogo).`);
      setModalOuvert(false);
      await charger();
    } catch (e: unknown) {
      setMessage(e instanceof ErreurApi ? e.message : 'Création impossible.');
    }
  }

  async function valider(op: OperationValorisation) {
    setMessage(null);
    try {
      const apres = await appeler<OperationValorisation>(
        `/api/v1/operations-valorisation/${op.id}/validation`,
        {
          entiteId,
          method: 'POST',
          ifMatch: `"${op.version}"`,
          corps: {},
        },
      );
      setMessage(
        `Validée ${apres.numero ?? apres.id} — plan mis à jour. Continuité : fiche bien → Amortissement, puis États E02/E03.`,
      );
      await charger();
    } catch (e: unknown) {
      setMessage(e instanceof ErreurApi ? e.message : 'Validation refusée.');
    }
  }

  const derniereValidee = operations.find((o) => o.statut === 'VALIDEE');

  return (
    <div className="contenu">
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Valorisation</h1>
            <p>Révisions de durée et réévaluations, répercutées sur le plan d’amortissement.</p>
          </div>
          {peutCreer && (
            <BoutonIcone
              action="ajouter"
              avecLibelle
              libelle="Nouvelle opération"
              onClick={() => setModalOuvert(true)}
            />
          )}
        </div>

        <div className="ak-card-body">
          <AlerteFlash message={message} />

          {derniereValidee && onNaviguer && (
            <p className="etat" style={{ marginBottom: '1rem' }}>
              Continuité « {derniereValidee.justification ?? 'révision validée'} » (
              {derniereValidee.nouvelleDureeMois ?? '—'} mois) :{' '}
              <button
                type="button"
                className="bouton bouton-secondaire"
                onClick={() =>
                  onNaviguer('biens', {
                    bienId: derniereValidee.bienId,
                    onglet: 'amortissement',
                  })
                }
              >
                Voir le plan sur le bien
              </button>{' '}
              <button
                type="button"
                className="bouton bouton-secondaire"
                onClick={() =>
                  onNaviguer('rapports', {
                    bienId: derniereValidee.bienId,
                    code: 'E03',
                  })
                }
              >
                État E03
              </button>{' '}
              <button
                type="button"
                className="bouton bouton-secondaire"
                onClick={() => onNaviguer('ecritures')}
              >
                Écritures / lot CSV
              </button>{' '}
              <button
                type="button"
                className="bouton bouton-secondaire"
                onClick={() => onNaviguer('dotations')}
              >
                Amortissements mensuels
              </button>
            </p>
          )}

          {operations.length === 0 ? (
            <div className="empty-state">
              <strong>Aucune opération</strong>
              <span>Créez une révision de durée pour un bien en service.</span>
              {peutCreer && (
                <BoutonIcone
                  action="ajouter"
                  avecLibelle
                  libelle="Nouvelle opération"
                  onClick={() => setModalOuvert(true)}
                />
              )}
            </div>
          ) : (
            <div className="table-wrap">
              <table className="tableau tableau-hover org-table">
                <thead>
                  <tr>
                    <th>Numéro</th>
                    <th>Bien</th>
                    <th>Type</th>
                    <th>Durée</th>
                    <th>Statut</th>
                    <th>Justification</th>
                    <th className="col-actions">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {operations.map((o) => (
                    <tr
                      key={o.id}
                      id={`valorisation-${o.id}`}
                      className={o.id === operationCibleId ? 'ligne-active' : undefined}
                    >
                      <td>{o.numero ?? '—'}</td>
                      <td>{libelleBien(o.bienId)}</td>
                      <td>{o.type}</td>
                      <td>{o.nouvelleDureeMois != null ? `${o.nouvelleDureeMois} mois` : '—'}</td>
                      <td>
                        <span className="badge">{o.statut}</span>
                      </td>
                      <td>{o.justification ?? '—'}</td>
                      <td className="col-actions">
                        <div className="org-actions" role="group" aria-label={`Actions ${o.numero ?? o.id}`}>
                          {peutValider && o.statut === 'SOUMISE' && (
                            <BoutonIcone
                              action="valider"
                              title="Valider (DAF)"
                              avecLibelle
                              libelle="Valider DAF"
                              onClick={() => void valider(o)}
                            />
                          )}
                          {o.statut === 'VALIDEE' && onNaviguer && (
                            <BoutonIcone
                              action="voir"
                              title="Voir plan d’amortissement"
                              onClick={() =>
                                onNaviguer('biens', { bienId: o.bienId, onglet: 'amortissement' })
                              }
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

      <Modal
        ouvert={modalOuvert}
        onFermer={() => setModalOuvert(false)}
        titre="Nouvelle opération"
        sousTitre="Révision de durée d’amortissement"
      >
        <div className="formulaire">
          <label>
            Bien EN_SERVICE
            <select value={bienId} onChange={(e) => setBienId(e.target.value)}>
              {biens.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.codeBien ?? b.id.slice(0, 8)} — {b.libelle}
                </option>
              ))}
            </select>
          </label>
          <label>
            Nouvelle durée (mois)
            <input value={duree} onChange={(e) => setDuree(e.target.value)} />
          </label>
          <label>
            Justification
            <textarea value={justification} onChange={(e) => setJustification(e.target.value)} rows={3} />
          </label>
          <BoutonIcone
            action="ajouter"
            avecLibelle
            libelle="Créer & soumettre"
            onClick={() => void creerEtSoumettre()}
          />
        </div>
      </Modal>
    </div>
  );
}
