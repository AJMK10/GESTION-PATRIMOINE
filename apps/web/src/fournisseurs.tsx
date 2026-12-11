import { useEffect, useMemo, useState } from 'react';

import {
  appeler,
  ErreurApi,
  type BienResume,
  type Categorie,
  type Commande,
  type Contrat,
  type Fournisseur,
  type Marque,
  type Modele,
  type PageBienResume,
  type PageCategorie,
  type PageCommande,
  type PageContrat,
  type PageFournisseur,
  type PageMarque,
  type PageModele,
} from './api.js';
import { useConfirmation } from './confirmation.js';
import { BoutonIcone, dateEffetAujourdhui } from './icones.js';
import { Modal } from './modal.js';
import { AlerteFlash } from './flash.js';

interface Proprietes {
  entiteId: string;
  peutGerer: boolean;
  peutFusionner?: boolean;
}

type Onglet = 'fournisseurs' | 'marques' | 'modeles';
type ModalType =
  | 'fournisseur'
  | 'marque'
  | 'modele'
  | 'editer-fournisseur'
  | 'editer-marque'
  | 'editer-modele'
  | 'fiche-fournisseur'
  | 'fusion-fournisseur'
  | 'fusion-marque'
  | 'fusion-modele'
  | null;

type OngletFiche = 'details' | 'biens' | 'contrats' | 'historique';

const PAYS = [
  { code: '', libelle: '— non renseigné —' },
  { code: 'CI', libelle: 'Côte d’Ivoire (CI)' },
  { code: 'SN', libelle: 'Sénégal (SN)' },
  { code: 'BF', libelle: 'Burkina Faso (BF)' },
  { code: 'ML', libelle: 'Mali (ML)' },
  { code: 'GN', libelle: 'Guinée (GN)' },
  { code: 'BJ', libelle: 'Bénin (BJ)' },
  { code: 'TG', libelle: 'Togo (TG)' },
  { code: 'NE', libelle: 'Niger (NE)' },
  { code: 'CM', libelle: 'Cameroun (CM)' },
  { code: 'GA', libelle: 'Gabon (GA)' },
  { code: 'CG', libelle: 'Congo (CG)' },
  { code: 'CD', libelle: 'RD Congo (CD)' },
  { code: 'FR', libelle: 'France (FR)' },
  { code: 'CN', libelle: 'Chine (CN)' },
  { code: 'US', libelle: 'États-Unis (US)' },
  { code: 'DE', libelle: 'Allemagne (DE)' },
] as const;

function formaterDate(iso?: string): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('fr-FR');
  } catch {
    return iso;
  }
}

/** Fournisseurs, marques et modèles partagés par le groupe. */
export function Fournisseurs({ entiteId, peutGerer, peutFusionner = false }: Proprietes) {
  const { demander, dialogue } = useConfirmation();
  const [onglet, setOnglet] = useState<Onglet>('fournisseurs');
  const [fournisseurs, setFournisseurs] = useState<Fournisseur[]>([]);
  const [marques, setMarques] = useState<Marque[]>([]);
  const [modeles, setModeles] = useState<Modele[]>([]);
  const [categories, setCategories] = useState<Categorie[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [recherche, setRecherche] = useState('');
  const [filtreMarqueId, setFiltreMarqueId] = useState('');
  const [filtreStatut, setFiltreStatut] = useState<'ACTIF' | 'INACTIF' | ''>('ACTIF');
  const [modal, setModal] = useState<ModalType>(null);

  const [editionFournisseur, setEditionFournisseur] = useState<Fournisseur | null>(null);
  const [editionMarque, setEditionMarque] = useState<Marque | null>(null);
  const [editionModele, setEditionModele] = useState<Modele | null>(null);
  const [fiche, setFiche] = useState<Fournisseur | null>(null);
  const [ongletFiche, setOngletFiche] = useState<OngletFiche>('details');
  const [ficheBiens, setFicheBiens] = useState<BienResume[]>([]);
  const [ficheCommandes, setFicheCommandes] = useState<Commande[]>([]);
  const [ficheContrats, setFicheContrats] = useState<Contrat[]>([]);
  const [ficheChargement, setFicheChargement] = useState(false);

  const [code, setCode] = useState('');
  const [raisonSociale, setRaisonSociale] = useState('');
  const [nif, setNif] = useState('');
  const [rccm, setRccm] = useState('');
  const [adresse, setAdresse] = useState('');
  const [telephone, setTelephone] = useState('');
  const [email, setEmail] = useState('');
  const [contact, setContact] = useState('');
  const [codeTiersErp, setCodeTiersErp] = useState('');

  const [libelleMarque, setLibelleMarque] = useState('');
  const [paysMarque, setPaysMarque] = useState('');

  const [marqueId, setMarqueId] = useState('');
  const [libelleModele, setLibelleModele] = useState('');
  const [caracteristiques, setCaracteristiques] = useState('');
  const [categorieIds, setCategorieIds] = useState<string[]>([]);

  const [cibleFusionId, setCibleFusionId] = useState('');
  const [doublonFusionId, setDoublonFusionId] = useState('');
  const [motifFusion, setMotifFusion] = useState('');

  const categoriesFeuille = useMemo(
    () => categories.filter((c) => c.niveau === 'CATEGORIE' && c.statut === 'ACTIF'),
    [categories],
  );

  function resetFormulaire() {
    setEditionFournisseur(null);
    setEditionMarque(null);
    setEditionModele(null);
    setCode('');
    setRaisonSociale('');
    setNif('');
    setRccm('');
    setAdresse('');
    setTelephone('');
    setEmail('');
    setContact('');
    setCodeTiersErp('');
    setLibelleMarque('');
    setPaysMarque('');
    setLibelleModele('');
    setCaracteristiques('');
    setCategorieIds([]);
    setMotifFusion('');
    setDoublonFusionId('');
  }

  function corpsFournisseur(avecCode: boolean) {
    return {
      ...(avecCode ? { code } : {}),
      raisonSociale,
      ...(nif.trim() ? { identifiantFiscal: nif.trim() } : {}),
      ...(rccm.trim() ? { rccm: rccm.trim() } : {}),
      ...(adresse.trim() ? { adresse: adresse.trim() } : {}),
      ...(telephone.trim() ? { telephone: telephone.trim() } : {}),
      ...(email.trim() ? { email: email.trim() } : {}),
      ...(contact.trim() ? { contact: contact.trim() } : {}),
      ...(codeTiersErp.trim() ? { codeTiersErp: codeTiersErp.trim() } : {}),
    };
  }

  function remplirFournisseur(f: Fournisseur) {
    setEditionFournisseur(f);
    setCode(f.code);
    setRaisonSociale(f.raisonSociale);
    setNif(f.identifiantFiscal ?? '');
    setRccm(f.rccm ?? '');
    setAdresse(f.adresse ?? '');
    setTelephone(f.telephone ?? '');
    setEmail(f.email ?? '');
    setContact(f.contact ?? '');
    setCodeTiersErp(f.codeTiersErp ?? '');
  }

  function charger() {
    setMessage(null);
    const q = recherche.trim() ? `&q=${encodeURIComponent(recherche.trim())}` : '';
    const statut = filtreStatut ? `&statut=${filtreStatut}` : '';
    const filtreMarque =
      onglet === 'modeles' && filtreMarqueId ? `&marqueId=${encodeURIComponent(filtreMarqueId)}` : '';

    void Promise.all([
      appeler<PageFournisseur>(`/api/v1/referentiels/fournisseurs?taille=200${statut}${q}`, { entiteId }),
      appeler<PageMarque>(`/api/v1/referentiels/marques?taille=200${statut}${q}`, { entiteId }),
      appeler<PageModele>(`/api/v1/referentiels/modeles?taille=200${statut}${q}${filtreMarque}`, {
        entiteId,
      }),
      appeler<PageCategorie>('/api/v1/referentiels/categories?taille=200&statut=ACTIF', { entiteId }),
    ])
      .then(([f, m, mo, cats]) => {
        setFournisseurs(f.donnees as Fournisseur[]);
        const marquesActives = m.donnees as Marque[];
        setMarques(marquesActives);
        setModeles(mo.donnees as Modele[]);
        setCategories((cats.donnees as Categorie[]) ?? []);
        if (!marqueId && marquesActives[0]) setMarqueId(marquesActives[0].id);
      })
      .catch((erreur: unknown) => {
        setMessage(erreur instanceof ErreurApi ? erreur.message : 'Impossible de charger les tiers.');
      });
  }

  useEffect(() => {
    charger();
  }, [entiteId, onglet, filtreMarqueId, filtreStatut]);

  function chargerLiensFiche(fournisseurId: string) {
    setFicheChargement(true);
    setFicheBiens([]);
    setFicheCommandes([]);
    setFicheContrats([]);
    void Promise.allSettled([
      appeler<PageBienResume>(`/api/v1/biens?taille=50&fournisseurId=${encodeURIComponent(fournisseurId)}`, {
        entiteId,
      }),
      appeler<PageCommande>(
        `/api/v1/commandes?taille=50&fournisseurId=${encodeURIComponent(fournisseurId)}`,
        {
          entiteId,
        },
      ),
      appeler<PageContrat>(`/api/v1/contrats?taille=50&fournisseurId=${encodeURIComponent(fournisseurId)}`, {
        entiteId,
      }),
    ])
      .then(([biens, commandes, contrats]) => {
        if (biens.status === 'fulfilled') setFicheBiens((biens.value.donnees as BienResume[]) ?? []);
        if (commandes.status === 'fulfilled')
          setFicheCommandes((commandes.value.donnees as Commande[]) ?? []);
        if (contrats.status === 'fulfilled') setFicheContrats((contrats.value.donnees as Contrat[]) ?? []);
      })
      .finally(() => setFicheChargement(false));
  }

  function ouvrirCreation() {
    resetFormulaire();
    if (onglet === 'modeles' && !marques[0]) {
      setMessage('Créez d’abord une marque avant d’ajouter un modèle.');
      return;
    }
    if (onglet === 'modeles' && filtreMarqueId) setMarqueId(filtreMarqueId);
    setModal(onglet === 'fournisseurs' ? 'fournisseur' : onglet === 'marques' ? 'marque' : 'modele');
  }

  function ouvrirEditionFournisseur(f: Fournisseur) {
    remplirFournisseur(f);
    setModal('editer-fournisseur');
  }

  function ouvrirFiche(f: Fournisseur) {
    setFiche(null);
    setOngletFiche('details');
    setModal('fiche-fournisseur');
    chargerLiensFiche(f.id);
    void appeler<Fournisseur>(`/api/v1/referentiels/fournisseurs/${f.id}`, { entiteId })
      .then((detail) => setFiche(detail))
      .catch(() => setFiche(f));
  }

  function traiterErreurCreationFournisseur(erreur: unknown) {
    if (!(erreur instanceof ErreurApi)) {
      setMessage(erreur instanceof Error ? erreur.message : 'Création refusée.');
      return;
    }
    const complements =
      (erreur.probleme as {
        confirmationRequise?: boolean;
        fournisseurId?: string;
        raisonSociale?: string;
        similaires?: { id: string; raisonSociale: string }[];
      }) ?? {};

    if (erreur.statut === 409 && complements.confirmationRequise) {
      demander({
        titre: 'Fournisseur similaire détecté',
        message: `${erreur.message} Confirmer la création malgré tout ?`,
        libelleConfirmer: 'Créer quand même',
        onConfirmer: async () => {
          try {
            await creerFournisseur(true);
            resetFormulaire();
            setModal(null);
            setMessage('Fournisseur créé (similaire confirmé).');
            charger();
          } catch (err: unknown) {
            setMessage(err instanceof Error ? err.message : 'Création refusée.');
          }
        },
      });
      return;
    }

    if (erreur.statut === 409 && complements.fournisseurId) {
      const existant = fournisseurs.find((x) => x.id === complements.fournisseurId);
      demander({
        titre: 'Identifiant fiscal déjà utilisé',
        message: `${erreur.message}${complements.raisonSociale ? ` (${complements.raisonSociale})` : ''}. Ouvrir la fiche existante ?`,
        libelleConfirmer: 'Ouvrir la fiche',
        onConfirmer: async () => {
          setModal(null);
          ouvrirFiche(
            existant ??
              ({
                id: complements.fournisseurId!,
                code: '?',
                raisonSociale: complements.raisonSociale ?? 'Fournisseur existant',
                statut: 'ACTIF',
              } as Fournisseur),
          );
        },
      });
      return;
    }

    setMessage(erreur.message);
  }

  function ouvrirEditionMarque(m: Marque) {
    setEditionMarque(m);
    setLibelleMarque(m.libelle);
    setPaysMarque(m.pays ?? '');
    setModal('editer-marque');
  }

  function ouvrirEditionModele(m: Modele) {
    setEditionModele(m);
    setMarqueId(m.marqueId);
    setLibelleModele(m.libelle);
    setCaracteristiques(m.caracteristiques ?? '');
    setCategorieIds(m.categorieIds ?? []);
    setModal('editer-modele');
  }

  function ouvrirFusion(type: 'fusion-fournisseur' | 'fusion-marque' | 'fusion-modele', conserveId: string) {
    setCibleFusionId(conserveId);
    setDoublonFusionId('');
    setMotifFusion('');
    setModal(type);
  }

  function basculerCategorie(id: string) {
    setCategorieIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function creerFournisseur(confirmerSimilaire = false) {
    return appeler<Fournisseur>(
      `/api/v1/referentiels/fournisseurs${confirmerSimilaire ? '?confirmerSimilaire=true' : ''}`,
      {
        entiteId,
        method: 'POST',
        corps: corpsFournisseur(true),
      },
    );
  }

  function executerFusion(chemin: string, cibleId: string, version: number) {
    return appeler(`${chemin}/${cibleId}/fusion`, {
      entiteId,
      method: 'POST',
      ifMatch: String(version),
      corps: {
        doublonIds: [doublonFusionId],
        motif: motifFusion.trim(),
      },
    });
  }

  function demanderDesactivation(
    type: 'fournisseurs' | 'marques' | 'modeles',
    id: string,
    version: number | undefined,
    libelle: string,
  ) {
    demander({
      titre: 'Désactiver',
      message: `Désactiver « ${libelle} » ? L’élément ne sera plus proposé à la saisie.`,
      libelleConfirmer: 'Désactiver',
      onConfirmer: async () => {
        setMessage(null);
        try {
          await appeler(`/api/v1/referentiels/${type}/${id}/desactivation`, {
            entiteId,
            method: 'POST',
            ifMatch: String(version ?? 1),
            corps: { dateEffet: dateEffetAujourdhui(), motif: 'Désactivation depuis l’interface' },
          });
          setMessage(`« ${libelle} » désactivé.`);
          charger();
        } catch (erreur: unknown) {
          setMessage(erreur instanceof ErreurApi ? erreur.message : 'Désactivation refusée.');
        }
      },
    });
  }

  const titreModal =
    modal === 'fournisseur'
      ? 'Nouveau fournisseur'
      : modal === 'marque'
        ? 'Nouvelle marque'
        : modal === 'modele'
          ? 'Nouveau modèle'
          : modal === 'editer-fournisseur'
            ? 'Modifier le fournisseur'
            : modal === 'editer-marque'
              ? 'Modifier la marque'
              : modal === 'editer-modele'
                ? 'Modifier le modèle'
                : modal === 'fiche-fournisseur'
                  ? 'Fiche fournisseur'
                  : modal === 'fusion-fournisseur'
                    ? 'Fusionner des fournisseurs'
                    : modal === 'fusion-marque'
                      ? 'Fusionner des marques'
                      : modal === 'fusion-modele'
                        ? 'Fusionner des modèles'
                        : '';

  const libelleCategorie = (id: string) =>
    categories.find((c) => c.id === id)?.libelle ?? categories.find((c) => c.id === id)?.code ?? id;

  return (
    <div className="contenu">
      {dialogue}
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Fournisseurs &amp; marques</h1>
            <p>Fournisseurs, marques et modèles partagés par le groupe.</p>
          </div>
          {peutGerer && (
            <BoutonIcone action="ajouter" avecLibelle libelle="Ajouter" onClick={ouvrirCreation} />
          )}
        </div>

        <div className="ak-card-body">
          <nav className="onglets">
            <button
              type="button"
              className={onglet === 'fournisseurs' ? 'actif' : undefined}
              onClick={() => {
                setOnglet('fournisseurs');
                setRecherche('');
              }}
            >
              Fournisseurs
            </button>
            <button
              type="button"
              className={onglet === 'marques' ? 'actif' : undefined}
              onClick={() => {
                setOnglet('marques');
                setRecherche('');
              }}
            >
              Marques
            </button>
            <button
              type="button"
              className={onglet === 'modeles' ? 'actif' : undefined}
              onClick={() => {
                setOnglet('modeles');
                setRecherche('');
              }}
            >
              Modèles
            </button>
          </nav>

          <div className="filtre-ligne" style={{ marginBottom: '0.75rem' }}>
            <input
              type="search"
              placeholder={
                onglet === 'fournisseurs'
                  ? 'Rechercher code, raison sociale, NIF…'
                  : onglet === 'marques'
                    ? 'Rechercher une marque…'
                    : 'Rechercher un modèle…'
              }
              value={recherche}
              onChange={(e) => setRecherche(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') charger();
              }}
            />
            {onglet === 'modeles' && (
              <select value={filtreMarqueId} onChange={(e) => setFiltreMarqueId(e.target.value)}>
                <option value="">Toutes les marques</option>
                {marques.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.libelle}
                  </option>
                ))}
              </select>
            )}
            <select
              value={filtreStatut}
              onChange={(e) => setFiltreStatut(e.target.value as 'ACTIF' | 'INACTIF' | '')}
              title="Statut"
            >
              <option value="ACTIF">Actifs</option>
              <option value="INACTIF">Inactifs (fusionnés)</option>
              <option value="">Tous</option>
            </select>
            <button type="button" onClick={() => charger()}>
              Filtrer
            </button>
          </div>

          <AlerteFlash message={message} />

          {onglet === 'fournisseurs' &&
            (fournisseurs.length === 0 ? (
              <div className="empty-state">
                <strong>Aucun fournisseur</strong>
                <span>Ajoutez un fournisseur pour les commandes et contrats.</span>
                {peutGerer && (
                  <BoutonIcone action="ajouter" avecLibelle libelle="Ajouter" onClick={ouvrirCreation} />
                )}
              </div>
            ) : (
              <div className="table-wrap">
                <table className="tableau tableau-hover org-table">
                  <thead>
                    <tr>
                      <th>Code</th>
                      <th>Raison sociale</th>
                      <th>Identifiant fiscal</th>
                      <th>Code tiers ERP</th>
                      <th>Statut</th>
                      <th className="col-actions">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {fournisseurs.map((f) => (
                      <tr key={f.id}>
                        <td>
                          <code className="org-code">{f.code}</code>
                        </td>
                        <td>
                          <strong className="org-libelle">{f.raisonSociale}</strong>
                          {f.contact ? <div className="etat">{f.contact}</div> : null}
                          {f.fusionneDansId ? (
                            <div className="etat">fusionné → {f.fusionneDansId.slice(0, 8)}…</div>
                          ) : null}
                        </td>
                        <td>{f.identifiantFiscal ?? <span className="etat">sans NIF</span>}</td>
                        <td>{f.codeTiersErp ?? <span className="etat">—</span>}</td>
                        <td>
                          <span
                            className={f.statut === 'ACTIF' ? 'badge-params badge-params-valides' : 'etat'}
                          >
                            {f.statut}
                          </span>
                        </td>
                        <td className="col-actions">
                          <div className="org-actions" role="group" aria-label={`Actions ${f.raisonSociale}`}>
                            <BoutonIcone action="voir" title="Fiche" onClick={() => ouvrirFiche(f)} />
                            {peutGerer && f.statut === 'ACTIF' && (
                              <BoutonIcone
                                action="modifier"
                                title="Modifier"
                                onClick={() => ouvrirEditionFournisseur(f)}
                              />
                            )}
                            {peutGerer && f.statut === 'ACTIF' && (
                              <BoutonIcone
                                action="supprimer"
                                title="Désactiver"
                                onClick={() =>
                                  demanderDesactivation('fournisseurs', f.id, f.version, f.raisonSociale)
                                }
                              />
                            )}
                            {peutFusionner && f.statut === 'ACTIF' && (
                              <BoutonIcone
                                action="rapprocher"
                                title="Fusionner dans…"
                                onClick={() => ouvrirFusion('fusion-fournisseur', f.id)}
                              />
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}

          {onglet === 'marques' &&
            (marques.length === 0 ? (
              <div className="empty-state">
                <strong>Aucune marque</strong>
                <span>Ajoutez une marque pour rattacher des modèles.</span>
                {peutGerer && (
                  <BoutonIcone action="ajouter" avecLibelle libelle="Ajouter" onClick={ouvrirCreation} />
                )}
              </div>
            ) : (
              <div className="table-wrap">
                <table className="tableau tableau-hover org-table">
                  <thead>
                    <tr>
                      <th>Libellé</th>
                      <th>Pays</th>
                      <th className="col-actions">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {marques.map((m) => (
                      <tr key={m.id}>
                        <td>
                          <strong className="org-libelle">{m.libelle}</strong>
                        </td>
                        <td>{m.pays ?? <span className="etat">—</span>}</td>
                        <td className="col-actions">
                          <div className="org-actions" role="group" aria-label={`Actions ${m.libelle}`}>
                            {peutGerer && m.statut === 'ACTIF' && (
                              <BoutonIcone
                                action="modifier"
                                title="Modifier"
                                onClick={() => ouvrirEditionMarque(m)}
                              />
                            )}
                            {peutGerer && m.statut === 'ACTIF' && (
                              <BoutonIcone
                                action="supprimer"
                                title="Désactiver"
                                onClick={() => demanderDesactivation('marques', m.id, m.version, m.libelle)}
                              />
                            )}
                            {peutFusionner && m.statut === 'ACTIF' && (
                              <BoutonIcone
                                action="rapprocher"
                                title="Fusionner dans…"
                                onClick={() => ouvrirFusion('fusion-marque', m.id)}
                              />
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}

          {onglet === 'modeles' &&
            (modeles.length === 0 ? (
              <div className="empty-state">
                <strong>Aucun modèle</strong>
                <span>
                  {filtreMarqueId
                    ? 'Aucun modèle pour cette marque — changez le filtre ou ajoutez-en un.'
                    : 'Ajoutez un modèle rattaché à une marque.'}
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
                      <th>Libellé</th>
                      <th>Marque</th>
                      <th>Catégories</th>
                      <th className="col-actions">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {modeles.map((m) => (
                      <tr key={m.id}>
                        <td>
                          <strong className="org-libelle">{m.libelle}</strong>
                          {m.caracteristiques ? (
                            <div className="etat">{m.caracteristiques.slice(0, 80)}</div>
                          ) : null}
                        </td>
                        <td>{marques.find((x) => x.id === m.marqueId)?.libelle ?? m.marqueId}</td>
                        <td>
                          {m.categorieIds?.length ? (
                            m.categorieIds.map(libelleCategorie).join(', ')
                          ) : (
                            <span className="etat">toutes</span>
                          )}
                        </td>
                        <td className="col-actions">
                          <div className="org-actions" role="group" aria-label={`Actions ${m.libelle}`}>
                            {peutGerer && m.statut === 'ACTIF' && (
                              <BoutonIcone
                                action="modifier"
                                title="Modifier"
                                onClick={() => ouvrirEditionModele(m)}
                              />
                            )}
                            {peutGerer && m.statut === 'ACTIF' && (
                              <BoutonIcone
                                action="supprimer"
                                title="Désactiver"
                                onClick={() => demanderDesactivation('modeles', m.id, m.version, m.libelle)}
                              />
                            )}
                            {peutFusionner && m.statut === 'ACTIF' && (
                              <BoutonIcone
                                action="rapprocher"
                                title="Fusionner dans…"
                                onClick={() => ouvrirFusion('fusion-modele', m.id)}
                              />
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
        </div>
      </div>

      <Modal ouvert={modal != null} onFermer={() => setModal(null)} titre={titreModal}>
        {(modal === 'fournisseur' || modal === 'editer-fournisseur') && (
          <form
            className="formulaire"
            onSubmit={(e) => {
              e.preventDefault();
              setMessage(null);
              if (modal === 'editer-fournisseur' && editionFournisseur) {
                void appeler<Fournisseur>(`/api/v1/referentiels/fournisseurs/${editionFournisseur.id}`, {
                  entiteId,
                  method: 'PATCH',
                  ifMatch: String(editionFournisseur.version ?? 1),
                  corps: corpsFournisseur(false),
                })
                  .then(() => {
                    setModal(null);
                    setEditionFournisseur(null);
                    setMessage('Fournisseur mis à jour.');
                    charger();
                  })
                  .catch((erreur: unknown) => {
                    setMessage(erreur instanceof Error ? erreur.message : 'Modification refusée.');
                  });
                return;
              }
              void creerFournisseur()
                .then(() => {
                  resetFormulaire();
                  setModal(null);
                  setMessage('Fournisseur créé.');
                  charger();
                })
                .catch(traiterErreurCreationFournisseur);
            }}
          >
            {modal === 'fournisseur' && (
              <label>
                Code
                <input
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  maxLength={20}
                  required
                />
              </label>
            )}
            <label>
              Raison sociale
              <input
                value={raisonSociale}
                onChange={(e) => setRaisonSociale(e.target.value)}
                maxLength={200}
                required
              />
            </label>
            <label>
              Identifiant fiscal (NIF)
              <input value={nif} onChange={(e) => setNif(e.target.value)} maxLength={30} />
            </label>
            <label>
              RCCM
              <input value={rccm} onChange={(e) => setRccm(e.target.value)} maxLength={40} />
            </label>
            <label>
              Adresse
              <input value={adresse} onChange={(e) => setAdresse(e.target.value)} maxLength={300} />
            </label>
            <label>
              Téléphone
              <input value={telephone} onChange={(e) => setTelephone(e.target.value)} maxLength={30} />
            </label>
            <label>
              E-mail
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={200} />
            </label>
            <label>
              Contact
              <input value={contact} onChange={(e) => setContact(e.target.value)} maxLength={150} />
            </label>
            <label>
              Code tiers ERP
              <input
                value={codeTiersErp}
                onChange={(e) => setCodeTiersErp(e.target.value)}
                maxLength={40}
                placeholder="Pour l’interface comptable"
              />
            </label>
            <div className="org-actions org-actions-modal">
              <BoutonIcone
                action={modal === 'editer-fournisseur' ? 'modifier' : 'ajouter'}
                avecLibelle
                libelle={modal === 'editer-fournisseur' ? 'Enregistrer' : 'Créer'}
                type="submit"
              />
            </div>
          </form>
        )}

        {(modal === 'marque' || modal === 'editer-marque') && (
          <form
            className="formulaire"
            onSubmit={(e) => {
              e.preventDefault();
              setMessage(null);
              const corps = {
                libelle: libelleMarque,
                ...(paysMarque ? { pays: paysMarque } : { pays: '' }),
              };
              if (modal === 'editer-marque' && editionMarque) {
                void appeler<Marque>(`/api/v1/referentiels/marques/${editionMarque.id}`, {
                  entiteId,
                  method: 'PATCH',
                  ifMatch: String(editionMarque.version ?? 1),
                  corps,
                })
                  .then(() => {
                    setModal(null);
                    setEditionMarque(null);
                    setMessage('Marque mise à jour.');
                    charger();
                  })
                  .catch((erreur: unknown) => {
                    setMessage(erreur instanceof Error ? erreur.message : 'Modification refusée.');
                  });
                return;
              }
              void appeler<Marque>('/api/v1/referentiels/marques', {
                entiteId,
                method: 'POST',
                corps: {
                  libelle: libelleMarque,
                  ...(paysMarque ? { pays: paysMarque } : {}),
                },
              })
                .then(() => {
                  setLibelleMarque('');
                  setPaysMarque('');
                  setModal(null);
                  setMessage('Marque créée.');
                  charger();
                })
                .catch((erreur: unknown) => {
                  setMessage(erreur instanceof Error ? erreur.message : 'Création refusée.');
                });
            }}
          >
            <label>
              Libellé
              <input
                value={libelleMarque}
                onChange={(e) => setLibelleMarque(e.target.value)}
                maxLength={100}
                required
              />
            </label>
            <label>
              Pays
              <select value={paysMarque} onChange={(e) => setPaysMarque(e.target.value)}>
                {PAYS.map((p) => (
                  <option key={p.code || 'none'} value={p.code}>
                    {p.libelle}
                  </option>
                ))}
              </select>
            </label>
            <div className="org-actions org-actions-modal">
              <BoutonIcone
                action={modal === 'editer-marque' ? 'modifier' : 'ajouter'}
                avecLibelle
                libelle={modal === 'editer-marque' ? 'Enregistrer' : 'Créer'}
                type="submit"
              />
            </div>
          </form>
        )}

        {(modal === 'modele' || modal === 'editer-modele') && (
          <form
            className="formulaire"
            onSubmit={(e) => {
              e.preventDefault();
              setMessage(null);
              const corps = {
                marqueId,
                libelle: libelleModele,
                categorieIds,
                ...(caracteristiques.trim()
                  ? { caracteristiques: caracteristiques.trim() }
                  : { caracteristiques: '' }),
              };
              if (modal === 'editer-modele' && editionModele) {
                void appeler<Modele>(`/api/v1/referentiels/modeles/${editionModele.id}`, {
                  entiteId,
                  method: 'PATCH',
                  ifMatch: String(editionModele.version ?? 1),
                  corps,
                })
                  .then(() => {
                    setModal(null);
                    setEditionModele(null);
                    setMessage('Modèle mis à jour.');
                    charger();
                  })
                  .catch((erreur: unknown) => {
                    setMessage(erreur instanceof Error ? erreur.message : 'Modification refusée.');
                  });
                return;
              }
              void appeler<Modele>('/api/v1/referentiels/modeles', {
                entiteId,
                method: 'POST',
                corps: {
                  marqueId,
                  libelle: libelleModele,
                  ...(categorieIds.length ? { categorieIds } : {}),
                  ...(caracteristiques.trim() ? { caracteristiques: caracteristiques.trim() } : {}),
                },
              })
                .then(() => {
                  setLibelleModele('');
                  setCaracteristiques('');
                  setCategorieIds([]);
                  setModal(null);
                  setMessage('Modèle créé.');
                  charger();
                })
                .catch((erreur: unknown) => {
                  setMessage(erreur instanceof Error ? erreur.message : 'Création refusée.');
                });
            }}
          >
            <label>
              Marque
              <select value={marqueId} onChange={(e) => setMarqueId(e.target.value)} required>
                {marques.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.libelle}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Libellé
              <input
                value={libelleModele}
                onChange={(e) => setLibelleModele(e.target.value)}
                maxLength={100}
                required
              />
            </label>
            <label>
              Caractéristiques
              <textarea
                value={caracteristiques}
                onChange={(e) => setCaracteristiques(e.target.value)}
                maxLength={2000}
                rows={3}
                placeholder="Optionnel — ex. processeur, taille écran…"
              />
            </label>
            <fieldset>
              <legend>Catégories admises (vide = toutes)</legend>
              {categoriesFeuille.length === 0 ? (
                <p className="etat">Aucune catégorie feuille — paramétrez d’abord la nomenclature.</p>
              ) : (
                <div className="org-check-list">
                  {categoriesFeuille.map((c) => (
                    <label key={c.id} className="org-check">
                      <input
                        type="checkbox"
                        checked={categorieIds.includes(c.id)}
                        onChange={() => basculerCategorie(c.id)}
                      />
                      <span>
                        {c.code} — {c.libelle}
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </fieldset>
            <div className="org-actions org-actions-modal">
              <BoutonIcone
                action={modal === 'editer-modele' ? 'modifier' : 'ajouter'}
                avecLibelle
                libelle={modal === 'editer-modele' ? 'Enregistrer' : 'Créer'}
                type="submit"
              />
            </div>
          </form>
        )}

        {modal === 'fiche-fournisseur' && (
          <div className="formulaire">
            {!fiche ? (
              <p className="etat">Chargement…</p>
            ) : (
              <>
                <p>
                  <strong>{fiche.raisonSociale}</strong> <code className="org-code">{fiche.code}</code>{' '}
                  <span className={fiche.statut === 'ACTIF' ? 'badge-params badge-params-valides' : 'etat'}>
                    {fiche.statut}
                  </span>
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
                    Biens fournis ({ficheBiens.length})
                  </button>
                  <button
                    type="button"
                    className={ongletFiche === 'contrats' ? 'actif' : undefined}
                    onClick={() => setOngletFiche('contrats')}
                  >
                    Contrats ({ficheContrats.length})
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
                      <dt>Identifiant fiscal</dt>
                      <dd>{fiche.identifiantFiscal ?? '—'}</dd>
                      <dt>RCCM</dt>
                      <dd>{fiche.rccm ?? '—'}</dd>
                      <dt>Adresse</dt>
                      <dd>{fiche.adresse ?? '—'}</dd>
                      <dt>Téléphone</dt>
                      <dd>{fiche.telephone ?? '—'}</dd>
                      <dt>E-mail</dt>
                      <dd>{fiche.email ?? '—'}</dd>
                      <dt>Contact</dt>
                      <dd>{fiche.contact ?? '—'}</dd>
                      <dt>Code tiers ERP</dt>
                      <dd>{fiche.codeTiersErp ?? '—'}</dd>
                      {fiche.fusionneDansId ? (
                        <>
                          <dt>Fusionné dans</dt>
                          <dd>{fiche.fusionneDansId}</dd>
                        </>
                      ) : null}
                    </dl>
                    {peutGerer && fiche.statut === 'ACTIF' && (
                      <div className="org-actions org-actions-modal">
                        <BoutonIcone
                          action="modifier"
                          avecLibelle
                          libelle="Modifier"
                          onClick={() => {
                            remplirFournisseur(fiche);
                            setModal('editer-fournisseur');
                          }}
                        />
                      </div>
                    )}
                  </>
                )}

                {ongletFiche === 'biens' && (
                  <div>
                    {ficheChargement ? (
                      <p className="etat">Chargement des biens et commandes…</p>
                    ) : (
                      <>
                        <h3 className="sous-titre-fiche">Biens rattachés</h3>
                        {ficheBiens.length === 0 ? (
                          <p className="etat">Aucun bien lié à ce fournisseur.</p>
                        ) : (
                          <ul className="liste-compacte">
                            {ficheBiens.map((b) => (
                              <li key={b.id}>
                                <code>{b.codeBien}</code> — {b.libelle}{' '}
                                <span className="etat">({b.statut})</span>
                              </li>
                            ))}
                          </ul>
                        )}
                        <h3 className="sous-titre-fiche">Commandes / marchés</h3>
                        {ficheCommandes.length === 0 ? (
                          <p className="etat">Aucune commande pour ce fournisseur.</p>
                        ) : (
                          <ul className="liste-compacte">
                            {ficheCommandes.map((c) => (
                              <li key={c.id}>
                                <code>{c.numero}</code> — {c.date} <span className="etat">({c.statut})</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </>
                    )}
                  </div>
                )}

                {ongletFiche === 'contrats' && (
                  <div>
                    {ficheChargement ? (
                      <p className="etat">Chargement des contrats…</p>
                    ) : ficheContrats.length === 0 ? (
                      <p className="etat">Aucun contrat lié à ce fournisseur.</p>
                    ) : (
                      <ul className="liste-compacte">
                        {ficheContrats.map((c) => (
                          <li key={c.id}>
                            <code>{c.numero}</code> — {c.type} · {c.dateDebut} → {c.dateFin}
                          </li>
                        ))}
                      </ul>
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
                    <p className="etat" style={{ gridColumn: '1 / -1' }}>
                      Historique détaillé non exposé dans cette tranche — les fusions restent tracées côté
                      audit serveur.
                    </p>
                  </dl>
                )}
              </>
            )}
          </div>
        )}

        {modal === 'fusion-fournisseur' && (
          <form
            className="formulaire"
            onSubmit={(e) => {
              e.preventDefault();
              const cible = fournisseurs.find((f) => f.id === cibleFusionId);
              if (!cible || !doublonFusionId || !motifFusion.trim()) return;
              setMessage(null);
              void executerFusion('/api/v1/referentiels/fournisseurs', cible.id, cible.version ?? 1)
                .then(() => {
                  setModal(null);
                  setMessage('Fournisseurs fusionnés — le doublon est désactivé.');
                  charger();
                })
                .catch((erreur: unknown) => {
                  setMessage(erreur instanceof Error ? erreur.message : 'Fusion refusée.');
                });
            }}
          >
            <p className="etat">
              Conservé :{' '}
              <strong>
                {fournisseurs.find((f) => f.id === cibleFusionId)?.raisonSociale ?? cibleFusionId}
              </strong>
            </p>
            <label>
              Doublon à fusionner (sera désactivé)
              <select value={doublonFusionId} onChange={(e) => setDoublonFusionId(e.target.value)} required>
                <option value="">Choisir…</option>
                {fournisseurs
                  .filter((f) => f.id !== cibleFusionId)
                  .map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.raisonSociale}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Motif
              <textarea
                value={motifFusion}
                onChange={(e) => setMotifFusion(e.target.value)}
                required
                minLength={3}
                rows={2}
              />
            </label>
            <div className="org-actions org-actions-modal">
              <BoutonIcone action="rapprocher" avecLibelle libelle="Fusionner" type="submit" />
            </div>
          </form>
        )}

        {modal === 'fusion-marque' && (
          <form
            className="formulaire"
            onSubmit={(e) => {
              e.preventDefault();
              const cible = marques.find((m) => m.id === cibleFusionId);
              if (!cible || !doublonFusionId || !motifFusion.trim()) return;
              setMessage(null);
              void executerFusion('/api/v1/referentiels/marques', cible.id, cible.version ?? 1)
                .then(() => {
                  setModal(null);
                  setMessage('Marques fusionnées — le doublon est désactivé.');
                  charger();
                })
                .catch((erreur: unknown) => {
                  setMessage(erreur instanceof Error ? erreur.message : 'Fusion refusée.');
                });
            }}
          >
            <p className="etat">
              Conservée :{' '}
              <strong>{marques.find((m) => m.id === cibleFusionId)?.libelle ?? cibleFusionId}</strong>
            </p>
            <label>
              Doublon à fusionner
              <select value={doublonFusionId} onChange={(e) => setDoublonFusionId(e.target.value)} required>
                <option value="">Choisir…</option>
                {marques
                  .filter((m) => m.id !== cibleFusionId)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.libelle}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Motif
              <textarea
                value={motifFusion}
                onChange={(e) => setMotifFusion(e.target.value)}
                required
                minLength={3}
                rows={2}
              />
            </label>
            <div className="org-actions org-actions-modal">
              <BoutonIcone action="rapprocher" avecLibelle libelle="Fusionner" type="submit" />
            </div>
          </form>
        )}

        {modal === 'fusion-modele' && (
          <form
            className="formulaire"
            onSubmit={(e) => {
              e.preventDefault();
              const cible = modeles.find((m) => m.id === cibleFusionId);
              if (!cible || !doublonFusionId || !motifFusion.trim()) return;
              setMessage(null);
              void executerFusion('/api/v1/referentiels/modeles', cible.id, cible.version ?? 1)
                .then(() => {
                  setModal(null);
                  setMessage('Modèles fusionnés — le doublon est désactivé.');
                  charger();
                })
                .catch((erreur: unknown) => {
                  setMessage(erreur instanceof Error ? erreur.message : 'Fusion refusée.');
                });
            }}
          >
            <p className="etat">
              Conservé :{' '}
              <strong>{modeles.find((m) => m.id === cibleFusionId)?.libelle ?? cibleFusionId}</strong>
            </p>
            <label>
              Doublon à fusionner
              <select value={doublonFusionId} onChange={(e) => setDoublonFusionId(e.target.value)} required>
                <option value="">Choisir…</option>
                {modeles
                  .filter((m) => m.id !== cibleFusionId)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.libelle} ({marques.find((x) => x.id === m.marqueId)?.libelle ?? m.marqueId})
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Motif
              <textarea
                value={motifFusion}
                onChange={(e) => setMotifFusion(e.target.value)}
                required
                minLength={3}
                rows={2}
              />
            </label>
            <div className="org-actions org-actions-modal">
              <BoutonIcone action="rapprocher" avecLibelle libelle="Fusionner" type="submit" />
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
