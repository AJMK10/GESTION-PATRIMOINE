import { useEffect, useMemo, useState } from 'react';

import { appeler, ErreurApi, type Localisation, type PageLocalisation } from './api.js';
import { useConfirmation } from './confirmation.js';
import { BoutonIcone, dateEffetAujourdhui } from './icones.js';
import { Modal } from './modal.js';
import { AlerteFlash } from './flash.js';

interface Proprietes {
  entiteId: string;
  peutGerer: boolean;
  peutImprimer: boolean;
  onCarte?: () => void;
}

type ModalMode = 'creer' | 'modifier' | null;
type NiveauLoc = Localisation['niveau'];

const ORDRE_NIVEAU: Record<NiveauLoc, number> = {
  PAYS: 0,
  REGION: 1,
  VILLE: 2,
  SITE: 3,
  BATIMENT: 4,
  ETAGE: 5,
  LOCAL: 6,
};

const LIBELLE_NIVEAU: Record<NiveauLoc, string> = {
  PAYS: 'Pays',
  REGION: 'Région',
  VILLE: 'Ville',
  SITE: 'Site',
  BATIMENT: 'Bâtiment',
  ETAGE: 'Étage',
  LOCAL: 'Local',
};

const ENFANT_DE: Partial<Record<NiveauLoc, NiveauLoc>> = {
  PAYS: 'VILLE',
  REGION: 'VILLE',
  VILLE: 'SITE',
  SITE: 'BATIMENT',
  BATIMENT: 'ETAGE',
  ETAGE: 'LOCAL',
};

const TYPES_SITE = [
  { code: 'SIEGE', libelle: 'Siège' },
  { code: 'AGENCE', libelle: 'Agence' },
  { code: 'ENTREPOT', libelle: 'Entrepôt' },
  { code: 'CHANTIER', libelle: 'Chantier' },
  { code: 'LOGEMENT', libelle: 'Logement' },
] as const;

function parentsPourNiveau(lieux: Localisation[], niveau: NiveauLoc): Localisation[] {
  if (niveau === 'PAYS') return [];
  if (niveau === 'REGION') return lieux.filter((l) => l.niveau === 'PAYS');
  if (niveau === 'VILLE') return lieux.filter((l) => l.niveau === 'PAYS' || l.niveau === 'REGION');
  if (niveau === 'SITE')
    return lieux.filter((l) => l.niveau === 'VILLE' || l.niveau === 'REGION' || l.niveau === 'PAYS');
  if (niveau === 'BATIMENT') return lieux.filter((l) => l.niveau === 'SITE');
  if (niveau === 'ETAGE') return lieux.filter((l) => l.niveau === 'BATIMENT' || l.niveau === 'SITE');
  return lieux.filter((l) => l.niveau === 'ETAGE' || l.niveau === 'BATIMENT' || l.niveau === 'SITE');
}

/** Localisations et impression des QR (US-011) — arborescence pliable + actions. */
export function Localisations({ entiteId, peutGerer, peutImprimer, onCarte }: Proprietes) {
  const { demander, dialogue } = useConfirmation();
  const [lieux, setLieux] = useState<Localisation[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [modal, setModal] = useState<ModalMode>(null);
  const [edition, setEdition] = useState<Localisation | null>(null);
  const [code, setCode] = useState('');
  const [libelle, setLibelle] = useState('');
  const [parentId, setParentId] = useState('');
  const [niveauCible, setNiveauCible] = useState<NiveauLoc>('PAYS');
  const [typeSite, setTypeSite] = useState<string>('SIEGE');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  /** Nœuds ouverts (placard) — racines seules visibles par défaut. */
  const [ouverts, setOuverts] = useState<Set<string>>(() => new Set());

  function charger() {
    setMessage(null);
    return appeler<PageLocalisation>('/api/v1/referentiels/localisations?taille=200&statut=ACTIF', {
      entiteId,
    })
      .then((page) => {
        setLieux(page.donnees as Localisation[]);
      })
      .catch((erreur: unknown) => {
        setMessage(erreur instanceof ErreurApi ? erreur.message : 'Impossible de charger les localisations.');
      });
  }

  useEffect(() => {
    void charger();
  }, [entiteId]);

  const arbre = useMemo(() => construireArbre(lieux), [lieux]);
  const lignes = useMemo(() => filtrerLignesVisibles(arbre, ouverts), [arbre, ouverts]);

  const parentsPossibles = useMemo(() => parentsPourNiveau(lieux, niveauCible), [lieux, niveauCible]);

  function basculer(id: string) {
    setOuverts((actuel) => {
      const suivant = new Set(actuel);
      if (suivant.has(id)) suivant.delete(id);
      else suivant.add(id);
      return suivant;
    });
  }

  function toutDeplier() {
    setOuverts(new Set(arbre.filter((n) => n.aEnfants).map((n) => n.localisation.id)));
  }

  function toutReplier() {
    setOuverts(new Set());
  }

  function choisirNiveau(niveau: NiveauLoc, parentForce?: string) {
    setNiveauCible(niveau);
    if (niveau === 'PAYS') {
      setParentId('');
      return;
    }
    if (parentForce) {
      setParentId(parentForce);
      return;
    }
    const candidats = parentsPourNiveau(lieux, niveau);
    setParentId(candidats[0]?.id ?? '');
  }

  function ouvrirCreation(parent?: Localisation) {
    setEdition(null);
    setCode('');
    setLibelle('');
    setLatitude('');
    setLongitude('');
    setTypeSite('SIEGE');
    if (parent) {
      const enfant = ENFANT_DE[parent.niveau] ?? 'LOCAL';
      choisirNiveau(enfant, parent.id);
      // Ouvrir le parent pour voir le nouvel enfant après création.
      setOuverts((actuel) => new Set(actuel).add(parent.id));
    } else if (lieux.length === 0) {
      choisirNiveau('PAYS');
    } else {
      const dernier =
        lieux.find((l) => l.niveau === 'ETAGE') ??
        lieux.find((l) => l.niveau === 'BATIMENT') ??
        lieux.find((l) => l.niveau === 'SITE') ??
        lieux.find((l) => l.niveau === 'VILLE') ??
        lieux.find((l) => l.niveau === 'PAYS');
      if (dernier && ENFANT_DE[dernier.niveau]) {
        choisirNiveau(ENFANT_DE[dernier.niveau]!, dernier.id);
      } else {
        choisirNiveau('PAYS');
      }
    }
    setModal('creer');
  }

  function ouvrirEdition(l: Localisation) {
    setEdition(l);
    setCode(l.code);
    setLibelle(l.libelle);
    setLatitude(l.latitude != null ? String(l.latitude) : '');
    setLongitude(l.longitude != null ? String(l.longitude) : '');
    setModal('modifier');
  }

  function desactiver(l: Localisation) {
    if (l.niveau === 'PAYS') {
      setMessage('Le pays racine ne peut pas être désactivé.');
      return;
    }
    demander({
      titre: 'Confirmer la désactivation',
      message: `Désactiver « ${l.libelle} » ? Cette action est irréversible.`,
      libelleConfirmer: 'Désactiver',
      onConfirmer: async () => {
        setMessage(null);
        try {
          await appeler<Localisation>(`/api/v1/referentiels/localisations/${l.id}/desactivation`, {
            entiteId,
            method: 'POST',
            ifMatch: String(l.version ?? 1),
            corps: { dateEffet: dateEffetAujourdhui(), motif: 'Désactivation depuis l’interface' },
          });
          setMessage(`« ${l.libelle} » désactivé.`);
          await charger();
        } catch (erreur: unknown) {
          setMessage(erreur instanceof ErreurApi ? erreur.message : 'Désactivation refusée.');
        }
      },
    });
  }

  function imprimerQr(localisationId: string) {
    setMessage(null);
    void fetch('/api/v1/referentiels/localisations/etiquettes', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-entite-id': entiteId },
      body: JSON.stringify({ localisationIds: [localisationId] }),
    })
      .then(async (reponse) => {
        if (!reponse.ok) {
          const probleme = (await reponse.json()) as { detail?: string };
          throw new Error(probleme.detail ?? 'Impression refusée.');
        }
        const blob = await reponse.blob();
        const url = URL.createObjectURL(blob);
        const lien = document.createElement('a');
        lien.href = url;
        lien.download = 'etiquettes-locaux.pdf';
        lien.click();
        URL.revokeObjectURL(url);
      })
      .catch((erreur: unknown) => {
        setMessage(erreur instanceof Error ? erreur.message : 'Impression refusée.');
      });
  }

  return (
    <div className="contenu">
      {dialogue}
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Lieux</h1>
            <p>Vos sites, bâtiments, étages et bureaux.</p>
          </div>
          <div className="actions-groupe">
            {onCarte && (
              <button type="button" className="bouton bouton-secondaire" onClick={onCarte}>
                {peutGerer ? 'Placer sur la carte' : 'Voir la carte'}
              </button>
            )}
            {peutGerer && (
              <BoutonIcone action="ajouter" avecLibelle libelle="Ajouter" onClick={() => ouvrirCreation()} />
            )}
          </div>
        </div>

        <div className="ak-card-body">
          <AlerteFlash message={message} />

          {arbre.length === 0 ? (
            <div className="empty-state">
              <strong>Aucun lieu</strong>
              <span>
                Commencez par le pays (ex. CI — Côte d’Ivoire), puis ville → site → bâtiment → étage → local.
              </span>
              {peutGerer && (
                <BoutonIcone
                  action="ajouter"
                  avecLibelle
                  libelle="Créer le pays"
                  onClick={() => ouvrirCreation()}
                />
              )}
            </div>
          ) : (
            <>
              <div className="org-arbre-toolbar">
                <button type="button" className="lien-silencieux" onClick={toutDeplier}>
                  Tout déplier
                </button>
                <span className="org-arbre-sep" aria-hidden>
                  ·
                </span>
                <button type="button" className="lien-silencieux" onClick={toutReplier}>
                  Tout replier
                </button>
              </div>
              <div className="table-wrap">
                <table className="tableau tableau-hover org-table org-table-arbre">
                  <thead>
                    <tr>
                      <th>Code</th>
                      <th>Libellé</th>
                      <th>Niveau</th>
                      <th>QR</th>
                      {peutGerer || peutImprimer ? <th className="col-actions">Actions</th> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {lignes.map(({ localisation: l, profondeur, aEnfants }) => {
                      const ouvert = ouverts.has(l.id);
                      return (
                        <tr
                          key={l.id}
                          data-niveau={l.niveau}
                          className={aEnfants ? (ouvert ? 'org-noeud-ouvert' : 'org-noeud-ferme') : undefined}
                        >
                          <td>
                            <div className="org-arbre-cell" style={{ paddingLeft: `${profondeur * 1.1}rem` }}>
                              {aEnfants ? (
                                <button
                                  type="button"
                                  className="org-arbre-toggle"
                                  aria-expanded={ouvert}
                                  aria-label={ouvert ? `Replier ${l.libelle}` : `Déplier ${l.libelle}`}
                                  onClick={() => basculer(l.id)}
                                >
                                  <Chevron ouvert={ouvert} />
                                </button>
                              ) : (
                                <span className="org-arbre-toggle-spacer" aria-hidden />
                              )}
                              <button
                                type="button"
                                className="org-arbre-label lien-silencieux"
                                onClick={() => (aEnfants ? basculer(l.id) : undefined)}
                                disabled={!aEnfants}
                              >
                                <code className="org-code">{l.code}</code>
                              </button>
                            </div>
                          </td>
                          <td>
                            <button
                              type="button"
                              className="org-arbre-label lien-silencieux"
                              onClick={() => (aEnfants ? basculer(l.id) : undefined)}
                              disabled={!aEnfants}
                            >
                              <strong className="org-libelle">{l.libelle}</strong>
                            </button>
                          </td>
                          <td>
                            <span className={`badge badge-niveau badge-loc-${l.niveau.toLowerCase()}`}>
                              {LIBELLE_NIVEAU[l.niveau]}
                            </span>
                          </td>
                          <td>
                            {l.identifiantQrLocal ? (
                              <code>{l.identifiantQrLocal}</code>
                            ) : (
                              <span className="etat">—</span>
                            )}
                          </td>
                          {peutGerer || peutImprimer ? (
                            <td className="col-actions">
                              <div className="org-actions" role="group" aria-label={`Actions ${l.libelle}`}>
                                {peutGerer && ENFANT_DE[l.niveau] ? (
                                  <BoutonIcone
                                    action="ajouter"
                                    title={`Ajouter un ${LIBELLE_NIVEAU[ENFANT_DE[l.niveau]!].toLowerCase()}`}
                                    onClick={() => ouvrirCreation(l)}
                                  />
                                ) : (
                                  <span className="org-action-spacer" aria-hidden />
                                )}
                                {peutGerer ? (
                                  <BoutonIcone
                                    action="modifier"
                                    title="Modifier"
                                    onClick={() => ouvrirEdition(l)}
                                  />
                                ) : (
                                  <span className="org-action-spacer" aria-hidden />
                                )}
                                {peutImprimer && (l.niveau === 'LOCAL' || l.identifiantQrLocal) ? (
                                  <BoutonIcone
                                    action="imprimer"
                                    title="Imprimer QR"
                                    onClick={() => imprimerQr(l.id)}
                                  />
                                ) : (
                                  <span className="org-action-spacer" aria-hidden />
                                )}
                                {peutGerer && l.niveau !== 'PAYS' ? (
                                  <BoutonIcone
                                    action="supprimer"
                                    title="Désactiver"
                                    onClick={() => desactiver(l)}
                                  />
                                ) : (
                                  <span className="org-action-spacer" aria-hidden />
                                )}
                              </div>
                            </td>
                          ) : null}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>

      <Modal
        ouvert={modal !== null}
        onFermer={() => setModal(null)}
        titre={modal === 'modifier' ? 'Modifier la localisation' : 'Ajouter une localisation'}
        sousTitre={
          modal === 'modifier'
            ? `${LIBELLE_NIVEAU[edition?.niveau ?? 'LOCAL']} · ${edition?.code ?? ''}`
            : `Niveau ${LIBELLE_NIVEAU[niveauCible]}`
        }
      >
        <form
          className="formulaire"
          onSubmit={(e) => {
            e.preventDefault();
            setMessage(null);
            if (modal === 'modifier' && edition) {
              void appeler<Localisation>(`/api/v1/referentiels/localisations/${edition.id}`, {
                entiteId,
                method: 'PATCH',
                ifMatch: String(edition.version ?? 1),
                corps: {
                  libelle,
                  ...(latitude.trim() !== '' ? { latitude: Number(latitude) } : {}),
                  ...(longitude.trim() !== '' ? { longitude: Number(longitude) } : {}),
                },
              })
                .then(async () => {
                  setModal(null);
                  setMessage('Localisation mise à jour.');
                  await charger();
                })
                .catch((erreur: unknown) => {
                  setMessage(erreur instanceof Error ? erreur.message : 'Modification refusée.');
                });
              return;
            }
            if (niveauCible !== 'PAYS' && !parentId) {
              setMessage('Choisissez le parent de rattachement.');
              return;
            }
            if (niveauCible === 'SITE' && !typeSite) {
              setMessage('Le type de site est obligatoire.');
              return;
            }
            void appeler<Localisation>('/api/v1/referentiels/localisations', {
              entiteId,
              method: 'POST',
              corps: {
                code: code.trim(),
                libelle: libelle.trim(),
                niveau: niveauCible,
                ...(parentId ? { parentId } : {}),
                ...(niveauCible === 'SITE' ? { typeSite } : {}),
                ...(latitude.trim() !== '' ? { latitude: Number(latitude) } : {}),
                ...(longitude.trim() !== '' ? { longitude: Number(longitude) } : {}),
              },
            })
              .then(async () => {
                setCode('');
                setLibelle('');
                setModal(null);
                setMessage('Localisation créée.');
                if (parentId) {
                  setOuverts((actuel) => new Set(actuel).add(parentId));
                }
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
                <select value={niveauCible} onChange={(e) => choisirNiveau(e.target.value as NiveauLoc)}>
                  <option value="PAYS">Pays</option>
                  <option value="REGION">Région</option>
                  <option value="VILLE">Ville</option>
                  <option value="SITE">Site</option>
                  <option value="BATIMENT">Bâtiment</option>
                  <option value="ETAGE">Étage</option>
                  <option value="LOCAL">Local</option>
                </select>
              </label>
              <label>
                Code
                <input
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  maxLength={40}
                  required
                  placeholder={
                    niveauCible === 'PAYS' ? 'ex. CI' : niveauCible === 'VILLE' ? 'ex. ABJ' : 'ex. SIEGE'
                  }
                />
              </label>
            </>
          )}
          <label>
            Libellé
            <input
              value={libelle}
              onChange={(e) => setLibelle(e.target.value)}
              maxLength={150}
              required
              placeholder={niveauCible === 'PAYS' ? 'Côte d’Ivoire' : undefined}
            />
          </label>
          {modal === 'creer' && niveauCible === 'SITE' && (
            <label>
              Type de site
              <select value={typeSite} onChange={(e) => setTypeSite(e.target.value)} required>
                {TYPES_SITE.map((t) => (
                  <option key={t.code} value={t.code}>
                    {t.libelle}
                  </option>
                ))}
              </select>
            </label>
          )}
          {(niveauCible === 'SITE' ||
            niveauCible === 'BATIMENT' ||
            edition?.niveau === 'SITE' ||
            edition?.niveau === 'BATIMENT') && (
            <>
              <label>
                Latitude (−90…90)
                <input
                  value={latitude}
                  onChange={(e) => setLatitude(e.target.value)}
                  inputMode="decimal"
                  placeholder="ex. 5.336"
                />
              </label>
              <label>
                Longitude (−180…180)
                <input
                  value={longitude}
                  onChange={(e) => setLongitude(e.target.value)}
                  inputMode="decimal"
                  placeholder="ex. −4.027"
                />
              </label>
            </>
          )}
          {modal === 'creer' && niveauCible !== 'PAYS' && (
            <label>
              Rattaché à
              <select
                value={parentId}
                onChange={(e) => setParentId(e.target.value)}
                required
                disabled={parentsPossibles.length === 0}
              >
                {parentsPossibles.length === 0 ? (
                  <option value="">Aucun parent disponible — créez d’abord le niveau supérieur</option>
                ) : (
                  parentsPossibles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {p.libelle} ({LIBELLE_NIVEAU[p.niveau]})
                    </option>
                  ))
                )}
              </select>
            </label>
          )}
          {modal === 'creer' && niveauCible === 'PAYS' && (
            <p className="etat">Le pays est la racine de l’arbre : aucun rattachement requis.</p>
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
      </Modal>
    </div>
  );
}

function Chevron({ ouvert }: { ouvert: boolean }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={ouvert ? 'org-chevron org-chevron-ouvert' : 'org-chevron'}
    >
      <polyline points="9 18 15 12 9 6" />
    </svg>
  );
}

type NoeudArbre = {
  localisation: Localisation;
  profondeur: number;
  aEnfants: boolean;
  enfantsIds: string[];
};

function construireArbre(lieux: Localisation[]): NoeudArbre[] {
  const parParent = new Map<string | null, Localisation[]>();
  for (const l of lieux) {
    const cle = l.parentId ?? null;
    const liste = parParent.get(cle) ?? [];
    liste.push(l);
    parParent.set(cle, liste);
  }
  for (const liste of parParent.values()) {
    liste.sort((a, b) => ORDRE_NIVEAU[a.niveau] - ORDRE_NIVEAU[b.niveau] || a.code.localeCompare(b.code));
  }

  const racines =
    parParent.get(null) ??
    lieux
      .filter((l) => !l.parentId || !lieux.some((x) => x.id === l.parentId))
      .sort((a, b) => ORDRE_NIVEAU[a.niveau] - ORDRE_NIVEAU[b.niveau] || a.code.localeCompare(b.code));

  const result: NoeudArbre[] = [];
  const vus = new Set<string>();

  function parcourir(noeud: Localisation, profondeur: number) {
    if (vus.has(noeud.id)) return;
    vus.add(noeud.id);
    const enfants = parParent.get(noeud.id) ?? [];
    result.push({
      localisation: noeud,
      profondeur,
      aEnfants: enfants.length > 0,
      enfantsIds: enfants.map((e) => e.id),
    });
    for (const enfant of enfants) {
      parcourir(enfant, profondeur + 1);
    }
  }

  for (const racine of racines) {
    parcourir(racine, 0);
  }
  for (const l of lieux) {
    if (!vus.has(l.id)) parcourir(l, ORDRE_NIVEAU[l.niveau] ?? 0);
  }
  return result;
}

/** Affiche une ligne si tous ses ancêtres sont ouverts (placard). */
function filtrerLignesVisibles(arbre: NoeudArbre[], ouverts: Set<string>): NoeudArbre[] {
  const parId = new Map(arbre.map((n) => [n.localisation.id, n]));
  return arbre.filter((n) => {
    let parentId = n.localisation.parentId;
    while (parentId) {
      if (!ouverts.has(parentId)) return false;
      parentId = parId.get(parentId)?.localisation.parentId ?? null;
    }
    return true;
  });
}
