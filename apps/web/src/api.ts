import type {
  Agent,
  Affectation,
  ApercuMasqueCode,
  ApercuPanier,
  Bien,
  BienPortail,
  BienAjoute,
  BienPositionne,
  CleApi,
  CleApiCreee,
  DroitCleApi,
  BienResume,
  CampagneInventaire,
  CarteBiens,
  ClotureAnnuelle,
  CommissionReforme,
  CorrectionAcquisition,
  Categorie,
  DeclarationPerte,
  DefinitionCircuit,
  EtapeCircuit,
  StatutDefinitionCircuit,
  DefinitionEtat,
  DemandeReouverture,
  Document,
  DossierSortie,
  Ecriture,
  LotExport,
  OperationValorisation,
  PlanAmortissement,
  RapprochementComptable,
  TraitementDotation,
  PageTraitementDotation,
  PageBienPortail,
  PageDefinitionCircuit,
  PageEcriture,
  PageLotExport,
  PageOperationValorisation,
  PageReprise,
  PieceASigner,
  Reprise,
  EtatDemarrage,
  Parcours,
  EvenementHistorique,
  Exercice,
  FicheDetenteur,
  PageAffectation,
  PageCampagneInventaire,
  PageCommissionReforme,
  PageDeclarationPerte,
  PageDocument,
  PageDossierSortie,
  PageEvenementHistorique,
  PageExercice,
  PagePeriode,
  Panier,
  Periode,
  PieceDecomposition,
  PieceMouvement,
  ResultatConversionPanier,
  Commande,
  Contrat,
  CreationDecompte,
  CreationImmobilisationEnCours,
  Decompte,
  DefinitionAttribut,
  DemandeMiseEnServiceIec,
  Fournisseur,
  ImmobilisationEnCours,
  Import,
  Indicateur,
  LieuCarte,
  Localisation,
  Marque,
  MasqueCode,
  Moi,
  Modele,
  ModeleEtiquette,
  Notification,
  PageAgent,
  PageBienResume,
  PageCategorie,
  PageCommande,
  PageContrat,
  PageFournisseur,
  PageImmobilisationEnCours,
  PageImport,
  PageLocalisation,
  PageMarque,
  PageModele,
  PageNotification,
  PagePieceEntree,
  PageStructure,
  PageTache,
  PageTauxChange,
  PageUtilisateur,
  PageValeurReferentiel,
  PieceEntree,
  PreferencesNotification,
  Probleme,
  RapportImport,
  ResultatLot,
  Structure,
  TableauDeBord,
  Tache,
  TacheAsynchrone,
  TauxChange,
  Utilisateur,
  ValeurReferentiel,
  PageZoneInventaire,
  PropositionZone,
  ZoneInventaire,
} from '@sigp/contracts';

export class ErreurApi extends Error {
  constructor(
    readonly probleme: Probleme,
    readonly statut: number,
  ) {
    super(probleme.detail ?? probleme.title);
  }
}

/** Appel à l'API via le proxy de développement : le cookie de session reste sur la même origine. */
export async function appeler<T>(
  chemin: string,
  options: {
    entiteId?: string;
    method?: string;
    corps?: unknown;
    ifMatch?: string;
    cleIdempotence?: string;
    contentType?: string;
  } = {},
): Promise<T> {
  const method = options.method ?? (options.corps === undefined ? 'GET' : 'PUT');
  const cle =
    options.cleIdempotence ??
    (method === 'POST' && options.corps !== undefined ? crypto.randomUUID() : undefined);
  const reponse = await fetch(chemin, {
    method,
    headers: {
      accept: 'application/json',
      ...(options.corps !== undefined ? { 'content-type': options.contentType ?? 'application/json' } : {}),
      ...(options.entiteId ? { 'x-entite-id': options.entiteId } : {}),
      ...(options.ifMatch ? { 'if-match': options.ifMatch } : {}),
      ...(cle ? { 'idempotency-key': cle } : {}),
    },
    ...(options.corps !== undefined ? { body: JSON.stringify(options.corps) } : {}),
  });
  if (!reponse.ok) {
    const probleme = (await reponse.json()) as Probleme;
    throw new ErreurApi(probleme, reponse.status);
  }
  if (reponse.status === 204) return undefined as T;
  return (await reponse.json()) as T;
}

/** Dépôt multipart (photo de profil, documents, imports…). */
export async function deposerFichier<T>(
  chemin: string,
  options: {
    entiteId: string;
    champ?: string;
    fichier: File;
    method?: string;
    champs?: Record<string, string>;
  },
): Promise<T> {
  const corps = new FormData();
  corps.append(options.champ ?? 'fichier', options.fichier);
  if (options.champs) {
    for (const [cle, valeur] of Object.entries(options.champs)) corps.append(cle, valeur);
  }
  const reponse = await fetch(chemin, {
    method: options.method ?? 'PUT',
    headers: {
      accept: 'application/json',
      'x-entite-id': options.entiteId,
      'idempotency-key': crypto.randomUUID(),
    },
    body: corps,
  });
  if (!reponse.ok) {
    const probleme = (await reponse.json()) as Probleme;
    throw new ErreurApi(probleme, reponse.status);
  }
  if (reponse.status === 204) return undefined as T;
  return (await reponse.json()) as T;
}

export type {
  Agent,
  Affectation,
  ApercuMasqueCode,
  ApercuPanier,
  Bien,
  BienPortail,
  BienAjoute,
  BienPositionne,
  CleApi,
  CleApiCreee,
  DroitCleApi,
  BienResume,
  CampagneInventaire,
  CarteBiens,
  ClotureAnnuelle,
  CommissionReforme,
  CorrectionAcquisition,
  Categorie,
  DeclarationPerte,
  DefinitionCircuit,
  EtapeCircuit,
  StatutDefinitionCircuit,
  DefinitionEtat,
  DemandeReouverture,
  Document,
  DossierSortie,
  Ecriture,
  LotExport,
  OperationValorisation,
  PlanAmortissement,
  RapprochementComptable,
  TraitementDotation,
  PageTraitementDotation,
  PageBienPortail,
  PageDefinitionCircuit,
  PageEcriture,
  PageLotExport,
  PageOperationValorisation,
  PageReprise,
  PieceASigner,
  Reprise,
  EtatDemarrage,
  Parcours,
  EvenementHistorique,
  Exercice,
  FicheDetenteur,
  PageAffectation,
  PageCampagneInventaire,
  PageCommissionReforme,
  PageDeclarationPerte,
  PageDocument,
  PageDossierSortie,
  PageEvenementHistorique,
  PageExercice,
  PagePeriode,
  Panier,
  Periode,
  PieceDecomposition,
  PieceMouvement,
  ResultatConversionPanier,
  Commande,
  Contrat,
  CreationDecompte,
  CreationImmobilisationEnCours,
  Decompte,
  DefinitionAttribut,
  DemandeMiseEnServiceIec,
  Fournisseur,
  ImmobilisationEnCours,
  Import,
  Indicateur,
  LieuCarte,
  Localisation,
  Marque,
  MasqueCode,
  Moi,
  Modele,
  ModeleEtiquette,
  Notification,
  PageAgent,
  PageBienResume,
  PageCategorie,
  PageCommande,
  PageContrat,
  PageFournisseur,
  PageImmobilisationEnCours,
  PageImport,
  PageLocalisation,
  PageMarque,
  PageModele,
  PageNotification,
  PagePieceEntree,
  PageStructure,
  PageTache,
  PageTauxChange,
  PageUtilisateur,
  PageValeurReferentiel,
  PieceEntree,
  PreferencesNotification,
  RapportImport,
  ResultatLot,
  Structure,
  TableauDeBord,
  Tache,
  TacheAsynchrone,
  TauxChange,
  Utilisateur,
  ValeurReferentiel,
  PageZoneInventaire,
  PropositionZone,
  ZoneInventaire,
};
