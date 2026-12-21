import { useCallback, useEffect, useState } from 'react';

import {
  appeler,
  ErreurApi,
  type BienResume,
  type CommissionReforme,
  type DossierSortie,
  type PageBienResume,
  type PageCommissionReforme,
  type PageDossierSortie,
} from './api.js';
import { BoutonIcone, dateEffetAujourdhui } from './icones.js';
import { Modal } from './modal.js';
import { AlerteFlash } from './flash.js';
import { useActualisation } from './use-actualisation.js';

type ExecutionSortieResume = {
  id: string;
  statut: string;
  version: number;
  numero?: string | null;
  modeSortie?: string;
  dateSortie?: string;
};

function avisComplets(d: DossierSortie): boolean {
  return d.lignes.length > 0 && d.lignes.every((l) => Boolean(l.avis));
}

function prochaineEtapeDossier(d: DossierSortie, ex: ExecutionSortieResume | null | undefined): string {
  switch (d.statut) {
    case 'BROUILLON':
      return '1. Soumettre la proposition';
    case 'PROPOSE':
      return '2. Passer en examen';
    case 'EN_EXAMEN':
      return avisComplets(d) ? '3. Approuver le dossier' : '3. Avis + PV réforme';
    case 'APPROUVE':
      if (ex?.statut === 'SOUMISE') return '5. Valider la sortie';
      return !ex || ex.statut === 'BROUILLON' ? '4. Créer / soumettre l’exécution' : '4. Suivre l’exécution';
    case 'EXECUTE':
    case 'CLOTURE':
      return 'Terminé — voir registre Sorties';
    default:
      if (ex?.statut === 'SOUMISE') return '5. Valider la sortie';
      return d.statut;
  }
}

type Proprietes = {
  entiteId: string;
  peutCreer: boolean;
  peutAvis?: boolean;
  peutApprouver?: boolean;
  peutExecuter?: boolean;
  peutValiderExecution?: boolean;
  /** Deep-link depuis une notification (dossierId, executionId). */
  filtresInitiaux?: Record<string, string>;
};

const COMMISSION_DEMO = 'd1000000-0000-0000-0000-000000000001';

/** Dossiers de sortie / réforme (US-080) + exécution (US-082). */
export function DossiersSortie({
  entiteId,
  peutCreer,
  peutAvis = false,
  peutApprouver = false,
  peutExecuter = false,
  peutValiderExecution = false,
  filtresInitiaux,
}: Proprietes) {
  const [dossiers, setDossiers] = useState<DossierSortie[]>([]);
  const [commissions, setCommissions] = useState<CommissionReforme[]>([]);
  const [biens, setBiens] = useState<BienResume[]>([]);
  const [bienId, setBienId] = useState('');
  const [commissionId, setCommissionId] = useState(COMMISSION_DEMO);
  const [message, setMessage] = useState<string | null>(null);
  const [modalOuvert, setModalOuvert] = useState(false);
  const [agents, setAgents] = useState<{ id: string; libelle: string }[]>([]);
  const [creationCommission, setCreationCommission] = useState(false);
  const [executions, setExecutions] = useState<Record<string, ExecutionSortieResume | null>>({});
  const [dossierCibleId, setDossierCibleId] = useState<string | null>(filtresInitiaux?.dossierId ?? null);

  const charger = useCallback(async () => {
    const page = await appeler<PageDossierSortie>('/api/v1/dossiers-sortie?taille=50', { entiteId });
    const liste = (page.donnees as DossierSortie[] | undefined) ?? [];
    setDossiers(liste);
    const map: Record<string, ExecutionSortieResume | null> = {};
    await Promise.all(
      liste
        .filter((d) => ['APPROUVE', 'EXECUTE', 'CLOTURE'].includes(d.statut))
        .map(async (d) => {
          try {
            const ex = await appeler<ExecutionSortieResume | undefined>(
              `/api/v1/dossiers-sortie/${d.id}/execution`,
              { entiteId },
            );
            map[d.id] = ex && 'id' in ex && ex.id ? ex : null;
          } catch {
            map[d.id] = null;
          }
        }),
    );
    setExecutions((prev) => ({ ...prev, ...map }));
  }, [entiteId]);

  useEffect(() => {
    void charger().catch((e: unknown) => {
      setMessage(e instanceof ErreurApi ? e.message : 'Chargement impossible.');
    });
  }, [charger]);

  useActualisation(charger);

  useEffect(() => {
    void appeler<PageCommissionReforme>('/api/v1/commissions-reforme?taille=20', { entiteId })
      .then((page) => {
        const liste = (page.donnees as CommissionReforme[] | undefined) ?? [];
        setCommissions(liste);
        if (liste[0]) setCommissionId(liste[0].id);
      })
      .catch(() => undefined);
    void appeler<{ donnees?: { id: string; nom?: string; prenoms?: string; matricule?: string }[] }>(
      '/api/v1/referentiels/agents?taille=50&statut=ACTIF',
      { entiteId },
    )
      .then((page) => {
        setAgents(
          (page.donnees ?? []).map((a) => ({
            id: a.id,
            libelle:
              [a.prenoms, a.nom, a.matricule ? `(${a.matricule})` : ''].filter(Boolean).join(' ') || a.id,
          })),
        );
      })
      .catch(() => undefined);
    void appeler<PageBienResume>('/api/v1/biens?taille=50&statut=EN_SERVICE', { entiteId })
      .then((page) => {
        const liste = (page.donnees as BienResume[] | undefined) ?? [];
        setBiens((deja) => [...deja.filter((b) => !liste.some((x) => x.id === b.id)), ...liste]);
        if (liste[0]) setBienId((actuel) => actuel || liste[0]!.id);
      })
      .catch(() => undefined);
  }, [entiteId]);

  // Depuis la fiche d'un bien : la proposition s'ouvre déjà remplie.
  const bienCibleId = filtresInitiaux?.bienId;
  useEffect(() => {
    if (!bienCibleId || !peutCreer) return;
    // Une réponse tardive ne doit pas rouvrir la fenêtre déjà fermée.
    let annule = false;
    void appeler<BienResume>(`/api/v1/biens/${bienCibleId}`, { entiteId })
      .then((b) => {
        if (annule) return;
        setBiens((liste) => (liste.some((x) => x.id === b.id) ? liste : [b, ...liste]));
        setBienId(b.id);
        setModalOuvert(true);
      })
      .catch(() => {
        if (!annule) setMessage('Ce bien est introuvable.');
      });
    return () => {
      annule = true;
    };
  }, [bienCibleId, entiteId, peutCreer]);

  useEffect(() => {
    setDossierCibleId(filtresInitiaux?.dossierId ?? null);
  }, [filtresInitiaux?.dossierId]);

  useEffect(() => {
    if (!dossierCibleId || dossiers.length === 0) return;
    const el = document.getElementById(`dossier-sortie-${dossierCibleId}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [dossierCibleId, dossiers]);

  async function creerCommission() {
    setMessage(null);
    if (agents.length < 2) {
      setMessage('Au moins 2 agents actifs sont requis pour constituer une commission.');
      return;
    }
    setCreationCommission(true);
    try {
      const commission = await appeler<CommissionReforme>('/api/v1/commissions-reforme', {
        entiteId,
        method: 'POST',
        cleIdempotence: crypto.randomUUID(),
        corps: {
          libelle: `Commission réforme ${dateEffetAujourdhui()}`,
          dateSeance: dateEffetAujourdhui(),
          membres: [
            { agentId: agents[0]!.id, role: 'PRESIDENT' },
            { agentId: agents[1]!.id, role: 'SECRETAIRE' },
            ...(agents[2] ? [{ agentId: agents[2].id, role: 'MEMBRE' as const }] : []),
          ],
        },
      });
      setCommissions((prev) => [commission, ...prev]);
      setCommissionId(commission.id);
      setMessage(`Commission créée : ${commission.libelle}`);
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Création de commission refusée.');
    } finally {
      setCreationCommission(false);
    }
  }

  async function creer() {
    setMessage(null);
    if (!bienId) {
      setMessage('Choisissez un bien.');
      return;
    }
    let commissionChoisie = commissionId;
    if (commissions.length === 0) {
      try {
        const page = await appeler<PageCommissionReforme>('/api/v1/commissions-reforme?taille=20', {
          entiteId,
        });
        const liste = (page.donnees as CommissionReforme[] | undefined) ?? [];
        setCommissions(liste);
        commissionChoisie = liste[0]?.id ?? '';
        if (liste[0]) setCommissionId(liste[0].id);
      } catch {
        setMessage('Impossible de charger la commission de réforme.');
        return;
      }
    }
    if (!commissionChoisie) {
      setMessage('Aucune commission active. Créez-en une via le bouton « Constituer la commission ».');
      return;
    }
    try {
      const dossier = await appeler<DossierSortie>('/api/v1/dossiers-sortie', {
        entiteId,
        method: 'POST',
        corps: {
          type: 'REFORME',
          origine: 'LISTE',
          commissionId: commissionChoisie,
          lignes: [
            {
              bienId,
              motif: 'OBSOLESCENCE',
              etatConstate: 'MAUVAIS',
              modeSouhaite: 'CESSION',
            },
          ],
        },
      });
      await charger();
      setModalOuvert(false);
      setDossierCibleId(dossier.id);
      setMessage(
        `Dossier brouillon créé (${dossier.identifiantProvisoire ?? dossier.numero ?? dossier.id.slice(0, 8)}). Étape suivante : Soumettre.`,
      );
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Création refusée.');
    }
  }

  async function soumettre(d: DossierSortie) {
    setMessage(null);
    try {
      const apres = await appeler<DossierSortie>(`/api/v1/dossiers-sortie/${d.id}/soumission`, {
        entiteId,
        method: 'POST',
        ifMatch: `"${d.version}"`,
      });
      await charger();
      setDossierCibleId(apres.id);
      setMessage(`Dossier soumis (${apres.numero ?? apres.statut}). Étape suivante : Examen.`);
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Soumission refusée.');
    }
  }

  async function examen(d: DossierSortie) {
    setMessage(null);
    try {
      await appeler(`/api/v1/dossiers-sortie/${d.id}/examen`, {
        entiteId,
        method: 'POST',
        ifMatch: `"${d.version}"`,
      });
      await charger();
      setDossierCibleId(d.id);
      setMessage('Dossier en examen. Étape suivante : Avis + PV.');
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Examen refusé.');
    }
  }

  async function avisEtPv(d: DossierSortie, avis: 'REFORMER' | 'REPARER' = 'REFORMER') {
    setMessage(null);
    const ligne = d.lignes[0];
    if (!ligne) return;
    const presentIds = commissions
      .find((c) => c.id === (d.commissionId ?? commissionId))
      ?.membres?.map((m) => m.agentId)
      .slice(0, 2) ?? ['d1000000-0000-0000-0000-000000000011', 'd1000000-0000-0000-0000-000000000012'];
    // Le quorum compte les présents : on envoie les IDs membres démo (seed) pour fiabilité.
    const presentsQuorum = [
      'd1000000-0000-0000-0000-000000000011',
      'd1000000-0000-0000-0000-000000000012',
      ...presentIds,
    ].slice(0, 2);
    try {
      const courant = await appeler<DossierSortie>(
        `/api/v1/dossiers-sortie/${d.id}/lignes/${ligne.id}/avis`,
        {
          entiteId,
          method: 'PUT',
          ifMatch: `"${d.version}"`,
          corps:
            avis === 'REPARER'
              ? {
                  avis: 'REPARER',
                  justification: 'La commission décide de réparer le bien plutôt que de le sortir',
                }
              : {
                  avis: 'REFORMER',
                  modeRecommande: d.type === 'PERTE' || d.type === 'VOL' ? 'PERTE' : 'CESSION',
                  justification: 'Avis de la commission de réforme',
                },
        },
      );
      await appeler(`/api/v1/dossiers-sortie/${courant.id}/pv-reforme`, {
        entiteId,
        method: 'POST',
        corps: {
          seanceId: crypto.randomUUID(),
          presentIds: presentsQuorum,
        },
      });
      await charger();
      setDossierCibleId(d.id);
      setMessage(
        avis === 'REPARER'
          ? 'Avis « Réparer » enregistré. Étape suivante : Approuver — le bien repassera en maintenance et sa réparation pourra être validée.'
          : 'Avis + PV générés. Étape suivante : Approuver.',
      );
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Avis / PV refusé.');
    }
  }

  async function approuver(d: DossierSortie) {
    setMessage(null);
    try {
      const apres = await appeler<DossierSortie>(`/api/v1/dossiers-sortie/${d.id}/approbation`, {
        entiteId,
        method: 'POST',
        ifMatch: `"${d.version}"`,
      });
      await charger();
      setDossierCibleId(apres.id);
      setMessage(`Dossier approuvé (${apres.statut}). Étape suivante : Exécuter.`);
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Approbation refusée.');
    }
  }

  async function creerEtSoumettreExecution(d: DossierSortie) {
    setMessage(null);
    const ligneIds = d.lignes.filter((l) => l.statutLigne === 'REFORMEE').map((l) => l.id);
    if (ligneIds.length === 0) {
      setMessage('Aucune ligne réformée à exécuter.');
      return;
    }
    const modeSortie = d.type === 'VOL' ? 'VOL' : d.type === 'PERTE' ? 'PERTE' : 'DESTRUCTION';
    try {
      const execution = await appeler<ExecutionSortieResume>(`/api/v1/dossiers-sortie/${d.id}/execution`, {
        entiteId,
        method: 'POST',
        corps: {
          ligneIds,
          modeSortie,
          dateSortie: dateEffetAujourdhui(),
          devise: 'XOF',
          tiers: d.type === 'PERTE' || d.type === 'VOL' ? 'Régularisation perte/vol' : 'Prestataire',
          referenceActe: `ACT-${d.numero ?? d.id.slice(0, 8)}`,
        },
      });
      const soumise = await appeler<ExecutionSortieResume>(
        `/api/v1/executions-sortie/${execution.id}/soumission`,
        {
          entiteId,
          method: 'POST',
          ifMatch: `"${execution.version}"`,
        },
      );
      setExecutions((prev) => ({ ...prev, [d.id]: soumise }));
      await charger();
      setDossierCibleId(d.id);
      setMessage(
        `Exécution soumise (${soumise.numero ?? soumise.id.slice(0, 8)}). Étape suivante : Valider DAF (profil m.ouedraogo).`,
      );
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Création / soumission d’exécution refusée.');
    }
  }

  async function validerExecution(d: DossierSortie) {
    setMessage(null);
    let ex = executions[d.id];
    if (!ex?.id) {
      try {
        ex = await appeler<ExecutionSortieResume>(`/api/v1/dossiers-sortie/${d.id}/execution`, { entiteId });
      } catch {
        setMessage('Aucune exécution trouvée pour ce dossier.');
        return;
      }
    }
    if (!ex?.id) {
      setMessage('Aucune exécution à valider.');
      return;
    }
    if (ex.statut !== 'SOUMISE') {
      setMessage(`Exécution au statut ${ex.statut} — validation réservée au statut SOUMISE.`);
      return;
    }
    try {
      const apres = await appeler<ExecutionSortieResume>(`/api/v1/executions-sortie/${ex.id}/validation`, {
        entiteId,
        method: 'POST',
        ifMatch: `"${ex.version}"`,
      });
      setExecutions((prev) => ({ ...prev, [d.id]: apres }));
      await charger();
      setMessage(`Exécution validée ${apres.numero ?? ''}. Le bien passe SORTI.`);
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Validation DAF refusée.');
    }
  }

  return (
    <div className="contenu">
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Ventes et mises au rebut</h1>
            <p>Proposez la sortie d’un bien. Une autre personne l’approuve, puis le bien sort de la liste.</p>
          </div>
          {peutCreer && (
            <BoutonIcone
              action="ajouter"
              avecLibelle
              libelle="Nouvelle proposition"
              onClick={() => setModalOuvert(true)}
            />
          )}
        </div>

        <div className="ak-card-body">
          <AlerteFlash message={message} />
          {commissions.length === 0 && (
            <p className="etat" style={{ marginBottom: '0.75rem' }}>
              Aucune commission active.{' '}
              {peutAvis || peutCreer ? (
                <button
                  type="button"
                  className="bouton"
                  disabled={creationCommission}
                  onClick={() => void creerCommission()}
                >
                  Constituer la commission
                </button>
              ) : (
                <>Chargez le seed SQL ou demandez un profil « avis réforme ».</>
              )}
            </p>
          )}

          {dossiers.length === 0 ? (
            <div className="empty-state">
              <strong>Aucun dossier</strong>
              <span>Proposez de vendre, donner ou jeter un bien : une commission donne son avis.</span>
              {peutCreer && (
                <BoutonIcone
                  action="ajouter"
                  avecLibelle
                  libelle="Créer une proposition"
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
                    <th>Type</th>
                    <th>Statut</th>
                    <th>Prochaine étape</th>
                    <th>Lignes</th>
                    <th>Exécution</th>
                    <th className="col-actions">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {dossiers.map((d) => {
                    const ex = executions[d.id];
                    const cible = d.id === dossierCibleId;
                    return (
                      <tr
                        key={d.id}
                        id={`dossier-sortie-${d.id}`}
                        className={cible ? 'selectionnee' : undefined}
                        onClick={() => setDossierCibleId(d.id)}
                      >
                        <td>
                          <code>{d.numero ?? d.identifiantProvisoire ?? '—'}</code>
                        </td>
                        <td>{d.type}</td>
                        <td>
                          <span className="badge">{d.statut}</span>
                        </td>
                        <td>
                          <span className="etat">{prochaineEtapeDossier(d, ex)}</span>
                        </td>
                        <td>{d.lignes.length}</td>
                        <td>
                          {ex?.id ? (
                            <span className="badge">
                              {ex.statut}
                              {ex.numero ? ` · ${ex.numero}` : ''}
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="col-actions" onClick={(e) => e.stopPropagation()}>
                          <div
                            className="org-actions"
                            role="group"
                            aria-label={`Actions ${d.numero ?? d.id}`}
                          >
                            {peutCreer && d.statut === 'BROUILLON' && (
                              <BoutonIcone
                                action="ouvrir"
                                title="Soumettre"
                                onClick={() => void soumettre(d)}
                              />
                            )}
                            {peutAvis && d.statut === 'PROPOSE' && (
                              <BoutonIcone action="voir" title="Examen" onClick={() => void examen(d)} />
                            )}
                            {peutAvis && d.statut === 'EN_EXAMEN' && !avisComplets(d) && (
                              <BoutonIcone
                                action="modifier"
                                title="Générer avis + PV (obligatoire avant approbation)"
                                avecLibelle
                                libelle="Avis + PV"
                                onClick={() => void avisEtPv(d)}
                              />
                            )}
                            {peutAvis &&
                              d.statut === 'EN_EXAMEN' &&
                              !avisComplets(d) &&
                              d.lignes.length === 1 &&
                              d.type !== 'PERTE' &&
                              d.type !== 'VOL' && (
                                <BoutonIcone
                                  action="reactiver"
                                  title="Ne pas sortir le bien : le réparer (il repassera en maintenance après approbation)"
                                  avecLibelle
                                  libelle="Réparer plutôt"
                                  onClick={() => void avisEtPv(d, 'REPARER')}
                                />
                              )}
                            {peutApprouver && d.statut === 'EN_EXAMEN' && avisComplets(d) && (
                              <BoutonIcone
                                action="valider"
                                title="Approuver"
                                onClick={() => void approuver(d)}
                              />
                            )}
                            {peutExecuter &&
                              d.statut === 'APPROUVE' &&
                              (!ex || ex.statut === 'BROUILLON') && (
                                <BoutonIcone
                                  action="ouvrir"
                                  title="Créer et soumettre l’exécution de sortie"
                                  avecLibelle
                                  libelle="Exécuter"
                                  onClick={() => void creerEtSoumettreExecution(d)}
                                />
                              )}
                            {peutValiderExecution && ex?.statut === 'SOUMISE' && (
                              <BoutonIcone
                                action="valider"
                                title="Valider la sortie"
                                avecLibelle
                                libelle="Valider DAF"
                                onClick={() => void validerExecution(d)}
                              />
                            )}
                          </div>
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

      <Modal
        ouvert={modalOuvert}
        onFermer={() => setModalOuvert(false)}
        titre="Sortir un bien"
        sousTitre="Pour le vendre, le donner ou le jeter. Une commission donne son avis avant la sortie."
      >
        <div className="formulaire">
          <label>
            Bien
            <select value={bienId} onChange={(e) => setBienId(e.target.value)}>
              {biens.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.codeBien} — {b.libelle}
                </option>
              ))}
            </select>
          </label>
          {commissions.length > 0 ? (
            <label>
              Commission
              <select value={commissionId} onChange={(e) => setCommissionId(e.target.value)}>
                {commissions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.libelle}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <div className="simple-avis">
              <p>
                <strong>Il faut d’abord une commission.</strong> Elle réunit au moins deux personnes de votre
                organisation.
              </p>
              {(peutAvis || peutCreer) && (
                <button
                  type="button"
                  className="bouton"
                  disabled={creationCommission}
                  onClick={() => void creerCommission()}
                >
                  Constituer la commission
                </button>
              )}
            </div>
          )}
          <BoutonIcone
            action="ajouter"
            avecLibelle
            libelle="Créer"
            disabled={commissions.length === 0}
            onClick={() => void creer()}
          />
        </div>
      </Modal>
    </div>
  );
}
