import { useCallback, useEffect, useState } from 'react';

import { appeler, ErreurApi } from './api.js';
import { AlerteFlash } from './flash.js';
import { BoutonIcone } from './icones.js';
import {
  type DemandeDroit,
  LIBELLES_DROITS,
  STATUTS_DROITS,
  telechargerJson,
} from './mes-donnees-personnelles.js';
import { Modal } from './modal.js';
import { useActualisation } from './use-actualisation.js';

type Politique = { conservationAgentsMois: number; delaiReponseDroitsJours: number };
type Echeance = {
  agentId: string;
  matricule: string;
  nomComplet: string;
  dateDepart: string;
  finConservation: string;
  blocages: string[];
};

const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('fr-FR') : '—');

/**
 * Données personnelles (SEC-07, ARTCI) — écran du correspondant : registre des demandes des
 * personnes, politique de conservation, agents dont la durée de conservation est échue.
 */
export function DonneesPersonnelles({ entiteId }: { entiteId: string }) {
  const [demandes, setDemandes] = useState<DemandeDroit[]>([]);
  const [politique, setPolitique] = useState<Politique | null>(null);
  const [echeances, setEcheances] = useState<Echeance[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [cloture, setCloture] = useState<{
    d: DemandeDroit;
    statut: 'TRAITEE' | 'REJETEE';
    reponse: string;
  } | null>(null);
  const [anonymisation, setAnonymisation] = useState<{ e: Echeance; motif: string } | null>(null);

  const charger = useCallback(async () => {
    try {
      const [d, p, e] = await Promise.all([
        appeler<DemandeDroit[]>('/api/v1/donnees-personnelles/demandes', { entiteId }),
        appeler<Politique>('/api/v1/donnees-personnelles/politique', { entiteId }),
        appeler<Echeance[]>('/api/v1/donnees-personnelles/echeances', { entiteId }),
      ]);
      setDemandes(d);
      setPolitique((avant) => avant ?? p);
      setEcheances(e);
    } catch (err) {
      setMessage(err instanceof ErreurApi ? err.message : 'Chargement impossible.');
    }
  }, [entiteId]);

  useEffect(() => {
    void charger();
  }, [charger]);
  useActualisation(charger, 30_000);

  async function executer(action: () => Promise<unknown>, succes: string): Promise<boolean> {
    setEnCours(true);
    setMessage(null);
    try {
      await action();
      setMessage(succes);
      await charger();
      return true;
    } catch (e) {
      setMessage(e instanceof ErreurApi ? e.message : 'Action refusée.');
      return false;
    } finally {
      setEnCours(false);
    }
  }

  const traiter = (d: DemandeDroit, statut: 'EN_COURS' | 'TRAITEE' | 'REJETEE', reponse: string | null) =>
    executer(
      () =>
        appeler(`/api/v1/donnees-personnelles/demandes/${d.id}/traitement`, {
          entiteId,
          method: 'POST',
          ifMatch: `"${d.version}"`,
          corps: { statut, ...(reponse ? { reponse } : {}) },
        }),
      statut === 'EN_COURS' ? 'Demande prise en charge.' : 'Réponse enregistrée et transmise au demandeur.',
    );

  async function exporter(agentId: string, nom: string) {
    try {
      const donnees = await appeler<unknown>(`/api/v1/donnees-personnelles/agents/${agentId}/export`, {
        entiteId,
      });
      telechargerJson(donnees, `donnees-${nom.replace(/\W+/g, '-').toLowerCase()}.json`);
    } catch (e) {
      setMessage(e instanceof ErreurApi ? e.message : 'Export impossible.');
    }
  }

  return (
    <div className="contenu">
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Données personnelles</h1>
            <p>
              Demandes des personnes (accès, rectification, effacement, opposition, limitation), durée de
              conservation et anonymisation des agents partis. Le journal d’audit et les documents signés
              restent conservés au titre des obligations légales de traçabilité.
            </p>
          </div>
        </div>
        <div className="ak-card-body">
          <AlerteFlash message={message} />
          <h3>Demandes des personnes</h3>
          <div className="table-wrap">
            <table className="tableau tableau-hover org-table" aria-label="Demandes des personnes">
              <thead>
                <tr>
                  <th>Reçue le</th>
                  <th>Demandeur</th>
                  <th>Demande</th>
                  <th>Échéance</th>
                  <th>Statut</th>
                  <th className="col-actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {demandes.length === 0 && (
                  <tr>
                    <td colSpan={6}>Aucune demande.</td>
                  </tr>
                )}
                {demandes.map((d) => {
                  const ouverte = d.statut === 'RECUE' || d.statut === 'EN_COURS';
                  return (
                    <tr key={d.id}>
                      <td>{date(d.creeLe)}</td>
                      <td>
                        {d.demandeur.nom ?? '—'}
                        <br />
                        <small className="muted">{d.demandeur.email}</small>
                      </td>
                      <td>
                        <strong>{LIBELLES_DROITS[d.typeDroit]}</strong>
                        <br />
                        <small>{d.message}</small>
                        {d.reponse && (
                          <>
                            <br />
                            <small className="muted">
                              Réponse{d.traiteParNom ? ` de ${d.traiteParNom}` : ''} : {d.reponse}
                            </small>
                          </>
                        )}
                      </td>
                      <td>
                        {d.enRetard ? (
                          <span className="badge-attribution badge-attribution-erreur">
                            {date(d.echeance)} · en retard
                          </span>
                        ) : (
                          date(d.echeance)
                        )}
                      </td>
                      <td>
                        <span
                          className={`badge-attribution badge-attribution-${STATUTS_DROITS[d.statut].ton}`}
                        >
                          {STATUTS_DROITS[d.statut].libelle}
                        </span>
                      </td>
                      <td className="col-actions">
                        {d.agentId && (
                          <BoutonIcone
                            action="voir"
                            libelle="Exporter les données de la personne"
                            onClick={() => void exporter(d.agentId!, d.demandeur.nom ?? 'personne')}
                          />
                        )}
                        {d.statut === 'RECUE' && (
                          <BoutonIcone
                            action="ouvrir"
                            libelle="Prendre en charge"
                            disabled={enCours}
                            onClick={() => void traiter(d, 'EN_COURS', null)}
                          />
                        )}
                        {ouverte && (
                          <BoutonIcone
                            action="valider"
                            libelle="Répondre et clore"
                            disabled={enCours}
                            onClick={() => setCloture({ d, statut: 'TRAITEE', reponse: '' })}
                          />
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <h3 style={{ marginTop: '1.75rem' }}>Conservation</h3>
          {politique && (
            <form
              className="attribution-actions"
              style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}
              onSubmit={(e) => {
                e.preventDefault();
                void executer(
                  () =>
                    appeler('/api/v1/donnees-personnelles/politique', {
                      entiteId,
                      method: 'PUT',
                      corps: politique,
                    }),
                  'Politique de conservation enregistrée.',
                );
              }}
            >
              <label>
                Conservation après départ d’un agent (mois)
                <input
                  type="number"
                  min={12}
                  max={240}
                  value={politique.conservationAgentsMois}
                  onChange={(e) =>
                    setPolitique({ ...politique, conservationAgentsMois: Number(e.target.value) })
                  }
                />
              </label>
              <label>
                Délai de réponse aux demandes (jours)
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={politique.delaiReponseDroitsJours}
                  onChange={(e) =>
                    setPolitique({ ...politique, delaiReponseDroitsJours: Number(e.target.value) })
                  }
                />
              </label>
              <BoutonIcone
                action="enregistrer"
                avecLibelle
                libelle="Enregistrer"
                type="submit"
                disabled={enCours}
              />
            </form>
          )}
          <div className="table-wrap" style={{ marginTop: '1rem' }}>
            <table className="tableau org-table" aria-label="Agents à anonymiser">
              <thead>
                <tr>
                  <th>Agent</th>
                  <th>Départ</th>
                  <th>Fin de conservation</th>
                  <th>Préalables</th>
                  <th className="col-actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {echeances.length === 0 && (
                  <tr>
                    <td colSpan={5}>Aucun agent dont la durée de conservation est échue.</td>
                  </tr>
                )}
                {echeances.map((e) => (
                  <tr key={e.agentId}>
                    <td>
                      {e.nomComplet} <code>{e.matricule}</code>
                    </td>
                    <td>{date(e.dateDepart)}</td>
                    <td>{date(e.finConservation)}</td>
                    <td>{e.blocages.length === 0 ? 'Aucun' : e.blocages.join(' ; ')}</td>
                    <td className="col-actions">
                      <BoutonIcone
                        action="voir"
                        libelle="Exporter avant anonymisation"
                        onClick={() => void exporter(e.agentId, e.nomComplet)}
                      />
                      <BoutonIcone
                        action="supprimer"
                        libelle="Anonymiser"
                        disabled={enCours || e.blocages.length > 0}
                        onClick={() => setAnonymisation({ e, motif: 'Fin de la durée de conservation' })}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <Modal
        ouvert={cloture != null}
        onFermer={() => setCloture(null)}
        titre="Répondre à la demande"
        sousTitre={
          cloture ? `${LIBELLES_DROITS[cloture.d.typeDroit]} — ${cloture.d.demandeur.nom ?? ''}` : undefined
        }
      >
        {cloture && (
          <form
            className="formulaire"
            onSubmit={(ev) => {
              ev.preventDefault();
              void traiter(cloture.d, cloture.statut, cloture.reponse.trim()).then(
                (ok) => ok && setCloture(null),
              );
            }}
          >
            <p className="muted">{cloture.d.message}</p>
            <label>
              Décision
              <select
                value={cloture.statut}
                onChange={(ev) =>
                  setCloture({ ...cloture, statut: ev.target.value as 'TRAITEE' | 'REJETEE' })
                }
              >
                <option value="TRAITEE">Demande satisfaite</option>
                <option value="REJETEE">Demande rejetée (motif à préciser)</option>
              </select>
            </label>
            <label>
              Réponse au demandeur
              <textarea
                rows={4}
                required
                minLength={3}
                maxLength={2000}
                value={cloture.reponse}
                onChange={(ev) => setCloture({ ...cloture, reponse: ev.target.value })}
              />
            </label>
            <BoutonIcone
              action="valider"
              avecLibelle
              libelle="Envoyer la réponse"
              type="submit"
              disabled={enCours}
            />
          </form>
        )}
      </Modal>

      <Modal
        ouvert={anonymisation != null}
        onFermer={() => setAnonymisation(null)}
        titre="Anonymiser l’agent"
        sousTitre={anonymisation ? `${anonymisation.e.nomComplet} — ${anonymisation.e.matricule}` : undefined}
      >
        {anonymisation && (
          <form
            className="formulaire"
            onSubmit={(ev) => {
              ev.preventDefault();
              void executer(
                () =>
                  appeler(`/api/v1/donnees-personnelles/agents/${anonymisation.e.agentId}/anonymisation`, {
                    entiteId,
                    method: 'POST',
                    corps: { motif: anonymisation.motif.trim() },
                  }),
                'Agent anonymisé.',
              ).then((ok) => ok && setAnonymisation(null));
            }}
          >
            <p className="muted">
              Nom, prénoms, matricule, fonction et coordonnées sont remplacés de façon irréversible ; le
              compte de connexion associé est neutralisé. L’historique des biens reste consultable sans
              identifier la personne. Pensez à supprimer aussi le compte dans le fournisseur d’identité.
            </p>
            <label>
              Motif
              <input
                value={anonymisation.motif}
                required
                minLength={3}
                maxLength={500}
                onChange={(ev) => setAnonymisation({ ...anonymisation, motif: ev.target.value })}
              />
            </label>
            <BoutonIcone
              action="supprimer"
              avecLibelle
              libelle="Anonymiser définitivement"
              type="submit"
              disabled={enCours}
            />
          </form>
        )}
      </Modal>
    </div>
  );
}
