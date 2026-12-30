import { useCallback, useEffect, useState } from 'react';

import {
  appeler,
  deposerFichier,
  ErreurApi,
  type Affectation,
  type Agent,
  type Bien,
  type BienResume,
  type Categorie,
  type CorrectionAcquisition,
  type Document,
  type EvenementHistorique,
  type Localisation,
  type PageAffectation,
  type PageAgent,
  type PageBienResume,
  type PageCategorie,
  type PageDocument,
  type PageEvenementHistorique,
  type PageLocalisation,
  type PieceDecomposition,
  type PieceMouvement,
  type PlanAmortissement,
} from './api.js';
import { FicheOrdinateur } from './agent-sigp.js';
import { RelevesUnites } from './releves-unites.js';
import { LIBELLES_REGIME, libelleStatutBien } from './cycle-de-vie.js';
import { ApercuDocument, type DocumentGenere } from './document-imprimable.js';
import { EtiquetteVisuel } from './etiquette-visuel.js';
import { BoutonIcone, Icone } from './icones.js';
import { ImprimerExporter } from './imprimer-exporter.js';
import { ImprimerListeBiens } from './imprimer-liste-biens.js';
import { AlerteFlash } from './flash.js';
import { Modal } from './modal.js';
import { DetteLocativeBien } from './dette-locative-bien.js';
import { MiniaturePhoto, PhotosBien } from './photos-bien.js';
import { ParcoursBien } from './tutoriel.js';
import { Picto } from './picto.js';
import { RemiseSignee } from './remise-signee.js';
import { SubventionsBien } from './subventions-bien.js';
import { Trait } from './trait.js';

type BienFiche = Bien & {
  localisation?: { id: string; code?: string; libelle?: string } | null;
  structure?: { id: string; code?: string; libelle?: string } | null;
  marque?: { id: string; libelle?: string } | null;
  modele?: { id: string; libelle?: string } | null;
  criticite?: string | null;
};

function libelleAgent(a: Agent): string {
  return `${a.prenoms} ${a.nom}`.trim() || a.matricule;
}

function libelleLocal(l: Localisation): string {
  return l.libelle || l.code;
}

interface Proprietes {
  entiteId: string;
  /** Raison sociale, en tête de la liste imprimée. */
  organisation?: string;
  /** Filtres issus du tableau de bord (`statut`, `sansDetenteur`). */
  filtresInitiaux?: Record<string, string>;
  onNaviguer?: (vue: string, filtres?: Record<string, string>) => void;
  /** Faux : seuls les onglets courants de la fiche sont montrés. */
  modeAvance?: boolean;
  peutAjouter?: boolean;
  peutSignaler?: boolean;
  peutSortir?: boolean;
  peutProduireEtats?: boolean;
  peutRattacher?: boolean;
  peutCreerDecomposition?: boolean;
  peutValiderDecomposition?: boolean;
  peutDeposerDocument?: boolean;
  peutExporter?: boolean;
  peutModifier?: boolean;
  peutCreerCorrection?: boolean;
  peutValiderCorrection?: boolean;
  peutCreerMouvement?: boolean;
  peutValiderMouvement?: boolean;
  peutSignerMouvement?: boolean;
  peutImprimerEtiquette?: boolean;
  peutConfirmerEtiquette?: boolean;
  /** Voir l'inventaire relevé par l'agent SIGP sur l'ordinateur (onglet « Ordinateur »). */
  peutVoirOrdinateur?: boolean;
  /** Reprendre le relevé de l'agent SIGP dans la description (gérer l'agent + modifier les biens). */
  peutCompleterDescription?: boolean;
  peutLireSubventions?: boolean;
  peutGererSubventions?: boolean;
  peutLireDetteLocative?: boolean;
  peutGererDetteLocative?: boolean;
  peutDeclasser?: boolean;
  peutGererRegime?: boolean;
}

type Onglet =
  | 'identification'
  | 'etiquetage'
  | 'localisation'
  | 'composants'
  | 'decomposition'
  | 'eclatement'
  | 'documents'
  | 'photos'
  | 'amortissement'
  | 'historique'
  | 'maintenance'
  | 'ordinateur';

/** Onglets réservés au mode avancé ; ouverts par un lien direct, ils restent affichés. */
const ONGLETS_AVANCES: readonly Onglet[] = ['composants', 'decomposition', 'eclatement'];

const LIBELLES_ETIQUETAGE: Record<string, string> = {
  NON_IMPRIMEE: 'À étiqueter',
  IMPRIMEE: 'Étiquette à coller',
  CONFIRMEE: 'Étiqueté',
  SANS_ETIQUETTE: 'Étiquette non requise',
};

function libelleEtiquetage(statut?: string | null): string {
  return LIBELLES_ETIQUETAGE[statut ?? 'NON_IMPRIMEE'] ?? statut ?? '';
}

/** Même identifiant que la rubrique Étiquetage (US-023) : code bien. */
function codePourEtiquette(b: Pick<Bien, 'codeBien'> | BienResume): string {
  return b.codeBien;
}

interface LigneForm {
  libelle: string;
  categorieId: string;
  valeurOrigine: string;
}

const STATUTS = [
  'RECEPTIONNE',
  'EN_STOCK',
  'EN_SERVICE',
  'EN_TRANSIT',
  'EN_PRET',
  'EN_MAINTENANCE',
  'MANQUANT',
  'PROPOSE_REFORME',
  'REFORME',
  'SORTI',
] as const;

/** Liste et fiche biens — US-027 / US-028 / US-025 / US-029 / US-040. */
export function Biens({
  modeAvance = true,
  peutAjouter = false,
  peutSignaler = false,
  peutSortir = false,
  peutProduireEtats = false,
  entiteId,
  organisation = '',
  peutLireSubventions = false,
  peutGererSubventions = false,
  peutLireDetteLocative = false,
  peutGererDetteLocative = false,
  peutDeclasser = false,
  peutGererRegime = false,
  filtresInitiaux,
  onNaviguer,
  peutRattacher = false,
  peutCreerDecomposition = false,
  peutValiderDecomposition = false,
  peutDeposerDocument = false,
  peutExporter = false,
  peutModifier = false,
  peutCreerCorrection = false,
  peutValiderCorrection = false,
  peutCreerMouvement = false,
  peutValiderMouvement = false,
  peutSignerMouvement = false,
  peutImprimerEtiquette = false,
  peutConfirmerEtiquette = false,
  peutVoirOrdinateur = false,
  peutCompleterDescription = false,
}: Proprietes) {
  const [page, setPage] = useState<PageBienResume | null>(null);
  const [exportOuvert, setExportOuvert] = useState(false);
  const [impressionOuverte, setImpressionOuverte] = useState(false);
  const [q, setQ] = useState('');
  const [statut, setStatut] = useState(filtresInitiaux?.statut ?? '');
  const [sansDetenteur, setSansDetenteur] = useState(
    filtresInitiaux?.sansDetenteur === 'true' || filtresInitiaux?.sansDetenteur === '1',
  );
  const [message, setMessage] = useState<string | null>(null);
  const [selection, setSelection] = useState<BienFiche | null>(null);
  const [onglet, setOnglet] = useState<Onglet>('identification');
  const [posteOrdinateur, setPosteOrdinateur] = useState<string | null>(null);
  const [composants, setComposants] = useState<BienResume[]>([]);
  const [pieces, setPieces] = useState<PieceDecomposition[]>([]);
  const [pieceActive, setPieceActive] = useState<PieceDecomposition | null>(null);
  const [modalOuvert, setModalOuvert] = useState(false);
  const [candidats, setCandidats] = useState<BienResume[]>([]);
  const [enfantId, setEnfantId] = useState('');
  const [motif, setMotif] = useState('Rattachement composant');
  const [enCours, setEnCours] = useState(false);
  const [lignesForm, setLignesForm] = useState<LigneForm[]>([
    { libelle: 'Composant A', categorieId: '', valeurOrigine: '100000' },
    { libelle: 'Composant B', categorieId: '', valeurOrigine: '100000' },
  ]);
  const [motifDecomp, setMotifDecomp] = useState('Répartition de la valeur');
  const [dateEffet, setDateEffet] = useState(() => new Date().toISOString().slice(0, 10));
  const [documents, setDocuments] = useState<Document[]>([]);
  const [otsBien, setOtsBien] = useState<
    { id: string; numero?: string | null; libelle: string; statut: string; typeOt: string }[]
  >([]);
  const [criticiteEdit, setCriticiteEdit] = useState('');
  const [typeDoc, setTypeDoc] = useState('FACTURE');
  const bienSelectionneId = selection?.id;
  useEffect(() => {
    setPosteOrdinateur(null);
    if (!peutVoirOrdinateur || !bienSelectionneId) return;
    let actif = true;
    appeler<{ id: string; retire: boolean }[]>(
      `/api/v1/agent-sigp/gestion/postes?bienId=${bienSelectionneId}`,
      {
        entiteId,
      },
    )
      .then((postes) => actif && setPosteOrdinateur(postes.find((p) => !p.retire)?.id ?? null))
      .catch(() => undefined);
    return () => {
      actif = false;
    };
  }, [bienSelectionneId, entiteId, peutVoirOrdinateur]);
  const [titreDoc, setTitreDoc] = useState('');
  const [libelleEdit, setLibelleEdit] = useState('');
  const [descriptionEdit, setDescriptionEdit] = useState('');
  const [numeroSerieEdit, setNumeroSerieEdit] = useState('');
  const [domaineEdit, setDomaineEdit] = useState<'' | 'PUBLIC' | 'PRIVE'>('');
  const [actionRegime, setActionRegime] = useState<{
    type: 'LEVEE' | 'RESTITUTION';
    date: string;
    reference: string;
    prix: string;
    motif: string;
  } | null>(null);
  const [declassement, setDeclassement] = useState<{ acte: string; date: string; motif: string } | null>(
    null,
  );
  const [correctionValeurHt, setCorrectionValeurHt] = useState('');
  const [motifCorrection, setMotifCorrection] = useState('Avoir fournisseur');
  const [correctionActive, setCorrectionActive] = useState<CorrectionAcquisition | null>(null);
  const [affectations, setAffectations] = useState<PageAffectation | null>(null);
  const [historique, setHistorique] = useState<EvenementHistorique[]>([]);
  const [plansAmortissement, setPlansAmortissement] = useState<PlanAmortissement[]>([]);
  const [pvActif, setPvActif] = useState<PieceMouvement | null>(null);
  const [documentPv, setDocumentPv] = useState<DocumentGenere | null>(null);
  const [remiseEcran, setRemiseEcran] = useState(false);
  const [dateAffectation, setDateAffectation] = useState(() => new Date().toISOString().slice(0, 10));
  const [agentAffectation, setAgentAffectation] = useState('');
  const [localAffectation, setLocalAffectation] = useState('');
  const [localTransfert, setLocalTransfert] = useState('');
  const [dateTransfert, setDateTransfert] = useState(() => new Date().toISOString().slice(0, 10));
  const [motifTransfert, setMotifTransfert] = useState('Changement de local');
  const [scanEtiquette, setScanEtiquette] = useState('');
  const [motifReimpBien, setMotifReimpBien] = useState('');
  const [etiquetteRemplaceeBien, setEtiquetteRemplaceeBien] = useState(false);
  const [modalReimpBien, setModalReimpBien] = useState(false);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [locaux, setLocaux] = useState<Localisation[]>([]);
  const [categories, setCategories] = useState<Categorie[]>([]);

  useEffect(() => {
    if (filtresInitiaux?.statut !== undefined) setStatut(filtresInitiaux.statut);
    if (filtresInitiaux?.sansDetenteur !== undefined) {
      setSansDetenteur(filtresInitiaux.sansDetenteur === 'true' || filtresInitiaux.sansDetenteur === '1');
    }
  }, [filtresInitiaux]);

  useEffect(() => {
    const bienId = filtresInitiaux?.bienId;
    if (!bienId) return;
    void (async () => {
      try {
        await ouvrirFiche(bienId);
        if (filtresInitiaux?.onglet === 'localisation') setOnglet('localisation');
        if (filtresInitiaux?.onglet === 'amortissement') setOnglet('amortissement');
        if (filtresInitiaux?.onglet === 'photos') setOnglet('photos');
        if (filtresInitiaux?.onglet === 'etiquetage') setOnglet('etiquetage');
      } catch {
        /* ignore */
      }
    })();
    // ouvrirFiche défini plus bas ; déclenché uniquement au changement de filtre externe
  }, [entiteId, filtresInitiaux?.bienId, filtresInitiaux?.onglet]);

  const chargerListe = useCallback(async () => {
    setMessage(null);
    try {
      const params = new URLSearchParams({ page: '1', taille: '50' });
      if (q.trim()) params.set('q', q.trim());
      if (statut) params.append('statut', statut);
      if (sansDetenteur) params.set('sansDetenteur', 'true');
      const data = await appeler<PageBienResume>(`/api/v1/biens?${params}`, { entiteId });
      setPage(data);
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Chargement impossible.');
    }
  }, [entiteId, q, statut, sansDetenteur]);

  useEffect(() => {
    void chargerListe();
  }, [chargerListe]);

  useEffect(() => {
    void Promise.all([
      appeler<PageAgent>('/api/v1/referentiels/agents?taille=200&statut=ACTIF', { entiteId }),
      appeler<PageLocalisation>('/api/v1/referentiels/localisations?taille=200&niveau=LOCAL&statut=ACTIF', {
        entiteId,
      }),
      appeler<PageCategorie>('/api/v1/referentiels/categories?taille=200&statut=ACTIF', { entiteId }),
    ])
      .then(([pageAgents, pageLocaux, pageCats]) => {
        const listeAgents = (pageAgents.donnees as Agent[] | undefined) ?? [];
        const listeLocaux = (pageLocaux.donnees as Localisation[] | undefined) ?? [];
        const listeCats = ((pageCats.donnees as Categorie[] | undefined) ?? []).filter(
          (c) => c.niveau === 'CATEGORIE',
        );
        setAgents(listeAgents);
        setLocaux(listeLocaux);
        setCategories(listeCats);
        setAgentAffectation((prev) => prev || listeAgents[0]?.id || '');
        setLocalAffectation((prev) => prev || listeLocaux[0]?.id || '');
      })
      .catch(() => {
        /* référentiels optionnels pour l’affichage */
      });
  }, [entiteId]);

  function nomLocalisation(id: string | null | undefined): string {
    if (!id) return '—';
    const loc = locaux.find((l) => l.id === id);
    return loc ? libelleLocal(loc) : id;
  }

  async function chargerPieces(bienId: string) {
    const liste = await appeler<PieceDecomposition[]>(`/api/v1/biens/${bienId}/decompositions`, { entiteId });
    setPieces(liste);
    const ouverte = liste.find(
      (p) => p.statut === 'BROUILLON' || p.statut === 'SOUMISE' || p.statut === 'EN_VALIDATION',
    );
    setPieceActive(ouverte ?? liste[0] ?? null);
  }

  async function chargerDocuments(bienId: string) {
    const page = await appeler<PageDocument>(`/api/v1/biens/${bienId}/documents?taille=50`, { entiteId });
    setDocuments((page.donnees ?? []) as Document[]);
  }

  async function chargerAffectations(bienId: string) {
    const page = await appeler<PageAffectation>(`/api/v1/biens/${bienId}/affectations?taille=50`, {
      entiteId,
    });
    setAffectations(page);
  }

  async function chargerHistorique(bienId: string) {
    const page = await appeler<PageEvenementHistorique>(`/api/v1/biens/${bienId}/historique?taille=100`, {
      entiteId,
    });
    setHistorique((page.donnees as EvenementHistorique[] | undefined) ?? []);
  }

  async function chargerPlans(bienId: string) {
    try {
      const plans = await appeler<PlanAmortissement[]>(`/api/v1/biens/${bienId}/plans-amortissement`, {
        entiteId,
      });
      setPlansAmortissement(plans);
    } catch {
      setPlansAmortissement([]);
    }
  }

  async function ouvrirFiche(id: string) {
    setMessage(null);
    setOnglet('identification');
    setCorrectionActive(null);
    try {
      const bien = await appeler<BienFiche>(`/api/v1/biens/${id}`, { entiteId });
      setSelection(bien);
      setLibelleEdit(bien.libelle);
      setDescriptionEdit(bien.description ?? '');
      setNumeroSerieEdit(bien.numeroSerie ?? '');
      setDomaineEdit(bien.domaine ?? '');
      setCorrectionValeurHt(bien.valeurAcquisitionHt ?? bien.valeurOrigine);
      const cat = bien.categorieId || categories[0]?.id || '';
      const demi = (Number(bien.valeurOrigine) / 2).toFixed(2);
      setLignesForm([
        { libelle: 'Composant A', categorieId: cat, valeurOrigine: demi },
        { libelle: 'Composant B', categorieId: cat, valeurOrigine: demi },
      ]);
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Lecture refusée.');
      return;
    }

    // Secondaires : ne bloquent jamais l’ouverture de la fiche.
    await Promise.allSettled([
      appeler<BienResume[]>(`/api/v1/biens/${id}/composants`, { entiteId })
        .then(setComposants)
        .catch(() => setComposants([])),
      chargerPieces(id).catch(() => {
        setPieces([]);
        setPieceActive(null);
      }),
      chargerDocuments(id).catch(() => setDocuments([])),
      chargerAffectations(id).catch(() => setAffectations({ donnees: [], page: 1, taille: 50, total: 0 })),
      chargerHistorique(id).catch(() => setHistorique([])),
      chargerPlans(id),
      appeler<PieceMouvement | undefined>(`/api/v1/biens/${id}/piece-mouvement-courante`, {
        entiteId,
      })
        .then((pieceCourante) => {
          if (pieceCourante && 'id' in pieceCourante && pieceCourante.id) {
            setPvActif(pieceCourante);
            if (
              pieceCourante.statut === 'BROUILLON' ||
              pieceCourante.statut === 'SOUMISE' ||
              pieceCourante.statut === 'EN_VALIDATION' ||
              pieceCourante.statut === 'VALIDEE'
            ) {
              setOnglet('localisation');
            }
          } else {
            setPvActif(null);
          }
        })
        .catch(() => setPvActif(null)),
    ]);
  }

  async function rafraichirFiche(id: string) {
    const bien = await appeler<Bien>(`/api/v1/biens/${id}`, { entiteId });
    setSelection(bien);
    setLibelleEdit(bien.libelle);
    setDescriptionEdit(bien.description ?? '');
    setNumeroSerieEdit(bien.numeroSerie ?? '');
    setDomaineEdit(bien.domaine ?? '');
    setCorrectionValeurHt(bien.valeurAcquisitionHt ?? bien.valeurOrigine);
    await Promise.allSettled([
      appeler<BienResume[]>(`/api/v1/biens/${id}/composants`, { entiteId })
        .then(setComposants)
        .catch(() => setComposants([])),
      chargerPieces(id).catch(() => {
        setPieces([]);
        setPieceActive(null);
      }),
      chargerDocuments(id).catch(() => setDocuments([])),
      chargerAffectations(id).catch(() => setAffectations({ donnees: [], page: 1, taille: 50, total: 0 })),
      chargerHistorique(id).catch(() => setHistorique([])),
    ]);
  }

  async function exporterCsv() {
    setMessage(null);
    try {
      const params: Record<string, unknown> = { format: 'CSV' };
      const filtres: Record<string, string> = {};
      if (q.trim()) filtres.q = q.trim();
      if (statut) filtres.statut = statut;
      if (Object.keys(filtres).length) params.filtres = filtres;
      const reponse = await fetch('/api/v1/biens/exports', {
        method: 'POST',
        headers: {
          accept: 'text/csv, application/json',
          'content-type': 'application/json',
          'x-entite-id': entiteId,
          'idempotency-key': crypto.randomUUID(),
        },
        body: JSON.stringify(params),
      });
      if (!reponse.ok) {
        const probleme = (await reponse.json()) as { detail?: string; title?: string };
        throw new Error(probleme.detail ?? probleme.title ?? 'Export refusé.');
      }
      if (reponse.status === 202) {
        setMessage('Export volumineux lancé (tâche asynchrone).');
        return;
      }
      const blob = await reponse.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'biens.csv';
      a.click();
      URL.revokeObjectURL(url);
      setMessage('Export CSV téléchargé.');
    } catch (erreur: unknown) {
      setMessage(erreur instanceof Error ? erreur.message : 'Export impossible.');
    }
  }

  function demanderImpressionEtiquette() {
    if (!selection) return;
    const typeEtq = (selection as Bien & { typeEtiquette?: string }).typeEtiquette;
    if (typeEtq === 'AUCUNE') {
      setMessage('Bien incorporel : aucune étiquette physique à imprimer.');
      return;
    }
    const deja = selection.statutEtiquetage === 'IMPRIMEE' || selection.statutEtiquetage === 'CONFIRMEE';
    if (deja) {
      setMotifReimpBien('');
      setEtiquetteRemplaceeBien(false);
      setModalReimpBien(true);
      return;
    }
    void executerImpressionEtiquette('PREMIERE_IMPRESSION');
  }

  async function executerImpressionEtiquette(
    motif: 'PREMIERE_IMPRESSION' | 'REIMPRESSION',
    opts?: { commentaire?: string; etiquetteRemplacee?: boolean },
  ) {
    if (!selection) return;
    const bienId = selection.id;
    setEnCours(true);
    setMessage(null);
    try {
      const reponse = await fetch('/api/v1/biens/etiquettes', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-entite-id': entiteId,
          'idempotency-key': crypto.randomUUID(),
        },
        body: JSON.stringify({
          bienIds: [bienId],
          motif,
          ...(opts?.commentaire ? { commentaire: opts.commentaire } : {}),
          ...(opts?.etiquetteRemplacee ? { etiquetteRemplacee: true } : {}),
        }),
      });
      if (!reponse.ok) {
        const probleme = (await reponse.json()) as { detail?: string; title?: string };
        throw new Error(probleme.detail ?? probleme.title ?? 'Impression refusée.');
      }
      const blob = await reponse.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `etiquette-${bienId.slice(0, 8)}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
      setMessage(
        motif === 'REIMPRESSION'
          ? 'Réimpression PDF générée.'
          : 'Étiquette PDF générée — statut passé à IMPRIMEE.',
      );
      await rafraichirFiche(bienId);
      await chargerListe();
    } catch (erreur: unknown) {
      setMessage(erreur instanceof Error ? erreur.message : 'Impression impossible.');
    } finally {
      setEnCours(false);
    }
  }

  async function confirmerEtiquetteBien(sansEtiquettePhysique = false) {
    if (!selection) return;
    const scan = sansEtiquettePhysique ? '' : scanEtiquette.trim() || codePourEtiquette(selection);
    setEnCours(true);
    setMessage(null);
    try {
      await appeler(`/api/v1/biens/${selection.id}/confirmation-etiquetage`, {
        entiteId,
        method: 'POST',
        cleIdempotence: crypto.randomUUID(),
        corps: sansEtiquettePhysique
          ? { sansEtiquettePhysique: true, identifiantEtiquetteScanne: '' }
          : { identifiantEtiquetteScanne: scan },
      });
      setMessage(
        sansEtiquettePhysique
          ? `Immatriculation confirmée (sans étiquette) pour ${selection.codeBien}.`
          : `Étiquetage confirmé pour ${selection.codeBien}.`,
      );
      setScanEtiquette('');
      await rafraichirFiche(selection.id);
      await chargerListe();
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Confirmation refusée.');
    } finally {
      setEnCours(false);
    }
  }

  async function deposerDocument(fichier: File | null) {
    if (!selection || !fichier) return;
    setEnCours(true);
    setMessage(null);
    try {
      await deposerFichier<Document>('/api/v1/documents', {
        entiteId,
        method: 'POST',
        fichier,
        champs: {
          objetType: 'BIEN',
          objetId: selection.id,
          typeDocument: typeDoc,
          ...(titreDoc.trim() ? { titre: titreDoc.trim() } : {}),
        },
      });
      setMessage('Document déposé.');
      setTitreDoc('');
      await chargerDocuments(selection.id);
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Dépôt refusé.');
    } finally {
      setEnCours(false);
    }
  }

  async function ouvrirModal() {
    if (!selection) return;
    setMessage(null);
    setMotif('Rattachement composant');
    setEnfantId('');
    try {
      const data = await appeler<PageBienResume>('/api/v1/biens?page=1&taille=100&bienParentId=null', {
        entiteId,
      });
      const exclus = new Set([selection.id, ...composants.map((c) => c.id)]);
      const liste = ((data.donnees ?? []) as BienResume[]).filter(
        (b) => !exclus.has(b.id) && b.statut !== 'SORTI',
      );
      setCandidats(liste);
      if (liste[0]) setEnfantId(liste[0].id);
      setModalOuvert(true);
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Impossible de charger les candidats.');
    }
  }

  async function rattacher() {
    if (!selection || !enfantId) return;
    setEnCours(true);
    setMessage(null);
    try {
      await appeler<Bien>(`/api/v1/biens/${selection.id}/composants`, {
        entiteId,
        method: 'POST',
        ifMatch: `"${selection.version}"`,
        corps: { bienEnfantId: enfantId, ...(motif.trim() ? { motif: motif.trim() } : {}) },
      });
      setModalOuvert(false);
      setMessage('Composant rattaché.');
      await rafraichirFiche(selection.id);
      await chargerListe();
      setOnglet('composants');
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Rattachement refusé.');
    } finally {
      setEnCours(false);
    }
  }

  async function detacher(enfant: BienResume) {
    if (!selection) return;
    const motifDetache = window.prompt('Motif du détachement', 'Détachement composant');
    if (!motifDetache?.trim()) return;
    setMessage(null);
    try {
      await appeler<Bien>(`/api/v1/biens/${selection.id}/detachement`, {
        entiteId,
        method: 'POST',
        ifMatch: `"${selection.version}"`,
        corps: { bienEnfantId: enfant.id, motif: motifDetache.trim() },
      });
      setMessage(`Composant ${enfant.codeBien} détaché.`);
      await rafraichirFiche(selection.id);
      await chargerListe();
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Détachement refusé.');
    }
  }

  async function creerDecomposition() {
    if (!selection) return;
    setEnCours(true);
    setMessage(null);
    try {
      const piece = await appeler<PieceDecomposition>(`/api/v1/biens/${selection.id}/decompositions`, {
        entiteId,
        method: 'POST',
        corps: {
          composants: lignesForm.map((l) => ({
            libelle: l.libelle,
            categorieId: l.categorieId,
            valeurOrigine: l.valeurOrigine,
          })),
          dateEffet,
          motif: motifDecomp,
        },
      });
      setPieceActive(piece);
      setMessage('Décomposition créée (brouillon).');
      await chargerPieces(selection.id);
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Création refusée.');
    } finally {
      setEnCours(false);
    }
  }

  async function soumettreDecomposition() {
    if (!pieceActive) return;
    setEnCours(true);
    setMessage(null);
    try {
      const piece = await appeler<PieceDecomposition>(`/api/v1/decompositions/${pieceActive.id}/soumission`, {
        entiteId,
        method: 'POST',
        ifMatch: `"${pieceActive.version}"`,
      });
      setPieceActive(piece);
      setMessage('Décomposition soumise à la DAF.');
      if (selection) await chargerPieces(selection.id);
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Soumission refusée.');
    } finally {
      setEnCours(false);
    }
  }

  async function validerDecomposition() {
    if (!pieceActive || !selection) return;
    setEnCours(true);
    setMessage(null);
    try {
      const piece = await appeler<PieceDecomposition>(`/api/v1/decompositions/${pieceActive.id}/validation`, {
        entiteId,
        method: 'POST',
        ifMatch: `"${pieceActive.version}"`,
      });
      setPieceActive(piece);
      setMessage(`Décomposition validée (${piece.numero ?? ''}).`);
      await rafraichirFiche(selection.id);
      await chargerListe();
      setOnglet('composants');
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Validation refusée.');
    } finally {
      setEnCours(false);
    }
  }

  async function rejeterDecomposition() {
    if (!pieceActive) return;
    const motifRejet = window.prompt('Motif du rejet', 'Répartition non conforme');
    if (!motifRejet?.trim()) return;
    setEnCours(true);
    setMessage(null);
    try {
      const piece = await appeler<PieceDecomposition>(`/api/v1/decompositions/${pieceActive.id}/rejet`, {
        entiteId,
        method: 'POST',
        ifMatch: `"${pieceActive.version}"`,
        corps: { motif: motifRejet.trim() },
      });
      setPieceActive(piece);
      setMessage('Décomposition rejetée.');
      if (selection) await chargerPieces(selection.id);
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Rejet refusé.');
    } finally {
      setEnCours(false);
    }
  }

  async function enregistrerDescriptif() {
    if (!selection) return;
    setEnCours(true);
    setMessage(null);
    try {
      const bien = await appeler<Bien>(`/api/v1/biens/${selection.id}`, {
        entiteId,
        method: 'PATCH',
        ifMatch: `"${selection.version}"`,
        contentType: 'application/merge-patch+json',
        corps: {
          libelle: libelleEdit.trim(),
          description: descriptionEdit,
          numeroSerie: numeroSerieEdit,
          ...(domaineEdit !== (selection.domaine ?? '') ? { domaine: domaineEdit || null } : {}),
        },
      });
      setSelection(bien);
      setDomaineEdit(bien.domaine ?? '');
      setMessage('Fiche descriptive enregistrée.');
      await chargerListe();
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Enregistrement refusé.');
    } finally {
      setEnCours(false);
    }
  }

  /** Déclassement du domaine public (PUB-03) : rend le bien aliénable, sur la base d'un acte. */
  async function declasser() {
    if (!selection || !declassement) return;
    setEnCours(true);
    setMessage(null);
    try {
      const bien = await appeler<Bien>(`/api/v1/biens/${selection.id}/declassement`, {
        entiteId,
        method: 'POST',
        ifMatch: `"${selection.version}"`,
        corps: {
          acteReference: declassement.acte.trim(),
          dateActe: declassement.date,
          ...(declassement.motif.trim() ? { motif: declassement.motif.trim() } : {}),
        },
      });
      setSelection(bien);
      setDomaineEdit(bien.domaine ?? '');
      setDeclassement(null);
      setMessage('Déclassement enregistré : le bien relève désormais du domaine privé.');
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Déclassement refusé.');
    } finally {
      setEnCours(false);
    }
  }

  /** Levée d'option (crédit-bail → propriété) ou restitution en fin de contrat (AJ-09). */
  async function executerActionRegime() {
    if (!selection || !actionRegime) return;
    setEnCours(true);
    setMessage(null);
    const levee = actionRegime.type === 'LEVEE';
    try {
      const bien = await appeler<Bien>(
        `/api/v1/biens/${selection.id}/${levee ? 'levee-option' : 'restitution'}`,
        {
          entiteId,
          method: 'POST',
          ifMatch: `"${selection.version}"`,
          corps: levee
            ? {
                dateLevee: actionRegime.date,
                reference: actionRegime.reference.trim(),
                ...(actionRegime.prix.trim() ? { prix: actionRegime.prix.trim() } : {}),
              }
            : {
                dateRestitution: actionRegime.date,
                reference: actionRegime.reference.trim(),
                ...(actionRegime.motif.trim() ? { motif: actionRegime.motif.trim() } : {}),
              },
        },
      );
      setSelection(bien);
      setActionRegime(null);
      setMessage(
        levee
          ? 'Option levée : le bien est désormais détenu en pleine propriété.'
          : 'Restitution enregistrée : le bien est sorti de l’actif (mode « restitution »).',
      );
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Opération refusée.');
    } finally {
      setEnCours(false);
    }
  }

  async function demanderCorrection() {
    if (!selection || !correctionValeurHt.trim()) return;
    setEnCours(true);
    setMessage(null);
    try {
      const piece = await appeler<CorrectionAcquisition>(
        `/api/v1/biens/${selection.id}/corrections-acquisition`,
        {
          entiteId,
          method: 'POST',
          corps: {
            corrections: { valeurAcquisitionHt: correctionValeurHt.trim() },
            motif: motifCorrection.trim(),
          },
        },
      );
      setCorrectionActive(piece);
      setMessage('Correction d’acquisition soumise à la DAF.');
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Demande de correction refusée.');
    } finally {
      setEnCours(false);
    }
  }

  async function validerCorrection() {
    if (!correctionActive || !selection) return;
    setEnCours(true);
    setMessage(null);
    try {
      const piece = await appeler<CorrectionAcquisition>(
        `/api/v1/corrections-acquisition/${correctionActive.id}/validation`,
        {
          entiteId,
          method: 'POST',
          ifMatch: `"${correctionActive.version}"`,
        },
      );
      setCorrectionActive(piece);
      setMessage(`Correction validée (${piece.numero ?? ''}).`);
      await rafraichirFiche(selection.id);
      await chargerListe();
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Validation refusée.');
    } finally {
      setEnCours(false);
    }
  }

  async function rejeterCorrection() {
    if (!correctionActive) return;
    const motifRejet = window.prompt('Motif du rejet', 'Montant non justifié');
    if (!motifRejet?.trim()) return;
    setEnCours(true);
    setMessage(null);
    try {
      const piece = await appeler<CorrectionAcquisition>(
        `/api/v1/corrections-acquisition/${correctionActive.id}/rejet`,
        {
          entiteId,
          method: 'POST',
          ifMatch: `"${correctionActive.version}"`,
          corps: { motif: motifRejet.trim() },
        },
      );
      setCorrectionActive(piece);
      setMessage('Correction rejetée.');
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Rejet refusé.');
    } finally {
      setEnCours(false);
    }
  }

  async function creerAffectation() {
    if (!selection) return;
    setEnCours(true);
    setMessage(null);
    try {
      const piece = await appeler<PieceMouvement>(`/api/v1/biens/${selection.id}/affectations`, {
        entiteId,
        method: 'POST',
        corps: {
          typeAffectation: 'INDIVIDUELLE',
          detenteur: { type: 'AGENT', id: agentAffectation },
          localisationId: localAffectation,
          dateEffet: dateAffectation,
          etatConstate: 'BON',
          modeSignature: 'PAPIER_SCANNE',
          motif: 'Affectation depuis la fiche bien',
        },
      });
      setPvActif(piece);
      setMessage('PV de prise en charge créé (brouillon).');
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Création du PV refusée.');
    } finally {
      setEnCours(false);
    }
  }

  async function creerTransfert() {
    if (!selection) return;
    if (!localTransfert) {
      setMessage('Choisissez le local de destination.');
      return;
    }
    if (localTransfert === selection.localisationId) {
      setMessage('Le local de destination doit être différent du local actuel.');
      return;
    }
    setEnCours(true);
    setMessage(null);
    try {
      const piece = await appeler<PieceMouvement>(`/api/v1/biens/${selection.id}/transferts`, {
        entiteId,
        method: 'POST',
        corps: {
          destination: {
            localisationId: localTransfert,
            ...(selection.structureId ? { structureId: selection.structureId } : {}),
          },
          dateEffet: dateTransfert,
          motif: motifTransfert.trim() || 'Changement de local',
          etatConstate: 'BON',
          modeSignature: 'PAPIER_SCANNE',
        },
      });
      setPvActif(piece);
      setMessage('Bordereau de transfert créé (brouillon).');
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Création du transfert refusée.');
    } finally {
      setEnCours(false);
    }
  }

  async function soumettrePv() {
    if (!pvActif) return;
    setEnCours(true);
    setMessage(null);
    try {
      const piece = await appeler<PieceMouvement>(`/api/v1/pieces-mouvement/${pvActif.id}/soumission`, {
        entiteId,
        method: 'POST',
        ifMatch: `"${pvActif.version}"`,
      });
      setPvActif(piece);
      setMessage('PV soumis à validation.');
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Soumission refusée.');
    } finally {
      setEnCours(false);
    }
  }

  /** Réception d'un transfert inter-sites / inter-entités (MVT-02). */
  async function receptionnerTransfert() {
    if (!selection) return;
    setEnCours(true);
    setMessage(null);
    try {
      const piece = await appeler<PieceMouvement>(`/api/v1/biens/${selection.id}/reception-transfert`, {
        entiteId,
        method: 'POST',
        corps: {},
      });
      setMessage(`Transfert ${piece.numero ?? ''} réceptionné.`);
      await ouvrirFiche(selection.id);
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Réception refusée.');
    } finally {
      setEnCours(false);
    }
  }

  async function validerPv() {
    if (!pvActif || !selection) return;
    setEnCours(true);
    setMessage(null);
    try {
      const piece = await appeler<PieceMouvement>(`/api/v1/pieces-mouvement/${pvActif.id}/validation`, {
        entiteId,
        method: 'POST',
        ifMatch: `"${pvActif.version}"`,
      });
      setPvActif(piece);
      setMessage(`PV validé (${piece.numero ?? ''}) — en attente de signature.`);
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Validation refusée.');
    } finally {
      setEnCours(false);
    }
  }

  async function ouvrirDocumentPv() {
    if (!pvActif) return;
    try {
      setDocumentPv(
        await appeler<DocumentGenere>(`/api/v1/pieces-mouvement/${pvActif.id}/document`, { entiteId }),
      );
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Document indisponible.');
    }
  }

  async function signerPv() {
    if (!pvActif || !selection) return;
    setEnCours(true);
    setMessage(null);
    try {
      // Empreinte du PV tel qu'il est produit (WKF-03) : signature papier recueillie par le gestionnaire.
      const { empreinte } = await appeler<DocumentGenere>(`/api/v1/pieces-mouvement/${pvActif.id}/document`, {
        entiteId,
      });
      const piece = await appeler<PieceMouvement>(`/api/v1/pieces-mouvement/${pvActif.id}/signatures`, {
        entiteId,
        method: 'POST',
        corps: {
          decision: 'SIGNER',
          empreinteDocument: empreinte,
          mode: 'PAPIER_SCANNE',
          attestationVerification: true,
        },
      });
      setPvActif(piece);
      setMessage(`PV clôturé (${piece.numero ?? ''}) — bien mis en service.`);
      await rafraichirFiche(selection.id);
      await chargerListe();
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Signature refusée.');
    } finally {
      setEnCours(false);
    }
  }

  const elements = (page?.donnees ?? []) as BienResume[];
  const peutCreerSurSelection =
    peutCreerDecomposition &&
    selection &&
    !selection.bienParentId &&
    selection.statut !== 'SORTI' &&
    !pieces.some((p) => p.statut === 'BROUILLON' || p.statut === 'SOUMISE' || p.statut === 'EN_VALIDATION');

  const deplacable = selection?.statut === 'EN_SERVICE' || selection?.statut === 'EN_STOCK';
  // Parcours obligatoire du bien : enregistré → photo → étiquette → affecté (voir le tutoriel).
  const sansPhotoRequise =
    (selection as (Bien & { typeEtiquette?: string }) | null)?.typeEtiquette === 'AUCUNE';
  const aPhoto = sansPhotoRequise || documents.some((d) => d.typeMime.startsWith('image/'));
  const estEtiquete =
    selection?.statutEtiquetage === 'CONFIRMEE' || selection?.statutEtiquetage === 'SANS_ETIQUETTE';
  // Affecté = confié à une personne ou un service (un bien ajouté vite est « en service » sans détenteur).
  const estAffecte = selection?.statut === 'EN_SERVICE' && selection.detenteur != null;
  const raisonAffecter = !aPhoto
    ? 'Ajoutez d’abord une photo'
    : !estEtiquete
      ? 'Étiquetez d’abord le bien'
      : undefined;
  const raisonApresAffectation = raisonAffecter ?? (!estAffecte ? 'Affectez d’abord le bien' : undefined);
  const actionsFiche: { vue: string; titre: string; sous: string; bloque?: string | undefined }[] = onNaviguer
    ? [
        ...(peutCreerMouvement && deplacable
          ? [
              {
                vue: 'affecter-bien',
                titre: 'Affecter',
                sous: 'À une personne, un service, un lieu',
                bloque: raisonAffecter,
              },
              {
                vue: 'deplacer-bien',
                titre: 'Déplacer',
                sous: 'Changer de lieu',
                bloque: raisonApresAffectation,
              },
            ]
          : []),
        ...(peutCreerMouvement && selection?.statut === 'EN_SERVICE' && selection.detenteur
          ? [{ vue: 'reprendre-bien', titre: 'Reprendre', sous: 'Le bien est rendu' }]
          : []),
        ...(peutSignaler && deplacable
          ? [{ vue: 'declarer', titre: 'Signaler', sous: 'Panne, perte ou vol' }]
          : []),
        ...(peutSortir && deplacable
          ? [
              {
                vue: 'dossiers-sortie',
                titre: 'Sortir',
                sous: 'Vendre, donner ou jeter',
                bloque: raisonApresAffectation,
              },
            ]
          : []),
      ]
    : [];
  const ongletVisible = (o: Onglet) => modeAvance || onglet === o || !ONGLETS_AVANCES.includes(o);

  return (
    <section className="organisation">
      <div className="page-header">
        <div>
          <h1>Biens</h1>
          <p className="etat">
            {selection
              ? 'Choisissez ce que vous voulez faire avec ce bien.'
              : 'Cliquez sur un bien pour agir dessus.'}
          </p>
        </div>
        <div className="page-actions" style={{ marginBottom: 0 }}>
          {!selection && onNaviguer && (
            <button type="button" className="bouton bouton-secondaire" onClick={() => onNaviguer('carte')}>
              <Picto vue="carte" />
              Carte
            </button>
          )}
          {!selection && (
            <button
              type="button"
              className="bouton bouton-secondaire"
              onClick={() => setImpressionOuverte(true)}
            >
              <Icone nom="imprimer" />
              Imprimer la liste
            </button>
          )}
          {!selection && peutExporter && !peutProduireEtats && (
            <button type="button" className="bouton bouton-secondaire" onClick={() => void exporterCsv()}>
              Export CSV
            </button>
          )}
          {!selection && peutProduireEtats && (
            <button type="button" className="bouton bouton-secondaire" onClick={() => setExportOuvert(true)}>
              <Picto vue="rapports" />
              Exporter
            </button>
          )}
          {!selection && peutAjouter && (
            <button type="button" className="bouton" onClick={() => onNaviguer?.('ajouter-bien')}>
              Ajouter un bien
            </button>
          )}
          {selection?.localisationId && selection.statut !== 'SORTI' && onNaviguer && (
            <button
              type="button"
              className="bouton bouton-secondaire"
              onClick={() => onNaviguer('carte', { bienId: selection.id })}
            >
              <Picto vue="carte" />
              Voir sur la carte
            </button>
          )}
          {selection && (
            <button type="button" className="bouton bouton-secondaire" onClick={() => setSelection(null)}>
              Retour à la liste
            </button>
          )}
        </div>
      </div>
      <AlerteFlash message={message} />
      <ImprimerListeBiens
        entiteId={entiteId}
        organisation={organisation}
        ouvert={impressionOuverte}
        onFermer={() => setImpressionOuverte(false)}
        recherche={{ q, statut, sansDetenteur }}
      />
      <ImprimerExporter
        entiteId={entiteId}
        ouvert={exportOuvert}
        onFermer={() => setExportOuvert(false)}
        onTousLesRapports={onNaviguer ? () => onNaviguer('rapports') : undefined}
      />

      {!selection && (
        <div className="ak-card">
          <div className="ak-card-header">
            <div>
              <h2>Tous les biens</h2>
              <p>{page ? `${page.total ?? elements.length} bien(s)` : 'Chargement…'}</p>
            </div>
            <form
              className="toolbar-inline"
              onSubmit={(e) => {
                e.preventDefault();
                void chargerListe();
              }}
            >
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Code, libellé, n° série…"
              />
              <select value={statut} onChange={(e) => setStatut(e.target.value)} aria-label="Statut">
                <option value="">Tous les statuts</option>
                {STATUTS.map((s) => (
                  <option key={s} value={s}>
                    {libelleStatutBien(s)}
                  </option>
                ))}
              </select>
              <label className="filtre-check">
                <input
                  type="checkbox"
                  checked={sansDetenteur}
                  onChange={(e) => setSansDetenteur(e.target.checked)}
                />
                {modeAvance ? 'Sans détenteur' : 'Sans responsable'}
              </label>
              <button type="submit" className="bouton bouton-secondaire">
                Filtrer
              </button>
            </form>
          </div>
          <div className="ak-card-body">
            {!page ? (
              <p className="etat">Chargement…</p>
            ) : elements.length === 0 ? (
              <div className="empty-state">
                <strong>Aucun bien</strong>
                <span>
                  Aucun bien pour ces critères. Ajoutez-en un, ou importez votre liste depuis Excel (CSV) dans
                  Réglages.
                </span>
              </div>
            ) : (
              <table className="tableau tableau-hover etiquetage-table">
                <thead>
                  <tr>
                    <th className="col-miniature">Photo</th>
                    <th>{modeAvance ? 'Code / étiquette' : 'Code'}</th>
                    {modeAvance && (
                      <>
                        <th>QR</th>
                        <th>Code-barres</th>
                      </>
                    )}
                    <th>{modeAvance ? 'Libellé' : 'Nom'}</th>
                    <th>Catégorie</th>
                    <th>{modeAvance ? 'Localisation' : 'Lieu'}</th>
                    <th>Statut</th>
                    <th>Étiquetage</th>
                  </tr>
                </thead>
                <tbody>
                  {elements.map((b) => {
                    const code = codePourEtiquette(b);
                    return (
                      <tr key={b.id} style={{ cursor: 'pointer' }} onClick={() => void ouvrirFiche(b.id)}>
                        <td className="col-miniature">
                          <MiniaturePhoto
                            entiteId={entiteId}
                            documentId={(b as { photoDocumentId?: string | null }).photoDocumentId}
                            alt={b.libelle}
                          />
                        </td>
                        <td>
                          <code>{code}</code>
                        </td>
                        {modeAvance && (
                          <>
                            <td className="etiquette-cell" onClick={(e) => e.stopPropagation()}>
                              <EtiquetteVisuel code={code} mode="qr" taille="compact" />
                            </td>
                            <td className="etiquette-cell" onClick={(e) => e.stopPropagation()}>
                              <EtiquetteVisuel code={code} mode="code128" taille="compact" />
                            </td>
                          </>
                        )}
                        <td>{b.libelle}</td>
                        <td>{b.categorie?.libelle ?? b.categorie?.code ?? '—'}</td>
                        <td>{b.localisation?.libelle ?? b.localisation?.code ?? '—'}</td>
                        <td>
                          <span className="badge">{libelleStatutBien(b.statut)}</span>
                        </td>
                        <td>
                          <span
                            className={
                              b.statutEtiquetage === 'CONFIRMEE' ? 'badge badge-ok' : 'badge badge-warn'
                            }
                          >
                            {libelleEtiquetage(b.statutEtiquetage)}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {selection && (
        <div className="ak-card">
          <div className="ak-card-header">
            <div>
              <h2>
                {modeAvance ? <code>{selection.codeBien}</code> : selection.libelle}{' '}
                <span className="badge">{libelleStatutBien(selection.statut)}</span>{' '}
                <span
                  className={
                    selection.statutEtiquetage === 'CONFIRMEE' ? 'badge badge-ok' : 'badge badge-warn'
                  }
                >
                  {libelleEtiquetage(selection.statutEtiquetage)}
                </span>
              </h2>
              <p>
                {modeAvance ? selection.libelle : selection.codeBien} ·{' '}
                {Number(selection.valeurOrigine).toLocaleString('fr-FR')} {selection.devise}
              </p>
            </div>
            <div className="fiche-etiquette-apercu" aria-label="Aperçu étiquette">
              <EtiquetteVisuel code={codePourEtiquette(selection)} mode="qr" taille="compact" />
              <EtiquetteVisuel code={codePourEtiquette(selection)} mode="code128" taille="compact" />
            </div>
          </div>
          <div className="ak-card-body">
            {selection.statut !== 'SORTI' && (
              <ParcoursBien
                etapes={[
                  { titre: 'Enregistré', fait: true },
                  {
                    titre: 'Photo',
                    fait: aPhoto,
                    aide: 'Ajoutez une photo du bien.',
                    action: () => setOnglet('photos'),
                  },
                  {
                    titre: 'Étiquette',
                    fait: estEtiquete,
                    aide: 'Imprimez l’étiquette, collez-la, puis confirmez-la.',
                    action: () => setOnglet('etiquetage'),
                  },
                  {
                    titre: 'Affecté',
                    fait: estAffecte || !['RECEPTIONNE', 'EN_STOCK', 'EN_SERVICE'].includes(selection.statut),
                    aide: 'Confiez le bien à une personne, un service ou un lieu.',
                    action:
                      onNaviguer && peutCreerMouvement
                        ? () => onNaviguer('affecter-bien', { bienId: selection.id })
                        : undefined,
                  },
                ]}
              />
            )}
            {actionsFiche.length > 0 && (
              <nav className="fiche-actions" aria-label="Que faire avec ce bien ?">
                {actionsFiche.map((a) => (
                  <button
                    key={a.vue}
                    type="button"
                    disabled={a.bloque !== undefined}
                    title={a.bloque}
                    onClick={() => onNaviguer?.(a.vue, { bienId: selection.id })}
                  >
                    <Picto vue={a.vue} />
                    <strong>{a.titre}</strong>
                    <small>
                      {a.bloque ? (
                        <>
                          <Trait nom="lock" /> {a.bloque}
                        </>
                      ) : (
                        a.sous
                      )}
                    </small>
                  </button>
                ))}
              </nav>
            )}
            <div className="onglets">
              <button
                type="button"
                className={onglet === 'identification' ? 'actif' : undefined}
                onClick={() => setOnglet('identification')}
              >
                <Picto vue="fiche" />
                Identification
              </button>
              <button
                type="button"
                className={onglet === 'etiquetage' ? 'actif' : undefined}
                onClick={() => setOnglet('etiquetage')}
              >
                <Picto vue="etiquetage" />
                Étiquette
              </button>
              <button
                type="button"
                className={onglet === 'localisation' ? 'actif' : undefined}
                onClick={() => setOnglet('localisation')}
              >
                <Picto vue="localisations" />
                Localisation
              </button>
              {ongletVisible('composants') && (
                <button
                  type="button"
                  className={onglet === 'composants' ? 'actif' : undefined}
                  onClick={() => setOnglet('composants')}
                >
                  <Picto vue="mro" />
                  Composants
                </button>
              )}
              {ongletVisible('decomposition') && (
                <button
                  type="button"
                  className={onglet === 'decomposition' ? 'actif' : undefined}
                  onClick={() => setOnglet('decomposition')}
                >
                  <Picto vue="axes-analytiques" />
                  Décomposition
                </button>
              )}
              {ongletVisible('eclatement') && (
                <button
                  type="button"
                  className={onglet === 'eclatement' ? 'actif' : undefined}
                  onClick={() => setOnglet('eclatement')}
                >
                  <Picto vue="nomenclature" />
                  Éclatement
                </button>
              )}
              <button
                type="button"
                className={onglet === 'documents' ? 'actif' : undefined}
                onClick={() => setOnglet('documents')}
              >
                <Picto vue="modeles-documents" />
                Documents
              </button>
              <button
                type="button"
                className={onglet === 'photos' ? 'actif' : undefined}
                onClick={() => setOnglet('photos')}
              >
                <Picto vue="photos" />
                Photos
              </button>
              <button
                type="button"
                className={onglet === 'amortissement' ? 'actif' : undefined}
                onClick={() => {
                  setOnglet('amortissement');
                  if (selection) void chargerPlans(selection.id);
                }}
              >
                <Picto vue="dotations" />
                Amortissement
              </button>
              <button
                type="button"
                className={onglet === 'historique' ? 'actif' : undefined}
                onClick={() => setOnglet('historique')}
              >
                <Picto vue="historique" />
                Historique
              </button>
              <button
                type="button"
                className={onglet === 'maintenance' ? 'actif' : undefined}
                onClick={() => {
                  setOnglet('maintenance');
                  if (selection) {
                    setCriticiteEdit((selection as Bien & { criticite?: string }).criticite ?? '');
                    void appeler<{ donnees: typeof otsBien }>(
                      `/api/v1/ordres-travail?bienId=${selection.id}&taille=50`,
                      { entiteId },
                    )
                      .then((p) => setOtsBien(p.donnees ?? []))
                      .catch(() => setOtsBien([]));
                  }
                }}
              >
                <Picto vue="gmao" />
                Maintenance
              </button>
              {posteOrdinateur && (
                <button
                  type="button"
                  className={onglet === 'ordinateur' ? 'actif' : undefined}
                  onClick={() => setOnglet('ordinateur')}
                >
                  <Picto vue="agent-sigp" />
                  Ordinateur
                </button>
              )}
            </div>

            {onglet === 'ordinateur' && posteOrdinateur && (
              <FicheOrdinateur
                key={posteOrdinateur}
                entiteId={entiteId}
                posteId={posteOrdinateur}
                peutCompleterDescription={peutCompleterDescription}
                onDescription={() => void rafraichirFiche(selection.id)}
              />
            )}

            {onglet === 'identification' && (
              <>
                <dl className="fiche-dl">
                  {modeAvance && (
                    <div>
                      <dt>Nature</dt>
                      <dd>{selection.nature}</dd>
                    </div>
                  )}
                  <div>
                    <dt>Catégorie</dt>
                    <dd>{selection.categorie?.libelle ?? selection.categorie?.code ?? '—'}</dd>
                  </div>
                  <div>
                    <dt>Marque</dt>
                    <dd>{selection.marque?.libelle ?? '—'}</dd>
                  </div>
                  <div>
                    <dt>Modèle</dt>
                    <dd>{selection.modele?.libelle ?? '—'}</dd>
                  </div>
                  <div>
                    <dt>N° de série</dt>
                    <dd>{selection.numeroSerie ?? '—'}</dd>
                  </div>
                  {selection.description && (
                    <div className="fiche-dl-large">
                      <dt>Description</dt>
                      <dd className="texte-multiligne">{selection.description}</dd>
                    </div>
                  )}
                  {modeAvance && (
                    <div>
                      <dt>Domanialité</dt>
                      <dd>
                        {selection.domaine === 'PUBLIC'
                          ? 'Domaine public (inaliénable)'
                          : selection.domaine === 'PRIVE'
                            ? 'Domaine privé'
                            : 'Non qualifiée'}
                        {selection.declassement && (
                          <span className="muted">
                            {' '}
                            · déclassé par l’acte {selection.declassement.acteReference} du{' '}
                            {new Date(selection.declassement.dateActe).toLocaleDateString('fr-FR')}
                          </span>
                        )}
                        {selection.domaine === 'PUBLIC' && peutDeclasser && selection.statut !== 'SORTI' && (
                          <>
                            {' '}
                            <button
                              type="button"
                              className="lien-inline"
                              onClick={() =>
                                setDeclassement({
                                  acte: '',
                                  date: new Date().toISOString().slice(0, 10),
                                  motif: '',
                                })
                              }
                            >
                              Déclasser…
                            </button>
                          </>
                        )}
                      </dd>
                    </div>
                  )}
                  {modeAvance && (
                    <div>
                      <dt>Régime de détention</dt>
                      <dd>
                        {LIBELLES_REGIME[selection.regimeDetention ?? 'PROPRIETE']}
                        {selection.optionLevee && (
                          <span className="muted">
                            {' '}
                            · option levée le{' '}
                            {new Date(selection.optionLevee.date).toLocaleDateString('fr-FR')} (
                            {selection.optionLevee.reference})
                          </span>
                        )}
                        {peutGererRegime && selection.statut !== 'SORTI' && (
                          <>
                            {selection.regimeDetention === 'CREDIT_BAIL' && (
                              <>
                                {' '}
                                <button
                                  type="button"
                                  className="lien-inline"
                                  onClick={() =>
                                    setActionRegime({
                                      type: 'LEVEE',
                                      date: new Date().toISOString().slice(0, 10),
                                      reference: '',
                                      prix: '',
                                      motif: '',
                                    })
                                  }
                                >
                                  Lever l’option…
                                </button>
                              </>
                            )}
                            {selection.regimeDetention !== 'PROPRIETE' &&
                              (selection.statut === 'EN_SERVICE' || selection.statut === 'EN_STOCK') && (
                                <>
                                  {' '}
                                  <button
                                    type="button"
                                    className="lien-inline"
                                    onClick={() =>
                                      setActionRegime({
                                        type: 'RESTITUTION',
                                        date: new Date().toISOString().slice(0, 10),
                                        reference: '',
                                        prix: '',
                                        motif: '',
                                      })
                                    }
                                  >
                                    Restituer…
                                  </button>
                                </>
                              )}
                          </>
                        )}
                      </dd>
                    </div>
                  )}
                  <div>
                    <dt>Quantité</dt>
                    <dd>{selection.quantite}</dd>
                  </div>
                  {modeAvance && (
                    <div>
                      <dt>Mode d’entrée</dt>
                      <dd>{selection.modeEntree}</dd>
                    </div>
                  )}
                  <div>
                    <dt>Date d’acquisition</dt>
                    <dd>{selection.dateAcquisition}</dd>
                  </div>
                  <div>
                    <dt>Valeur d’origine</dt>
                    <dd>
                      {selection.valeurOrigine} {selection.devise}
                      {selection.valeurAcquisitionHt
                        ? ` (HT ${selection.valeurAcquisitionHt} + frais ${selection.fraisAccessoires ?? '0'})`
                        : ''}
                    </dd>
                  </div>
                  <div>
                    <dt>Garantie</dt>
                    <dd>
                      {selection.garantie?.dateFin
                        ? `jusqu’au ${selection.garantie.dateFin}${
                            selection.garantie.conditions ? ` — ${selection.garantie.conditions}` : ''
                          }`
                        : '—'}
                    </dd>
                  </div>
                  {modeAvance && (
                    <div>
                      <dt>Étiquetage</dt>
                      <dd>
                        {selection.statutEtiquetage ?? '—'}
                        {selection.identifiantEtiquette ? ` · ${selection.identifiantEtiquette}` : ''}
                      </dd>
                    </div>
                  )}
                  {modeAvance && (
                    <div>
                      <dt>Criticité</dt>
                      <dd>{selection.criticite ?? '—'}</dd>
                    </div>
                  )}
                  {modeAvance && (
                    <div>
                      <dt>Parent</dt>
                      <dd>{selection.bienParentId ? 'Oui (composant / accessoire)' : '—'}</dd>
                    </div>
                  )}
                </dl>

                {modeAvance && (
                  <div className="bloc-etiquette-inline">
                    <h3>Étiquette du bien</h3>
                    <div className="etiquette-apercu">
                      <EtiquetteVisuel code={codePourEtiquette(selection)} taille="grand" mode="les-deux" />
                      <p className="aide">
                        Contenu encodé : <code>{codePourEtiquette(selection)}</code>
                        <br />
                        Identique à la rubrique Étiquetage (QR + Code128).
                        {selection.statut !== 'SORTI' && (
                          <>
                            <br />
                            Voir l’onglet{' '}
                            <button
                              type="button"
                              className="lien-inline"
                              onClick={() => setOnglet('etiquetage')}
                            >
                              Étiquette
                            </button>{' '}
                            pour imprimer / confirmer.
                          </>
                        )}
                      </p>
                    </div>
                  </div>
                )}

                {peutModifier && selection.statut !== 'SORTI' && (
                  <form
                    className="formulaire"
                    style={{ marginTop: '1.25rem' }}
                    onSubmit={(e) => {
                      e.preventDefault();
                      void enregistrerDescriptif();
                    }}
                  >
                    <h3>{modeAvance ? 'Modifier les champs libres' : 'Modifier'}</h3>
                    <label>
                      {modeAvance ? 'Libellé' : 'Nom'}
                      <input value={libelleEdit} onChange={(e) => setLibelleEdit(e.target.value)} required />
                    </label>
                    <label>
                      Description
                      <textarea
                        value={descriptionEdit}
                        onChange={(e) => setDescriptionEdit(e.target.value)}
                        rows={3}
                      />
                    </label>
                    <label>
                      N° de série
                      <input value={numeroSerieEdit} onChange={(e) => setNumeroSerieEdit(e.target.value)} />
                    </label>
                    {modeAvance && (
                      <label>
                        Domanialité (organismes publics)
                        <select
                          value={domaineEdit}
                          onChange={(e) => setDomaineEdit(e.target.value as '' | 'PUBLIC' | 'PRIVE')}
                          disabled={selection.domaine === 'PUBLIC'}
                          title={
                            selection.domaine === 'PUBLIC'
                              ? 'Un bien du domaine public n’en sort que par un acte de déclassement.'
                              : undefined
                          }
                        >
                          <option value="">Non qualifiée</option>
                          <option value="PUBLIC">Domaine public (inaliénable)</option>
                          <option value="PRIVE">Domaine privé</option>
                        </select>
                      </label>
                    )}
                    <button type="submit" className="bouton" disabled={enCours}>
                      Enregistrer
                    </button>
                  </form>
                )}

                {modeAvance && peutCreerCorrection && selection.statut !== 'SORTI' && (
                  <form
                    className="formulaire"
                    style={{ marginTop: '1.25rem' }}
                    onSubmit={(e) => {
                      e.preventDefault();
                      void demanderCorrection();
                    }}
                  >
                    <h3>Demander une correction d’acquisition</h3>
                    <p className="etat">Champs comptables — validation DAF (SoD).</p>
                    <label>
                      Nouvelle valeur HT
                      <input
                        value={correctionValeurHt}
                        onChange={(e) => setCorrectionValeurHt(e.target.value)}
                        required
                      />
                    </label>
                    <label>
                      Motif
                      <input
                        value={motifCorrection}
                        onChange={(e) => setMotifCorrection(e.target.value)}
                        required
                        minLength={3}
                      />
                    </label>
                    <button type="submit" className="bouton" disabled={enCours || !!correctionActive}>
                      Soumettre à la DAF
                    </button>
                  </form>
                )}

                {correctionActive && (
                  <div className="ak-card" style={{ marginTop: '1rem' }}>
                    <div className="ak-card-body">
                      <p>
                        Correction <code>{correctionActive.identifiantProvisoire}</code>{' '}
                        <span className="badge">{correctionActive.statut}</span>
                        {correctionActive.numero ? ` · ${correctionActive.numero}` : ''}
                      </p>
                      <div className="page-actions">
                        {peutValiderCorrection &&
                          (correctionActive.statut === 'SOUMISE' ||
                            correctionActive.statut === 'EN_VALIDATION') && (
                            <>
                              <button
                                type="button"
                                className="bouton"
                                disabled={enCours}
                                onClick={() => void validerCorrection()}
                              >
                                Valider
                              </button>
                              <button
                                type="button"
                                className="bouton bouton-secondaire"
                                disabled={enCours}
                                onClick={() => void rejeterCorrection()}
                              >
                                Rejeter
                              </button>
                            </>
                          )}
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}

            {onglet === 'etiquetage' && (
              <div className="bloc-etiquette-fiche">
                <div className="etiquette-carte">
                  <h3>Aperçu de l’étiquette</h3>
                  <div className="etiquette-apercu">
                    <EtiquetteVisuel code={codePourEtiquette(selection)} taille="grand" mode="les-deux" />
                    <p className="aide">
                      Contenu encodé : <code>{codePourEtiquette(selection)}</code>
                      <br />
                      Le mobile lit ce même code (QR ou Code128) pendant l’inventaire.
                    </p>
                  </div>
                  <dl className="fiche-dl" style={{ marginTop: '1rem' }}>
                    <div>
                      <dt>Code / étiquette</dt>
                      <dd>
                        <code>{selection.codeBien}</code>
                      </dd>
                    </div>
                    <div>
                      <dt>Statut étiquetage</dt>
                      <dd>
                        <span
                          className={
                            selection.statutEtiquetage === 'CONFIRMEE' ? 'badge badge-ok' : 'badge badge-warn'
                          }
                        >
                          {libelleEtiquetage(selection.statutEtiquetage)}
                        </span>
                      </dd>
                    </div>
                  </dl>
                </div>

                {selection.statut !== 'SORTI' && (
                  <div className="etiquette-actions">
                    {peutImprimerEtiquette &&
                      (selection as Bien & { typeEtiquette?: string }).typeEtiquette !== 'AUCUNE' && (
                        <div className="org-actions" style={{ marginBottom: '1rem' }}>
                          <BoutonIcone
                            action="imprimer"
                            avecLibelle
                            libelle={
                              enCours
                                ? 'Impression…'
                                : selection.statutEtiquetage === 'IMPRIMEE' ||
                                    selection.statutEtiquetage === 'CONFIRMEE'
                                  ? 'Réimprimer PDF'
                                  : 'Imprimer PDF'
                            }
                            disabled={enCours}
                            onClick={() => demanderImpressionEtiquette()}
                          />
                        </div>
                      )}
                    {peutConfirmerEtiquette &&
                      (selection as Bien & { typeEtiquette?: string }).typeEtiquette === 'AUCUNE' &&
                      selection.statutEtiquetage !== 'SANS_ETIQUETTE' &&
                      selection.statutEtiquetage !== 'CONFIRMEE' && (
                        <div className="org-actions" style={{ marginBottom: '1rem' }}>
                          <BoutonIcone
                            action="valider"
                            avecLibelle
                            libelle="Confirmer l’immatriculation (sans étiquette)"
                            disabled={enCours}
                            onClick={() => void confirmerEtiquetteBien(true)}
                          />
                        </div>
                      )}
                    {peutConfirmerEtiquette &&
                      selection.statutEtiquetage !== 'CONFIRMEE' &&
                      selection.statutEtiquetage !== 'SANS_ETIQUETTE' &&
                      (selection as Bien & { typeEtiquette?: string }).typeEtiquette !== 'AUCUNE' && (
                        <form
                          className="formulaire"
                          onSubmit={(e) => {
                            e.preventDefault();
                            void confirmerEtiquetteBien();
                          }}
                        >
                          <h3>Confirmer par scan</h3>
                          <p className="etat">
                            Saisissez ou scannez le code étiquette (= code bien), comme dans la rubrique
                            Étiquetage.
                          </p>
                          {selection.ancienCode &&
                            selection.ancienCode.toUpperCase() === selection.codeBien.toUpperCase() &&
                            selection.statutEtiquetage === 'NON_IMPRIMEE' && (
                              <p className="etat">
                                Ce bien garde votre code « {selection.codeBien} » : si son étiquette est déjà
                                posée, scannez-la, inutile d’en imprimer une nouvelle.
                              </p>
                            )}
                          <label>
                            Code scanné
                            <input
                              value={scanEtiquette}
                              onChange={(e) => setScanEtiquette(e.target.value)}
                              placeholder={codePourEtiquette(selection)}
                            />
                          </label>
                          <button type="submit" className="bouton" disabled={enCours}>
                            Confirmer l’étiquetage
                          </button>
                        </form>
                      )}
                    {!peutImprimerEtiquette && !peutConfirmerEtiquette && (
                      <p className="etat">
                        Consultation seule — impression / confirmation via le module Étiquetage si vous avez
                        les droits.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {onglet === 'localisation' && (
              <>
                <dl className="fiche-dl">
                  <div>
                    <dt>Localisation</dt>
                    <dd>
                      {selection.localisation?.libelle ??
                        selection.localisation?.code ??
                        nomLocalisation(selection.localisationId)}
                    </dd>
                  </div>
                  <div>
                    <dt>Position GPS</dt>
                    <dd>
                      {selection.position ? (
                        <>
                          Relevée à l’inventaire le{' '}
                          {new Date(selection.position.releveLe).toLocaleDateString('fr-FR')}
                          {selection.position.precisionMetres != null &&
                            ` (précision ± ${Math.round(selection.position.precisionMetres)} m)`}
                          {onNaviguer && selection.statut !== 'SORTI' && (
                            <>
                              {' · '}
                              <button
                                type="button"
                                className="lien"
                                onClick={() => onNaviguer('carte', { bienId: selection.id })}
                              >
                                Voir sur la carte
                              </button>
                            </>
                          )}
                        </>
                      ) : (
                        <span className="etat">
                          Pas encore relevée : elle le sera au prochain scan d’inventaire avec le téléphone.
                        </span>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>Structure</dt>
                    <dd>{selection.structure?.libelle ?? selection.structure?.code ?? '—'}</dd>
                  </div>
                  <div>
                    <dt>Détenteur</dt>
                    <dd>
                      {selection.detenteur?.libelle ??
                        (selection.detenteur?.id
                          ? agents.find((a) => a.id === selection.detenteur?.id)
                            ? libelleAgent(agents.find((a) => a.id === selection.detenteur!.id)!)
                            : '—'
                          : '—')}
                    </dd>
                  </div>
                </dl>

                <h3 style={{ marginTop: '1.25rem' }}>Historique des affectations</h3>
                {!affectations || (affectations.donnees ?? []).length === 0 ? (
                  <p className="etat">Aucune affectation enregistrée.</p>
                ) : (
                  <table className="tableau tableau-hover">
                    <thead>
                      <tr>
                        <th>Début</th>
                        <th>Fin</th>
                        <th>Détenteur</th>
                        <th>Local</th>
                        <th>Pièce</th>
                      </tr>
                    </thead>
                    <tbody>
                      {((affectations.donnees as Affectation[] | undefined) ?? []).map((a) => (
                        <tr key={a.id}>
                          <td>{a.dateDebut}</td>
                          <td>{a.dateFin ?? (a.active ? 'active' : '—')}</td>
                          <td>{a.detenteur?.libelle ?? a.detenteur?.id ?? '—'}</td>
                          <td>{nomLocalisation(a.localisationId)}</td>
                          <td>{a.numeroPiece ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}

                {peutCreerMouvement && selection.statut === 'EN_STOCK' && (
                  <form
                    className="formulaire"
                    style={{ marginTop: '1.25rem' }}
                    onSubmit={(e) => {
                      e.preventDefault();
                      void creerAffectation();
                    }}
                  >
                    <h3>Affecter (PV de prise en charge)</h3>
                    <p className="etat muted">Pour un bien en stock → mise en service.</p>
                    <label>
                      Agent détenteur
                      <select
                        value={agentAffectation}
                        onChange={(e) => setAgentAffectation(e.target.value)}
                        required
                      >
                        <option value="">Choisir un agent…</option>
                        {agents.map((a) => (
                          <option key={a.id} value={a.id}>
                            {libelleAgent(a)}
                            {a.matricule ? ` (${a.matricule})` : ''}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Local
                      <select
                        value={localAffectation}
                        onChange={(e) => setLocalAffectation(e.target.value)}
                        required
                      >
                        <option value="">Choisir un local…</option>
                        {locaux.map((l) => (
                          <option key={l.id} value={l.id}>
                            {libelleLocal(l)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Date d’effet
                      <input
                        type="date"
                        value={dateAffectation}
                        onChange={(e) => setDateAffectation(e.target.value)}
                        required
                      />
                    </label>
                    <button
                      type="submit"
                      className="bouton"
                      disabled={enCours || !!pvActif || !agentAffectation || !localAffectation}
                    >
                      Créer le PV
                    </button>
                  </form>
                )}

                {peutValiderMouvement && selection.statut === 'EN_TRANSIT' && (
                  <div className="etat" style={{ marginTop: '1rem' }}>
                    Ce bien est en cours d’acheminement.{' '}
                    <button
                      type="button"
                      className="bouton"
                      disabled={enCours}
                      onClick={() => void receptionnerTransfert()}
                    >
                      Réceptionner le transfert
                    </button>
                  </div>
                )}

                {peutCreerMouvement && selection.statut === 'EN_SERVICE' && (
                  <form
                    className="formulaire"
                    style={{ marginTop: '1.25rem' }}
                    onSubmit={(e) => {
                      e.preventDefault();
                      void creerTransfert();
                    }}
                  >
                    <h3>Transférer (changement de local)</h3>
                    <p className="etat muted">
                      Déplace le bien vers un autre local. Local actuel :{' '}
                      <strong>
                        {selection.localisation?.libelle ??
                          selection.localisation?.code ??
                          nomLocalisation(selection.localisationId)}
                      </strong>
                    </p>
                    <label>
                      Nouveau local
                      <select
                        value={localTransfert}
                        onChange={(e) => setLocalTransfert(e.target.value)}
                        required
                      >
                        <option value="">Choisir un local…</option>
                        {locaux
                          .filter((l) => l.id !== selection.localisationId)
                          .map((l) => (
                            <option key={l.id} value={l.id}>
                              {libelleLocal(l)}
                            </option>
                          ))}
                      </select>
                    </label>
                    <label>
                      Date d’effet
                      <input
                        type="date"
                        value={dateTransfert}
                        onChange={(e) => setDateTransfert(e.target.value)}
                        required
                      />
                    </label>
                    <label>
                      Motif
                      <input
                        value={motifTransfert}
                        onChange={(e) => setMotifTransfert(e.target.value)}
                        required
                      />
                    </label>
                    <button
                      type="submit"
                      className="bouton"
                      disabled={enCours || !!pvActif || !localTransfert}
                    >
                      Créer le bordereau
                    </button>
                  </form>
                )}

                {pvActif && (
                  <div className="ak-card" style={{ marginTop: '1rem' }}>
                    <div className="ak-card-body">
                      <p>
                        {pvActif.typePiece === 'BORDEREAU_TRANSFERT' ? 'Bordereau' : 'PV'}{' '}
                        <code>{pvActif.identifiantProvisoire ?? pvActif.id.slice(0, 8)}</code>{' '}
                        <span className="badge">{pvActif.statut}</span>
                        {pvActif.numero ? ` · ${pvActif.numero}` : ''}
                        {pvActif.typePiece ? (
                          <span className="etat muted"> · {pvActif.typePiece}</span>
                        ) : null}
                      </p>
                      <div className="page-actions">
                        {pvActif.statut !== 'ANNULEE' && (
                          <BoutonIcone
                            action="imprimer"
                            avecLibelle
                            libelle={
                              pvActif.typePiece === 'BORDEREAU_TRANSFERT'
                                ? 'Voir le bordereau'
                                : 'Voir / imprimer le PV'
                            }
                            onClick={() => void ouvrirDocumentPv()}
                          />
                        )}
                        {peutCreerMouvement && pvActif.statut === 'BROUILLON' && (
                          <button
                            type="button"
                            className="bouton"
                            disabled={enCours}
                            onClick={() => void soumettrePv()}
                          >
                            Soumettre
                          </button>
                        )}
                        {peutValiderMouvement &&
                          (pvActif.statut === 'SOUMISE' || pvActif.statut === 'EN_VALIDATION') && (
                            <button
                              type="button"
                              className="bouton"
                              disabled={enCours}
                              onClick={() => void validerPv()}
                            >
                              Valider
                            </button>
                          )}
                        {peutSignerMouvement &&
                          pvActif.statut === 'VALIDEE' &&
                          pvActif.typePiece === 'PV_PRISE_EN_CHARGE' &&
                          pvActif.destination?.detenteur?.type === 'AGENT' && (
                            <button type="button" className="bouton" onClick={() => setRemiseEcran(true)}>
                              Faire signer à l’écran
                            </button>
                          )}
                        {peutSignerMouvement && pvActif.statut === 'VALIDEE' && (
                          <button
                            type="button"
                            className="bouton"
                            disabled={enCours}
                            onClick={() => void signerPv()}
                          >
                            Signer / clôturer
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}

            {onglet === 'composants' && (
              <>
                <div className="page-actions" style={{ marginBottom: '1rem' }}>
                  {peutRattacher && !selection.bienParentId && selection.statut !== 'SORTI' && (
                    <button type="button" className="bouton" onClick={() => void ouvrirModal()}>
                      Rattacher
                    </button>
                  )}
                </div>
                {composants.length === 0 ? (
                  <p className="etat">Aucun composant rattaché.</p>
                ) : (
                  <table className="tableau tableau-hover">
                    <thead>
                      <tr>
                        <th>Code</th>
                        <th>Libellé</th>
                        <th>Statut</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {composants.map((c) => (
                        <tr key={c.id}>
                          <td>
                            <code>{c.codeBien}</code>
                          </td>
                          <td>{c.libelle}</td>
                          <td>
                            <span className="badge">{c.statut}</span>
                          </td>
                          <td>
                            {peutRattacher && (
                              <button
                                type="button"
                                className="bouton bouton-secondaire"
                                onClick={() => void detacher(c)}
                              >
                                Détacher
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </>
            )}

            {onglet === 'eclatement' && selection && (
              <div className="ak-card" style={{ boxShadow: 'none' }}>
                <div className="ak-card-body">
                  <p>
                    Éclate un lot (quantité ≥ 2) en unités individuelles ; la valeur totale est conservée.
                  </p>
                  <p>
                    Quantité actuelle : <strong>{selection.quantite}</strong>
                  </p>
                  <button
                    type="button"
                    className="bouton"
                    disabled={enCours || Number(selection.quantite) < 2}
                    onClick={() => {
                      void (async () => {
                        setEnCours(true);
                        setMessage(null);
                        try {
                          const piece = await appeler<{ id: string; version: number; statut: string }>(
                            `/api/v1/biens/${selection.id}/eclatements`,
                            {
                              method: 'POST',
                              entiteId,
                              cleIdempotence: crypto.randomUUID(),
                              corps: {
                                dateEffet: new Date().toISOString().slice(0, 10),
                                motif: `Éclatement lot ${selection.codeBien}`,
                              },
                            },
                          );
                          setMessage(
                            `Éclatement créé (${piece.statut}) — soumettre puis valider via API / circuit.`,
                          );
                        } catch (e: unknown) {
                          setMessage(e instanceof ErreurApi ? e.message : 'Éclatement impossible.');
                        } finally {
                          setEnCours(false);
                        }
                      })();
                    }}
                  >
                    Créer éclatement (répartition égale)
                  </button>
                </div>
              </div>
            )}

            {onglet === 'decomposition' && (
              <>
                {pieces.length > 0 && (
                  <div style={{ marginBottom: '1rem' }}>
                    <label>
                      Pièces
                      <select
                        value={pieceActive?.id ?? ''}
                        onChange={(e) => {
                          const p = pieces.find((x) => x.id === e.target.value) ?? null;
                          setPieceActive(p);
                        }}
                      >
                        {pieces.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.numero ?? p.identifiantProvisoire} · {p.statut}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                )}

                {pieceActive && (
                  <div className="ak-card" style={{ marginBottom: '1rem', boxShadow: 'none' }}>
                    <div className="ak-card-body">
                      <p>
                        <strong>{pieceActive.numero ?? pieceActive.identifiantProvisoire}</strong>{' '}
                        <span className="badge">{pieceActive.statut}</span>
                      </p>
                      <p className="etat">{pieceActive.motif}</p>
                      <table className="tableau">
                        <thead>
                          <tr>
                            <th>Libellé</th>
                            <th>Catégorie</th>
                            <th>Valeur</th>
                            <th>Bien créé</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(pieceActive.composants ?? []).map((c, i) => (
                            <tr key={`${c.categorieId}-${i}`}>
                              <td>{c.libelle}</td>
                              <td>
                                <code>{c.categorieId}</code>
                              </td>
                              <td>{c.valeurOrigine}</td>
                              <td>{c.bienCreeId ?? '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      <div className="page-actions" style={{ marginTop: '1rem' }}>
                        {peutCreerDecomposition && pieceActive.statut === 'BROUILLON' && (
                          <button
                            type="button"
                            className="bouton"
                            disabled={enCours}
                            onClick={() => void soumettreDecomposition()}
                          >
                            Soumettre
                          </button>
                        )}
                        {peutValiderDecomposition &&
                          (pieceActive.statut === 'SOUMISE' || pieceActive.statut === 'EN_VALIDATION') && (
                            <>
                              <button
                                type="button"
                                className="bouton"
                                disabled={enCours}
                                onClick={() => void validerDecomposition()}
                              >
                                Valider
                              </button>
                              <button
                                type="button"
                                className="bouton bouton-danger"
                                disabled={enCours}
                                onClick={() => void rejeterDecomposition()}
                              >
                                Rejeter
                              </button>
                            </>
                          )}
                      </div>
                    </div>
                  </div>
                )}

                {peutCreerSurSelection && (
                  <form
                    className="formulaire"
                    style={{ maxWidth: 'none' }}
                    onSubmit={(ev) => {
                      ev.preventDefault();
                      void creerDecomposition();
                    }}
                  >
                    <h3>Nouvelle décomposition</h3>
                    <label>
                      Date d’effet
                      <input
                        type="date"
                        value={dateEffet}
                        onChange={(e) => setDateEffet(e.target.value)}
                        required
                      />
                    </label>
                    <label>
                      Motif
                      <input
                        value={motifDecomp}
                        onChange={(e) => setMotifDecomp(e.target.value)}
                        minLength={3}
                        maxLength={500}
                        required
                      />
                    </label>
                    {lignesForm.map((l, i) => (
                      <div
                        key={i}
                        className="toolbar-inline"
                        style={{ flexWrap: 'wrap', marginBottom: '0.5rem' }}
                      >
                        <input
                          value={l.libelle}
                          onChange={(e) => {
                            const next = [...lignesForm];
                            next[i] = { ...l, libelle: e.target.value };
                            setLignesForm(next);
                          }}
                          placeholder="Libellé"
                          required
                        />
                        <select
                          value={l.categorieId}
                          onChange={(e) => {
                            const next = [...lignesForm];
                            next[i] = { ...l, categorieId: e.target.value };
                            setLignesForm(next);
                          }}
                          required
                          aria-label={`Catégorie ligne ${i + 1}`}
                        >
                          <option value="">Catégorie…</option>
                          {categories.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.libelle || c.code}
                            </option>
                          ))}
                        </select>
                        <input
                          value={l.valeurOrigine}
                          onChange={(e) => {
                            const next = [...lignesForm];
                            next[i] = { ...l, valeurOrigine: e.target.value };
                            setLignesForm(next);
                          }}
                          placeholder="Valeur"
                          required
                        />
                      </div>
                    ))}
                    <button
                      type="button"
                      className="bouton bouton-secondaire"
                      onClick={() =>
                        setLignesForm([
                          ...lignesForm,
                          {
                            libelle: `Composant ${String.fromCharCode(65 + lignesForm.length)}`,
                            categorieId: selection.categorieId || categories[0]?.id || '',
                            valeurOrigine: '0',
                          },
                        ])
                      }
                    >
                      Ajouter une ligne
                    </button>
                    <button type="submit" className="bouton" disabled={enCours || lignesForm.length < 2}>
                      {enCours ? 'En cours…' : 'Créer la pièce'}
                    </button>
                  </form>
                )}

                {!peutCreerSurSelection && !pieceActive && (
                  <p className="etat">Aucune décomposition pour ce bien.</p>
                )}
              </>
            )}

            {onglet === 'documents' && (
              <>
                {documents.length === 0 ? (
                  <p className="etat">Aucun document rattaché.</p>
                ) : (
                  <table className="tableau tableau-hover">
                    <thead>
                      <tr>
                        <th>Titre</th>
                        <th>Type</th>
                        <th>Fichier</th>
                        <th>Empreinte</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {documents.map((d) => (
                        <tr key={d.id}>
                          <td>{d.titre ?? d.nomFichier}</td>
                          <td>
                            <span className="badge">{d.typeDocument}</span>
                          </td>
                          <td>
                            <code>{d.nomFichier}</code>
                          </td>
                          <td>
                            <small>{d.empreinteSha256.slice(0, 12)}…</small>
                          </td>
                          <td>
                            <button
                              type="button"
                              className="bouton bouton-secondaire"
                              onClick={() => {
                                void fetch(`/api/v1/documents/${d.id}/fichier`, {
                                  headers: { 'x-entite-id': entiteId, accept: d.typeMime },
                                })
                                  .then(async (r) => {
                                    if (!r.ok) {
                                      const probleme = (await r.json().catch(() => null)) as {
                                        detail?: string;
                                      } | null;
                                      throw new Error(
                                        r.status === 404
                                          ? 'Le fichier n’est plus disponible sur le serveur. Déposez-le à nouveau.'
                                          : (probleme?.detail ??
                                              `Téléchargement refusé (erreur ${r.status}).`),
                                      );
                                    }
                                    const blob = await r.blob();
                                    const url = URL.createObjectURL(blob);
                                    const a = document.createElement('a');
                                    a.href = url;
                                    a.download = d.nomFichier;
                                    a.click();
                                    URL.revokeObjectURL(url);
                                  })
                                  .catch((erreur: unknown) => {
                                    setMessage(
                                      erreur instanceof Error ? erreur.message : 'Téléchargement impossible.',
                                    );
                                  });
                              }}
                            >
                              Télécharger
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                {peutDeposerDocument && (
                  <form
                    className="formulaire"
                    style={{ marginTop: '1rem', maxWidth: 'none' }}
                    onSubmit={(ev) => {
                      ev.preventDefault();
                      const input = (ev.target as HTMLFormElement).elements.namedItem(
                        'fichier',
                      ) as HTMLInputElement;
                      void deposerDocument(input.files?.[0] ?? null);
                      input.value = '';
                    }}
                  >
                    <h3>Déposer un document</h3>
                    <label>
                      Type
                      <select value={typeDoc} onChange={(e) => setTypeDoc(e.target.value)}>
                        {[
                          'FACTURE',
                          'PV',
                          'TITRE',
                          'CONTRAT',
                          'PHOTO',
                          'RAPPORT',
                          'JUSTIFICATIF',
                          'AUTRE',
                        ].map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Titre
                      <input value={titreDoc} onChange={(e) => setTitreDoc(e.target.value)} maxLength={200} />
                    </label>
                    <label>
                      Fichier
                      <input
                        name="fichier"
                        type="file"
                        accept=".pdf,.jpg,.jpeg,.png,.webp,.docx,.xlsx"
                        required
                      />
                    </label>
                    <button type="submit" className="bouton" disabled={enCours}>
                      {enCours ? 'En cours…' : 'Déposer'}
                    </button>
                  </form>
                )}
              </>
            )}

            {onglet === 'photos' && selection && (
              <PhotosBien
                entiteId={entiteId}
                bienId={selection.id}
                peutGerer={peutDeposerDocument}
                onModifie={() => void chargerDocuments(selection.id).catch(() => undefined)}
              />
            )}

            {onglet === 'amortissement' && selection && peutLireSubventions && (
              <SubventionsBien entiteId={entiteId} bienId={selection.id} peutGerer={peutGererSubventions} />
            )}

            {onglet === 'amortissement' &&
              selection &&
              peutLireDetteLocative &&
              selection.regimeDetention === 'CREDIT_BAIL' && (
                <DetteLocativeBien
                  entiteId={entiteId}
                  bienId={selection.id}
                  peutGerer={peutGererDetteLocative}
                />
              )}

            {onglet === 'amortissement' && selection && (
              <>
                <p>Plans d’amortissement du bien — continuité des révisions de durée (valorisation).</p>
                {plansAmortissement.length === 0 ? (
                  <p className="etat">Aucun plan d’amortissement.</p>
                ) : (
                  <div className="table-wrap">
                    <table className="tableau tableau-hover org-table">
                      <thead>
                        <tr>
                          <th>Version</th>
                          <th>Type</th>
                          <th>Durée</th>
                          <th>Début</th>
                          <th>Valeur résiduelle</th>
                          <th>Statut</th>
                          <th>Motif / révision</th>
                        </tr>
                      </thead>
                      <tbody>
                        {plansAmortissement.map((p) => (
                          <tr key={p.id} className={p.statut === 'ACTIF' ? 'ligne-active' : undefined}>
                            <td>v{p.versionPlan}</td>
                            <td>{p.typePlan}</td>
                            <td>
                              <strong>{p.dureeMois} mois</strong>
                            </td>
                            <td>{p.dateDebut}</td>
                            <td>{Number(p.valeurResiduelle ?? 0).toLocaleString('fr-FR')} F</td>
                            <td>
                              <span className="badge">{p.statut}</span>
                            </td>
                            <td>{p.motifVersion ?? '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {plansAmortissement.some((p) => p.methode === 'UNITES_OEUVRE' && p.statut === 'ACTIF') && (
                  <RelevesUnites entiteId={entiteId} bienId={selection.id} />
                )}
                <p className="etat" style={{ marginTop: '0.75rem' }}>
                  Suite : états E02 / E03 pour exporter le plan à jour
                  {onNaviguer ? (
                    <>
                      {' '}
                      <button
                        type="button"
                        className="bouton bouton-secondaire"
                        onClick={() => onNaviguer('rapports', { bienId: selection.id, code: 'E03' })}
                      >
                        Ouvrir États E03
                      </button>{' '}
                      <button
                        type="button"
                        className="bouton bouton-secondaire"
                        onClick={() => onNaviguer('dotations')}
                      >
                        Amortissements
                      </button>
                    </>
                  ) : (
                    ' (rubrique États).'
                  )}
                </p>
              </>
            )}

            {onglet === 'maintenance' && selection && (
              <>
                <p>Criticité et ordres de travail liés au bien (GMAO L2).</p>
                {onNaviguer && (
                  <p className="etat" style={{ marginBottom: '0.75rem' }}>
                    <button
                      type="button"
                      className="bouton bouton-secondaire"
                      onClick={() => onNaviguer('gmao', { bienId: selection.id, onglet: 'ot' })}
                    >
                      Ouvrir GMAO / OT
                    </button>
                    <button
                      type="button"
                      className="bouton bouton-secondaire"
                      onClick={() => onNaviguer('pipeline', { bienId: selection.id })}
                    >
                      Pipeline du bien
                    </button>
                  </p>
                )}
                <div className="form-inline" style={{ gap: '0.75rem', marginBottom: '1rem' }}>
                  <label>
                    Criticité
                    <select value={criticiteEdit} onChange={(e) => setCriticiteEdit(e.target.value)}>
                      <option value="">—</option>
                      <option value="A">A</option>
                      <option value="B">B</option>
                      <option value="C">C</option>
                    </select>
                  </label>
                  {peutModifier && criticiteEdit && (
                    <button
                      type="button"
                      className="ak-btn"
                      onClick={() => {
                        void appeler(`/api/v1/biens/${selection.id}/criticite`, {
                          method: 'POST',
                          entiteId,
                          ifMatch: `"${selection.version}"`,
                          corps: { criticite: criticiteEdit },
                        })
                          .then(async () => {
                            const b = await appeler<Bien>(`/api/v1/biens/${selection.id}`, { entiteId });
                            setSelection(b);
                            setMessage('Criticité enregistrée.');
                          })
                          .catch((e: unknown) =>
                            setMessage(e instanceof ErreurApi ? e.message : 'Criticité refusée.'),
                          );
                      }}
                    >
                      Enregistrer
                    </button>
                  )}
                </div>
                {otsBien.length === 0 ? (
                  <p className="etat">Aucun OT pour ce bien.</p>
                ) : (
                  <table className="tableau tableau-hover">
                    <thead>
                      <tr>
                        <th>N°</th>
                        <th>Libellé</th>
                        <th>Type</th>
                        <th>Statut</th>
                      </tr>
                    </thead>
                    <tbody>
                      {otsBien.map((ot) => (
                        <tr key={ot.id}>
                          <td>{ot.numero ?? '—'}</td>
                          <td>{ot.libelle}</td>
                          <td>{ot.typeOt}</td>
                          <td>{ot.statut}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </>
            )}

            {onglet === 'historique' && (
              <>
                <p>Historique des mouvements et des événements du bien.</p>
                {historique.length === 0 ? (
                  <p className="etat">Aucun événement.</p>
                ) : (
                  <table className="tableau tableau-hover">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Type</th>
                        <th>Libellé</th>
                        <th>Pièce</th>
                        <th>Acteur</th>
                      </tr>
                    </thead>
                    <tbody>
                      {historique.map((e) => (
                        <tr key={e.id}>
                          <td>{e.dateEffet ?? e.date.slice(0, 10)}</td>
                          <td>
                            <span className="badge">{e.type}</span>
                          </td>
                          <td>{e.libelle}</td>
                          <td>{e.numeroPiece ?? e.pieceType ?? '—'}</td>
                          <td>{e.acteurNom ?? e.acteurId?.slice(0, 8) ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {modalOuvert && (
        <div className="modal-backdrop" role="presentation" onClick={() => setModalOuvert(false)}>
          <div
            className="modal-panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="titre-rattacher"
            onClick={(ev) => ev.stopPropagation()}
          >
            <div className="ak-card-header">
              <div>
                <h2 id="titre-rattacher">Rattacher un composant</h2>
                <p>Biens sans parent, même entité (RG-BIEN-05)</p>
              </div>
              <button
                type="button"
                className="bouton bouton-secondaire"
                onClick={() => setModalOuvert(false)}
              >
                Fermer
              </button>
            </div>
            <form
              className="formulaire"
              style={{ maxWidth: 'none' }}
              onSubmit={(ev) => {
                ev.preventDefault();
                void rattacher();
              }}
            >
              <label>
                Bien enfant
                <select value={enfantId} onChange={(e) => setEnfantId(e.target.value)} required>
                  {candidats.length === 0 && <option value="">Aucun candidat</option>}
                  {candidats.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.codeBien} — {c.libelle}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Motif
                <input value={motif} onChange={(e) => setMotif(e.target.value)} maxLength={500} />
              </label>
              <button type="submit" className="bouton" disabled={!enfantId || enCours}>
                {enCours ? 'En cours…' : 'Rattacher'}
              </button>
            </form>
          </div>
        </div>
      )}

      <Modal
        ouvert={actionRegime != null}
        onFermer={() => setActionRegime(null)}
        titre={actionRegime?.type === 'LEVEE' ? 'Levée de l’option d’achat' : 'Restitution en fin de contrat'}
        sousTitre={selection ? `${selection.codeBien} — ${selection.libelle}` : undefined}
      >
        {actionRegime && (
          <form
            className="formulaire"
            onSubmit={(e) => {
              e.preventDefault();
              void executerActionRegime();
            }}
          >
            <p className="muted">
              {actionRegime.type === 'LEVEE'
                ? 'La levée de l’option fait passer le bien du crédit-bail à la pleine propriété : il pourra ensuite être réformé et cédé.'
                : selection?.regimeDetention === 'CREDIT_BAIL'
                  ? 'Le bien est rendu au crédit-bailleur : il sort de l’actif, son plan d’amortissement est arrêté et l’écriture de sortie est générée.'
                  : 'Le bien mis à disposition est rendu à son propriétaire : il sort du registre (aucune écriture, il n’était pas à l’actif).'}
            </p>
            <label>
              {actionRegime.type === 'LEVEE' ? 'Date de levée' : 'Date de restitution'}
              <input
                type="date"
                value={actionRegime.date}
                max={new Date().toISOString().slice(0, 10)}
                onChange={(e) => setActionRegime({ ...actionRegime, date: e.target.value })}
                required
              />
            </label>
            <label>
              {actionRegime.type === 'LEVEE'
                ? 'Référence (avenant, facture de levée)'
                : 'Référence (PV de restitution)'}
              <input
                value={actionRegime.reference}
                onChange={(e) => setActionRegime({ ...actionRegime, reference: e.target.value })}
                required
                maxLength={120}
              />
            </label>
            {actionRegime.type === 'LEVEE' ? (
              <label>
                Prix de levée (facultatif)
                <input
                  inputMode="decimal"
                  value={actionRegime.prix}
                  onChange={(e) => setActionRegime({ ...actionRegime, prix: e.target.value })}
                />
              </label>
            ) : (
              <label>
                Motif
                <textarea
                  rows={2}
                  value={actionRegime.motif}
                  onChange={(e) => setActionRegime({ ...actionRegime, motif: e.target.value })}
                  maxLength={500}
                />
              </label>
            )}
            <BoutonIcone
              action="valider"
              avecLibelle
              libelle={
                actionRegime.type === 'LEVEE' ? 'Enregistrer la levée d’option' : 'Enregistrer la restitution'
              }
              type="submit"
              disabled={enCours}
            />
          </form>
        )}
      </Modal>

      <Modal
        ouvert={declassement != null}
        onFermer={() => setDeclassement(null)}
        titre="Déclassement du domaine public"
        sousTitre={selection ? `${selection.codeBien} — ${selection.libelle}` : undefined}
      >
        {declassement && (
          <form
            className="formulaire"
            onSubmit={(e) => {
              e.preventDefault();
              void declasser();
            }}
          >
            <p className="muted">
              Le déclassement fait passer le bien au domaine privé : il pourra ensuite être cédé, vendu aux
              enchères ou donné. Il doit reposer sur un acte de l’autorité compétente.
            </p>
            <label>
              Référence de l’acte (arrêté, décision)
              <input
                value={declassement.acte}
                onChange={(e) => setDeclassement({ ...declassement, acte: e.target.value })}
                required
                maxLength={120}
              />
            </label>
            <label>
              Date de l’acte
              <input
                type="date"
                value={declassement.date}
                max={new Date().toISOString().slice(0, 10)}
                onChange={(e) => setDeclassement({ ...declassement, date: e.target.value })}
                required
              />
            </label>
            <label>
              Motif
              <textarea
                rows={2}
                value={declassement.motif}
                onChange={(e) => setDeclassement({ ...declassement, motif: e.target.value })}
                maxLength={500}
              />
            </label>
            <BoutonIcone
              action="valider"
              avecLibelle
              libelle="Enregistrer le déclassement"
              type="submit"
              disabled={enCours}
            />
          </form>
        )}
      </Modal>

      <Modal
        ouvert={remiseEcran && pvActif != null && selection != null}
        onFermer={() => setRemiseEcran(false)}
        titre="Remise signée à l’écran"
        largeur="lg"
      >
        {remiseEcran && pvActif && selection && (
          <RemiseSignee
            entiteId={entiteId}
            piece={pvActif}
            libelleBien={selection.libelle}
            nomDetenteur={(() => {
              const a = agents.find((x) => x.id === pvActif.destination?.detenteur?.id);
              return a ? libelleAgent(a) : 'le détenteur';
            })()}
            onTerminee={(p) => {
              setRemiseEcran(false);
              setPvActif(p);
              setMessage(`PV clôturé (${p.numero ?? ''}) — remise signée à l’écran.`);
              void rafraichirFiche(selection.id);
              void chargerListe();
            }}
            onPlusTard={() => setRemiseEcran(false)}
          />
        )}
      </Modal>

      <Modal
        ouvert={documentPv != null}
        onFermer={() => setDocumentPv(null)}
        titre={documentPv?.titre ?? ''}
        sousTitre={
          documentPv
            ? `Modèle ${documentPv.modele} · ${documentPv.signe ? 'signé' : 'à signer'} · empreinte ${documentPv.empreinte.slice(0, 12)}…`
            : undefined
        }
        largeur="lg"
      >
        {documentPv && <ApercuDocument html={documentPv.html} titre={documentPv.titre} hauteur={640} />}
      </Modal>

      <Modal
        ouvert={modalReimpBien}
        onFermer={() => setModalReimpBien(false)}
        titre="Réimpression d’étiquette"
        sousTitre="Le motif est obligatoire"
      >
        <form
          className="formulaire"
          onSubmit={(e) => {
            e.preventDefault();
            if (!motifReimpBien.trim()) return;
            setModalReimpBien(false);
            void executerImpressionEtiquette('REIMPRESSION', {
              commentaire: motifReimpBien.trim(),
              etiquetteRemplacee: etiquetteRemplaceeBien,
            });
          }}
        >
          <label>
            Motif de réimpression
            <input
              value={motifReimpBien}
              onChange={(e) => setMotifReimpBien(e.target.value)}
              maxLength={500}
              required
              autoFocus
            />
          </label>
          <label className="case-a-cocher">
            <input
              type="checkbox"
              checked={etiquetteRemplaceeBien}
              onChange={(e) => setEtiquetteRemplaceeBien(e.target.checked)}
            />
            Étiquette remplacée (nouvelle confirmation requise)
          </label>
          <div className="org-actions org-actions-modal">
            <BoutonIcone
              action="imprimer"
              avecLibelle
              libelle="Réimprimer"
              type="submit"
              disabled={enCours}
            />
          </div>
        </form>
      </Modal>
    </section>
  );
}
