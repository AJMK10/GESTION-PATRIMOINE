import { useCallback, useEffect, useMemo, useState } from 'react';

import {
  appeler,
  ErreurApi,
  type Categorie,
  type Decompte,
  type Fournisseur,
  type ImmobilisationEnCours,
  type Localisation,
  type PageCategorie,
  type PageFournisseur,
  type PageImmobilisationEnCours,
  type PageLocalisation,
  type PieceEntree,
} from './api.js';
import { useConfirmation } from './confirmation.js';
import { BoutonIcone } from './icones.js';
import { Modal } from './modal.js';
import { AlerteFlash } from './flash.js';
import { useActualisation } from './use-actualisation.js';

interface Proprietes {
  entiteId: string;
  peutGerer: boolean;
  peutValider: boolean;
  peutValiderValeur: boolean;
  peutCloturer: boolean;
  filtresInitiaux?: Record<string, string>;
}

const FORMATEUR = new Intl.NumberFormat('fr-FR');

function aujourdhui(): string {
  return new Date().toISOString().slice(0, 10);
}

function estPms(piece: PieceEntree | Record<string, unknown> | null | undefined): piece is PieceEntree {
  return (
    !!piece &&
    typeof piece === 'object' &&
    'id' in piece &&
    typeof piece.id === 'string' &&
    piece.id.length > 0
  );
}

/** Immobilisations en cours (US-024) — données référentielles existantes. */
export function ImmobilisationsEnCours({
  entiteId,
  peutGerer,
  peutValider,
  peutValiderValeur,
  peutCloturer,
  filtresInitiaux,
}: Proprietes) {
  const { demander, dialogue } = useConfirmation();
  const [dossiers, setDossiers] = useState<ImmobilisationEnCours[]>([]);
  const [selection, setSelection] = useState<ImmobilisationEnCours | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [modalOuvrir, setModalOuvrir] = useState(false);
  const [modalDecompte, setModalDecompte] = useState(false);
  const [modalMes, setModalMes] = useState(false);

  const [categories, setCategories] = useState<Categorie[]>([]);
  const [locaux, setLocaux] = useState<Localisation[]>([]);
  const [fournisseurs, setFournisseurs] = useState<Fournisseur[]>([]);

  const [libelle, setLibelle] = useState('');
  const [categorieId, setCategorieId] = useState('');
  const [localisationId, setLocalisationId] = useState('');
  const [fournisseurId, setFournisseurId] = useState('');
  const [montantDecompte, setMontantDecompte] = useState('650000');
  const [facture, setFacture] = useState('');
  const [montantMes, setMontantMes] = useState('650000');
  const [libelleBien, setLibelleBien] = useState('');
  const [pmsEnCours, setPmsEnCours] = useState<PieceEntree | null>(null);

  const categoriesFeuille = useMemo(() => categories.filter((c) => c.niveau === 'CATEGORIE'), [categories]);

  const chargerPms = useCallback(
    async (iecId: string) => {
      try {
        const piece = await appeler<PieceEntree | Record<string, never>>(
          `/api/v1/immobilisations-en-cours/${iecId}/mises-en-service/courante`,
          { entiteId },
        );
        setPmsEnCours(estPms(piece) ? piece : null);
      } catch {
        setPmsEnCours(null);
      }
    },
    [entiteId],
  );

  const chargerReferentiels = useCallback(async () => {
    const [cats, locs, four] = await Promise.all([
      appeler<PageCategorie>('/api/v1/referentiels/categories?taille=200', { entiteId }),
      appeler<PageLocalisation>('/api/v1/referentiels/localisations?taille=200&niveau=LOCAL', { entiteId }),
      appeler<PageFournisseur>('/api/v1/referentiels/fournisseurs?taille=200', { entiteId }),
    ]);
    const feuilles = ((cats.donnees ?? []) as Categorie[]).filter((c) => c.niveau === 'CATEGORIE');
    const locauxListe = (locs.donnees ?? []) as Localisation[];
    const fourListe = (four.donnees ?? []) as Fournisseur[];
    setCategories((cats.donnees ?? []) as Categorie[]);
    setLocaux(locauxListe);
    setFournisseurs(fourListe);

    setCategorieId((prev) => prev || feuilles[0]?.id || '');
    setLocalisationId((prev) => prev || locauxListe[0]?.id || '');
    setFournisseurId((prev) => prev || fourListe[0]?.id || '');
    setLibelle(
      (prev) => prev || (feuilles[0] ? `Travaux / aménagement — ${feuilles[0].libelle}` : 'Travaux IEC'),
    );
    setLibelleBien(
      (prev) => prev || (feuilles[0] ? `${feuilles[0].libelle} mis en service` : 'Bien issu IEC'),
    );
  }, [entiteId]);

  const charger = useCallback(
    async (garderId?: string) => {
      setMessage(null);
      const page = await appeler<PageImmobilisationEnCours>('/api/v1/immobilisations-en-cours?taille=50', {
        entiteId,
      });
      const liste = (page.donnees ?? []) as ImmobilisationEnCours[];
      setDossiers(liste);
      const cible = garderId ?? filtresInitiaux?.iecId;
      if (cible) {
        const detail = await appeler<ImmobilisationEnCours>(`/api/v1/immobilisations-en-cours/${cible}`, {
          entiteId,
        });
        setSelection(detail);
        await chargerPms(detail.id);
        return;
      }
      if (liste[0]) {
        const detail = await appeler<ImmobilisationEnCours>(
          `/api/v1/immobilisations-en-cours/${liste[0].id}`,
          {
            entiteId,
          },
        );
        setSelection(detail);
        await chargerPms(detail.id);
      } else {
        setSelection(null);
        setPmsEnCours(null);
      }
    },
    [chargerPms, entiteId, filtresInitiaux?.iecId],
  );

  useEffect(() => {
    void chargerReferentiels().catch((erreur: unknown) => {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Référentiels indisponibles.');
    });
    void charger().catch((erreur: unknown) => {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Impossible de charger les dossiers.');
    });
  }, [charger, chargerReferentiels]);

  const rechargerSilencieux = useCallback(() => {
    void charger(selection?.id).catch(() => undefined);
  }, [charger, selection?.id]);
  useActualisation(rechargerSilencieux);

  useEffect(() => {
    const iecId = filtresInitiaux?.iecId;
    if (!iecId) return;
    void appeler<ImmobilisationEnCours>(`/api/v1/immobilisations-en-cours/${iecId}`, { entiteId })
      .then(async (detail) => {
        setSelection(detail);
        await chargerPms(detail.id);
      })
      .catch(() => undefined);
  }, [chargerPms, entiteId, filtresInitiaux?.iecId]);

  async function ouvrir() {
    setMessage(null);
    if (!categorieId) {
      setMessage('Aucune catégorie disponible. Créez une catégorie feuille dans Nomenclature.');
      return;
    }
    try {
      const iec = await appeler<ImmobilisationEnCours>('/api/v1/immobilisations-en-cours', {
        entiteId,
        method: 'POST',
        corps: {
          libelle: libelle.trim() || 'Dossier IEC',
          categoriePrevueId: categorieId,
          dateOuverture: aujourdhui(),
          nature: 'TRAVAUX',
          modeEntreeFiches: 'PRODUCTION_IMMOBILISEE',
          budgetPrevisionnel: '2000000',
        },
      });
      setSelection(iec);
      setModalOuvrir(false);
      setMessage(`Dossier ${iec.numero ?? iec.id.slice(0, 8)} ouvert sur la catégorie existante.`);
      await charger(iec.id);
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Création refusée.');
    }
  }

  async function ajouterDecompte() {
    if (!selection) return;
    setMessage(null);
    if (!fournisseurId) {
      setMessage('Aucun fournisseur disponible (ex. AITEK).');
      return;
    }
    try {
      await appeler<Decompte>(`/api/v1/immobilisations-en-cours/${selection.id}/decomptes`, {
        entiteId,
        method: 'POST',
        corps: {
          fournisseurId,
          numeroFacture: facture.trim() || `FAC-${Date.now().toString().slice(-6)}`,
          dateFacture: aujourdhui(),
          montantHt: montantDecompte,
          devise: 'XOF',
        },
      });
      setFacture('');
      setModalDecompte(false);
      setMessage('Décompte soumis — à valider par la DAF (m.ouedraogo), séparément de l’initiateur.');
      await charger(selection.id);
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Décompte refusé.');
    }
  }

  async function validerDecompte(d: Decompte) {
    if (!selection) return;
    setMessage(null);
    try {
      const apres = await appeler<Decompte>(
        `/api/v1/immobilisations-en-cours/${selection.id}/decomptes/${d.id}/validation`,
        { entiteId, method: 'POST', ifMatch: `"${d.version}"` },
      );
      setMessage(`Décompte ${apres.numero ?? ''} validé — solde disponible pour mise en service.`);
      await charger(selection.id);
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Validation refusée.');
    }
  }

  async function mettreEnService() {
    if (!selection) return;
    setMessage(null);
    const cat = selection.categoriePrevueId || categorieId;
    if (!cat || !localisationId) {
      setMessage('Catégorie ou localisation manquante dans les données existantes.');
      return;
    }
    try {
      const piece = await appeler<PieceEntree>(
        `/api/v1/immobilisations-en-cours/${selection.id}/mises-en-service`,
        {
          entiteId,
          method: 'POST',
          corps: {
            dateMiseEnService: aujourdhui(),
            biens: [
              {
                libelle: libelleBien.trim() || 'Bien issu IEC',
                categorieId: cat,
                valeurOrigine: montantMes,
                localisationId,
                quantite: '1',
              },
            ],
          },
        },
      );
      setPmsEnCours(piece);
      setModalMes(false);
      setMessage('PV de mise en service créé — valider (DPAT k.traore) puis valeur (DAF m.ouedraogo).');
      await charger(selection.id);
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Mise en service refusée.');
    }
  }

  async function validerPms() {
    if (!selection || !pmsEnCours?.version) return;
    setMessage(null);
    try {
      const piece = await appeler<PieceEntree>(
        `/api/v1/immobilisations-en-cours/${selection.id}/mises-en-service/${pmsEnCours.id}/validation`,
        { entiteId, method: 'POST', ifMatch: `"${pmsEnCours.version}"` },
      );
      setPmsEnCours(piece.statut === 'VALIDEE' ? null : piece);
      setMessage(
        piece.statut === 'VALIDEE'
          ? 'Mise en service validée — biens créés (RECEPTIONNE) et écritures générées.'
          : `PV passé en ${piece.statut} — validation valeur DAF requise.`,
      );
      await charger(selection.id);
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Validation PMS refusée.');
    }
  }

  function cloturer() {
    if (!selection?.version) return;
    const ref = selection.numero ?? selection.libelle;
    demander({
      titre: 'Confirmer la clôture',
      message: `Clôturer le dossier « ${ref} » (abandon) ? Cette action est irréversible.`,
      libelleConfirmer: 'Clôturer',
      onConfirmer: async () => {
        if (!selection?.version) return;
        setMessage(null);
        try {
          await appeler<ImmobilisationEnCours>(`/api/v1/immobilisations-en-cours/${selection.id}/cloture`, {
            entiteId,
            method: 'POST',
            ifMatch: `"${selection.version}"`,
            corps: { motif: 'Abandon des travaux restants' },
          });
          await charger(selection.id);
        } catch (erreur: unknown) {
          setMessage(erreur instanceof ErreurApi ? erreur.message : 'Clôture refusée.');
        }
      },
    });
  }

  async function ouvrirDetail(id: string) {
    try {
      const detail = await appeler<ImmobilisationEnCours>(`/api/v1/immobilisations-en-cours/${id}`, {
        entiteId,
      });
      setSelection(detail);
      await chargerPms(detail.id);
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Lecture impossible.');
    }
  }

  const solde =
    selection != null ? Number(selection.coutCumule) - Number(selection.montantMisEnService ?? '0') : 0;

  const etapeGuide = (() => {
    if (!selection) {
      if (categoriesFeuille.length === 0) return 'Aucune catégorie feuille — créez-en une dans Nomenclature.';
      return `Ouvrez un dossier IEC (catégorie existante : ${categoriesFeuille[0]?.code ?? '—'}).`;
    }
    if (selection.statut === 'CLOTUREE') return 'Dossier clôturé.';
    if (selection.statut === 'MISE_EN_SERVICE') return 'Dossier soldé — biens nés de l’IEC.';
    if (pmsEnCours?.statut === 'SOUMISE') return 'PV soumis → validation DPAT (k.traore).';
    if (pmsEnCours?.statut === 'EN_VALIDATION') return 'PV en validation valeur → DAF (m.ouedraogo).';
    const enAttente = (selection.decomptes ?? []).some((d) => d.statut === 'SOUMISE');
    if (enAttente) return 'Décompte soumis → validation DAF (m.ouedraogo).';
    if (solde > 0) return 'Solde disponible → créer une mise en service.';
    return 'Ajoutez un décompte avec le fournisseur existant, puis validez-le.';
  })();

  function libelleCategorie(id?: string | null): string {
    if (!id) return '—';
    const c = categories.find((x) => x.id === id);
    return c ? `${c.code} — ${c.libelle}` : id.slice(0, 8);
  }

  return (
    <div className="contenu">
      {dialogue}
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Immobilisations en cours</h1>
            <p>
              Utilise les données existantes : catégories ({categoriesFeuille.length}), locaux (
              {locaux.length}), fournisseurs ({fournisseurs.length}).
            </p>
          </div>
          {peutGerer && (
            <BoutonIcone
              action="ajouter"
              avecLibelle
              libelle="Ouvrir un dossier"
              onClick={() => setModalOuvrir(true)}
            />
          )}
        </div>

        <div className="ak-card-body">
          <AlerteFlash message={message} />
          <p className="etat" style={{ marginBottom: '1rem' }}>
            Parcours : {etapeGuide}
          </p>

          {dossiers.length === 0 ? (
            <div className="empty-state">
              <strong>Aucun dossier</strong>
              <span>Ouvrez un dossier IEC à partir d’une catégorie déjà saisie (ex. LAPTOP).</span>
              {peutGerer && (
                <BoutonIcone
                  action="ajouter"
                  avecLibelle
                  libelle="Ouvrir un dossier"
                  onClick={() => setModalOuvrir(true)}
                />
              )}
            </div>
          ) : (
            <div className="table-wrap">
              <table className="tableau tableau-hover org-table">
                <thead>
                  <tr>
                    <th>Numéro</th>
                    <th>Libellé</th>
                    <th>Statut</th>
                    <th>Cumul</th>
                    <th className="col-actions">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {dossiers.map((d) => (
                    <tr
                      key={d.id}
                      id={`iec-${d.id}`}
                      className={selection?.id === d.id ? 'ligne-active' : undefined}
                    >
                      <td>
                        <code>{d.numero ?? '—'}</code>
                      </td>
                      <td>
                        <strong className="org-libelle">{d.libelle}</strong>
                      </td>
                      <td>
                        <span className="badge badge-warn">{d.statut}</span>
                      </td>
                      <td>{FORMATEUR.format(Number(d.coutCumule))} XOF</td>
                      <td className="col-actions">
                        <div
                          className="org-actions"
                          role="group"
                          aria-label={`Actions ${d.numero ?? d.libelle}`}
                        >
                          <BoutonIcone
                            action="voir"
                            title="Ouvrir le dossier"
                            onClick={() => void ouvrirDetail(d.id)}
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {selection && (
            <>
              <div className="ak-card" style={{ marginTop: '1.25rem', boxShadow: 'none' }}>
                <div className="ak-card-body">
                  <strong>{selection.numero}</strong> — {selection.libelle}
                  <div style={{ marginTop: '0.5rem' }}>
                    <span className="badge badge-warn">{selection.statut}</span>
                    <span className="etat" style={{ marginLeft: '0.75rem' }}>
                      Catégorie : {libelleCategorie(selection.categoriePrevueId)}
                    </span>
                  </div>
                  <ul className="indicateurs" style={{ marginTop: '1rem' }}>
                    <li>
                      <span>Cumul validé</span>
                      <strong>{FORMATEUR.format(Number(selection.coutCumule))} XOF</strong>
                    </li>
                    <li>
                      <span>Mis en service</span>
                      <strong>{FORMATEUR.format(Number(selection.montantMisEnService ?? 0))} XOF</strong>
                    </li>
                    <li>
                      <span>Solde</span>
                      <strong>{FORMATEUR.format(solde)} XOF</strong>
                    </li>
                  </ul>
                  {(selection.biensCreesIds?.length ?? 0) > 0 && (
                    <p className="etat" style={{ marginTop: '0.75rem' }}>
                      {selection.biensCreesIds!.length} bien(s) créé(s) — rubrique Biens.
                    </p>
                  )}
                </div>
              </div>

              <div className="ak-card-header" style={{ marginTop: '1.25rem', paddingInline: 0 }}>
                <div>
                  <h2 style={{ fontSize: '1.1rem', margin: 0 }}>Décomptes</h2>
                </div>
                <div className="actions-groupe">
                  {peutGerer && selection.statut !== 'MISE_EN_SERVICE' && selection.statut !== 'CLOTUREE' && (
                    <BoutonIcone
                      action="ajouter"
                      avecLibelle
                      libelle="Ajouter un décompte"
                      onClick={() => setModalDecompte(true)}
                    />
                  )}
                  {peutGerer && solde > 0 && !pmsEnCours && (
                    <BoutonIcone
                      action="ouvrir"
                      avecLibelle
                      libelle="Mettre en service"
                      onClick={() => {
                        setMontantMes(String(Math.trunc(solde)));
                        setModalMes(true);
                      }}
                    />
                  )}
                </div>
              </div>

              {(selection.decomptes ?? []).length === 0 ? (
                <p className="etat">Aucun décompte.</p>
              ) : (
                <div className="table-wrap">
                  <table className="tableau tableau-hover org-table">
                    <thead>
                      <tr>
                        <th>Numéro</th>
                        <th>Montant</th>
                        <th>Statut</th>
                        <th className="col-actions">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(selection.decomptes ?? []).map((d) => (
                        <tr key={d.id}>
                          <td>
                            <code>{d.numero ?? d.identifiantProvisoire}</code>
                          </td>
                          <td>
                            {FORMATEUR.format(Number(d.montantHt))} {d.devise}
                          </td>
                          <td>
                            <span className="badge">{d.statut}</span>
                          </td>
                          <td className="col-actions">
                            <div
                              className="org-actions"
                              role="group"
                              aria-label={`Actions décompte ${d.numero ?? d.id}`}
                            >
                              {d.statut === 'SOUMISE' && peutValiderValeur ? (
                                <BoutonIcone
                                  action="valider"
                                  title="Valider (DAF)"
                                  avecLibelle
                                  libelle="Valider DAF"
                                  onClick={() => void validerDecompte(d)}
                                />
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {pmsEnCours && (
                <div className="ak-card" style={{ padding: 0, marginTop: '1rem', boxShadow: 'none' }}>
                  <div className="ak-card-body">
                    <strong>PV mise en service</strong> — {pmsEnCours.statut}
                    {((pmsEnCours.statut === 'SOUMISE' && peutValider) ||
                      (pmsEnCours.statut === 'EN_VALIDATION' && peutValiderValeur)) && (
                      <p style={{ marginTop: '0.75rem' }}>
                        <BoutonIcone
                          action="valider"
                          avecLibelle
                          libelle={
                            pmsEnCours.statut === 'SOUMISE' ? 'Valider (DPAT)' : 'Valider valeur (DAF)'
                          }
                          onClick={() => void validerPms()}
                        />
                      </p>
                    )}
                    {pmsEnCours.statut === 'SOUMISE' && !peutValider && (
                      <p className="etat">En attente de validation DPAT (k.traore).</p>
                    )}
                    {pmsEnCours.statut === 'EN_VALIDATION' && !peutValiderValeur && (
                      <p className="etat">En attente de validation valeur DAF (m.ouedraogo).</p>
                    )}
                  </div>
                </div>
              )}

              {peutCloturer && selection.statut !== 'CLOTUREE' && selection.statut !== 'MISE_EN_SERVICE' && (
                <p style={{ marginTop: '1rem' }}>
                  <BoutonIcone
                    action="supprimer"
                    avecLibelle
                    libelle="Clôturer (abandon)"
                    onClick={() => cloturer()}
                  />
                </p>
              )}
            </>
          )}
        </div>
      </div>

      <Modal
        ouvert={modalOuvrir}
        onFermer={() => setModalOuvrir(false)}
        titre="Ouvrir un dossier"
        sousTitre="À partir des catégories déjà présentes"
      >
        <form
          className="formulaire"
          onSubmit={(e) => {
            e.preventDefault();
            void ouvrir();
          }}
        >
          <label>
            Libellé
            <input value={libelle} onChange={(e) => setLibelle(e.target.value)} required />
          </label>
          <label>
            Catégorie prévue
            <select value={categorieId} onChange={(e) => setCategorieId(e.target.value)} required>
              {categoriesFeuille.length === 0 && <option value="">Aucune catégorie</option>}
              {categoriesFeuille.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} — {c.libelle}
                </option>
              ))}
            </select>
          </label>
          <BoutonIcone action="ajouter" avecLibelle libelle="Ouvrir" type="submit" />
        </form>
      </Modal>

      <Modal ouvert={modalDecompte} onFermer={() => setModalDecompte(false)} titre="Ajouter un décompte">
        <form
          className="formulaire"
          onSubmit={(e) => {
            e.preventDefault();
            void ajouterDecompte();
          }}
        >
          <label>
            Fournisseur
            <select value={fournisseurId} onChange={(e) => setFournisseurId(e.target.value)} required>
              {fournisseurs.length === 0 && <option value="">Aucun fournisseur</option>}
              {fournisseurs.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.raisonSociale}
                </option>
              ))}
            </select>
          </label>
          <label>
            Montant HT
            <input value={montantDecompte} onChange={(e) => setMontantDecompte(e.target.value)} required />
          </label>
          <label>
            N° facture
            <input value={facture} onChange={(e) => setFacture(e.target.value)} placeholder="FAC-…" />
          </label>
          <BoutonIcone action="ajouter" avecLibelle libelle="Enregistrer" type="submit" />
        </form>
      </Modal>

      <Modal
        ouvert={modalMes}
        onFermer={() => setModalMes(false)}
        titre="Mettre en service"
        sousTitre="Créer le PV sur local et catégorie existants"
      >
        <form
          className="formulaire"
          onSubmit={(e) => {
            e.preventDefault();
            void mettreEnService();
          }}
        >
          <label>
            Libellé fiche
            <input value={libelleBien} onChange={(e) => setLibelleBien(e.target.value)} required />
          </label>
          <label>
            Localisation
            <select value={localisationId} onChange={(e) => setLocalisationId(e.target.value)} required>
              {locaux.length === 0 && <option value="">Aucun local</option>}
              {locaux.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.code} — {l.libelle}
                </option>
              ))}
            </select>
          </label>
          <label>
            Montant (≤ solde {FORMATEUR.format(solde)})
            <input value={montantMes} onChange={(e) => setMontantMes(e.target.value)} required />
          </label>
          <BoutonIcone action="ouvrir" avecLibelle libelle="Créer le PV" type="submit" />
        </form>
      </Modal>
    </div>
  );
}
