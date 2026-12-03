import { useEffect, useMemo, useState } from 'react';

import { appeler, ErreurApi, type PageStructure, type Structure } from './api.js';
import { useConfirmation } from './confirmation.js';
import { BoutonIcone, dateEffetAujourdhui } from './icones.js';
import { Modal } from './modal.js';
import { AlerteFlash } from './flash.js';

interface Proprietes {
  entiteId: string;
  peutGerer: boolean;
}

type ModalMode = 'creer' | 'modifier' | 'deplacer' | null;

const ORDRE_NIVEAU: Record<Structure['niveau'], number> = {
  ENTITE: 0,
  DIRECTION: 1,
  SERVICE: 2,
  SOUS_SERVICE: 3,
};

const LIBELLE_NIVEAU: Record<Structure['niveau'], string> = {
  ENTITE: 'Entité',
  DIRECTION: 'Direction',
  SERVICE: 'Service',
  SOUS_SERVICE: 'Sous-service',
};

/** Arborescence organisationnelle (US-010) : liste structurée + CRUD. */
export function Organisation({ entiteId, peutGerer }: Proprietes) {
  const { demander, dialogue } = useConfirmation();
  const [structures, setStructures] = useState<Structure[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [modal, setModal] = useState<ModalMode>(null);
  const [edition, setEdition] = useState<Structure | null>(null);
  const [code, setCode] = useState('');
  const [libelle, setLibelle] = useState('');
  const [parentId, setParentId] = useState('');
  const [niveauCible, setNiveauCible] = useState<'DIRECTION' | 'SERVICE' | 'SOUS_SERVICE'>('SERVICE');
  const [nouveauParentId, setNouveauParentId] = useState('');

  function charger() {
    setMessage(null);
    return appeler<PageStructure>('/api/v1/referentiels/structures?taille=200&statut=ACTIF', { entiteId })
      .then((page) => {
        const donnees = page.donnees as Structure[];
        setStructures(donnees);
        const direction = donnees.find((s) => s.niveau === 'DIRECTION');
        setParentId((actuel) => actuel || direction?.id || '');
      })
      .catch((erreur: unknown) => {
        setMessage(erreur instanceof ErreurApi ? erreur.message : 'Impossible de charger l’organisation.');
      });
  }

  useEffect(() => {
    void charger();
  }, [entiteId]);

  const lignes = useMemo(() => trierArborescence(structures), [structures]);

  const parentsPossibles = useMemo(() => {
    if (niveauCible === 'DIRECTION') {
      return structures.filter((s) => s.niveau === 'ENTITE');
    }
    if (niveauCible === 'SERVICE') {
      return structures.filter((s) => s.niveau === 'DIRECTION');
    }
    return structures.filter((s) => s.niveau === 'SERVICE');
  }, [structures, niveauCible]);

  function ouvrirCreation(parent?: Structure) {
    setEdition(null);
    setCode('');
    setLibelle('');
    if (parent?.niveau === 'ENTITE') {
      setNiveauCible('DIRECTION');
      setParentId(parent.id);
    } else if (parent?.niveau === 'DIRECTION') {
      setNiveauCible('SERVICE');
      setParentId(parent.id);
    } else if (parent?.niveau === 'SERVICE') {
      setNiveauCible('SOUS_SERVICE');
      setParentId(parent.id);
    } else {
      setNiveauCible('SERVICE');
      const direction = structures.find((s) => s.niveau === 'DIRECTION');
      setParentId(direction?.id ?? '');
    }
    setModal('creer');
  }

  function ouvrirEdition(s: Structure) {
    setEdition(s);
    setCode(s.code);
    setLibelle(s.libelle);
    setModal('modifier');
  }

  function ouvrirDeplacement(s: Structure) {
    setEdition(s);
    const candidats = parentsPourNiveau(s.niveau).filter((p) => p.id !== s.id && p.id !== s.parentId);
    setNouveauParentId(candidats[0]?.id ?? s.parentId ?? '');
    setModal('deplacer');
  }

  function parentsPourNiveau(niveau: Structure['niveau']): Structure[] {
    if (niveau === 'DIRECTION') return structures.filter((x) => x.niveau === 'ENTITE');
    if (niveau === 'SERVICE') return structures.filter((x) => x.niveau === 'DIRECTION');
    if (niveau === 'SOUS_SERVICE') return structures.filter((x) => x.niveau === 'SERVICE');
    return [];
  }

  function desactiver(s: Structure) {
    if (s.niveau === 'ENTITE') {
      setMessage('La structure racine ne peut pas être désactivée.');
      return;
    }
    demander({
      titre: 'Confirmer la désactivation',
      message: `Désactiver « ${s.libelle} » ? Cette action est irréversible.`,
      libelleConfirmer: 'Désactiver',
      onConfirmer: async () => {
        setMessage(null);
        try {
          await appeler<Structure>(`/api/v1/referentiels/structures/${s.id}/desactivation`, {
            entiteId,
            method: 'POST',
            ifMatch: String(s.version ?? 1),
            corps: { dateEffet: dateEffetAujourdhui(), motif: 'Désactivation depuis l’interface' },
          });
          setMessage(`« ${s.libelle} » désactivé.`);
          await charger();
        } catch (erreur: unknown) {
          setMessage(erreur instanceof ErreurApi ? erreur.message : 'Désactivation refusée.');
        }
      },
    });
  }

  return (
    <div className="contenu">
      {dialogue}
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Organisation</h1>
            <p>Directions, services et sous-services de l’entité (US-010).</p>
          </div>
          {peutGerer && (
            <BoutonIcone action="ajouter" avecLibelle libelle="Ajouter" onClick={() => ouvrirCreation()} />
          )}
        </div>

        <div className="ak-card-body">
          <AlerteFlash message={message} />

          {lignes.length === 0 ? (
            <div className="empty-state">
              <strong>Aucune structure</strong>
              <span>Ajoutez une direction ou un service pour démarrer l’organigramme.</span>
              {peutGerer && (
                <BoutonIcone
                  action="ajouter"
                  avecLibelle
                  libelle="Ajouter"
                  onClick={() => ouvrirCreation()}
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
                    <th>Niveau</th>
                    {peutGerer ? <th className="col-actions">Actions</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {lignes.map(({ structure: s, profondeur }) => (
                    <tr key={s.id} data-niveau={s.niveau}>
                      <td>
                        <code className="org-code" style={{ marginLeft: `${profondeur * 1.1}rem` }}>
                          {s.code}
                        </code>
                      </td>
                      <td>
                        <strong className="org-libelle">{s.libelle}</strong>
                      </td>
                      <td>
                        <span className={`badge badge-niveau badge-${s.niveau.toLowerCase()}`}>
                          {LIBELLE_NIVEAU[s.niveau]}
                        </span>
                      </td>
                      {peutGerer ? (
                        <td className="col-actions">
                          <div className="org-actions" role="group" aria-label={`Actions ${s.libelle}`}>
                            {s.niveau === 'ENTITE' || s.niveau === 'DIRECTION' ? (
                              <BoutonIcone
                                action="ajouter"
                                title={s.niveau === 'ENTITE' ? 'Ajouter une direction' : 'Ajouter un service'}
                                onClick={() => ouvrirCreation(s)}
                              />
                            ) : (
                              <span className="org-action-spacer" aria-hidden />
                            )}
                            <BoutonIcone
                              action="modifier"
                              title="Modifier"
                              onClick={() => ouvrirEdition(s)}
                            />
                            {s.niveau !== 'ENTITE' ? (
                              <BoutonIcone
                                action="ouvrir"
                                title="Déplacer"
                                onClick={() => ouvrirDeplacement(s)}
                              />
                            ) : (
                              <span className="org-action-spacer" aria-hidden />
                            )}
                            {s.niveau !== 'ENTITE' ? (
                              <BoutonIcone
                                action="supprimer"
                                title="Désactiver"
                                onClick={() => desactiver(s)}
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
        titre={
          modal === 'modifier'
            ? 'Modifier la structure'
            : modal === 'deplacer'
              ? 'Déplacer la structure'
              : 'Ajouter une structure'
        }
        sousTitre={
          modal === 'modifier' || modal === 'deplacer'
            ? `${LIBELLE_NIVEAU[edition?.niveau ?? 'SERVICE']} · ${edition?.code ?? ''}`
            : `Niveau ${LIBELLE_NIVEAU[niveauCible]}`
        }
      >
        {modal === 'deplacer' && edition ? (
          <form
            className="formulaire"
            onSubmit={(e) => {
              e.preventDefault();
              setMessage(null);
              void appeler<Structure>(`/api/v1/referentiels/structures/${edition.id}/deplacement`, {
                entiteId,
                method: 'POST',
                ifMatch: String(edition.version ?? 1),
                corps: {
                  nouveauParentId,
                  dateEffet: dateEffetAujourdhui(),
                  motif: 'Déplacement depuis l’interface',
                },
              })
                .then(async () => {
                  setModal(null);
                  setMessage(`« ${edition.libelle} » déplacé.`);
                  await charger();
                })
                .catch((erreur: unknown) => {
                  setMessage(erreur instanceof ErreurApi ? erreur.message : 'Déplacement refusé.');
                });
            }}
          >
            <label>
              Nouveau parent
              <select value={nouveauParentId} onChange={(e) => setNouveauParentId(e.target.value)} required>
                {parentsPourNiveau(edition.niveau)
                  .filter((p) => p.id !== edition.id)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {p.libelle}
                    </option>
                  ))}
              </select>
            </label>
            <div className="org-actions org-actions-modal">
              <BoutonIcone action="ouvrir" avecLibelle libelle="Déplacer" type="submit" />
            </div>
          </form>
        ) : (
          <form
            className="formulaire"
            onSubmit={(e) => {
              e.preventDefault();
              setMessage(null);
              if (modal === 'modifier' && edition) {
                void appeler<Structure>(`/api/v1/referentiels/structures/${edition.id}`, {
                  entiteId,
                  method: 'PATCH',
                  ifMatch: String(edition.version ?? 1),
                  corps: { libelle },
                })
                  .then(async () => {
                    setModal(null);
                    setMessage('Structure mise à jour.');
                    await charger();
                  })
                  .catch((erreur: unknown) => {
                    setMessage(erreur instanceof Error ? erreur.message : 'Modification refusée.');
                  });
                return;
              }
              void appeler<Structure>('/api/v1/referentiels/structures', {
                entiteId,
                method: 'POST',
                corps: { code, libelle, niveau: niveauCible, parentId },
              })
                .then(async () => {
                  setCode('');
                  setLibelle('');
                  setModal(null);
                  setMessage('Structure créée.');
                  await charger();
                })
                .catch((erreur: unknown) => {
                  setMessage(erreur instanceof Error ? erreur.message : 'Création refusée.');
                });
            }}
          >
            {modal === 'creer' && (
              <>
                <label>
                  Niveau
                  <select
                    value={niveauCible}
                    onChange={(e) => {
                      const niveau = e.target.value as 'DIRECTION' | 'SERVICE' | 'SOUS_SERVICE';
                      setNiveauCible(niveau);
                      const candidats =
                        niveau === 'DIRECTION'
                          ? structures.filter((s) => s.niveau === 'ENTITE')
                          : niveau === 'SERVICE'
                            ? structures.filter((s) => s.niveau === 'DIRECTION')
                            : structures.filter((s) => s.niveau === 'SERVICE');
                      setParentId(candidats[0]?.id ?? '');
                    }}
                  >
                    <option value="DIRECTION">Direction</option>
                    <option value="SERVICE">Service</option>
                    <option value="SOUS_SERVICE">Sous-service</option>
                  </select>
                </label>
                <label>
                  Code
                  <input value={code} onChange={(e) => setCode(e.target.value)} maxLength={20} required />
                </label>
              </>
            )}
            <label>
              Libellé
              <input value={libelle} onChange={(e) => setLibelle(e.target.value)} maxLength={150} required />
            </label>
            {modal === 'creer' && (
              <label>
                Rattaché à
                <select value={parentId} onChange={(e) => setParentId(e.target.value)} required>
                  {parentsPossibles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {p.libelle}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="org-actions org-actions-modal">
              <BoutonIcone
                action={modal === 'modifier' ? 'modifier' : 'ajouter'}
                avecLibelle
                libelle={modal === 'modifier' ? 'Enregistrer' : 'Créer'}
                type="submit"
              />
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

function trierArborescence(structures: Structure[]): { structure: Structure; profondeur: number }[] {
  const parParent = new Map<string | null, Structure[]>();
  for (const s of structures) {
    const cle = s.parentId ?? null;
    const liste = parParent.get(cle) ?? [];
    liste.push(s);
    parParent.set(cle, liste);
  }
  for (const liste of parParent.values()) {
    liste.sort(
      (a, b) =>
        (ORDRE_NIVEAU[a.niveau] ?? 99) - (ORDRE_NIVEAU[b.niveau] ?? 99) || a.code.localeCompare(b.code),
    );
  }

  const racines =
    parParent.get(null) ??
    structures
      .filter((s) => !s.parentId || !structures.some((x) => x.id === s.parentId))
      .sort(
        (a, b) =>
          (ORDRE_NIVEAU[a.niveau] ?? 99) - (ORDRE_NIVEAU[b.niveau] ?? 99) || a.code.localeCompare(b.code),
      );

  const result: { structure: Structure; profondeur: number }[] = [];
  const vus = new Set<string>();

  function parcourir(noeud: Structure, profondeur: number) {
    if (vus.has(noeud.id)) return;
    vus.add(noeud.id);
    result.push({ structure: noeud, profondeur });
    for (const enfant of parParent.get(noeud.id) ?? []) {
      parcourir(enfant, profondeur + 1);
    }
  }

  for (const racine of racines) {
    parcourir(racine, 0);
  }
  for (const s of structures) {
    if (!vus.has(s.id)) parcourir(s, ORDRE_NIVEAU[s.niveau] ?? 0);
  }
  return result;
}
