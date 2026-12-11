import { useCallback, useEffect, useMemo, useState } from 'react';

import {
  appeler,
  ErreurApi,
  type DefinitionCircuit,
  type EtapeCircuit,
  type PageDefinitionCircuit,
  type StatutDefinitionCircuit,
} from './api.js';
import { BoutonIcone } from './icones.js';
import { AlerteFlash } from './flash.js';

type Proprietes = {
  entiteId: string;
  permissions: string[];
};

type ProfilOption = { id: string; code: string; libelle: string };

type BrouillonEtape = {
  cle: string;
  libelle: string;
  profilCode: string;
  seuilMin: string;
  seuilMax: string;
};

const TYPES_OBJET = [
  'PIECE_ENTREE',
  'PIECE_MOUVEMENT',
  'PIECE_PATRIMOINE',
  'OPERATION_VALORISATION',
  'DOSSIER_SORTIE',
  'EXECUTION_SORTIE',
  'CAMPAGNE',
  'ECART_INVENTAIRE',
  'PARAMETRE',
  'ATTRIBUTION_PROFIL',
  'IMPORT',
  'CLOTURE',
  'TRAITEMENT_DOTATION',
] as const;

function badgeStatut(statut: string): string {
  switch (statut) {
    case 'EN_VIGUEUR':
    case 'ACTIF':
    case 'PUBLIE':
      return 'badge-ok';
    case 'BROUILLON':
    case 'EN_ATTENTE_APPROBATION':
    case 'PROPOSE':
      return 'badge-warn';
    case 'REMPLACEE':
    case 'ARCHIVE':
    case 'INACTIF':
      return 'badge-danger';
    default:
      return 'badge-info';
  }
}

function nouvelleEtape(profilCode = ''): BrouillonEtape {
  return {
    cle: crypto.randomUUID(),
    libelle: '',
    profilCode,
    seuilMin: '',
    seuilMax: '',
  };
}

function etapesVersBrouillon(etapes: EtapeCircuit[]): BrouillonEtape[] {
  return etapes.map((e) => ({
    cle: crypto.randomUUID(),
    libelle: e.libelle,
    profilCode: e.affectation.profilCode ?? '',
    seuilMin: e.seuilMin != null ? String(e.seuilMin) : '',
    seuilMax: e.seuilMax != null ? String(e.seuilMax) : '',
  }));
}

function brouillonVersEtapes(etapes: BrouillonEtape[]): EtapeCircuit[] {
  return etapes.map((e, index) => {
    const etape: EtapeCircuit = {
      ordre: index + 1,
      libelle: e.libelle.trim(),
      mode: 'SEQUENTIEL',
      affectation: { type: 'PROFIL', profilCode: e.profilCode },
    };
    if (e.seuilMin.trim()) etape.seuilMin = e.seuilMin.trim();
    if (e.seuilMax.trim()) etape.seuilMax = e.seuilMax.trim();
    return etape;
  });
}

/** Circuits de validation (US-090) — lecture + éditeur. */
export function Circuits({ entiteId, permissions }: Proprietes) {
  const peutModifier = permissions.includes('circuit:modifier');
  const peutValider = permissions.includes('circuit:valider');

  const [circuits, setCircuits] = useState<DefinitionCircuit[]>([]);
  const [selection, setSelection] = useState<DefinitionCircuit | null>(null);
  const [profils, setProfils] = useState<ProfilOption[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [chargementDetail, setChargementDetail] = useState(false);
  const [filtreType, setFiltreType] = useState('');
  const [filtreStatut, setFiltreStatut] = useState<'' | StatutDefinitionCircuit>('');
  const [recherche, setRecherche] = useState('');
  const [modeEdition, setModeEdition] = useState(false);
  const [creationOuverte, setCreationOuverte] = useState(false);

  const [editCode, setEditCode] = useState('');
  const [editLibelle, setEditLibelle] = useState('');
  const [editTypeObjet, setEditTypeObjet] = useState<string>('DOSSIER_SORTIE');
  const [editEtapes, setEditEtapes] = useState<BrouillonEtape[]>([nouvelleEtape()]);
  const [editVersion, setEditVersion] = useState<number | null>(null);
  const [editId, setEditId] = useState<string | null>(null);

  const charger = useCallback(async () => {
    const params = new URLSearchParams({ taille: '50' });
    if (filtreType) params.set('typeObjet', filtreType);
    if (filtreStatut) params.set('statut', filtreStatut);
    if (recherche.trim()) params.set('q', recherche.trim());
    const page = await appeler<PageDefinitionCircuit>(`/api/v1/definitions-circuit?${params.toString()}`, {
      entiteId,
    });
    setCircuits((page.donnees as DefinitionCircuit[] | undefined) ?? []);
  }, [entiteId, filtreType, filtreStatut, recherche]);

  useEffect(() => {
    void charger().catch((e: unknown) => {
      setMessage(e instanceof ErreurApi ? e.message : 'Chargement impossible.');
    });
  }, [charger]);

  useEffect(() => {
    if (!peutModifier && !peutValider) return;
    void appeler<ProfilOption[]>('/api/v1/profils', { entiteId })
      .then(setProfils)
      .catch(() => setProfils([]));
  }, [entiteId, peutModifier, peutValider]);

  async function ouvrir(id: string) {
    setMessage(null);
    setModeEdition(false);
    setCreationOuverte(false);
    setChargementDetail(true);
    try {
      const detail = await appeler<DefinitionCircuit>(`/api/v1/definitions-circuit/${id}`, { entiteId });
      setSelection(detail);
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Consultation refusée.');
    } finally {
      setChargementDetail(false);
    }
  }

  function demarrerCreation() {
    setCreationOuverte(true);
    setModeEdition(true);
    setSelection(null);
    setEditId(null);
    setEditVersion(null);
    setEditCode('');
    setEditLibelle('');
    setEditTypeObjet('DOSSIER_SORTIE');
    setEditEtapes([nouvelleEtape(profils[0]?.code ?? 'DIRECTEUR_PATRIMOINE')]);
  }

  function demarrerEdition(circuit: DefinitionCircuit) {
    setCreationOuverte(false);
    setModeEdition(true);
    setEditId(circuit.id);
    setEditVersion(circuit.version ?? 1);
    setEditCode(circuit.code);
    setEditLibelle(circuit.libelle);
    setEditTypeObjet(circuit.typeObjet);
    setEditEtapes(
      etapesVersBrouillon(circuit.etapes).length
        ? etapesVersBrouillon(circuit.etapes)
        : [nouvelleEtape(profils[0]?.code ?? '')],
    );
  }

  function demarrerNouvelleVersion(circuit: DefinitionCircuit) {
    setCreationOuverte(true);
    setModeEdition(true);
    setSelection(null);
    setEditId(null);
    setEditVersion(null);
    setEditCode(circuit.code);
    setEditLibelle(circuit.libelle);
    setEditTypeObjet(circuit.typeObjet);
    setEditEtapes(
      etapesVersBrouillon(circuit.etapes).length
        ? etapesVersBrouillon(circuit.etapes)
        : [nouvelleEtape(profils[0]?.code ?? '')],
    );
  }

  async function enregistrer() {
    setMessage(null);
    try {
      const etapes = brouillonVersEtapes(editEtapes);
      if (!editLibelle.trim()) throw new Error('Libellé obligatoire.');
      if (etapes.some((e) => !e.libelle || !e.affectation.profilCode)) {
        throw new Error('Chaque étape doit avoir un libellé et un profil.');
      }

      let detail: DefinitionCircuit;
      if (editId && editVersion != null) {
        detail = await appeler<DefinitionCircuit>(`/api/v1/definitions-circuit/${editId}`, {
          entiteId,
          method: 'PATCH',
          contentType: 'application/merge-patch+json',
          ifMatch: `"${editVersion}"`,
          corps: { libelle: editLibelle.trim(), etapes },
        });
      } else {
        if (!editCode.trim()) throw new Error('Code obligatoire.');
        detail = await appeler<DefinitionCircuit>('/api/v1/definitions-circuit', {
          entiteId,
          method: 'POST',
          corps: {
            code: editCode.trim(),
            libelle: editLibelle.trim(),
            typeObjet: editTypeObjet,
            etapes,
          },
        });
      }
      setSelection(detail);
      setModeEdition(false);
      setCreationOuverte(false);
      setMessage(editId ? 'Circuit enregistré.' : 'Circuit créé en brouillon.');
      await charger();
    } catch (e: unknown) {
      setMessage(
        e instanceof ErreurApi ? e.message : e instanceof Error ? e.message : 'Enregistrement impossible.',
      );
    }
  }

  async function actionCycle(chemin: 'soumission' | 'approbation' | 'rejet', circuit: DefinitionCircuit) {
    setMessage(null);
    try {
      const detail = await appeler<DefinitionCircuit>(`/api/v1/definitions-circuit/${circuit.id}/${chemin}`, {
        entiteId,
        method: 'POST',
        ifMatch: `"${circuit.version ?? 1}"`,
        corps: chemin === 'rejet' ? { motif: 'Rejet depuis l’éditeur circuits' } : undefined,
      });
      setSelection(detail);
      setModeEdition(false);
      setMessage(
        chemin === 'soumission'
          ? 'Circuit soumis pour approbation.'
          : chemin === 'approbation'
            ? 'Circuit mis en vigueur.'
            : 'Circuit rejeté.',
      );
      await charger();
    } catch (e: unknown) {
      setMessage(e instanceof ErreurApi ? e.message : 'Action refusée.');
    }
  }

  const affichageEditable = modeEdition;

  const schemaEtapes = useMemo(() => {
    if (affichageEditable) {
      return editEtapes.map((e, i) => ({
        ordre: i + 1,
        libelle: e.libelle || `Étape ${i + 1}`,
        profil: e.profilCode || '—',
        seuils: e.seuilMin || e.seuilMax ? `${e.seuilMin || '…'} → ${e.seuilMax || '…'}` : 'Sans seuil',
      }));
    }
    return (selection?.etapes ?? []).map((e) => ({
      ordre: e.ordre,
      libelle: e.libelle,
      profil: e.affectation.profilCode ?? '—',
      seuils:
        e.seuilMin != null || e.seuilMax != null
          ? `${e.seuilMin ?? '…'} → ${e.seuilMax ?? '…'}`
          : 'Sans seuil',
    }));
  }, [affichageEditable, editEtapes, selection]);

  return (
    <div className="contenu">
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Circuits de validation</h1>
            <p>Paramétrage des circuits d’approbation et de leurs étapes.</p>
          </div>
          {peutModifier ? (
            <button type="button" className="bouton bouton-primaire" onClick={demarrerCreation}>
              Nouveau circuit
            </button>
          ) : null}
        </div>
        <div className="ak-card-body">
          <AlerteFlash message={message} />

          <div className="circuit-filtres">
            <label>
              Type d’objet
              <select value={filtreType} onChange={(e) => setFiltreType(e.target.value)}>
                <option value="">Tous</option>
                {TYPES_OBJET.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Statut
              <select
                value={filtreStatut}
                onChange={(e) => setFiltreStatut(e.target.value as '' | StatutDefinitionCircuit)}
              >
                <option value="">Tous</option>
                <option value="BROUILLON">Brouillon</option>
                <option value="EN_ATTENTE_APPROBATION">En attente</option>
                <option value="EN_VIGUEUR">En vigueur</option>
                <option value="REMPLACEE">Remplacée</option>
              </select>
            </label>
            <label>
              Recherche
              <input
                value={recherche}
                onChange={(e) => setRecherche(e.target.value)}
                placeholder="Code ou libellé…"
              />
            </label>
          </div>

          <div className="circuits-layout">
            <div className="ak-card circuits-liste">
              <div className="ak-card-header">
                <div>
                  <h2>Définitions</h2>
                  <p>{circuits.length} circuit(s)</p>
                </div>
              </div>
              <div className="ak-card-body">
                {circuits.length === 0 ? (
                  <div className="empty-state">
                    <strong>Aucun circuit</strong>
                    <span>Aucune définition pour ces filtres.</span>
                  </div>
                ) : (
                  <div className="table-wrap">
                    <table className="tableau tableau-hover org-table">
                      <thead>
                        <tr>
                          <th>Code</th>
                          <th>Libellé</th>
                          <th>Objet</th>
                          <th>V.</th>
                          <th>Statut</th>
                          <th className="col-actions">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {circuits.map((c) => (
                          <tr
                            key={c.id}
                            className={
                              selection?.id === c.id && !creationOuverte ? 'ligne-active' : undefined
                            }
                          >
                            <td>
                              <code>{c.code}</code>
                            </td>
                            <td>{c.libelle}</td>
                            <td>
                              <span className="circuit-type-pill">{c.typeObjet}</span>
                            </td>
                            <td>{c.versionDefinition ?? 1}</td>
                            <td>
                              <span className={`badge ${badgeStatut(c.statut)}`}>{c.statut}</span>
                            </td>
                            <td className="col-actions">
                              <div className="org-actions" role="group" aria-label={`Actions ${c.code}`}>
                                <BoutonIcone
                                  action="ouvrir"
                                  title="Ouvrir"
                                  onClick={() => void ouvrir(c.id)}
                                />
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

            <aside className="ak-card circuits-detail">
              <div className="ak-card-header">
                <div>
                  <h2>{affichageEditable ? (creationOuverte ? 'Création' : 'Édition') : 'Détail'}</h2>
                  <p>
                    {affichageEditable
                      ? 'Étapes séquentielles · profil valideur'
                      : selection
                        ? 'Étapes et affectations'
                        : 'Sélectionnez un circuit'}
                  </p>
                </div>
              </div>
              <div className="ak-card-body">
                {chargementDetail ? (
                  <p className="etat">Chargement…</p>
                ) : affichageEditable ? (
                  <div className="circuit-editeur">
                    <div className="circuit-editeur-champs">
                      <label>
                        Code
                        <input
                          value={editCode}
                          disabled={Boolean(editId)}
                          onChange={(e) => setEditCode(e.target.value.toUpperCase())}
                          placeholder="SORTIE_STANDARD"
                        />
                      </label>
                      <label>
                        Libellé
                        <input
                          value={editLibelle}
                          onChange={(e) => setEditLibelle(e.target.value)}
                          placeholder="Validation dossier de sortie"
                        />
                      </label>
                      <label>
                        Type d’objet
                        <select
                          value={editTypeObjet}
                          disabled={Boolean(editId)}
                          onChange={(e) => setEditTypeObjet(e.target.value)}
                        >
                          {TYPES_OBJET.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    <SchemaEtapes etapes={schemaEtapes} />

                    <div className="circuit-etapes-edit">
                      {editEtapes.map((etape, index) => (
                        <div key={etape.cle} className="circuit-etape-edit">
                          <header>
                            <strong>Étape {index + 1}</strong>
                            <div className="circuit-etape-move">
                              <button
                                type="button"
                                className="bouton bouton-secondaire"
                                disabled={index === 0}
                                onClick={() =>
                                  setEditEtapes((prev) => {
                                    const next = [...prev];
                                    const tmp = next[index - 1]!;
                                    next[index - 1] = next[index]!;
                                    next[index] = tmp;
                                    return next;
                                  })
                                }
                              >
                                ↑
                              </button>
                              <button
                                type="button"
                                className="bouton bouton-secondaire"
                                disabled={index === editEtapes.length - 1}
                                onClick={() =>
                                  setEditEtapes((prev) => {
                                    const next = [...prev];
                                    const tmp = next[index + 1]!;
                                    next[index + 1] = next[index]!;
                                    next[index] = tmp;
                                    return next;
                                  })
                                }
                              >
                                ↓
                              </button>
                              <button
                                type="button"
                                className="bouton bouton-secondaire"
                                disabled={editEtapes.length <= 1}
                                onClick={() => setEditEtapes((prev) => prev.filter((_, i) => i !== index))}
                              >
                                Retirer
                              </button>
                            </div>
                          </header>
                          <label>
                            Libellé
                            <input
                              value={etape.libelle}
                              onChange={(e) =>
                                setEditEtapes((prev) =>
                                  prev.map((x, i) => (i === index ? { ...x, libelle: e.target.value } : x)),
                                )
                              }
                            />
                          </label>
                          <label>
                            Profil valideur
                            <select
                              value={etape.profilCode}
                              onChange={(e) =>
                                setEditEtapes((prev) =>
                                  prev.map((x, i) =>
                                    i === index ? { ...x, profilCode: e.target.value } : x,
                                  ),
                                )
                              }
                            >
                              <option value="">Choisir…</option>
                              {profils.map((p) => (
                                <option key={p.id} value={p.code}>
                                  {p.code} — {p.libelle}
                                </option>
                              ))}
                            </select>
                          </label>
                          <div className="circuit-seuils">
                            <label>
                              Seuil min
                              <input
                                value={etape.seuilMin}
                                onChange={(e) =>
                                  setEditEtapes((prev) =>
                                    prev.map((x, i) =>
                                      i === index ? { ...x, seuilMin: e.target.value } : x,
                                    ),
                                  )
                                }
                                placeholder="optionnel"
                              />
                            </label>
                            <label>
                              Seuil max
                              <input
                                value={etape.seuilMax}
                                onChange={(e) =>
                                  setEditEtapes((prev) =>
                                    prev.map((x, i) =>
                                      i === index ? { ...x, seuilMax: e.target.value } : x,
                                    ),
                                  )
                                }
                                placeholder="optionnel"
                              />
                            </label>
                          </div>
                        </div>
                      ))}
                      <button
                        type="button"
                        className="bouton bouton-secondaire"
                        onClick={() =>
                          setEditEtapes((prev) => [...prev, nouvelleEtape(profils[0]?.code ?? '')])
                        }
                      >
                        Ajouter une étape
                      </button>
                    </div>

                    <div className="circuit-actions">
                      <button
                        type="button"
                        className="bouton bouton-primaire"
                        onClick={() => void enregistrer()}
                      >
                        Enregistrer
                      </button>
                      <button
                        type="button"
                        className="bouton bouton-secondaire"
                        onClick={() => {
                          setModeEdition(false);
                          setCreationOuverte(false);
                        }}
                      >
                        Annuler
                      </button>
                    </div>
                  </div>
                ) : !selection ? (
                  <div className="empty-state">
                    <strong>Aucun circuit sélectionné</strong>
                    <span>Ouvrez une définition ou créez un nouveau circuit.</span>
                  </div>
                ) : (
                  <div className="avancement-panel">
                    <div className="notif-info">
                      <strong>
                        {selection.code} — {selection.libelle}
                      </strong>
                      <span>
                        Version {selection.versionDefinition ?? 1} · {selection.statut}
                        {selection.dateEffet ? ` · effet ${selection.dateEffet}` : ''}
                      </span>
                    </div>

                    <SchemaEtapes etapes={schemaEtapes} />

                    <div className="circuit-actions">
                      {peutModifier && selection.statut === 'BROUILLON' ? (
                        <button
                          type="button"
                          className="bouton bouton-secondaire"
                          onClick={() => demarrerEdition(selection)}
                        >
                          Modifier
                        </button>
                      ) : null}
                      {peutModifier && selection.statut === 'BROUILLON' ? (
                        <button
                          type="button"
                          className="bouton bouton-primaire"
                          onClick={() => void actionCycle('soumission', selection)}
                        >
                          Soumettre
                        </button>
                      ) : null}
                      {peutValider && selection.statut === 'EN_ATTENTE_APPROBATION' ? (
                        <>
                          <button
                            type="button"
                            className="bouton bouton-primaire"
                            onClick={() => void actionCycle('approbation', selection)}
                          >
                            Approuver
                          </button>
                          <button
                            type="button"
                            className="bouton bouton-secondaire"
                            onClick={() => void actionCycle('rejet', selection)}
                          >
                            Rejeter
                          </button>
                        </>
                      ) : null}
                      {peutModifier && selection.statut === 'EN_VIGUEUR' ? (
                        <button
                          type="button"
                          className="bouton bouton-primaire"
                          onClick={() => demarrerNouvelleVersion(selection)}
                        >
                          Nouvelle version
                        </button>
                      ) : null}
                    </div>
                  </div>
                )}
              </div>
            </aside>
          </div>
        </div>
      </div>
    </div>
  );
}

function SchemaEtapes({
  etapes,
}: {
  etapes: { ordre: number; libelle: string; profil: string; seuils: string }[];
}) {
  if (etapes.length === 0) return <p className="etat">Aucune étape.</p>;
  return (
    <div className="circuit-schema" aria-label="Schéma des étapes">
      {etapes.map((e, index) => (
        <div key={`${e.ordre}-${e.libelle}`} className="circuit-schema-item">
          {index > 0 ? <div className="circuit-schema-fleche" aria-hidden /> : null}
          <div className="circuit-schema-card">
            <span className="circuit-schema-ordre">{e.ordre}</span>
            <strong>{e.libelle}</strong>
            <em>{e.profil}</em>
            <span>{e.seuils}</span>
          </div>
        </div>
      ))}
    </div>
  );
}
