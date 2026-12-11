import { useEffect, useState } from 'react';

import { appeler, ErreurApi, type Agent, type PageAgent, type PageStructure, type Structure } from './api.js';
import { useConfirmation } from './confirmation.js';
import { BoutonIcone, dateEffetAujourdhui } from './icones.js';
import { Modal } from './modal.js';
import { AlerteFlash } from './flash.js';

interface Proprietes {
  entiteId: string;
  peutGerer: boolean;
}

type ModalMode = 'creer' | 'modifier' | null;

/** Agents du personnel (US-017). */
export function Agents({ entiteId, peutGerer }: Proprietes) {
  const { demander, dialogue } = useConfirmation();
  const [agents, setAgents] = useState<Agent[]>([]);
  const [structures, setStructures] = useState<Structure[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [modal, setModal] = useState<ModalMode>(null);
  const [edition, setEdition] = useState<Agent | null>(null);
  const [matricule, setMatricule] = useState('');
  const [nom, setNom] = useState('');
  const [prenoms, setPrenoms] = useState('');
  const [structureId, setStructureId] = useState('');
  const [fonction, setFonction] = useState('');
  const [email, setEmail] = useState('');
  const [telephone, setTelephone] = useState('');
  const [filtreStatut, setFiltreStatut] = useState<'ACTIF' | 'PARTI' | ''>('ACTIF');

  function charger() {
    setMessage(null);
    const statutQ = filtreStatut ? `&statut=${filtreStatut}` : '';
    void Promise.all([
      appeler<PageAgent>(`/api/v1/referentiels/agents?taille=200${statutQ}`, { entiteId }),
      appeler<PageStructure>('/api/v1/referentiels/structures?taille=200&statut=ACTIF', { entiteId }),
    ])
      .then(([a, s]) => {
        setAgents(a.donnees as Agent[]);
        const liste = s.donnees as Structure[];
        setStructures(liste);
        if (!structureId) {
          const direction = liste.find((x) => x.niveau === 'DIRECTION');
          setStructureId(direction?.id ?? liste[0]?.id ?? '');
        }
      })
      .catch((erreur: unknown) => {
        setMessage(erreur instanceof ErreurApi ? erreur.message : 'Impossible de charger les agents.');
      });
  }

  useEffect(() => {
    charger();
  }, [entiteId, filtreStatut]);

  function ouvrirCreation() {
    setEdition(null);
    setMatricule('');
    setNom('');
    setPrenoms('');
    setFonction('');
    setEmail('');
    setTelephone('');
    setModal('creer');
  }

  function ouvrirEdition(a: Agent) {
    setEdition(a);
    setMatricule(a.matricule);
    setNom(a.nom);
    setPrenoms(a.prenoms);
    setStructureId(a.structureId ?? structureId);
    setFonction(a.fonction ?? '');
    setEmail(a.emailProfessionnel ?? '');
    setTelephone(a.telephoneProfessionnel ?? '');
    setModal('modifier');
  }

  function enregistrerDepart(a: Agent) {
    demander({
      titre: 'Confirmer le départ',
      message: `Enregistrer le départ de ${a.prenoms} ${a.nom} ? Cette action est irréversible.`,
      libelleConfirmer: 'Enregistrer le départ',
      onConfirmer: async () => {
        setMessage(null);
        try {
          await appeler<Agent>(`/api/v1/referentiels/agents/${a.id}/depart`, {
            entiteId,
            method: 'POST',
            ifMatch: String(a.version ?? 1),
            corps: { dateDepart: dateEffetAujourdhui(), motif: 'Départ enregistré depuis l’interface' },
          });
          setMessage(`Départ de ${a.prenoms} ${a.nom} enregistré.`);
          charger();
        } catch (erreur: unknown) {
          setMessage(erreur instanceof ErreurApi ? erreur.message : 'Départ refusé.');
        }
      },
    });
  }

  function libelleStructure(id: string | null | undefined) {
    if (!id) return '—';
    const s = structures.find((x) => x.id === id);
    return s ? `${s.code} — ${s.libelle}` : id;
  }

  return (
    <div className="contenu">
      {dialogue}
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Agents</h1>
            <p>Agents du personnel et leur rattachement aux structures.</p>
          </div>
          {peutGerer && structureId && (
            <BoutonIcone action="ajouter" avecLibelle libelle="Ajouter" onClick={ouvrirCreation} />
          )}
        </div>

        <div className="ak-card-body">
          <AlerteFlash message={message} />

          <div className="filtre-ligne" style={{ marginBottom: '0.85rem' }}>
            <label>
              Statut
              <select
                value={filtreStatut}
                onChange={(e) => setFiltreStatut(e.target.value as 'ACTIF' | 'PARTI' | '')}
              >
                <option value="ACTIF">Actifs</option>
                <option value="PARTI">Partis</option>
                <option value="">Tous</option>
              </select>
            </label>
          </div>

          {agents.length === 0 ? (
            <div className="empty-state">
              <strong>Aucun agent</strong>
              <span>Ajoutez un agent rattaché à une structure.</span>
              {peutGerer && structureId && (
                <BoutonIcone action="ajouter" avecLibelle libelle="Ajouter" onClick={ouvrirCreation} />
              )}
            </div>
          ) : (
            <div className="table-wrap">
              <table className="tableau tableau-hover org-table">
                <thead>
                  <tr>
                    <th>Matricule</th>
                    <th>Nom</th>
                    <th>Prénoms</th>
                    <th>Fonction</th>
                    <th>Structure</th>
                    <th>Contact</th>
                    <th>Statut</th>
                    {peutGerer ? <th className="col-actions">Actions</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {agents.map((a) => (
                    <tr key={a.id}>
                      <td>
                        <code className="org-code">{a.matricule}</code>
                      </td>
                      <td>
                        <strong className="org-libelle">{a.nom}</strong>
                      </td>
                      <td>{a.prenoms}</td>
                      <td>{a.fonction ?? '—'}</td>
                      <td>{libelleStructure(a.structureId)}</td>
                      <td>
                        {a.emailProfessionnel || a.telephoneProfessionnel ? (
                          <>
                            {a.emailProfessionnel ?? ''}
                            {a.emailProfessionnel && a.telephoneProfessionnel ? ' · ' : ''}
                            {a.telephoneProfessionnel ?? ''}
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>
                        <span className="badge">{a.statut}</span>
                        {a.dateDepart ? <span className="etat"> · {a.dateDepart}</span> : null}
                        {a.utilisateurId ? <span className="etat"> · compte</span> : null}
                      </td>
                      {peutGerer ? (
                        <td className="col-actions">
                          <div
                            className="org-actions"
                            role="group"
                            aria-label={`Actions ${a.prenoms} ${a.nom}`}
                          >
                            <BoutonIcone
                              action="modifier"
                              title="Modifier"
                              onClick={() => ouvrirEdition(a)}
                            />
                            {a.statut === 'ACTIF' ? (
                              <BoutonIcone
                                action="supprimer"
                                title="Enregistrer le départ"
                                onClick={() => enregistrerDepart(a)}
                              />
                            ) : (
                              <span className="org-action-spacer" aria-hidden />
                            )}
                          </div>
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <Modal
        ouvert={modal !== null}
        onFermer={() => setModal(null)}
        titre={modal === 'modifier' ? 'Modifier l’agent' : 'Nouvel agent'}
        sousTitre={
          modal === 'modifier' ? `Matricule ${edition?.matricule ?? ''}` : 'Fiche agent du référentiel RH'
        }
      >
        <form
          className="formulaire"
          onSubmit={(e) => {
            e.preventDefault();
            setMessage(null);
            const contact = {
              fonction: fonction.trim() || undefined,
              emailProfessionnel: email.trim() || undefined,
              telephoneProfessionnel: telephone.trim() || undefined,
            };
            if (modal === 'modifier' && edition) {
              void appeler<Agent>(`/api/v1/referentiels/agents/${edition.id}`, {
                entiteId,
                method: 'PATCH',
                ifMatch: String(edition.version ?? 1),
                corps: { nom, prenoms, structureId, ...contact },
              })
                .then(() => {
                  setModal(null);
                  setMessage('Agent mis à jour.');
                  charger();
                })
                .catch((erreur: unknown) => {
                  setMessage(erreur instanceof Error ? erreur.message : 'Modification refusée.');
                });
              return;
            }
            void appeler<Agent>('/api/v1/referentiels/agents', {
              entiteId,
              method: 'POST',
              corps: { matricule, nom, prenoms, structureId, ...contact },
            })
              .then(() => {
                setMatricule('');
                setNom('');
                setPrenoms('');
                setFonction('');
                setEmail('');
                setTelephone('');
                setModal(null);
                charger();
              })
              .catch((erreur: unknown) => {
                setMessage(erreur instanceof Error ? erreur.message : 'Création refusée.');
              });
          }}
        >
          {modal === 'creer' && (
            <label>
              Matricule
              <input
                value={matricule}
                onChange={(e) => setMatricule(e.target.value)}
                maxLength={30}
                required
              />
            </label>
          )}
          <label>
            Nom
            <input value={nom} onChange={(e) => setNom(e.target.value)} maxLength={100} required />
          </label>
          <label>
            Prénoms
            <input value={prenoms} onChange={(e) => setPrenoms(e.target.value)} maxLength={150} required />
          </label>
          <label>
            Fonction
            <input value={fonction} onChange={(e) => setFonction(e.target.value)} maxLength={150} />
          </label>
          <label>
            E-mail professionnel
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={200} />
          </label>
          <label>
            Téléphone professionnel
            <input value={telephone} onChange={(e) => setTelephone(e.target.value)} maxLength={30} />
          </label>
          <label>
            Structure
            <select value={structureId} onChange={(e) => setStructureId(e.target.value)} required>
              {structures.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code} — {s.libelle}
                </option>
              ))}
            </select>
          </label>
          <div className="org-actions org-actions-modal">
            <BoutonIcone
              action={modal === 'modifier' ? 'modifier' : 'ajouter'}
              avecLibelle
              libelle={modal === 'modifier' ? 'Enregistrer' : 'Créer'}
              type="submit"
            />
          </div>
        </form>
      </Modal>
    </div>
  );
}
