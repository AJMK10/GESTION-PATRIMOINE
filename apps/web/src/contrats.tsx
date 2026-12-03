import { useEffect, useMemo, useState } from 'react';

import {
  appeler,
  ErreurApi,
  type BienResume,
  type Contrat,
  type Fournisseur,
  type PageBienResume,
  type PageContrat,
  type PageFournisseur,
} from './api.js';
import { BoutonIcone, dateEffetAujourdhui } from './icones.js';
import { Modal } from './modal.js';
import { AlerteFlash } from './flash.js';

interface Proprietes {
  entiteId: string;
  peutGerer: boolean;
}

type TypeContrat = Contrat['type'];
type ModalMode = 'creer' | 'modifier' | 'fiche' | 'rattacher' | null;
type OngletFiche = 'details' | 'biens' | 'historique';

type BienContrat = { id: string; codeBien: string; libelle: string; statut: string };

const TYPES: { code: TypeContrat; libelle: string }[] = [
  { code: 'MAINTENANCE', libelle: 'Maintenance' },
  { code: 'ASSURANCE', libelle: 'Assurance' },
  { code: 'BAIL', libelle: 'Bail / location' },
  { code: 'GARANTIE', libelle: 'Garantie' },
  { code: 'AUTRE', libelle: 'Autre' },
];

const DEVISES = ['XOF', 'EUR', 'USD', 'XAF'] as const;

function formaterDate(iso?: string): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('fr-FR');
  } catch {
    return iso;
  }
}

function finAnnee(debut: string): string {
  const annee = Number(debut.slice(0, 4)) || new Date().getFullYear();
  return `${annee}-12-31`;
}

function libelleType(type: string): string {
  return TYPES.find((t) => t.code === type)?.libelle ?? type;
}

function classeStatut(statut?: string): string {
  if (statut === 'EN_COURS') return 'badge-params badge-params-valides';
  if (statut === 'ECHU') return 'badge-params badge-params-a_saisir';
  if (statut === 'RESILIE') return 'etat';
  return 'badge';
}

/** Contrats de maintenance / assurance / bail (US-015). */
export function Contrats({ entiteId, peutGerer }: Proprietes) {
  const [contrats, setContrats] = useState<Contrat[]>([]);
  const [fournisseurs, setFournisseurs] = useState<Fournisseur[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [modal, setModal] = useState<ModalMode>(null);
  const [edition, setEdition] = useState<Contrat | null>(null);
  const [fiche, setFiche] = useState<Contrat | null>(null);
  const [ongletFiche, setOngletFiche] = useState<OngletFiche>('details');
  const [biensContrat, setBiensContrat] = useState<BienContrat[]>([]);
  const [candidats, setCandidats] = useState<BienResume[]>([]);
  const [biensSelectionnes, setBiensSelectionnes] = useState<string[]>([]);
  const [rechercheBien, setRechercheBien] = useState('');

  const [recherche, setRecherche] = useState('');
  const [filtreType, setFiltreType] = useState('');
  const [filtreFournisseurId, setFiltreFournisseurId] = useState('');
  const [filtreStatut, setFiltreStatut] = useState('');
  const [echeanceAvant, setEcheanceAvant] = useState('');

  const [type, setType] = useState<TypeContrat>('MAINTENANCE');
  const [numero, setNumero] = useState('');
  const [fournisseurId, setFournisseurId] = useState('');
  const [dateDebut, setDateDebut] = useState(() => dateEffetAujourdhui());
  const [dateFin, setDateFin] = useState(() => finAnnee(dateEffetAujourdhui()));
  const [montant, setMontant] = useState('');
  const [devise, setDevise] = useState<string>('XOF');
  const [conditions, setConditions] = useState('');

  const contratsFiltres = useMemo(() => {
    if (!filtreStatut) return contrats;
    return contrats.filter((c) => c.statut === filtreStatut);
  }, [contrats, filtreStatut]);

  function charger() {
    setMessage(null);
    const q = recherche.trim() ? `&q=${encodeURIComponent(recherche.trim())}` : '';
    const t = filtreType ? `&type=${encodeURIComponent(filtreType)}` : '';
    const f = filtreFournisseurId ? `&fournisseurId=${encodeURIComponent(filtreFournisseurId)}` : '';
    const e = echeanceAvant ? `&echeanceAvant=${encodeURIComponent(echeanceAvant)}` : '';

    void Promise.all([
      appeler<PageContrat>(`/api/v1/contrats?taille=200${q}${t}${f}${e}`, { entiteId }),
      appeler<PageFournisseur>('/api/v1/referentiels/fournisseurs?taille=200&statut=ACTIF', { entiteId }),
    ])
      .then(([c, four]) => {
        setContrats(c.donnees as Contrat[]);
        const liste = four.donnees as Fournisseur[];
        setFournisseurs(liste);
        if (!fournisseurId && liste[0]) setFournisseurId(liste[0].id);
      })
      .catch((erreur: unknown) => {
        setMessage(erreur instanceof ErreurApi ? erreur.message : 'Impossible de charger les contrats.');
      });
  }

  useEffect(() => {
    charger();
  }, [entiteId, filtreType, filtreFournisseurId, echeanceAvant]);

  function resetFormulaire() {
    setEdition(null);
    setType('MAINTENANCE');
    setNumero('');
    const debut = dateEffetAujourdhui();
    setDateDebut(debut);
    setDateFin(finAnnee(debut));
    setMontant('');
    setDevise('XOF');
    setConditions('');
    if (fournisseurs[0]) setFournisseurId(fournisseurs[0].id);
  }

  function ouvrirCreation() {
    if (fournisseurs.length === 0) {
      setMessage('Créez d’abord un fournisseur (référentiel Fournisseurs).');
      return;
    }
    resetFormulaire();
    setModal('creer');
  }

  function ouvrirEdition(c: Contrat) {
    setEdition(c);
    setType(c.type);
    setNumero(c.numero);
    setFournisseurId(c.fournisseurId ?? '');
    setDateDebut(c.dateDebut);
    setDateFin(c.dateFin);
    setMontant(c.montant ?? '');
    setDevise(c.devise ?? 'XOF');
    setConditions(c.conditions ?? '');
    setModal('modifier');
  }

  function chargerBiensContrat(contratId: string) {
    void appeler<BienContrat[]>(`/api/v1/contrats/${contratId}/biens`, { entiteId })
      .then((liste) => setBiensContrat(liste))
      .catch(() => setBiensContrat([]));
  }

  function ouvrirFiche(c: Contrat) {
    setFiche(null);
    setOngletFiche('details');
    setBiensContrat([]);
    setModal('fiche');
    chargerBiensContrat(c.id);
    void appeler<Contrat>(`/api/v1/contrats/${c.id}`, { entiteId })
      .then((detail) => setFiche(detail))
      .catch(() => setFiche(c));
  }

  function ouvrirRattachement(c: Contrat) {
    setEdition(c);
    setBiensSelectionnes([]);
    setRechercheBien('');
    setCandidats([]);
    setModal('rattacher');
    void appeler<PageBienResume>('/api/v1/biens?taille=100', { entiteId })
      .then((page) => setCandidats((page.donnees as BienResume[]) ?? []))
      .catch((erreur: unknown) => {
        setMessage(erreur instanceof ErreurApi ? erreur.message : 'Impossible de charger les biens.');
      });
  }

  function libelleFournisseur(id: string | null | undefined) {
    if (!id) return '—';
    const f = fournisseurs.find((x) => x.id === id);
    return f ? f.raisonSociale : id;
  }

  function corpsContrat(avecTypeNumero: boolean) {
    return {
      ...(avecTypeNumero ? { type, numero } : { type, numero }),
      fournisseurId: fournisseurId || undefined,
      dateDebut,
      dateFin,
      ...(montant.trim() ? { montant: montant.trim() } : {}),
      ...(montant.trim() ? { devise } : {}),
      ...(conditions.trim() ? { conditions: conditions.trim() } : { conditions: '' }),
    };
  }

  function basculerBien(id: string) {
    setBiensSelectionnes((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  const candidatsFiltres = useMemo(() => {
    const q = rechercheBien.trim().toLowerCase();
    if (!q) return candidats;
    return candidats.filter(
      (b) =>
        b.codeBien.toLowerCase().includes(q) ||
        b.libelle.toLowerCase().includes(q) ||
        (b.numeroSerie ?? '').toLowerCase().includes(q),
    );
  }, [candidats, rechercheBien]);

  const titreModal =
    modal === 'creer'
      ? 'Nouveau contrat'
      : modal === 'modifier'
        ? 'Modifier le contrat'
        : modal === 'fiche'
          ? 'Fiche contrat'
          : modal === 'rattacher'
            ? 'Rattacher des biens'
            : '';

  return (
    <div className="contenu">
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Contrats</h1>
            <p>Contrats de maintenance, assurance, bail et garanties (US-015).</p>
          </div>
          {peutGerer && (
            <BoutonIcone action="ajouter" avecLibelle libelle="Ajouter" onClick={ouvrirCreation} />
          )}
        </div>

        <div className="ak-card-body">
          <div className="filtre-ligne" style={{ marginBottom: '0.75rem' }}>
            <input
              type="search"
              placeholder="Rechercher n°, objet…"
              value={recherche}
              onChange={(e) => setRecherche(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') charger();
              }}
            />
            <select value={filtreType} onChange={(e) => setFiltreType(e.target.value)}>
              <option value="">Tous les types</option>
              {TYPES.map((t) => (
                <option key={t.code} value={t.code}>
                  {t.libelle}
                </option>
              ))}
            </select>
            <select value={filtreFournisseurId} onChange={(e) => setFiltreFournisseurId(e.target.value)}>
              <option value="">Tous les fournisseurs</option>
              {fournisseurs.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.raisonSociale}
                </option>
              ))}
            </select>
            <select value={filtreStatut} onChange={(e) => setFiltreStatut(e.target.value)}>
              <option value="">Tous les statuts</option>
              <option value="EN_COURS">En cours</option>
              <option value="ECHU">Échu</option>
              <option value="RESILIE">Résilié</option>
            </select>
            <input
              type="date"
              title="Échéance avant"
              value={echeanceAvant}
              onChange={(e) => setEcheanceAvant(e.target.value)}
            />
            <button type="button" onClick={() => charger()}>
              Filtrer
            </button>
          </div>

          <AlerteFlash message={message} />

          {contratsFiltres.length === 0 ? (
            <div className="empty-state">
              <strong>Aucun contrat</strong>
              <span>
                {fournisseurs.length === 0
                  ? 'Créez d’abord un fournisseur, puis un contrat.'
                  : 'Créez un contrat rattaché à un fournisseur.'}
              </span>
              {peutGerer && (
                <BoutonIcone action="ajouter" avecLibelle libelle="Ajouter" onClick={ouvrirCreation} />
              )}
            </div>
          ) : (
            <div className="table-wrap">
              <table className="tableau tableau-hover org-table">
                <thead>
                  <tr>
                    <th>Numéro</th>
                    <th>Type</th>
                    <th>Fournisseur</th>
                    <th>Période</th>
                    <th>Biens</th>
                    <th>Statut</th>
                    <th className="col-actions">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {contratsFiltres.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <code className="org-code">{c.numero}</code>
                        {c.conditions ? <div className="etat">{c.conditions.slice(0, 60)}</div> : null}
                      </td>
                      <td>
                        <span className="badge">{libelleType(c.type)}</span>
                      </td>
                      <td>{libelleFournisseur(c.fournisseurId)}</td>
                      <td>
                        {c.dateDebut} → {c.dateFin}
                      </td>
                      <td>{c.nombreBiens ?? 0}</td>
                      <td>
                        <span className={classeStatut(c.statut)}>{c.statut}</span>
                      </td>
                      <td className="col-actions">
                        <div className="org-actions" role="group" aria-label={`Actions ${c.numero}`}>
                          <BoutonIcone action="voir" title="Fiche" onClick={() => ouvrirFiche(c)} />
                          {peutGerer && (
                            <BoutonIcone
                              action="modifier"
                              title="Modifier"
                              onClick={() => ouvrirEdition(c)}
                            />
                          )}
                          {peutGerer && c.statut === 'EN_COURS' && (
                            <BoutonIcone
                              action="ajouter"
                              title="Rattacher des biens"
                              onClick={() => ouvrirRattachement(c)}
                            />
                          )}
                          {peutGerer && c.statut === 'EN_COURS' && (
                            <BoutonIcone
                              action="supprimer"
                              title="Résilier"
                              onClick={() => {
                                setMessage(null);
                                void appeler<Contrat>(`/api/v1/contrats/${c.id}/resiliation`, {
                                  entiteId,
                                  method: 'POST',
                                  ifMatch: String(c.version ?? 1),
                                  corps: { dateResiliation: dateEffetAujourdhui() },
                                })
                                  .then(() => {
                                    setMessage(`Contrat « ${c.numero} » résilié.`);
                                    charger();
                                  })
                                  .catch((erreur: unknown) => {
                                    setMessage(
                                      erreur instanceof ErreurApi ? erreur.message : 'Résiliation refusée.',
                                    );
                                  });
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
        </div>
      </div>

      <Modal ouvert={modal !== null} onFermer={() => setModal(null)} titre={titreModal}>
        {(modal === 'creer' || modal === 'modifier') && (
          <form
            className="formulaire"
            onSubmit={(e) => {
              e.preventDefault();
              setMessage(null);
              if (dateFin < dateDebut) {
                setMessage('La date de fin doit être postérieure à la date de début.');
                return;
              }
              if (modal === 'modifier' && edition) {
                void appeler<Contrat>(`/api/v1/contrats/${edition.id}`, {
                  entiteId,
                  method: 'PATCH',
                  ifMatch: String(edition.version ?? 1),
                  corps: corpsContrat(true),
                })
                  .then(() => {
                    setModal(null);
                    setEdition(null);
                    setMessage('Contrat mis à jour.');
                    charger();
                  })
                  .catch((erreur: unknown) => {
                    setMessage(erreur instanceof Error ? erreur.message : 'Modification refusée.');
                  });
                return;
              }
              void appeler<Contrat>('/api/v1/contrats', {
                entiteId,
                method: 'POST',
                corps: {
                  type,
                  numero,
                  fournisseurId,
                  dateDebut,
                  dateFin,
                  ...(montant.trim() ? { montant: montant.trim(), devise } : {}),
                  ...(conditions.trim() ? { conditions: conditions.trim() } : {}),
                },
              })
                .then(() => {
                  resetFormulaire();
                  setModal(null);
                  setMessage('Contrat créé.');
                  charger();
                })
                .catch((erreur: unknown) => {
                  setMessage(erreur instanceof Error ? erreur.message : 'Création refusée.');
                });
            }}
          >
            <label>
              Type
              <select value={type} onChange={(e) => setType(e.target.value as TypeContrat)} required>
                {TYPES.map((t) => (
                  <option key={t.code} value={t.code}>
                    {t.libelle}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Numéro
              <input value={numero} onChange={(e) => setNumero(e.target.value)} maxLength={40} required />
            </label>
            <label>
              Fournisseur (tiers)
              <select value={fournisseurId} onChange={(e) => setFournisseurId(e.target.value)} required>
                {fournisseurs.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.raisonSociale}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Début
              <input
                type="date"
                value={dateDebut}
                onChange={(e) => {
                  setDateDebut(e.target.value);
                  if (dateFin < e.target.value) setDateFin(finAnnee(e.target.value));
                }}
                required
              />
            </label>
            <label>
              Fin
              <input type="date" value={dateFin} onChange={(e) => setDateFin(e.target.value)} required />
            </label>
            <label>
              Montant
              <input
                value={montant}
                onChange={(e) => setMontant(e.target.value)}
                inputMode="decimal"
                placeholder="Optionnel — ex. 1500000.00"
              />
            </label>
            <label>
              Devise
              <select value={devise} onChange={(e) => setDevise(e.target.value)} disabled={!montant.trim()}>
                {DEVISES.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Objet / conditions
              <textarea
                value={conditions}
                onChange={(e) => setConditions(e.target.value)}
                maxLength={4000}
                rows={3}
                placeholder="Objet du contrat, niveaux de service…"
              />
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
        )}

        {modal === 'fiche' && (
          <div className="formulaire">
            {!fiche ? (
              <p className="etat">Chargement…</p>
            ) : (
              <>
                <p>
                  <strong>{fiche.numero}</strong> <span className="badge">{libelleType(fiche.type)}</span>{' '}
                  <span className={classeStatut(fiche.statut)}>{fiche.statut}</span>
                </p>
                <nav className="onglets">
                  <button
                    type="button"
                    className={ongletFiche === 'details' ? 'actif' : undefined}
                    onClick={() => setOngletFiche('details')}
                  >
                    Détails
                  </button>
                  <button
                    type="button"
                    className={ongletFiche === 'biens' ? 'actif' : undefined}
                    onClick={() => setOngletFiche('biens')}
                  >
                    Biens couverts ({biensContrat.length || fiche.nombreBiens || 0})
                  </button>
                  <button
                    type="button"
                    className={ongletFiche === 'historique' ? 'actif' : undefined}
                    onClick={() => setOngletFiche('historique')}
                  >
                    Historique
                  </button>
                </nav>

                {ongletFiche === 'details' && (
                  <>
                    <dl className="fiche-dl">
                      <dt>Fournisseur</dt>
                      <dd>{libelleFournisseur(fiche.fournisseurId)}</dd>
                      <dt>Période</dt>
                      <dd>
                        {fiche.dateDebut} → {fiche.dateFin}
                      </dd>
                      <dt>Montant</dt>
                      <dd>{fiche.montant ? `${fiche.montant} ${fiche.devise ?? ''}`.trim() : '—'}</dd>
                      <dt>Objet / conditions</dt>
                      <dd>{fiche.conditions ?? '—'}</dd>
                    </dl>
                    {peutGerer && (
                      <div className="org-actions org-actions-modal">
                        <BoutonIcone
                          action="modifier"
                          avecLibelle
                          libelle="Modifier"
                          onClick={() => {
                            ouvrirEdition(fiche);
                          }}
                        />
                        <BoutonIcone
                          action="ajouter"
                          avecLibelle
                          libelle="Rattacher des biens"
                          onClick={() => ouvrirRattachement(fiche)}
                        />
                      </div>
                    )}
                  </>
                )}

                {ongletFiche === 'biens' && (
                  <div>
                    {biensContrat.length === 0 ? (
                      <p className="etat">Aucun bien rattaché à ce contrat.</p>
                    ) : (
                      <ul className="liste-compacte">
                        {biensContrat.map((b) => (
                          <li key={b.id}>
                            <code>{b.codeBien}</code> — {b.libelle} <span className="etat">({b.statut})</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {peutGerer && (
                      <div className="org-actions org-actions-modal">
                        <BoutonIcone
                          action="ajouter"
                          avecLibelle
                          libelle="Rattacher des biens"
                          onClick={() => ouvrirRattachement(fiche)}
                        />
                      </div>
                    )}
                  </div>
                )}

                {ongletFiche === 'historique' && (
                  <dl className="fiche-dl">
                    <dt>Créé le</dt>
                    <dd>{formaterDate(fiche.creeLe)}</dd>
                    <dt>Créé par</dt>
                    <dd>{fiche.creePar ?? '—'}</dd>
                    <dt>Modifié le</dt>
                    <dd>{formaterDate(fiche.modifieLe)}</dd>
                    <dt>Modifié par</dt>
                    <dd>{fiche.modifiePar ?? '—'}</dd>
                    <dt>Version</dt>
                    <dd>{fiche.version ?? '—'}</dd>
                  </dl>
                )}
              </>
            )}
          </div>
        )}

        {modal === 'rattacher' && edition && (
          <form
            className="formulaire"
            onSubmit={(e) => {
              e.preventDefault();
              if (biensSelectionnes.length === 0) {
                setMessage('Sélectionnez au moins un bien.');
                return;
              }
              setMessage(null);
              void appeler<Contrat>(`/api/v1/contrats/${edition.id}/biens`, {
                entiteId,
                method: 'POST',
                ifMatch: String(edition.version ?? 1),
                corps: { bienIds: biensSelectionnes },
              })
                .then((maj) => {
                  setModal(null);
                  setMessage(`${biensSelectionnes.length} bien(s) rattaché(s) au contrat ${maj.numero}.`);
                  charger();
                })
                .catch((erreur: unknown) => {
                  setMessage(erreur instanceof Error ? erreur.message : 'Rattachement refusé.');
                });
            }}
          >
            <p className="etat">
              Contrat <strong>{edition.numero}</strong> — cochez les biens à couvrir.
            </p>
            <label>
              Filtrer les biens
              <input
                type="search"
                value={rechercheBien}
                onChange={(e) => setRechercheBien(e.target.value)}
                placeholder="Code, libellé, n° série…"
              />
            </label>
            {candidatsFiltres.length === 0 ? (
              <p className="etat">Aucun bien disponible (créez d’abord des biens au patrimoine).</p>
            ) : (
              <div className="org-check-list" style={{ maxHeight: '16rem' }}>
                {candidatsFiltres.map((b) => (
                  <label key={b.id} className="org-check">
                    <input
                      type="checkbox"
                      checked={biensSelectionnes.includes(b.id)}
                      onChange={() => basculerBien(b.id)}
                    />
                    <span>
                      <code>{b.codeBien}</code> — {b.libelle}
                    </span>
                  </label>
                ))}
              </div>
            )}
            <div className="org-actions org-actions-modal">
              <BoutonIcone
                action="ajouter"
                avecLibelle
                libelle={`Rattacher (${biensSelectionnes.length})`}
                type="submit"
                disabled={biensSelectionnes.length === 0}
              />
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
