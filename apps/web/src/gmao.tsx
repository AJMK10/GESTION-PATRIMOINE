import { useCallback, useEffect, useState } from 'react';

import {
  appeler,
  ErreurApi,
  type BienResume,
  type EtatDemarrage,
  type Moi,
  type PageBienResume,
} from './api.js';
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
}

/** Panne signalée (« Signaler un problème ») qui attend son intervention. */
type DemandeIntervention = {
  id: string;
  numero?: string | null;
  bienId: string;
  libelle: string;
  description?: string | null;
  statut: string;
};

type OrdreTravail = {
  id: string;
  numero?: string | null;
  bienId: string;
  libelle: string;
  typeOt: string;
  statut: string;
  priorite: string;
  initiePar?: string | null;
  valideurDesigneNom?: string | null;
  version: number;
};

type ValideurPossible = { id: string; nom: string };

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
      return ot.valideurDesigneNom ? `2. Validation par ${ot.valideurDesigneNom}` : '2. Valider l’OT';
    case 'VALIDE':
      return '3. Démarrer puis clôturer';
    case 'EN_COURS':
      return '4. Clôturer + compte-rendu';
    case 'CLOTURE':
    case 'CLOTUREE':
      return 'Terminé';
    case 'ANNULE':
      return 'Annulée';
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
export function Gmao({ entiteId, peutGererOt, peutGererPlans, onglet = 'ot', filtresInitiaux }: Proprietes) {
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
  const [demandes, setDemandes] = useState<DemandeIntervention[]>([]);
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
  const [validationSimple, setValidationSimple] = useState(false);
  const [moiId, setMoiId] = useState<string | null>(null);
  const [modalEnvoi, setModalEnvoi] = useState<{ id: string; version: number; libelle: string } | null>(null);
  const [valideurs, setValideurs] = useState<ValideurPossible[] | null>(null);
  const [valideurId, setValideurId] = useState('');
  const bienCible = filtresInitiaux?.bienId;

  const charger = useCallback(() => {
    setMessage(null);
    if (vue === 'ot') {
      void appeler<{ donnees: OrdreTravail[] }>('/api/v1/ordres-travail?taille=100', { entiteId })
        .then((p) => setOts(p.donnees ?? []))
        .catch((e: unknown) => setMessage(e instanceof ErreurApi ? e.message : 'Chargement impossible.'));
      void appeler<{ donnees: DemandeIntervention[] }>(
        '/api/v1/demandes-intervention?statut=OUVERTE&taille=50',
        { entiteId },
      )
        .then((p) => setDemandes(p.donnees ?? []))
        .catch(() => setDemandes([]));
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

  useEffect(() => {
    void appeler<EtatDemarrage>('/api/v1/demarrage', { entiteId })
      .then((d) => setValidationSimple(d.validationSimple === true))
      .catch(() => undefined);
    void appeler<Moi>('/api/v1/moi')
      .then((m) => setMoiId(m.utilisateurId))
      .catch(() => undefined);
  }, [entiteId]);

  /** Transforme une panne signalée en intervention (la demande passe « convertie »). */
  async function creerDepuisDemande(d: DemandeIntervention) {
    try {
      const ot = await appeler<OrdreTravail>('/api/v1/ordres-travail', {
        method: 'POST',
        entiteId,
        corps: {
          bienId: d.bienId,
          libelle: d.libelle,
          ...(d.description ? { description: d.description } : {}),
          demandeInterventionId: d.id,
          typeOt: 'CORRECTIF',
          priorite: 'NORMALE',
        },
      });
      setOtCibleId(ot.id);
      setMessage(
        `Intervention ${ot.numero ?? ''} créée pour la panne signalée. ${
          validationSimple ? 'Validez-la, puis démarrez-la.' : 'Envoyez-la maintenant pour validation.'
        }`,
      );
      charger();
    } catch (e: unknown) {
      setMessage(e instanceof ErreurApi ? e.message : 'Création impossible.');
    }
  }

  function ouvrirEnvoi(ot: OrdreTravail) {
    setValideurs(null);
    setValideurId('');
    setModalEnvoi({ id: ot.id, version: ot.version, libelle: ot.libelle });
    void appeler<ValideurPossible[]>('/api/v1/ordres-travail/valideurs', { entiteId })
      .then((l) => {
        setValideurs(l);
        setValideurId(l[0]?.id ?? '');
      })
      .catch(() => setValideurs([]));
  }

  async function actionOt(id: string, version: number, chemin: string, corps?: unknown) {
    try {
      const resultat = await appeler<OrdreTravail>(`/api/v1/ordres-travail/${id}/${chemin}`, {
        method: 'POST',
        entiteId,
        ifMatch: `"${version}"`,
        ...(corps !== undefined ? { corps } : {}),
      });
      setOtCibleId(id);
      const suite =
        chemin === 'soumission'
          ? resultat.valideurDesigneNom
            ? `Intervention envoyée à ${resultat.valideurDesigneNom}, qui a reçu une notification pour la valider.`
            : 'Intervention envoyée pour validation.'
          : chemin === 'validation'
            ? 'Étape suivante : Démarrer.'
            : chemin === 'demarrage'
              ? 'Étape suivante : Clôturer + photos.'
              : chemin === 'cloture'
                ? 'OT clôturé.'
                : chemin === 'annulation'
                  ? 'Intervention annulée.'
                  : 'OK.';
      setMessage(suite);
      charger();
    } catch (e: unknown) {
      setMessage(e instanceof ErreurApi ? e.message : 'Action impossible.');
    }
  }

  function ouvrirModalOt() {
    setBienId(bienCible || biens[0]?.id || '');
    setLibelle('');
    setModalOt(true);
  }

  function ouvrirModalPlan() {
    const suffixe = Date.now().toString().slice(-4);
    setCode(`PM-${suffixe}`);
    setLibelle('');
    setBienId(bienCible || biens[0]?.id || '');
    setModalPlan(true);
  }

  function ouvrirModalEx() {
    const suffixe = Date.now().toString().slice(-4);
    setCode(`EX-${suffixe}`);
    setLibelle('');
    setDomaine('ELECTRIQUE');
    setModalEx(true);
  }

  return (
    <div className="contenu">
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Réparations et entretien</h1>
            <p>Pannes à réparer, entretiens prévus et contrôles obligatoires.</p>
          </div>
          <div className="actions-groupe">
            <button
              type="button"
              className={vue === 'ot' ? 'bouton' : 'bouton bouton-secondaire'}
              onClick={() => setVue('ot')}
            >
              Interventions
            </button>
            <button
              type="button"
              className={vue === 'plans' ? 'bouton' : 'bouton bouton-secondaire'}
              onClick={() => setVue('plans')}
            >
              Entretiens prévus
            </button>
            <button
              type="button"
              className={vue === 'conformite' ? 'bouton' : 'bouton bouton-secondaire'}
              onClick={() => setVue('conformite')}
            >
              Contrôles obligatoires
            </button>
            <button
              type="button"
              className={vue === 'indicateurs' ? 'bouton' : 'bouton bouton-secondaire'}
              onClick={() => setVue('indicateurs')}
            >
              Chiffres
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
                    <th>Interventions en cours</th>
                    <td>{String(indicateurs.otOuverts ?? '—')}</td>
                    <th>En retard</th>
                    <td>{String(indicateurs.otEnRetardSla ?? '—')}</td>
                  </tr>
                  <tr>
                    <th>Durée moyenne d’une réparation (heures)</th>
                    <td>{indicateurs.mttrHeures == null ? '—' : String(indicateurs.mttrHeures)}</td>
                    <th>Jours entre deux pannes</th>
                    <td>{indicateurs.mtbfJours == null ? '—' : String(indicateurs.mtbfJours)}</td>
                  </tr>
                  <tr>
                    <th>Part d’entretien prévu</th>
                    <td>
                      {indicateurs.partPreventifPct == null
                        ? '—'
                        : `${String(indicateurs.partPreventifPct)} %`}
                    </td>
                    <th>Coût total</th>
                    <td>{String(indicateurs.coutMaintenanceCumule ?? '—')}</td>
                  </tr>
                  <tr>
                    <th>Garanties qui finissent dans 90 / 30 / 7 jours</th>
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
          {vue === 'ot' && (
            <>
              {peutGererOt && (
                <div className="org-actions" style={{ marginBottom: '0.75rem' }}>
                  <BoutonIcone
                    action="ajouter"
                    avecLibelle
                    libelle="Nouvelle intervention"
                    onClick={ouvrirModalOt}
                  />
                </div>
              )}
              {demandes.length > 0 && (
                <section className="pannes-signalees">
                  <h3>Pannes signalées ({demandes.length})</h3>
                  <p className="aide">
                    Signalées depuis « Signaler un problème ». Créez l’intervention pour lancer la réparation.
                  </p>
                  <div className="table-wrap">
                    <table className="tableau org-table">
                      <thead>
                        <tr>
                          <th>N°</th>
                          <th>Bien</th>
                          <th>Problème</th>
                          <th className="col-actions">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {demandes.map((d) => {
                          const bien = biens.find((b) => b.id === d.bienId);
                          return (
                            <tr key={d.id}>
                              <td>{d.numero ?? '—'}</td>
                              <td>{bien ? `${bien.libelle} (${bien.codeBien})` : '—'}</td>
                              <td>
                                {d.libelle}
                                {d.description && d.description !== d.libelle ? ` — ${d.description}` : ''}
                              </td>
                              <td className="col-actions">
                                {peutGererOt && (
                                  <BoutonIcone
                                    action="ajouter"
                                    avecLibelle
                                    libelle="Créer l’intervention"
                                    onClick={() => void creerDepuisDemande(d)}
                                  />
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
              {ots.length === 0 ? (
                <div className="empty-state">
                  <strong>Aucune intervention</strong>
                  <span>Un bien est en panne ? Créez une intervention pour suivre sa réparation.</span>
                  {peutGererOt && (
                    <BoutonIcone
                      action="ajouter"
                      avecLibelle
                      libelle="Nouvelle intervention"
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
                              {peutGererOt && ot.statut === 'BROUILLON' && !validationSimple && (
                                <BoutonIcone
                                  action="ouvrir"
                                  title="Envoyer pour validation"
                                  onClick={() => ouvrirEnvoi(ot)}
                                />
                              )}
                              {peutGererOt &&
                                (ot.statut === 'SOUMIS' || ot.statut === 'BROUILLON') &&
                                (validationSimple || !ot.initiePar || ot.initiePar !== moiId) && (
                                  <BoutonIcone
                                    action="valider"
                                    title="Valider"
                                    onClick={() => void actionOt(ot.id, ot.version, 'validation')}
                                  />
                                )}
                              {peutGererOt && (ot.statut === 'SOUMIS' || ot.statut === 'BROUILLON') && (
                                <BoutonIcone
                                  action="supprimer"
                                  title="Annuler cette intervention"
                                  libelle="Annuler"
                                  onClick={() => {
                                    if (window.confirm(`Annuler l’intervention « ${ot.libelle} » ?`)) {
                                      void actionOt(ot.id, ot.version, 'annulation');
                                    }
                                  }}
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
                                    setResumeCr('');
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
                    libelle="Nouvel entretien"
                    onClick={ouvrirModalPlan}
                  />
                </div>
              )}
              {plans.length === 0 ? (
                <div className="empty-state">
                  <strong>Aucun entretien prévu</strong>
                  <span>Prévoyez un entretien régulier, par exemple une révision tous les 90 jours.</span>
                  {peutGererPlans && (
                    <BoutonIcone
                      action="ajouter"
                      avecLibelle
                      libelle="Nouvel entretien"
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
                  <strong>Aucun contrôle obligatoire</strong>
                  <span>Ajoutez vos contrôles obligatoires : incendie, électricité…</span>
                  {peutGererPlans && (
                    <BoutonIcone
                      action="ajouter"
                      avecLibelle
                      libelle="Nouveau contrôle"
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

      <Modal ouvert={modalOt} onFermer={() => setModalOt(false)} titre="Nouvelle intervention">
        <div className="formulaire">
          <label>
            Quel bien ?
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
            De quoi s’agit-il ?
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
                  setMessage(`Intervention ${ot.numero ?? ''} créée. Envoyez-la maintenant pour validation.`);
                  charger();
                })
                .catch((e: unknown) =>
                  setMessage(e instanceof ErreurApi ? e.message : 'Création impossible.'),
                );
            }}
          />
        </div>
      </Modal>

      <Modal
        ouvert={modalPlan}
        onFermer={() => setModalPlan(false)}
        titre="Nouvel entretien"
        sousTitre="Il revient tous les 90 jours"
      >
        <div className="formulaire">
          <label>
            Code
            <input value={code} onChange={(e) => setCode(e.target.value)} required />
          </label>
          <label>
            De quoi s’agit-il ?
            <input value={libelle} onChange={(e) => setLibelle(e.target.value)} required />
          </label>
          <label>
            Quel bien ?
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
                  setMessage('Entretien prévu enregistré.');
                  charger();
                })
                .catch((e: unknown) =>
                  setMessage(e instanceof ErreurApi ? e.message : 'Création impossible.'),
                );
            }}
          />
        </div>
      </Modal>

      <Modal
        ouvert={modalEx}
        onFermer={() => setModalEx(false)}
        titre="Nouveau contrôle obligatoire"
        sousTitre="À refaire dans un an"
      >
        <div className="formulaire">
          <label>
            Code
            <input value={code} onChange={(e) => setCode(e.target.value)} required />
          </label>
          <label>
            De quoi s’agit-il ?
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
                  setMessage('Contrôle enregistré.');
                  charger();
                })
                .catch((e: unknown) =>
                  setMessage(e instanceof ErreurApi ? e.message : 'Création impossible.'),
                );
            }}
          />
        </div>
      </Modal>

      <Modal ouvert={modalEnvoi != null} onFermer={() => setModalEnvoi(null)} titre="Envoyer pour validation">
        {modalEnvoi && (
          <div className="formulaire">
            <p>
              Choisissez la personne qui validera « {modalEnvoi.libelle} ». Elle recevra une notification.
            </p>
            {valideurs === null ? (
              <p>Chargement…</p>
            ) : valideurs.length === 0 ? (
              <p>
                Personne d’autre ne peut valider les interventions. Donnez ce droit à un collègue, ou passez
                la validation en « Simple » dans Réglages → Validation des mouvements.
              </p>
            ) : (
              <label>
                Valideur
                <select value={valideurId} onChange={(e) => setValideurId(e.target.value)}>
                  {valideurs.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.nom}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <BoutonIcone
              action="valider"
              avecLibelle
              libelle="Envoyer"
              disabled={!valideurId}
              onClick={() => {
                void actionOt(modalEnvoi.id, modalEnvoi.version, 'soumission', { valideurId }).then(() =>
                  setModalEnvoi(null),
                );
              }}
            />
          </div>
        )}
      </Modal>

      <Modal ouvert={modalCr != null} onFermer={() => setModalCr(null)} titre="Terminer l’intervention">
        {modalCr && (
          <div className="formulaire">
            <label>
              Qu’est-ce qui a été fait ?
              <textarea value={resumeCr} onChange={(e) => setResumeCr(e.target.value)} rows={3} />
            </label>
            <BoutonIcone
              action="valider"
              avecLibelle
              libelle="Terminer"
              disabled={!resumeCr.trim()}
              onClick={() => {
                void actionOt(modalCr.id, modalCr.version, 'cloture', {
                  resume: resumeCr.trim(),
                }).then(() => setModalCr(null));
              }}
            />
          </div>
        )}
      </Modal>
    </div>
  );
}
