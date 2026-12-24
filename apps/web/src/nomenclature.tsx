import { useEffect, useMemo, useState } from 'react';

import { appeler, ErreurApi, type Categorie, type DefinitionAttribut, type PageCategorie } from './api.js';
import { useConfirmation } from './confirmation.js';
import { BoutonIcone, dateEffetAujourdhui } from './icones.js';
import { Modal } from './modal.js';
import {
  COMPTES_DOTATION,
  COMPTES_IMMOBILISATION,
  comptesLies,
  suggestionPourTypeBien,
} from './syscohada-comptes.js';

interface Proprietes {
  entiteId: string;
  peutGerer: boolean;
  peutGererAttributs: boolean;
  peutValiderParametres: boolean;
}

type ModalMode = 'categorie' | 'attributs' | 'attribut' | 'modifier' | 'parametres' | 'fiche' | null;
type NiveauCat = Categorie['niveau'];
type TypeBien = NonNullable<Categorie['typeBien']>;
type NatureBien = NonNullable<Categorie['natureParDefaut']>;
type GestionCat = NonNullable<Categorie['gestion']>;
type TypeEtiquette = NonNullable<Categorie['typeEtiquette']>;
type TypeAttribut = DefinitionAttribut['type'];
type MethodeAmortissement = NonNullable<
  NonNullable<Categorie['parametresComptables']>['planComptable']
>['methode'];
type CategorieVue = Categorie & { parametresHerites?: boolean };

const METHODES_AMORTISSEMENT: { code: MethodeAmortissement; libelle: string }[] = [
  { code: 'LINEAIRE', libelle: 'Linéaire' },
  { code: 'DEGRESSIF', libelle: 'Dégressif' },
  { code: 'UNITES_OEUVRE', libelle: 'Unités d’œuvre' },
  { code: 'NON_AMORTISSABLE', libelle: 'Non amortissable' },
];

const LIBELLE_STATUT_PARAMS: Record<string, string> = {
  A_SAISIR: 'À saisir',
  EN_ATTENTE_VALIDATION: 'En attente',
  VALIDES: 'Validés',
};

const ORDRE_NIVEAU: Record<NiveauCat, number> = {
  FAMILLE: 0,
  SOUS_FAMILLE: 1,
  CATEGORIE: 2,
};

const LIBELLE_NIVEAU: Record<NiveauCat, string> = {
  FAMILLE: 'Famille',
  SOUS_FAMILLE: 'Sous-famille',
  CATEGORIE: 'Catégorie',
};

const ENFANT_DE: Partial<Record<NiveauCat, NiveauCat>> = {
  FAMILLE: 'SOUS_FAMILLE',
  SOUS_FAMILLE: 'CATEGORIE',
};

const PARENT_ATTENDU: Record<Exclude<NiveauCat, 'FAMILLE'>, NiveauCat> = {
  SOUS_FAMILLE: 'FAMILLE',
  CATEGORIE: 'SOUS_FAMILLE',
};

const TYPES_BIEN: { code: TypeBien; libelle: string }[] = [
  { code: 'INFORMATIQUE', libelle: 'Informatique' },
  { code: 'MOBILIER', libelle: 'Mobilier' },
  { code: 'VEHICULE', libelle: 'Véhicule' },
  { code: 'IMMOBILIER', libelle: 'Immobilier' },
  { code: 'TECHNIQUE', libelle: 'Technique' },
  { code: 'INCORPOREL', libelle: 'Incorporel' },
];

const NATURES: { code: NatureBien; libelle: string }[] = [
  { code: 'IMMOBILISATION', libelle: 'Immobilisation' },
  { code: 'FAIBLE_VALEUR', libelle: 'Faible valeur' },
  { code: 'CONSOMMABLE', libelle: 'Consommable' },
];

const GESTIONS: { code: GestionCat; libelle: string }[] = [
  { code: 'UNITE', libelle: 'À l’unité' },
  { code: 'LOT', libelle: 'En lot' },
];

const TYPES_ETIQUETTE: { code: TypeEtiquette; libelle: string }[] = [
  { code: 'QR', libelle: 'QR' },
  { code: 'CODE_128', libelle: 'Code 128' },
  { code: 'LES_DEUX', libelle: 'QR + Code 128' },
];

const UNITES = ['UNITE', 'LOT', 'm²', 'ml', 'kg', 'heure', 'km'] as const;

const TYPES_ATTRIBUT: { code: TypeAttribut; libelle: string }[] = [
  { code: 'TEXTE', libelle: 'Texte' },
  { code: 'NOMBRE', libelle: 'Nombre' },
  { code: 'MONTANT', libelle: 'Montant' },
  { code: 'DATE', libelle: 'Date' },
  { code: 'BOOLEEN', libelle: 'Booléen' },
  { code: 'LISTE', libelle: 'Liste' },
];

/** Nomenclature, attributs et paramètres comptables (US-012, US-013) — arbre pliable. */
export function Nomenclature({ entiteId, peutGerer, peutGererAttributs, peutValiderParametres }: Proprietes) {
  const { demander, dialogue } = useConfirmation();
  const [categories, setCategories] = useState<CategorieVue[]>([]);
  const [selectionId, setSelectionId] = useState<string>('');
  const [attributs, setAttributs] = useState<DefinitionAttribut[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [modal, setModal] = useState<ModalMode>(null);
  const [edition, setEdition] = useState<CategorieVue | null>(null);
  const [code, setCode] = useState('');
  const [libelle, setLibelle] = useState('');
  const [parentId, setParentId] = useState('');
  const [niveauCible, setNiveauCible] = useState<NiveauCat>('FAMILLE');
  const [typeBien, setTypeBien] = useState<TypeBien>('INFORMATIQUE');
  const [natureParDefaut, setNatureParDefaut] = useState<NatureBien>('IMMOBILISATION');
  const [gestion, setGestion] = useState<GestionCat>('UNITE');
  const [unite, setUnite] = useState<string>('UNITE');
  const [typeEtiquette, setTypeEtiquette] = useState<TypeEtiquette>('QR');
  const [codeAttribut, setCodeAttribut] = useState('');
  const [libelleAttribut, setLibelleAttribut] = useState('');
  const [typeAttribut, setTypeAttribut] = useState<TypeAttribut>('TEXTE');
  const [obligatoireAttribut, setObligatoireAttribut] = useState(false);
  const [formatAttribut, setFormatAttribut] = useState('');
  const [valeursListeAttribut, setValeursListeAttribut] = useState('');
  const [filtrableAttribut, setFiltrableAttribut] = useState(true);
  const [ordreAttribut, setOrdreAttribut] = useState('0');
  const [ouverts, setOuverts] = useState<Set<string>>(() => new Set());
  const [seuilImmobilisation, setSeuilImmobilisation] = useState('300000.00');
  const [compteImmobilisation, setCompteImmobilisation] = useState('2441');
  const [compteAmortissement, setCompteAmortissement] = useState('28441');
  const [compteDotation, setCompteDotation] = useState('6812');
  const [compteDepreciation, setCompteDepreciation] = useState('29441');
  const [tvaRecuperable, setTvaRecuperable] = useState(true);
  const [methodeComptable, setMethodeComptable] = useState<MethodeAmortissement>('LINEAIRE');
  const [dureeMois, setDureeMois] = useState('36');
  const [planFiscalActif, setPlanFiscalActif] = useState(false);
  const [methodeFiscale, setMethodeFiscale] = useState<MethodeAmortissement>('LINEAIRE');
  const [dureeFiscaleMois, setDureeFiscaleMois] = useState('36');
  const [uniteOeuvre, setUniteOeuvre] = useState('');
  const [unitesTotales, setUnitesTotales] = useState('');
  const [dateEffetParams, setDateEffetParams] = useState(() => dateEffetAujourdhui());

  function chargerCategories() {
    return appeler<PageCategorie>('/api/v1/referentiels/categories?taille=200&statut=ACTIF', {
      entiteId,
    }).then((page) => {
      const donnees = page.donnees as CategorieVue[];
      setCategories(donnees);
      return donnees;
    });
  }

  function libelleParentHeritage(c: CategorieVue): string | null {
    if (!c.parametresHerites || !c.parentId) return null;
    const parent = categories.find((x) => x.id === c.parentId);
    return parent ? `${parent.code} — ${parent.libelle}` : 'parent';
  }

  useEffect(() => {
    let annule = false;
    setMessage(null);
    void chargerCategories().catch((erreur: unknown) => {
      if (!annule) {
        setMessage(erreur instanceof ErreurApi ? erreur.message : 'Impossible de charger la nomenclature.');
      }
    });
    return () => {
      annule = true;
    };
  }, [entiteId]);

  function chargerAttributs(categorieId: string) {
    return appeler<DefinitionAttribut[]>(`/api/v1/referentiels/categories/${categorieId}/attributs`, {
      entiteId,
    }).then((liste) => {
      setAttributs(liste);
      return liste;
    });
  }

  function ouvrirAttributs(c: Categorie) {
    setSelectionId(c.id);
    setAttributs([]);
    setModal('attributs');
    void chargerAttributs(c.id).catch((erreur: unknown) => {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Impossible de charger les attributs.');
    });
  }

  function appliquerSuggestionSyscohada(typeBienCat?: string | null) {
    const suggestion = suggestionPourTypeBien(typeBienCat);
    setCompteImmobilisation(suggestion.compteImmobilisation);
    setCompteAmortissement(suggestion.compteAmortissement);
    setCompteDotation(suggestion.compteDotation);
    setCompteDepreciation(suggestion.compteDepreciation);
    setMethodeComptable(suggestion.methode);
    setDureeMois(suggestion.dureeMois != null ? String(suggestion.dureeMois) : '');
  }

  function choisirCompteImmobilisation(code: string) {
    setCompteImmobilisation(code);
    const lies = comptesLies(code);
    setCompteAmortissement(lies.amortissement);
    setCompteDepreciation(lies.depreciation);
    if (lies.dotation) setCompteDotation(lies.dotation);
    if (code.startsWith('22')) {
      setMethodeComptable('NON_AMORTISSABLE');
      setDureeMois('');
    } else if (methodeComptable === 'NON_AMORTISSABLE') {
      setMethodeComptable('LINEAIRE');
      if (!dureeMois) setDureeMois('36');
    }
  }

  function prefillParametres(c: CategorieVue) {
    const source = c.parametresComptablesProposes ?? c.parametresComptables;
    const suggestion = suggestionPourTypeBien(c.typeBien);
    setSeuilImmobilisation(source?.seuilImmobilisation ?? '300000.00');
    setCompteImmobilisation(source?.compteImmobilisation ?? suggestion.compteImmobilisation);
    setCompteAmortissement(source?.compteAmortissement ?? suggestion.compteAmortissement);
    setCompteDotation(source?.compteDotation ?? suggestion.compteDotation);
    setCompteDepreciation(source?.compteDepreciation ?? suggestion.compteDepreciation);
    setTvaRecuperable(source?.tvaRecuperable ?? true);
    setMethodeComptable(source?.planComptable.methode ?? suggestion.methode);
    setDureeMois(
      source?.planComptable.dureeMois != null
        ? String(source.planComptable.dureeMois)
        : suggestion.dureeMois != null
          ? String(suggestion.dureeMois)
          : '',
    );
    setUniteOeuvre((source?.uniteOeuvre ?? '').toUpperCase());
    setUnitesTotales(source?.unitesTotales ?? '');
    if (source?.planFiscal) {
      setPlanFiscalActif(true);
      setMethodeFiscale(source.planFiscal.methode);
      setDureeFiscaleMois(source.planFiscal.dureeMois != null ? String(source.planFiscal.dureeMois) : '36');
    } else {
      setPlanFiscalActif(false);
      setMethodeFiscale('LINEAIRE');
      setDureeFiscaleMois('36');
    }
    setDateEffetParams(source?.dateEffet ?? dateEffetAujourdhui());
  }

  function ouvrirParametres(c: CategorieVue) {
    setSelectionId(c.id);
    setEdition(c);
    prefillParametres(c);
    setModal('parametres');
    void appeler<CategorieVue>(`/api/v1/referentiels/categories/${c.id}`, { entiteId })
      .then((fraiche) => {
        setEdition(fraiche);
        setCategories((liste) => liste.map((x) => (x.id === fraiche.id ? fraiche : x)));
        prefillParametres(fraiche);
      })
      .catch((erreur: unknown) => {
        setMessage(erreur instanceof ErreurApi ? erreur.message : 'Impossible de charger les paramètres.');
      });
  }

  function ouvrirFiche(c: CategorieVue) {
    setSelectionId(c.id);
    setEdition(c);
    setModal('fiche');
    void appeler<CategorieVue>(`/api/v1/referentiels/categories/${c.id}`, { entiteId })
      .then((fraiche) => {
        setEdition(fraiche);
        setCategories((liste) => liste.map((x) => (x.id === fraiche.id ? fraiche : x)));
      })
      .catch(() => undefined);
  }

  const afficherActions = peutGerer || peutGererAttributs || peutValiderParametres;

  const arbre = useMemo(() => construireArbre(categories), [categories]);
  const lignes = useMemo(() => filtrerLignesVisibles(arbre, ouverts), [arbre, ouverts]);
  const selection = categories.find((c) => c.id === selectionId) ?? null;

  const parentsPossibles = useMemo(() => {
    if (niveauCible === 'FAMILLE') return [];
    return categories.filter((c) => c.niveau === PARENT_ATTENDU[niveauCible]);
  }, [categories, niveauCible]);

  function basculer(id: string) {
    setOuverts((actuel) => {
      const suivant = new Set(actuel);
      if (suivant.has(id)) suivant.delete(id);
      else suivant.add(id);
      return suivant;
    });
  }

  function toutDeplier() {
    setOuverts(new Set(arbre.filter((n) => n.aEnfants).map((n) => n.categorie.id)));
  }

  function toutReplier() {
    setOuverts(new Set());
  }

  function choisirNiveau(niveau: NiveauCat, parentForce?: string) {
    setNiveauCible(niveau);
    if (niveau === 'FAMILLE') {
      setParentId('');
      return;
    }
    if (parentForce) {
      setParentId(parentForce);
      const parent = categories.find((c) => c.id === parentForce);
      if (parent?.typeBien) setTypeBien(parent.typeBien);
      if (parent?.natureParDefaut) setNatureParDefaut(parent.natureParDefaut);
      return;
    }
    const candidats = categories.filter((c) => c.niveau === PARENT_ATTENDU[niveau]);
    const premier = candidats[0];
    setParentId(premier?.id ?? '');
    if (premier?.typeBien) setTypeBien(premier.typeBien);
    if (premier?.natureParDefaut) setNatureParDefaut(premier.natureParDefaut);
  }

  function ouvrirCreation(parent?: Categorie) {
    setEdition(null);
    setCode('');
    setLibelle('');
    setTypeBien('INFORMATIQUE');
    setNatureParDefaut('IMMOBILISATION');
    setGestion('UNITE');
    setUnite('UNITE');
    setTypeEtiquette('QR');
    if (parent) {
      const enfant = ENFANT_DE[parent.niveau];
      if (!enfant) return;
      choisirNiveau(enfant, parent.id);
      setOuverts((actuel) => new Set(actuel).add(parent.id));
    } else if (categories.length === 0) {
      choisirNiveau('FAMILLE');
    } else {
      const derniereFamille = categories.find((c) => c.niveau === 'FAMILLE');
      choisirNiveau('FAMILLE');
      if (derniereFamille?.typeBien) setTypeBien(derniereFamille.typeBien);
    }
    setModal('categorie');
  }

  function ouvrirEdition(c: CategorieVue) {
    setEdition(c);
    setLibelle(c.libelle);
    setUnite(c.unite ?? 'UNITE');
    setTypeEtiquette(c.typeEtiquette ?? 'QR');
    setModal('modifier');
  }

  function desactiver(c: Categorie) {
    demander({
      titre: 'Confirmer la désactivation',
      message: `Désactiver « ${c.libelle} » ? Cette action est irréversible.`,
      libelleConfirmer: 'Désactiver',
      onConfirmer: async () => {
        setMessage(null);
        try {
          await appeler<Categorie>(`/api/v1/referentiels/categories/${c.id}/desactivation`, {
            entiteId,
            method: 'POST',
            ifMatch: String(c.version ?? 1),
            corps: { dateEffet: dateEffetAujourdhui(), motif: 'Désactivation depuis l’interface' },
          });
          setMessage(`« ${c.libelle} » désactivé.`);
          const donnees = await chargerCategories();
          if (selectionId === c.id) {
            setSelectionId(donnees[0]?.id ?? '');
          }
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
            <h1>Catégories de biens</h1>
            <p>Les types de biens, du plus large au plus précis : famille, sous-famille, catégorie.</p>
          </div>
          {peutGerer && (
            <BoutonIcone action="ajouter" avecLibelle libelle="Ajouter" onClick={() => ouvrirCreation()} />
          )}
        </div>

        <div className="ak-card-body">
          {message && (
            <p className={/refus|impossible|doublon|utilisé/i.test(message) ? 'alerte' : 'message'}>
              {message}
            </p>
          )}

          {arbre.length === 0 ? (
            <div className="empty-state">
              <strong>Aucune catégorie</strong>
              <span>Commencez par une famille, par exemple « Informatique ».</span>
              {peutGerer && (
                <BoutonIcone
                  action="ajouter"
                  avecLibelle
                  libelle="Créer la famille"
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
                      <th>Paramètres</th>
                      {afficherActions ? <th className="col-actions">Actions</th> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {lignes.map(({ categorie: c, profondeur, aEnfants }) => {
                      const ouvert = ouverts.has(c.id);
                      return (
                        <tr
                          key={c.id}
                          data-niveau={c.niveau}
                          className={aEnfants ? (ouvert ? 'org-noeud-ouvert' : 'org-noeud-ferme') : undefined}
                        >
                          <td>
                            <div className="org-arbre-cell" style={{ paddingLeft: `${profondeur * 1.1}rem` }}>
                              {aEnfants ? (
                                <button
                                  type="button"
                                  className="org-arbre-toggle"
                                  aria-expanded={ouvert}
                                  aria-label={ouvert ? `Replier ${c.libelle}` : `Déplier ${c.libelle}`}
                                  onClick={(ev) => {
                                    ev.stopPropagation();
                                    basculer(c.id);
                                  }}
                                >
                                  <Chevron ouvert={ouvert} />
                                </button>
                              ) : (
                                <span className="org-arbre-toggle-spacer" aria-hidden />
                              )}
                              <code className="org-code">{c.code}</code>
                            </div>
                          </td>
                          <td>
                            <strong className="org-libelle">{c.libelle}</strong>
                          </td>
                          <td>
                            <button
                              type="button"
                              className="lien-silencieux"
                              onClick={() => ouvrirFiche(c)}
                              title="Fiche catégorie"
                            >
                              <span className={`badge badge-niveau badge-cat-${c.niveau.toLowerCase()}`}>
                                {LIBELLE_NIVEAU[c.niveau]}
                              </span>
                              {c.utilisable ? <span className="etat"> · utilisable</span> : null}
                            </button>
                          </td>
                          <td>
                            <button
                              type="button"
                              className={`badge badge-params badge-params-${(c.statutParametresComptables ?? 'A_SAISIR').toLowerCase()} lien-silencieux`}
                              title="Paramètres comptables"
                              onClick={() => ouvrirParametres(c)}
                            >
                              {LIBELLE_STATUT_PARAMS[c.statutParametresComptables ?? 'A_SAISIR'] ??
                                c.statutParametresComptables}
                              {c.parametresHerites ? ' · hérité' : ''}
                            </button>
                          </td>
                          {afficherActions ? (
                            <td className="col-actions">
                              <div className="org-actions" role="group" aria-label={`Actions ${c.libelle}`}>
                                {peutGerer && ENFANT_DE[c.niveau] ? (
                                  <BoutonIcone
                                    action="ajouter"
                                    title={`Ajouter une ${LIBELLE_NIVEAU[ENFANT_DE[c.niveau]!].toLowerCase()}`}
                                    onClick={() => ouvrirCreation(c)}
                                  />
                                ) : peutGerer ? (
                                  <span className="org-action-spacer" aria-hidden />
                                ) : null}
                                <BoutonIcone
                                  action="voir"
                                  avecLibelle
                                  libelle="Attributs"
                                  title="Voir / gérer les attributs"
                                  onClick={() => ouvrirAttributs(c)}
                                />
                                <BoutonIcone
                                  action="comptabilite"
                                  title="Paramètres comptables SYSCOHADA"
                                  onClick={() => ouvrirParametres(c)}
                                />
                                {peutGerer ? (
                                  <>
                                    <BoutonIcone
                                      action="modifier"
                                      title="Modifier"
                                      onClick={() => ouvrirEdition(c)}
                                    />
                                    <BoutonIcone
                                      action="supprimer"
                                      title="Désactiver"
                                      onClick={() => desactiver(c)}
                                    />
                                  </>
                                ) : null}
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
        ouvert={modal === 'parametres' && edition !== null}
        onFermer={() => setModal(null)}
        titre="Paramètres comptables"
        sousTitre={
          edition
            ? `${edition.code} — ${edition.libelle} · ${LIBELLE_STATUT_PARAMS[edition.statutParametresComptables ?? 'A_SAISIR'] ?? ''}`
            : undefined
        }
        largeur="lg"
      >
        {edition && (
          <form
            className="formulaire"
            onSubmit={(e) => {
              e.preventDefault();
              if (!peutGerer) return;
              setMessage(null);
              const duree = Number(dureeMois);
              void appeler<Categorie>(`/api/v1/referentiels/categories/${edition.id}/parametres-comptables`, {
                entiteId,
                method: 'POST',
                ifMatch: String(edition.version ?? 1),
                corps: {
                  seuilImmobilisation: seuilImmobilisation.trim(),
                  devise: 'XOF',
                  compteImmobilisation: compteImmobilisation.trim(),
                  ...(methodeComptable !== 'NON_AMORTISSABLE' && compteAmortissement.trim()
                    ? { compteAmortissement: compteAmortissement.trim() }
                    : {}),
                  ...(methodeComptable !== 'NON_AMORTISSABLE' && compteDotation.trim()
                    ? { compteDotation: compteDotation.trim() }
                    : {}),
                  ...(compteDepreciation.trim() ? { compteDepreciation: compteDepreciation.trim() } : {}),
                  tvaRecuperable,
                  planComptable: {
                    methode: methodeComptable,
                    ...(methodeComptable === 'NON_AMORTISSABLE' || !Number.isFinite(duree) || duree <= 0
                      ? {}
                      : { dureeMois: duree }),
                  },
                  ...(planFiscalActif
                    ? {
                        planFiscal: {
                          methode: methodeFiscale,
                          ...(methodeFiscale === 'NON_AMORTISSABLE' ||
                          !Number.isFinite(Number(dureeFiscaleMois)) ||
                          Number(dureeFiscaleMois) <= 0
                            ? {}
                            : { dureeMois: Number(dureeFiscaleMois) }),
                        },
                      }
                    : {}),
                  ...((methodeComptable === 'UNITES_OEUVRE' ||
                    (planFiscalActif && methodeFiscale === 'UNITES_OEUVRE')) &&
                  uniteOeuvre.trim()
                    ? {
                        uniteOeuvre: uniteOeuvre.trim(),
                        unitesTotales: unitesTotales.replace(/\s/g, '').replace(',', '.'),
                      }
                    : {}),
                  dateEffet: dateEffetParams,
                },
              })
                .then(async (maj) => {
                  setEdition(maj);
                  setMessage('Paramètres soumis — en attente de validation DAF.');
                  await chargerCategories();
                  setModal('parametres');
                  prefillParametres(maj);
                })
                .catch((erreur: unknown) => {
                  setMessage(erreur instanceof ErreurApi ? erreur.message : 'Soumission refusée.');
                });
            }}
          >
            {message && (
              <p
                className={
                  /refus|impossible|séparation|obligatoire|invalide/i.test(message) ? 'alerte' : 'message'
                }
              >
                {message}
              </p>
            )}
            {edition.statutParametresComptables === 'EN_ATTENTE_VALIDATION' && (
              <p className="message">
                Des paramètres sont en attente de validation
                {peutValiderParametres
                  ? ' — vous pouvez les valider ci-dessous (compte DAF distinct de l’auteur).'
                  : ' — connectez-vous avec un compte Directeur financier (ex. m.ouedraogo) pour valider.'}
              </p>
            )}
            {edition.statutParametresComptables === 'VALIDES' && edition.parametresComptables && (
              <p className="etat">
                Paramètres validés en vigueur (seuil {edition.parametresComptables.seuilImmobilisation}{' '}
                {edition.parametresComptables.devise}
                {edition.parametresComptables.compteImmobilisation
                  ? ` · cpt ${edition.parametresComptables.compteImmobilisation}`
                  : ''}
                ). Une nouvelle soumission remplacera la proposition en attente.
              </p>
            )}
            <p className="etat">
              Plan SYSCOHADA révisé (OHADA) — catalogue d’aide. Adaptez au plan de comptes de votre société
              avant validation DAF.
            </p>
            {edition.parametresHerites && (
              <p className="message">
                Paramètres hérités de {libelleParentHeritage(edition) ?? 'la branche supérieure'}.
                {peutGerer ? ' Utilisez « Surcharger » pour poser une proposition locale.' : ''}
              </p>
            )}
            {peutGerer && (
              <div className="org-attributs-toolbar">
                <button
                  type="button"
                  className="lien-silencieux"
                  onClick={() => appliquerSuggestionSyscohada(edition.typeBien)}
                >
                  Appliquer suggestion {edition.typeBien ?? 'type de bien'}
                </button>
                {edition.parametresHerites && (
                  <>
                    <span className="org-arbre-sep" aria-hidden>
                      ·
                    </span>
                    <button
                      type="button"
                      className="lien-silencieux"
                      onClick={() => {
                        prefillParametres({ ...edition, parametresHerites: false });
                        setMessage('Formulaire prêt à surcharger — soumettez pour créer une version locale.');
                      }}
                    >
                      Surcharger
                    </button>
                  </>
                )}
              </div>
            )}
            <label>
              Seuil d’immobilisation (XOF)
              <input
                value={seuilImmobilisation}
                onChange={(e) => setSeuilImmobilisation(e.target.value)}
                required
                disabled={!peutGerer}
                placeholder="300000.00"
              />
            </label>
            <label>
              Compte immobilisation (classe 2)
              <select
                value={compteImmobilisation}
                onChange={(e) => choisirCompteImmobilisation(e.target.value)}
                required
                disabled={!peutGerer}
              >
                {!COMPTES_IMMOBILISATION.some((c) => c.code === compteImmobilisation) &&
                  compteImmobilisation && (
                    <option value={compteImmobilisation}>{compteImmobilisation} (hors catalogue)</option>
                  )}
                {COMPTES_IMMOBILISATION.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} — {c.libelle}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Compte amortissement (classe 28)
              <input
                value={compteAmortissement}
                onChange={(e) => setCompteAmortissement(e.target.value)}
                required={methodeComptable !== 'NON_AMORTISSABLE'}
                disabled={!peutGerer || methodeComptable === 'NON_AMORTISSABLE'}
                placeholder="28441"
              />
            </label>
            <label>
              Compte de dotation (classe 68)
              <select
                value={compteDotation}
                onChange={(e) => setCompteDotation(e.target.value)}
                disabled={!peutGerer || methodeComptable === 'NON_AMORTISSABLE'}
              >
                <option value="">—</option>
                {!COMPTES_DOTATION.some((c) => c.code === compteDotation) && compteDotation && (
                  <option value={compteDotation}>{compteDotation} (hors catalogue)</option>
                )}
                {COMPTES_DOTATION.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} — {c.libelle}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Compte de dépréciation (classe 29, optionnel)
              <input
                value={compteDepreciation}
                onChange={(e) => setCompteDepreciation(e.target.value)}
                disabled={!peutGerer}
                placeholder="29441"
              />
            </label>
            <label>
              <input
                type="checkbox"
                checked={tvaRecuperable}
                onChange={(e) => setTvaRecuperable(e.target.checked)}
                disabled={!peutGerer}
              />
              TVA récupérable sur achat (sinon capitalisée dans la valeur d’origine)
            </label>
            <label>
              Méthode comptable
              <select
                value={methodeComptable}
                onChange={(e) => setMethodeComptable(e.target.value as MethodeAmortissement)}
                disabled={!peutGerer}
                required
              >
                {METHODES_AMORTISSEMENT.map((m) => (
                  <option key={m.code} value={m.code}>
                    {m.libelle}
                  </option>
                ))}
              </select>
            </label>
            {methodeComptable !== 'NON_AMORTISSABLE' && (
              <label>
                Durée d’utilité comptable (mois)
                <input
                  type="number"
                  min={1}
                  value={dureeMois}
                  onChange={(e) => setDureeMois(e.target.value)}
                  required
                  disabled={!peutGerer}
                />
              </label>
            )}
            {methodeComptable === 'UNITES_OEUVRE' && (
              <label>
                Unité d’œuvre
                <select
                  value={uniteOeuvre}
                  onChange={(e) => setUniteOeuvre(e.target.value)}
                  required
                  disabled={!peutGerer}
                >
                  <option value="">Choisir…</option>
                  <option value="KM">Kilomètres parcourus</option>
                  <option value="HEURE">Heures de fonctionnement</option>
                  <option value="CYCLE">Cycles</option>
                  <option value="UNITE">Unités produites</option>
                </select>
              </label>
            )}
            {methodeComptable === 'UNITES_OEUVRE' && (
              <label>
                Unités attendues sur la vie d’un bien (ex. 300 000 km)
                <input
                  inputMode="decimal"
                  value={unitesTotales}
                  onChange={(e) => setUnitesTotales(e.target.value)}
                  required
                  disabled={!peutGerer}
                />
              </label>
            )}
            <label className="org-check">
              <input
                type="checkbox"
                checked={planFiscalActif}
                onChange={(e) => setPlanFiscalActif(e.target.checked)}
                disabled={!peutGerer}
              />
              Activer un plan fiscal distinct
            </label>
            {planFiscalActif && (
              <>
                <label>
                  Méthode fiscale
                  <select
                    value={methodeFiscale}
                    onChange={(e) => setMethodeFiscale(e.target.value as MethodeAmortissement)}
                    disabled={!peutGerer}
                    required
                  >
                    {METHODES_AMORTISSEMENT.map((m) => (
                      <option key={m.code} value={m.code}>
                        {m.libelle}
                      </option>
                    ))}
                  </select>
                </label>
                {methodeFiscale !== 'NON_AMORTISSABLE' && (
                  <label>
                    Durée fiscale (mois)
                    <input
                      type="number"
                      min={1}
                      value={dureeFiscaleMois}
                      onChange={(e) => setDureeFiscaleMois(e.target.value)}
                      required
                      disabled={!peutGerer}
                    />
                  </label>
                )}
                <p className="etat">
                  Coefficient dégressif : table DAF (Q-05) — saisir / valider via API{' '}
                  <code>/tables-coefficients-degressifs</code> ou seed{' '}
                  <code>seed-coefficients-degressifs-demo.sql</code>.
                </p>
              </>
            )}
            <label>
              Date d’effet
              <input
                type="date"
                value={dateEffetParams}
                onChange={(e) => setDateEffetParams(e.target.value)}
                required
                disabled={!peutGerer}
              />
            </label>
            <div className="org-actions org-actions-modal">
              {peutGerer && <BoutonIcone action="ajouter" avecLibelle libelle="Soumettre" type="submit" />}
              {peutValiderParametres && edition.statutParametresComptables === 'EN_ATTENTE_VALIDATION' && (
                <BoutonIcone
                  action="valider"
                  avecLibelle
                  libelle="Valider"
                  type="button"
                  onClick={() => {
                    setMessage(null);
                    void appeler<Categorie>(
                      `/api/v1/referentiels/categories/${edition.id}/parametres-comptables/validation`,
                      {
                        entiteId,
                        method: 'POST',
                        ifMatch: String(edition.version ?? 1),
                        corps: { commentaire: 'Validation depuis l’interface' },
                      },
                    )
                      .then(async (maj) => {
                        setEdition(maj);
                        setMessage('Paramètres comptables validés — catégorie utilisable.');
                        await chargerCategories();
                      })
                      .catch((erreur: unknown) => {
                        setMessage(erreur instanceof ErreurApi ? erreur.message : 'Validation refusée.');
                      });
                  }}
                />
              )}
            </div>
          </form>
        )}
      </Modal>

      <Modal
        ouvert={modal === 'attributs'}
        onFermer={() => setModal(null)}
        titre="Attributs"
        sousTitre={selection ? `${selection.code} — ${selection.libelle}` : undefined}
        largeur="lg"
      >
        <div className="org-attributs-modal">
          {peutGererAttributs && (
            <div className="org-attributs-toolbar">
              <BoutonIcone
                action="ajouter"
                avecLibelle
                libelle="Nouvel attribut"
                onClick={() => {
                  setCodeAttribut('');
                  setLibelleAttribut('');
                  setTypeAttribut('TEXTE');
                  setObligatoireAttribut(false);
                  setFormatAttribut('');
                  setValeursListeAttribut('');
                  setFiltrableAttribut(true);
                  setOrdreAttribut('0');
                  setModal('attribut');
                }}
              />
            </div>
          )}
          {attributs.length === 0 ? (
            <div className="empty-state">
              <strong>Aucun attribut</strong>
              <span>Ajoutez un attribut dynamique sur cette branche.</span>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="tableau tableau-hover org-table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Libellé</th>
                    <th>Type</th>
                    <th>Portée</th>
                    {peutGererAttributs ? <th className="col-actions">Actions</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {attributs.map((a) => (
                    <tr key={a.id}>
                      <td>
                        <code>{a.code}</code>
                      </td>
                      <td>
                        <strong className="org-libelle">{a.libelle}</strong>
                      </td>
                      <td>
                        <span className="badge">{a.type}</span>
                      </td>
                      <td>
                        <span className="etat">
                          {a.heritee ? 'Hérité' : 'Local'}
                          {a.obligatoire ? ' · obligatoire' : ''}
                          {a.filtrable ? ' · filtrable' : ''}
                        </span>
                      </td>
                      {peutGererAttributs ? (
                        <td className="col-actions">
                          {!a.heritee ? (
                            <BoutonIcone
                              action="supprimer"
                              title="Désactiver"
                              onClick={() => {
                                demander({
                                  titre: 'Désactiver l’attribut',
                                  message: `Désactiver « ${a.libelle} » ? Les valeurs existantes restent consultables.`,
                                  libelleConfirmer: 'Désactiver',
                                  onConfirmer: async () => {
                                    try {
                                      await appeler(
                                        `/api/v1/referentiels/categories/${selectionId}/attributs/${a.id}/desactivation`,
                                        {
                                          entiteId,
                                          method: 'POST',
                                          ifMatch: String(a.version ?? 1),
                                          corps: {},
                                        },
                                      );
                                      setMessage(`Attribut « ${a.libelle} » désactivé.`);
                                      await chargerAttributs(selectionId);
                                    } catch (erreur: unknown) {
                                      setMessage(
                                        erreur instanceof ErreurApi
                                          ? erreur.message
                                          : 'Désactivation refusée.',
                                      );
                                    }
                                  },
                                });
                              }}
                            />
                          ) : (
                            <span className="etat">hérité</span>
                          )}
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Modal>

      <Modal
        ouvert={modal === 'categorie'}
        onFermer={() => setModal(null)}
        titre="Ajouter une catégorie"
        sousTitre={`Niveau ${LIBELLE_NIVEAU[niveauCible]}`}
      >
        <form
          className="formulaire"
          onSubmit={(e) => {
            e.preventDefault();
            setMessage(null);
            if (niveauCible !== 'FAMILLE' && !parentId) {
              setMessage('Choisissez le parent de rattachement.');
              return;
            }
            void appeler<Categorie>('/api/v1/referentiels/categories', {
              entiteId,
              method: 'POST',
              corps: {
                code: code.trim().toUpperCase(),
                libelle: libelle.trim(),
                niveau: niveauCible,
                gestion,
                unite,
                typeEtiquette,
                ...(parentId ? { parentId } : {}),
                ...(niveauCible === 'FAMILLE' ? { typeBien, natureParDefaut } : {}),
              },
            })
              .then(async (creee) => {
                setCode('');
                setLibelle('');
                setModal(null);
                setMessage('Catégorie créée.');
                if (parentId) {
                  setOuverts((actuel) => new Set(actuel).add(parentId));
                }
                await chargerCategories();
                setSelectionId(creee.id);
              })
              .catch((erreur: unknown) => {
                setMessage(erreur instanceof Error ? erreur.message : 'Création refusée.');
              });
          }}
        >
          <label>
            Niveau
            <select value={niveauCible} onChange={(e) => choisirNiveau(e.target.value as NiveauCat)}>
              <option value="FAMILLE">Famille</option>
              <option value="SOUS_FAMILLE">Sous-famille</option>
              <option value="CATEGORIE">Catégorie</option>
            </select>
          </label>
          <label>
            Code
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              maxLength={10}
              required
              placeholder={
                niveauCible === 'FAMILLE'
                  ? 'ex. INFO'
                  : niveauCible === 'SOUS_FAMILLE'
                    ? 'ex. PC'
                    : 'ex. LAPTOP'
              }
            />
          </label>
          <label>
            Libellé
            <input
              value={libelle}
              onChange={(e) => setLibelle(e.target.value)}
              maxLength={150}
              required
              placeholder={
                niveauCible === 'FAMILLE'
                  ? 'Informatique'
                  : niveauCible === 'SOUS_FAMILLE'
                    ? 'Ordinateurs'
                    : 'Portable'
              }
            />
          </label>
          {niveauCible === 'FAMILLE' && (
            <>
              <label>
                Type de bien
                <select value={typeBien} onChange={(e) => setTypeBien(e.target.value as TypeBien)} required>
                  {TYPES_BIEN.map((t) => (
                    <option key={t.code} value={t.code}>
                      {t.libelle}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Nature par défaut
                <select
                  value={natureParDefaut}
                  onChange={(e) => setNatureParDefaut(e.target.value as NatureBien)}
                  required
                >
                  {NATURES.map((n) => (
                    <option key={n.code} value={n.code}>
                      {n.libelle}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
          {niveauCible !== 'FAMILLE' && (
            <label>
              Rattaché à
              <select
                value={parentId}
                onChange={(e) => {
                  setParentId(e.target.value);
                  const parent = categories.find((c) => c.id === e.target.value);
                  if (parent?.typeBien) setTypeBien(parent.typeBien);
                  if (parent?.natureParDefaut) setNatureParDefaut(parent.natureParDefaut);
                }}
                required
                disabled={parentsPossibles.length === 0}
              >
                {parentsPossibles.length === 0 ? (
                  <option value="">
                    Aucun parent — créez d’abord une{' '}
                    {LIBELLE_NIVEAU[PARENT_ATTENDU[niveauCible]].toLowerCase()}
                  </option>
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
          <label>
            Gestion
            <select value={gestion} onChange={(e) => setGestion(e.target.value as GestionCat)} required>
              {GESTIONS.map((g) => (
                <option key={g.code} value={g.code}>
                  {g.libelle}
                </option>
              ))}
            </select>
          </label>
          <label>
            Unité
            <select value={unite} onChange={(e) => setUnite(e.target.value)} required>
              {UNITES.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </label>
          <label>
            Type d’étiquette
            <select
              value={typeEtiquette}
              onChange={(e) => setTypeEtiquette(e.target.value as TypeEtiquette)}
              required
            >
              {TYPES_ETIQUETTE.map((t) => (
                <option key={t.code} value={t.code}>
                  {t.libelle}
                </option>
              ))}
            </select>
          </label>
          {niveauCible === 'FAMILLE' && (
            <p className="etat">
              La famille est la racine : type et nature seront hérités par les niveaux inférieurs.
            </p>
          )}
          {niveauCible !== 'FAMILLE' && parentId && (
            <p className="etat">
              Type / nature hérités du parent (
              {TYPES_BIEN.find((t) => t.code === typeBien)?.libelle ?? typeBien} ·{' '}
              {NATURES.find((n) => n.code === natureParDefaut)?.libelle ?? natureParDefaut}).
            </p>
          )}
          <div className="org-actions org-actions-modal">
            <BoutonIcone action="ajouter" avecLibelle libelle="Créer" type="submit" />
          </div>
        </form>
      </Modal>

      <Modal
        ouvert={modal === 'modifier'}
        onFermer={() => setModal(null)}
        titre="Modifier la catégorie"
        sousTitre={edition ? `${LIBELLE_NIVEAU[edition.niveau]} · ${edition.code}` : undefined}
      >
        <form
          className="formulaire"
          onSubmit={(e) => {
            e.preventDefault();
            if (!edition) return;
            setMessage(null);
            void appeler<Categorie>(`/api/v1/referentiels/categories/${edition.id}`, {
              entiteId,
              method: 'PATCH',
              ifMatch: String(edition.version ?? 1),
              contentType: 'application/merge-patch+json',
              corps: { libelle, unite, typeEtiquette },
            })
              .then(async () => {
                setModal(null);
                setEdition(null);
                setMessage('Catégorie mise à jour.');
                await chargerCategories();
              })
              .catch((erreur: unknown) => {
                setMessage(erreur instanceof Error ? erreur.message : 'Modification refusée.');
              });
          }}
        >
          <label>
            Libellé
            <input value={libelle} onChange={(e) => setLibelle(e.target.value)} maxLength={150} required />
          </label>
          <label>
            Unité
            <select value={unite} onChange={(e) => setUnite(e.target.value)} required>
              {UNITES.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </label>
          <label>
            Type d’étiquette
            <select
              value={typeEtiquette}
              onChange={(e) => setTypeEtiquette(e.target.value as TypeEtiquette)}
              required
            >
              {TYPES_ETIQUETTE.map((t) => (
                <option key={t.code} value={t.code}>
                  {t.libelle}
                </option>
              ))}
            </select>
          </label>
          <div className="org-actions org-actions-modal">
            <BoutonIcone action="modifier" avecLibelle libelle="Enregistrer" type="submit" />
          </div>
        </form>
      </Modal>

      <Modal
        ouvert={modal === 'fiche' && edition !== null}
        onFermer={() => setModal(null)}
        titre="Fiche catégorie"
        sousTitre={edition ? `${edition.code} — ${edition.libelle}` : undefined}
        largeur="lg"
      >
        {edition && (
          <div className="org-attributs-modal">
            <p>
              <strong>Niveau :</strong> {LIBELLE_NIVEAU[edition.niveau]}
              {' · '}
              <strong>Type :</strong>{' '}
              {TYPES_BIEN.find((t) => t.code === edition.typeBien)?.libelle ?? edition.typeBien ?? '—'}
              {' · '}
              <strong>Nature :</strong>{' '}
              {NATURES.find((n) => n.code === edition.natureParDefaut)?.libelle ??
                edition.natureParDefaut ??
                '—'}
            </p>
            <p>
              <strong>Gestion :</strong>{' '}
              {GESTIONS.find((g) => g.code === edition.gestion)?.libelle ?? edition.gestion ?? '—'}
              {' · '}
              <strong>Unité :</strong> {edition.unite ?? '—'}
              {' · '}
              <strong>Étiquette :</strong>{' '}
              {TYPES_ETIQUETTE.find((t) => t.code === edition.typeEtiquette)?.libelle ??
                edition.typeEtiquette ??
                '—'}
            </p>
            <p>
              <strong>Paramètres :</strong>{' '}
              {LIBELLE_STATUT_PARAMS[edition.statutParametresComptables ?? 'A_SAISIR']}
              {edition.parametresHerites ? ` (hérité de ${libelleParentHeritage(edition) ?? 'parent'})` : ''}
              {' · '}
              <strong>Utilisable :</strong> {edition.utilisable ? 'oui' : 'non'}
            </p>
            <h3>Historique</h3>
            <p className="etat">
              Créé le {edition.creeLe ? new Date(edition.creeLe).toLocaleString('fr-FR') : '—'}
              {edition.modifieLe
                ? ` · Modifié le ${new Date(edition.modifieLe).toLocaleString('fr-FR')}`
                : ' · Aucune modification'}
            </p>
            <p className="etat">
              Piste d’audit détaillée : journal système (création / modification / paramètres).
            </p>
            <div className="org-actions org-actions-modal">
              <BoutonIcone
                action="comptabilite"
                avecLibelle
                libelle="Paramètres"
                onClick={() => ouvrirParametres(edition)}
              />
              <BoutonIcone
                action="voir"
                avecLibelle
                libelle="Attributs"
                onClick={() => ouvrirAttributs(edition)}
              />
              {peutGerer && (
                <BoutonIcone
                  action="modifier"
                  avecLibelle
                  libelle="Modifier"
                  onClick={() => ouvrirEdition(edition)}
                />
              )}
            </div>
          </div>
        )}
      </Modal>

      <Modal
        ouvert={modal === 'attribut'}
        onFermer={() => setModal('attributs')}
        titre="Nouvel attribut"
        sousTitre={selection ? `Sur ${selection.code} — ${selection.libelle}` : undefined}
      >
        <form
          className="formulaire"
          onSubmit={(e) => {
            e.preventDefault();
            if (!selectionId) return;
            setMessage(null);
            if (typeAttribut === 'LISTE' && !valeursListeAttribut.trim()) {
              setMessage('Indiquez les valeurs de liste (séparées par des virgules).');
              return;
            }
            void appeler<DefinitionAttribut>(`/api/v1/referentiels/categories/${selectionId}/attributs`, {
              entiteId,
              method: 'POST',
              corps: {
                code: codeAttribut.trim(),
                libelle: libelleAttribut.trim(),
                type: typeAttribut,
                obligatoire: obligatoireAttribut,
                filtrable: filtrableAttribut,
                ordre: Number(ordreAttribut) || 0,
                ...(formatAttribut.trim() ? { format: formatAttribut.trim() } : {}),
                ...(typeAttribut === 'LISTE'
                  ? {
                      valeursListe: valeursListeAttribut
                        .split(',')
                        .map((v) => v.trim())
                        .filter(Boolean),
                    }
                  : {}),
              },
            })
              .then(async () => {
                setCodeAttribut('');
                setLibelleAttribut('');
                setTypeAttribut('TEXTE');
                setObligatoireAttribut(false);
                setFormatAttribut('');
                setValeursListeAttribut('');
                setFiltrableAttribut(true);
                setOrdreAttribut('0');
                await chargerAttributs(selectionId);
                setModal('attributs');
                setMessage('Attribut créé.');
              })
              .catch((erreur: unknown) => {
                setMessage(erreur instanceof Error ? erreur.message : 'Création d’attribut refusée.');
              });
          }}
        >
          <label>
            Code technique
            <input
              value={codeAttribut}
              onChange={(e) => setCodeAttribut(e.target.value)}
              placeholder="numeroSerie"
              required
            />
          </label>
          <label>
            Libellé
            <input
              value={libelleAttribut}
              onChange={(e) => setLibelleAttribut(e.target.value)}
              maxLength={80}
              required
            />
          </label>
          <label>
            Type
            <select
              value={typeAttribut}
              onChange={(e) => setTypeAttribut(e.target.value as TypeAttribut)}
              required
            >
              {TYPES_ATTRIBUT.map((t) => (
                <option key={t.code} value={t.code}>
                  {t.libelle}
                </option>
              ))}
            </select>
          </label>
          {typeAttribut === 'LISTE' && (
            <label>
              Valeurs possibles (séparées par des virgules)
              <input
                value={valeursListeAttribut}
                onChange={(e) => setValeursListeAttribut(e.target.value)}
                placeholder="Oui, Non, N/A"
                required
              />
            </label>
          )}
          <label>
            Format / regex (optionnel)
            <input
              value={formatAttribut}
              onChange={(e) => setFormatAttribut(e.target.value)}
              placeholder="ex. ^[A-HJ-NPR-Z0-9]{17}$"
            />
          </label>
          <label>
            Ordre d’affichage
            <input
              type="number"
              min={0}
              value={ordreAttribut}
              onChange={(e) => setOrdreAttribut(e.target.value)}
            />
          </label>
          <label className="org-check">
            <input
              type="checkbox"
              checked={obligatoireAttribut}
              onChange={(e) => setObligatoireAttribut(e.target.checked)}
            />
            Obligatoire
          </label>
          <label className="org-check">
            <input
              type="checkbox"
              checked={filtrableAttribut}
              onChange={(e) => setFiltrableAttribut(e.target.checked)}
            />
            Utilisable en filtre / export
          </label>
          <div className="org-actions org-actions-modal">
            <BoutonIcone action="ajouter" avecLibelle libelle="Créer" type="submit" />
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
  categorie: CategorieVue;
  profondeur: number;
  aEnfants: boolean;
};

function construireArbre(categories: CategorieVue[]): NoeudArbre[] {
  const parParent = new Map<string | null, CategorieVue[]>();
  for (const c of categories) {
    const cle = c.parentId ?? null;
    const liste = parParent.get(cle) ?? [];
    liste.push(c);
    parParent.set(cle, liste);
  }
  for (const liste of parParent.values()) {
    liste.sort((a, b) => ORDRE_NIVEAU[a.niveau] - ORDRE_NIVEAU[b.niveau] || a.code.localeCompare(b.code));
  }

  const racines =
    parParent.get(null) ??
    categories
      .filter((c) => !c.parentId || !categories.some((x) => x.id === c.parentId))
      .sort((a, b) => ORDRE_NIVEAU[a.niveau] - ORDRE_NIVEAU[b.niveau] || a.code.localeCompare(b.code));

  const result: NoeudArbre[] = [];
  const vus = new Set<string>();

  function parcourir(noeud: Categorie, profondeur: number) {
    if (vus.has(noeud.id)) return;
    vus.add(noeud.id);
    const enfants = parParent.get(noeud.id) ?? [];
    result.push({
      categorie: noeud,
      profondeur,
      aEnfants: enfants.length > 0,
    });
    for (const enfant of enfants) {
      parcourir(enfant, profondeur + 1);
    }
  }

  for (const racine of racines) {
    parcourir(racine, 0);
  }
  for (const c of categories) {
    if (!vus.has(c.id)) parcourir(c, ORDRE_NIVEAU[c.niveau]);
  }
  return result;
}

function filtrerLignesVisibles(arbre: NoeudArbre[], ouverts: Set<string>): NoeudArbre[] {
  const parId = new Map(arbre.map((n) => [n.categorie.id, n]));
  return arbre.filter((n) => {
    let parentId = n.categorie.parentId;
    while (parentId) {
      if (!ouverts.has(parentId)) return false;
      parentId = parId.get(parentId)?.categorie.parentId ?? null;
    }
    return true;
  });
}
