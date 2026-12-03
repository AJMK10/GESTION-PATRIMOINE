import { useCallback, useEffect, useState } from 'react';

import { appeler, ErreurApi, type BienResume, type PageBienResume } from './api.js';
import { BoutonIcone, dateEffetAujourdhui } from './icones.js';
import { Modal } from './modal.js';
import { AlerteFlash } from './flash.js';
import { useActualisation } from './use-actualisation.js';

interface Proprietes {
  entiteId: string;
  peutGererOt: boolean;
  peutGererPlans: boolean;
  onglet?: 'ot' | 'plans' | 'conformite';
  filtresInitiaux?: Record<string, string>;
  onNaviguer?: (vue: string, filtres?: Record<string, string>) => void;
}

type OrdreTravail = {
  id: string;
  numero?: string | null;
  bienId: string;
  libelle: string;
  typeOt: string;
  statut: string;
  priorite: string;
  version: number;
};

type PlanMaintenance = {
  id: string;
  code: string;
  libelle: string;
  typeDeclencheur: string;
  prochaineEcheance?: string | null;
  actif: boolean;
  version: number;
};

type Exigence = {
  id: string;
  code: string;
  libelle: string;
  domaine: string;
  prochaineEcheance?: string | null;
  version: number;
};

function datePlusJours(jours: number): string {
  const d = new Date();
  d.setDate(d.getDate() + jours);
  return d.toISOString().slice(0, 10);
}

function prochaineEtapeOt(ot: OrdreTravail): string {
  switch (ot.statut) {
    case 'BROUILLON':
      return '1. Soumettre / valider';
    case 'SOUMIS':
      return '2. Valider l’OT';
    case 'VALIDE':
      return '3. Démarrer puis clôturer';
    case 'EN_COURS':
      return '4. Clôturer + compte-rendu';
    case 'CLOTURE':
    case 'CLOTUREE':
      return 'Terminé';
    default:
      return ot.statut;
  }
}

function badgeOt(statut: string): string {
  switch (statut) {
    case 'CLOTURE':
    case 'CLOTUREE':
    case 'VALIDE':
      return 'badge-ok';
    case 'EN_COURS':
    case 'SOUMIS':
      return 'badge-warn';
    default:
      return 'badge-info';
  }
}

/** GMAO web : OT, plans préventifs, conformité CI — suite cycle de vie bien. */
export function Gmao({
  entiteId,
  peutGererOt,
  peutGererPlans,
  onglet = 'ot',
  filtresInitiaux,
  onNaviguer,
}: Proprietes) {
  const ongletInitial =
    filtresInitiaux?.onglet === 'plans' || filtresInitiaux?.onglet === 'conformite'
      ? filtresInitiaux.onglet
      : onglet;
  const [vue, setVue] = useState<'ot' | 'plans' | 'conformite' | 'indicateurs'>(
    ongletInitial === 'ot' || ongletInitial === 'plans' || ongletInitial === 'conformite'
      ? ongletInitial
      : 'ot',
  );
  const [message, setMessage] = useState<string | null>(null);
  const [ots, setOts] = useState<OrdreTravail[]>([]);
  const [plans, setPlans] = useState<PlanMaintenance[]>([]);
  const [exigences, setExigences] = useState<Exigence[]>([]);
  const [indicateurs, setIndicateurs] = useState<Record<string, unknown> | null>(null);
  const [biens, setBiens] = useState<BienResume[]>([]);
  const [modalOt, setModalOt] = useState(false);
  const [modalPlan, setModalPlan] = useState(false);
  const [modalEx, setModalEx] = useState(false);
  const [bienId, setBienId] = useState(filtresInitiaux?.bienId ?? '');
  const [libelle, setLibelle] = useState('');
  const [code, setCode] = useState('');
  const [domaine, setDomaine] = useState('ELECTRIQUE');
  const [modalCr, setModalCr] = useState<{ id: string; version: number } | null>(null);
  const [resumeCr, setResumeCr] = useState('');
  const [otCibleId, setOtCibleId] = useState<string | null>(filtresInitiaux?.otId ?? null);
  const bienCible = filtresInitiaux?.bienId;

  const charger = useCallback(() => {
    setMessage(null);
    if (vue === 'ot') {
      void appeler<{ donnees: OrdreTravail[] }>('/api/v1/ordres-travail?taille=100', { entiteId })
        .then((p) => setOts(p.donnees ?? []))
        .catch((e: unknown) => setMessage(e instanceof ErreurApi ? e.message : 'Erreur OT.'));
    } else if (vue === 'plans') {
      void appeler<{ donnees: PlanMaintenance[] }>('/api/v1/plans-maintenance?taille=100', { entiteId })
        .then((p) => setPlans(p.donnees ?? []))
        .catch((e: unknown) => setMessage(e instanceof ErreurApi ? e.message : 'Erreur plans.'));
    } else if (vue === 'indicateurs') {
      void appeler<Record<string, unknown>>('/api/v1/indicateurs-gmao', { entiteId })
        .then((p) => setIndicateurs(p))
        .catch((e: unknown) => setMessage(e instanceof ErreurApi ? e.message : 'Erreur indicateurs.'));
    } else {
      void appeler<{ donnees: Exigence[] }>('/api/v1/exigences-conformite?taille=100', { entiteId })
        .then((p) => setExigences(p.donnees ?? []))
        .catch((e: unknown) => setMessage(e instanceof ErreurApi ? e.message : 'Erreur conformité.'));
    }
  }, [entiteId, vue]);

  useEffect(() => {
    charger();
  }, [charger]);

  useEffect(() => {
    void appeler<PageBienResume>('/api/v1/biens?taille=50&statut=EN_SERVICE', { entiteId })
      .then((page) => {
        const liste = (page.donnees as BienResume[] | undefined) ?? [];
        setBiens(liste);
        setBienId((prev) => prev || filtresInitiaux?.bienId || liste[0]?.id || '');
      })
      .catch(() => undefined);
  }, [entiteId, filtresInitiaux?.bienId]);

  useEffect(() => {
    if (filtresInitiaux?.bienId) setBienId(filtresInitiaux.bienId);
    if (filtresInitiaux?.otId) setOtCibleId(filtresInitiaux.otId);
    if (
      filtresInitiaux?.onglet === 'plans' ||
      filtresInitiaux?.onglet === 'conformite' ||
      filtresInitiaux?.onglet === 'ot'
    ) {
      setVue(filtresInitiaux.onglet);
    }
  }, [filtresInitiaux?.bienId, filtresInitiaux?.onglet, filtresInitiaux?.otId]);

  useEffect(() => {
    if (!otCibleId || ots.length === 0) return;
    document.getElementById(`ot-${otCibleId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [otCibleId, ots]);

  useActualisation(charger);

  async function actionOt(id: string, version: number, chemin: string, corps?: unknown) {
    try {
      await appeler(`/api/v1/ordres-travail/${id}/${chemin}`, {
        method: 'POST',
        entiteId,
        ifMatch: `"${version}"`,
        ...(corps !== undefined ? { corps } : {}),
      });
      setOtCibleId(id);
      const suite =
        chemin === 'soumission'
          ? 'Étape suivante : Valider.'
          : chemin === 'validation'
            ? 'Étape suivante : Démarrer.'
            : chemin === 'demarrage'
              ? 'Étape suivante : Clôturer + photos.'
              : chemin === 'cloture'
                ? 'OT clôturé.'
                : 'OK.';
      setMessage(suite);
      charger();
    } catch (e: unknown) {
      setMessage(e instanceof ErreurApi ? e.message : 'Action OT impossible.');
    }
  }

  function ouvrirModalOt() {
    setBienId(bienCible || biens[0]?.id || '');
    setLibelle('Intervention corrective démo');
    setModalOt(true);
  }

  function ouvrirModalPlan() {
    const suffixe = Date.now().toString().slice(-4);
    setCode(`PM-DEMO-${suffixe}`);
    setLibelle('Plan préventif trimestriel (démo)');
    setBienId(bienCible || biens[0]?.id || '');
    setModalPlan(true);
  }

  function ouvrirModalEx() {
    const suffixe = Date.now().toString().slice(-4);
    setCode(`EX-DEMO-${suffixe}`);
    setLibelle('Contrôle périodique conformité (démo)');
    setDomaine('ELECTRIQUE');
    setModalEx(true);
  }

  return (
    <div className="contenu">
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Maintenance / GMAO</h1>
            <p>
              Parcours démo : OT (créer → soumettre → valider → démarrer → clôturer) · plans préventifs ·
              conformité CI.
            </p>
          </div>
          <div className="ak-btn-group">
            <button
              type="button"
              className={vue === 'ot' ? 'ak-btn primary' : 'ak-btn'}
              onClick={() => setVue('ot')}
            >
              Ordres de travail
            </button>
            <button
              type="button"
              className={vue === 'plans' ? 'ak-btn primary' : 'ak-btn'}
              onClick={() => setVue('plans')}
            >
              Plans
            </button>
            <button
              type="button"
              className={vue === 'conformite' ? 'ak-btn primary' : 'ak-btn'}
              onClick={() => setVue('conformite')}
            >
              Conformité
            </button>
            <button
              type="button"
              className={vue === 'indicateurs' ? 'ak-btn primary' : 'ak-btn'}
              onClick={() => setVue('indicateurs')}
            >
              MTBF / MTTR
            </button>
          </div>
        </div>
        <div className="ak-card-body">
          <AlerteFlash message={message} />
          {vue === 'indicateurs' && indicateurs && (
            <div className="table-wrap" style={{ marginBottom: '1.25rem' }}>
              <table className="tableau">
                <tbody>
                  <tr>
                    <th>OT ouverts</th>
                    <td>{String(indicateurs.otOuverts ?? '—')}</td>
                    <th>Retard SLA</th>
                    <td>{String(indicateurs.otEnRetardSla ?? '—')}</td>
                  </tr>
                  <tr>
                    <th>MTTR (h)</th>
                    <td>{indicateurs.mttrHeures == null ? '—' : String(indicateurs.mttrHeures)}</td>
                    <th>MTBF (j)</th>
                    <td>{indicateurs.mtbfJours == null ? '—' : String(indicateurs.mtbfJours)}</td>
                  </tr>
                  <tr>
                    <th>% préventif</th>
                    <td>
                      {indicateurs.partPreventifPct == null
                        ? '—'
                        : `${String(indicateurs.partPreventifPct)} %`}
                    </td>
                    <th>Coût cumulé</th>
                    <td>{String(indicateurs.coutMaintenanceCumule ?? '—')}</td>
                  </tr>
                  <tr>
                    <th>Garanties J-90 / J-30 / J-7</th>
                    <td colSpan={3}>
                      {String(indicateurs.garantiesEcheanceJ90 ?? 0)} /{' '}
                      {String(indicateurs.garantiesEcheanceJ30 ?? 0)} /{' '}
                      {String(indicateurs.garantiesEcheanceJ7 ?? 0)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
          {onNaviguer && (
            <p className="etat" style={{ marginBottom: '1rem' }}>
              Amont / aval :{' '}
              <button
                type="button"
                className="bouton bouton-secondaire"
                onClick={() =>
                  onNaviguer('biens', bienCible ? { bienId: bienCible, onglet: 'maintenance' } : undefined)
                }
              >
                Biens
              </button>{' '}
              <button
                type="button"
                className="bouton bouton-secondaire"
                onClick={() => onNaviguer('campagnes')}
              >
                Inventaire
              </button>{' '}
              <button
                type="button"
                className="bouton bouton-secondaire"
                onClick={() => onNaviguer('dossiers-sortie')}
              >
                Réforme
              </button>{' '}
              <button type="button" className="bouton bouton-secondaire" onClick={() => onNaviguer('mro')}>
                Pièces MRO
              </button>
              {bienCible ? ' — OT ciblé sur le bien sélectionné.' : ''}
            </p>
          )}

          {vue === 'ot' && (
            <>
              {peutGererOt && (
                <div className="org-actions" style={{ marginBottom: '0.75rem' }}>
                  <BoutonIcone action="ajouter" avecLibelle libelle="Nouvel OT" onClick={ouvrirModalOt} />
                </div>
              )}
              {ots.length === 0 ? (
                <div className="empty-state">
                  <strong>Aucun ordre de travail</strong>
                  <span>Créez un OT correctif sur un bien EN_SERVICE pour démarrer la démo GMAO.</span>
                  {peutGererOt && (
                    <BoutonIcone
                      action="ajouter"
                      avecLibelle
                      libelle="Créer l’OT démo"
                      onClick={ouvrirModalOt}
                    />
                  )}
                </div>
              ) : (
                <div className="table-wrap">
                  <table className="tableau tableau-hover org-table">
                    <thead>
                      <tr>
                        <th>N°</th>
                        <th>Libellé</th>
                        <th>Type</th>
                        <th>Priorité</th>
                        <th>Statut</th>
                        <th>Prochaine étape</th>
                        <th className="col-actions">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ots.map((ot) => (
                        <tr
                          key={ot.id}
                          id={`ot-${ot.id}`}
                          className={
                            ot.id === otCibleId || (bienCible && ot.bienId === bienCible)
                              ? 'selectionnee'
                              : undefined
                          }
                          onClick={() => setOtCibleId(ot.id)}
                        >
                          <td>
                            <code>{ot.numero ?? '—'}</code>
                          </td>
                          <td>
                            <strong className="org-libelle">{ot.libelle}</strong>
                          </td>
                          <td>{ot.typeOt}</td>
                          <td>{ot.priorite}</td>
                          <td>
                            <span className={`badge ${badgeOt(ot.statut)}`}>{ot.statut}</span>
                          </td>
                          <td>
                            <span className="etat">{prochaineEtapeOt(ot)}</span>
                          </td>
                          <td className="col-actions" onClick={(e) => e.stopPropagation()}>
                            <div
                              className="org-actions"
                              role="group"
                              aria-label={`Actions ${ot.numero ?? ot.id}`}
                            >
                              {peutGererOt && ot.statut === 'BROUILLON' && (
                                <BoutonIcone
                                  action="ouvrir"
                                  title="Soumettre"
                                  onClick={() => void actionOt(ot.id, ot.version, 'soumission')}
                                />
                              )}
                              {peutGererOt && (ot.statut === 'SOUMIS' || ot.statut === 'BROUILLON') && (
                                <BoutonIcone
                                  action="valider"
                                  title="Valider"
                                  onClick={() => void actionOt(ot.id, ot.version, 'validation')}
                                />
                              )}
                              {peutGererOt && ot.statut === 'VALIDE' && (
                                <BoutonIcone
                                  action="ouvrir"
                                  title="Démarrer"
                                  avecLibelle
                                  libelle="Démarrer"
                                  onClick={() => void actionOt(ot.id, ot.version, 'demarrage')}
                                />
                              )}
                              {peutGererOt && (ot.statut === 'VALIDE' || ot.statut === 'EN_COURS') && (
                                <BoutonIcone
                                  action="modifier"
                                  title="Clôturer + compte-rendu"
                                  avecLibelle
                                  libelle="Clôturer"
                                  onClick={() => {
                                    setResumeCr('Intervention réalisée — démo terrain.');
                                    setModalCr({ id: ot.id, version: ot.version });
                                  }}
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
            </>
          )}

          {vue === 'plans' && (
            <>
              {peutGererPlans && (
                <div className="org-actions" style={{ marginBottom: '0.75rem' }}>
                  <BoutonIcone
                    action="ajouter"
                    avecLibelle
                    libelle="Nouveau plan"
                    onClick={ouvrirModalPlan}
                  />
                </div>
              )}
              {plans.length === 0 ? (
                <div className="empty-state">
                  <strong>Aucun plan de maintenance</strong>
                  <span>Créez un plan calendaire puis générez un OT préventif.</span>
                  {peutGererPlans && (
                    <BoutonIcone
                      action="ajouter"
                      avecLibelle
                      libelle="Créer le plan démo"
                      onClick={ouvrirModalPlan}
                    />
                  )}
                </div>
              ) : (
                <div className="table-wrap">
                  <table className="tableau tableau-hover org-table">
                    <thead>
                      <tr>
                        <th>Code</th>
                        <th>Libellé</th>
                        <th>Déclencheur</th>
                        <th>Prochaine</th>
                        <th className="col-actions">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {plans.map((p) => (
                        <tr key={p.id}>
                          <td>
                            <code>{p.code}</code>
                          </td>
                          <td>{p.libelle}</td>
                          <td>{p.typeDeclencheur}</td>
                          <td>{p.prochaineEcheance ?? '—'}</td>
                          <td className="col-actions">
                            {peutGererPlans && (
                              <BoutonIcone
                                action="ajouter"
                                title="Générer OT"
                                avecLibelle
                                libelle="Générer OT"
                                onClick={() => {
                                  void appeler(`/api/v1/plans-maintenance/${p.id}/generation`, {
                                    method: 'POST',
                                    entiteId,
                                  })
                                    .then(() => {
                                      setMessage('OT préventif généré. Basculé sur Ordres de travail.');
                                      setVue('ot');
                                    })
                                    .catch((e: unknown) =>
                                      setMessage(
                                        e instanceof ErreurApi ? e.message : 'Génération impossible.',
                                      ),
                                    );
                                }}
                              />
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}

          {vue === 'conformite' && (
            <>
              {peutGererPlans && (
                <div className="org-actions" style={{ marginBottom: '0.75rem' }}>
                  <BoutonIcone
                    action="ajouter"
                    avecLibelle
                    libelle="Nouvelle exigence"
                    onClick={ouvrirModalEx}
                  />
                </div>
              )}
              {exigences.length === 0 ? (
                <div className="empty-state">
                  <strong>Aucune exigence de conformité</strong>
                  <span>Ajoutez une exigence CI (incendie, électrique…) avec échéance.</span>
                  {peutGererPlans && (
                    <BoutonIcone
                      action="ajouter"
                      avecLibelle
                      libelle="Créer l’exigence démo"
                      onClick={ouvrirModalEx}
                    />
                  )}
                </div>
              ) : (
                <div className="table-wrap">
                  <table className="tableau tableau-hover org-table">
                    <thead>
                      <tr>
                        <th>Code</th>
                        <th>Libellé</th>
                        <th>Domaine</th>
                        <th>Échéance</th>
                      </tr>
                    </thead>
                    <tbody>
                      {exigences.map((e) => (
                        <tr key={e.id}>
                          <td>
                            <code>{e.code}</code>
                          </td>
                          <td>{e.libelle}</td>
                          <td>{e.domaine}</td>
                          <td>{e.prochaineEcheance ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      <Modal
        ouvert={modalOt}
        onFermer={() => setModalOt(false)}
        titre="Nouvel ordre de travail"
        sousTitre="Correctif — bien EN_SERVICE"
      >
        <div className="formulaire">
          <label>
            Bien EN_SERVICE
            <select value={bienId} onChange={(e) => setBienId(e.target.value)} required>
              {biens.length === 0 ? (
                <option value="">Aucun bien</option>
              ) : (
                biens.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.codeBien} — {b.libelle}
                  </option>
                ))
              )}
            </select>
          </label>
          <label>
            Libellé
            <input value={libelle} onChange={(e) => setLibelle(e.target.value)} required />
          </label>
          <BoutonIcone
            action="ajouter"
            avecLibelle
            libelle="Créer"
            disabled={!bienId || !libelle.trim()}
            onClick={() => {
              void appeler<OrdreTravail>('/api/v1/ordres-travail', {
                method: 'POST',
                entiteId,
                corps: { bienId, libelle: libelle.trim(), typeOt: 'CORRECTIF', priorite: 'NORMALE' },
              })
                .then((ot) => {
                  setModalOt(false);
                  setOtCibleId(ot.id);
                  setMessage(`OT créé (${ot.numero ?? 'brouillon'}). Étape suivante : Soumettre / Valider.`);
                  charger();
                })
                .catch((e: unknown) =>
                  setMessage(e instanceof ErreurApi ? e.message : 'Création OT impossible.'),
                );
            }}
          />
        </div>
      </Modal>

      <Modal
        ouvert={modalPlan}
        onFermer={() => setModalPlan(false)}
        titre="Plan de maintenance"
        sousTitre="Déclencheur calendaire — 90 jours"
      >
        <div className="formulaire">
          <label>
            Code
            <input value={code} onChange={(e) => setCode(e.target.value)} required />
          </label>
          <label>
            Libellé
            <input value={libelle} onChange={(e) => setLibelle(e.target.value)} required />
          </label>
          <label>
            Bien EN_SERVICE
            <select value={bienId} onChange={(e) => setBienId(e.target.value)} required>
              {biens.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.codeBien} — {b.libelle}
                </option>
              ))}
            </select>
          </label>
          <BoutonIcone
            action="ajouter"
            avecLibelle
            libelle="Créer"
            disabled={!code.trim() || !libelle.trim() || !bienId}
            onClick={() => {
              void appeler('/api/v1/plans-maintenance', {
                method: 'POST',
                entiteId,
                corps: {
                  code: code.trim(),
                  libelle: libelle.trim(),
                  bienId,
                  typeDeclencheur: 'CALENDAIRE',
                  periodiciteJours: 90,
                  prochaineEcheance: dateEffetAujourdhui(),
                },
              })
                .then(() => {
                  setModalPlan(false);
                  setMessage('Plan créé. Étape suivante : Générer OT.');
                  charger();
                })
                .catch((e: unknown) =>
                  setMessage(e instanceof ErreurApi ? e.message : 'Création plan impossible.'),
                );
            }}
          />
        </div>
      </Modal>

      <Modal
        ouvert={modalEx}
        onFermer={() => setModalEx(false)}
        titre="Exigence conformité CI"
        sousTitre="Échéance à 1 an"
      >
        <div className="formulaire">
          <label>
            Code
            <input value={code} onChange={(e) => setCode(e.target.value)} required />
          </label>
          <label>
            Libellé
            <input value={libelle} onChange={(e) => setLibelle(e.target.value)} required />
          </label>
          <label>
            Domaine
            <select value={domaine} onChange={(e) => setDomaine(e.target.value)}>
              <option value="INCENDIE">Incendie</option>
              <option value="ELECTRIQUE">Électrique</option>
              <option value="EXTINCTION">Extinction</option>
              <option value="GROUPE_ELECTROGENE">Groupe électrogène</option>
              <option value="CVC">CVC</option>
              <option value="AUTRE">Autre</option>
            </select>
          </label>
          <BoutonIcone
            action="ajouter"
            avecLibelle
            libelle="Créer"
            disabled={!code.trim() || !libelle.trim()}
            onClick={() => {
              void appeler('/api/v1/exigences-conformite', {
                method: 'POST',
                entiteId,
                corps: {
                  code: code.trim(),
                  libelle: libelle.trim(),
                  domaine,
                  periodiciteJours: 365,
                  prochaineEcheance: datePlusJours(365),
                },
              })
                .then(() => {
                  setModalEx(false);
                  setMessage('Exigence de conformité créée.');
                  charger();
                })
                .catch((e: unknown) =>
                  setMessage(e instanceof ErreurApi ? e.message : 'Création exigence impossible.'),
                );
            }}
          />
        </div>
      </Modal>

      <Modal
        ouvert={modalCr != null}
        onFermer={() => setModalCr(null)}
        titre="Compte-rendu terrain"
        sousTitre="Clôture de l’ordre de travail"
      >
        {modalCr && (
          <div className="formulaire">
            <label>
              Résumé
              <textarea value={resumeCr} onChange={(e) => setResumeCr(e.target.value)} rows={3} />
            </label>
            <p className="etat">Photos / signature optionnelles pour la démo.</p>
            <BoutonIcone
              action="valider"
              avecLibelle
              libelle="Clôturer OT"
              onClick={() => {
                void actionOt(modalCr.id, modalCr.version, 'cloture', {
                  resume: resumeCr || 'Intervention réalisée — démo terrain.',
                }).then(() => setModalCr(null));
              }}
            />
          </div>
        )}
      </Modal>
    </div>
  );
}
