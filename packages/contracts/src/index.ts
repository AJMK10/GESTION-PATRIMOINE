import type { components, operations, paths } from './schema.js';

export type { components, operations, paths };

export type Schemas = components['schemas'];

export type Moi = Schemas['Moi'];
export type EntiteAutorisee = Schemas['EntiteAutorisee'];
export type PermissionsEffectives = Schemas['PermissionsEffectives'];
export type PermissionEffective = Schemas['PermissionEffective'];
export type TableauDeBord = Schemas['TableauDeBord'];
export type Indicateur = Schemas['Indicateur'];
export type PreferencesUtilisateur = Schemas['PreferencesUtilisateur'];
export type EtatDemarrage = Schemas['EtatDemarrage'];
export type DemandeAjoutSimple = Schemas['DemandeAjoutSimple'];
export type BienAjoute = Schemas['BienAjoute'];
export type LieuCarte = Schemas['LieuCarte'];
export type CarteBiens = Schemas['CarteBiens'];
export type EtatsEquipements = Schemas['EtatsEquipements'];
export type EtatEquipement = Schemas['EtatEquipement'];
export type BienPositionne = Schemas['BienPositionne'];
export type PositionGpsBien = Schemas['PositionGpsBien'];
export type CleApi = Schemas['CleApi'];
export type CleApiCreee = Schemas['CleApiCreee'];
export type CreationCleApi = Schemas['CreationCleApi'];
export type DroitCleApi = Schemas['DroitCleApi'];
export type PersonneCleApi = Schemas['PersonneCleApi'];
export type Structure = Schemas['Structure'];
export type PageStructure = Schemas['PageStructure'];
export type CreationStructure = Schemas['CreationStructure'];
export type ModificationStructure = Schemas['ModificationStructure'];
export type Desactivation = Schemas['Desactivation'];
export type DeplacementStructure = Schemas['DeplacementStructure'];
export type Localisation = Schemas['Localisation'];
export type PageLocalisation = Schemas['PageLocalisation'];
export type CreationLocalisation = Schemas['CreationLocalisation'];
export type ModificationLocalisation = Schemas['ModificationLocalisation'];
export type DemandeEtiquettesLocaux = Schemas['DemandeEtiquettesLocaux'];
export type Categorie = Schemas['Categorie'];
export type PageCategorie = Schemas['PageCategorie'];
export type CreationCategorie = Schemas['CreationCategorie'];
export type ModificationCategorie = Schemas['ModificationCategorie'];
export type ParametresComptablesCategorie = Schemas['ParametresComptablesCategorie'];
export type DefinitionAttribut = Schemas['DefinitionAttribut'];
export type CreationDefinitionAttribut = Schemas['CreationDefinitionAttribut'];
export type Fournisseur = Schemas['Fournisseur'];
export type PageFournisseur = Schemas['PageFournisseur'];
export type CreationFournisseur = Schemas['CreationFournisseur'];
export type Marque = Schemas['Marque'];
export type PageMarque = Schemas['PageMarque'];
export type CreationMarque = Schemas['CreationMarque'];
export type Modele = Schemas['Modele'];
export type PageModele = Schemas['PageModele'];
export type CreationModele = Schemas['CreationModele'];
export type DemandeFusion = Schemas['DemandeFusion'];
export type Contrat = Schemas['Contrat'];
export type PageContrat = Schemas['PageContrat'];
export type CreationContrat = Schemas['CreationContrat'];
export type RattachementBiens = Schemas['RattachementBiens'];
export type ValeurReferentiel = Schemas['ValeurReferentiel'];
export type PageValeurReferentiel = Schemas['PageValeurReferentiel'];
export type CreationValeurReferentiel = Schemas['CreationValeurReferentiel'];
export type TauxChange = Schemas['TauxChange'];
export type PageTauxChange = Schemas['PageTauxChange'];
export type CreationTauxChange = Schemas['CreationTauxChange'];
export type Agent = Schemas['Agent'];
export type PageAgent = Schemas['PageAgent'];
export type CreationAgent = Schemas['CreationAgent'];
export type DepartAgent = Schemas['DepartAgent'];
export type MasqueCode = Schemas['MasqueCode'];
export type ModificationMasqueCode = Schemas['ModificationMasqueCode'];
export type ApercuMasqueCode = Schemas['ApercuMasqueCode'];
export type ModeleEtiquette = Schemas['ModeleEtiquette'];
export type CreationModeleEtiquette = Schemas['CreationModeleEtiquette'];
export type Import = Schemas['Import'];
export type PageImport = Schemas['PageImport'];
export type RapportImport = Schemas['RapportImport'];
export type TypeImport = Schemas['TypeImport'];
export type TacheAsynchrone = Schemas['TacheAsynchrone'];
export type PageTacheAsynchrone = Schemas['PageTacheAsynchrone'];
export type Commande = Schemas['Commande'];
export type PageCommande = Schemas['PageCommande'];
export type CreationCommande = Schemas['CreationCommande'];
export type ModificationCommande = Schemas['ModificationCommande'];
export type CreationLigneCommande = Schemas['CreationLigneCommande'];
export type LigneCommande = Schemas['LigneCommande'];
export type PieceEntree = Schemas['PieceEntree'];
export type PagePieceEntree = Schemas['PagePieceEntree'];
export type CreationPieceEntree = Schemas['CreationPieceEntree'];
export type ModificationPieceEntree = Schemas['ModificationPieceEntree'];
export type LignePieceEntree = Schemas['LignePieceEntree'];
export type Bien = Schemas['Bien'];
export type BienResume = Schemas['BienResume'];
export type PageBienResume = Schemas['PageBienResume'];
export type ModificationBien = Schemas['ModificationBien'];
export type CreationCorrectionAcquisition = Schemas['CreationCorrectionAcquisition'];
export type CorrectionAcquisition = Schemas['CorrectionAcquisition'];
export type DemandeAffectation = Schemas['DemandeAffectation'];
export type DemandeTransfert = Schemas['DemandeTransfert'];
export type DemandeRestitution = Schemas['DemandeRestitution'];
export type DemandeSignature = Schemas['DemandeSignature'];
export type PieceMouvement = Schemas['PieceMouvement'];
export type Affectation = Schemas['Affectation'];
export type PageAffectation = Schemas['PageAffectation'];
export type Panier = Schemas['Panier'];
export type LignePanier = Schemas['LignePanier'];
export type AjoutLignePanier = Schemas['AjoutLignePanier'];
export type DemandeApercuPanier = Schemas['DemandeApercuPanier'];
export type ApercuPanier = Schemas['ApercuPanier'];
export type ConversionPanier = Schemas['ConversionPanier'];
export type ResultatConversionPanier = Schemas['ResultatConversionPanier'];
export type OperationPanier = Schemas['OperationPanier'];
export type FicheDetenteur = Schemas['FicheDetenteur'];
export type AttestationNonDetention = Schemas['AttestationNonDetention'];
export type CreationAttestationNonDetention = Schemas['CreationAttestationNonDetention'];
export type EvenementHistorique = Schemas['EvenementHistorique'];
export type PageEvenementHistorique = Schemas['PageEvenementHistorique'];
export type SituationBien = Schemas['SituationBien'];
export type Exercice = Schemas['Exercice'];
export type Periode = Schemas['Periode'];
export type CreationExercice = Schemas['CreationExercice'];
export type PageExercice = Schemas['PageExercice'];
export type PagePeriode = Schemas['PagePeriode'];
export type CampagneInventaire = Schemas['CampagneInventaire'];
export type CreationCampagneInventaire = Schemas['CreationCampagneInventaire'];
export type PageCampagneInventaire = Schemas['PageCampagneInventaire'];
export type PerimetreCampagne = Schemas['PerimetreCampagne'];
export type TypeCampagne = Schemas['TypeCampagne'];
export type ZoneInventaire = Schemas['ZoneInventaire'];
export type CreationZoneInventaire = Schemas['CreationZoneInventaire'];
export type PageZoneInventaire = Schemas['PageZoneInventaire'];
export type EquipeInventaire = Schemas['EquipeInventaire'];
export type GenerationZones = Schemas['GenerationZones'];
export type PropositionZone = Schemas['PropositionZone'];
export type PlanAmortissement = Schemas['PlanAmortissement'];
export type PageLigneAmortissement = Schemas['PageLigneAmortissement'];
export type TraitementDotation = Schemas['TraitementDotation'];
export type CreationTraitementDotation = Schemas['CreationTraitementDotation'];
export type PageTraitementDotation = Schemas['PageTraitementDotation'];
export type DossierSortie = Schemas['DossierSortie'];
export type CreationDossierSortie = Schemas['CreationDossierSortie'];
export type PageDossierSortie = Schemas['PageDossierSortie'];
export type LigneDossierSortie = Schemas['LigneDossierSortie'];
export type CommissionReforme = Schemas['CommissionReforme'];
export type CreationCommissionReforme = Schemas['CreationCommissionReforme'];
export type PageCommissionReforme = Schemas['PageCommissionReforme'];
export type TableCoefficientsDegressifs = Schemas['TableCoefficientsDegressifs'];
export type CreationTableCoefficientsDegressifs = Schemas['CreationTableCoefficientsDegressifs'];
export type PvReforme = Schemas['PvReforme'];
export type AvisLigneSortie = Schemas['AvisLigneSortie'];
export type ExecutionSortieActe = Schemas['ExecutionSortieActe'];
export type CreationExecutionSortie = Schemas['CreationExecutionSortie'];
export type DeclarationPerte = Schemas['DeclarationPerte'];
export type CreationDeclarationPerte = Schemas['CreationDeclarationPerte'];
export type PageDeclarationPerte = Schemas['PageDeclarationPerte'];
export type DemandeReouverture = Schemas['DemandeReouverture'];
export type ActionMotivee = Schemas['ActionMotivee'];
export type OperationValorisation = Schemas['OperationValorisation'];
export type CreationOperationValorisation = Schemas['CreationOperationValorisation'];
export type PageOperationValorisation = Schemas['PageOperationValorisation'];
export type DefinitionEtat = Schemas['DefinitionEtat'];
export type PaquetSynchronisation = Schemas['PaquetSynchronisation'];
export type ElementInstantane = Schemas['ElementInstantane'];
export type LotSynchronisation = Schemas['LotSynchronisation'];
export type AccuseSynchronisation = Schemas['AccuseSynchronisation'];
export type Constat = Schemas['Constat'];
export type ResultatRapprochementBien = Schemas['ResultatRapprochementBien'];
export type PageResultatRapprochementBien = Schemas['PageResultatRapprochementBien'];
export type EcartInventaire = Schemas['EcartInventaire'];
export type PageEcartInventaire = Schemas['PageEcartInventaire'];
export type DecisionEcart = Schemas['DecisionEcart'];
export type LotRegularisation = Schemas['LotRegularisation'];
export type CreationLotRegularisation = Schemas['CreationLotRegularisation'];
export type ResultatActionsMasse = Schemas['ResultatActionsMasse'];
export type AvancementCampagne = Schemas['AvancementCampagne'];
export type ActiviteInventaire = Schemas['ActiviteInventaire'];
export type SchemaComptable = Schemas['SchemaComptable'];
export type VersionSchemaComptable = Schemas['VersionSchemaComptable'];
export type Ecriture = Schemas['Ecriture'];
export type PageEcriture = Schemas['PageEcriture'];
export type LotExport = Schemas['LotExport'];
export type PageLotExport = Schemas['PageLotExport'];
export type CreationLotExport = Schemas['CreationLotExport'];
export type ControleLotExport = Schemas['ControleLotExport'];
export type RapprochementComptable = Schemas['RapprochementComptable'];
export type AmortissementDerogatoire = Schemas['AmortissementDerogatoire'];
export type PageAmortissementDerogatoire = Schemas['PageAmortissementDerogatoire'];
export type ClotureAnnuelle = Schemas['ClotureAnnuelle'];
export type DemandeSimulationPlan = Schemas['DemandeSimulationPlan'];
export type SimulationAmortissement = Schemas['SimulationAmortissement'];
export type LigneAmortissement = Schemas['LigneAmortissement'];
export type BienPortail = Schemas['BienPortail'];
export type PageBienPortail = Schemas['PageBienPortail'];
export type PieceASigner = Schemas['PieceASigner'];
export type CreationDecomposition = Schemas['CreationDecomposition'];
export type PieceDecomposition = Schemas['PieceDecomposition'];
export type CreationEclatement = Schemas['CreationEclatement'];
export type PieceEclatement = Schemas['PieceEclatement'];
export type Document = Schemas['Document'];
export type PageDocument = Schemas['PageDocument'];
export type LienTelechargement = Schemas['LienTelechargement'];
export type DemandeExport = Schemas['DemandeExport'];
export type DemandeImpressionEtiquettes = Schemas['DemandeImpressionEtiquettes'];
export type ConfirmationEtiquetage = Schemas['ConfirmationEtiquetage'];
export type LotConfirmationsEtiquetage = Schemas['LotConfirmationsEtiquetage'];
export type ResultatLot = Schemas['ResultatLot'];
export type ImmobilisationEnCours = Schemas['ImmobilisationEnCours'];
export type PageImmobilisationEnCours = Schemas['PageImmobilisationEnCours'];
export type CreationImmobilisationEnCours = Schemas['CreationImmobilisationEnCours'];
export type Decompte = Schemas['Decompte'];
export type CreationDecompte = Schemas['CreationDecompte'];
export type DemandeMiseEnServiceIec = Schemas['DemandeMiseEnServiceIec'];
export type Utilisateur = Schemas['Utilisateur'];
export type PageUtilisateur = Schemas['PageUtilisateur'];
export type CreationUtilisateur = Schemas['CreationUtilisateur'];
export type AttributionProfil = Schemas['AttributionProfil'];
export type DemandeAttributionProfil = Schemas['DemandeAttributionProfil'];
export type Notification = Schemas['Notification'];
export type PageNotification = Schemas['PageNotification'];
export type PreferencesNotification = Schemas['PreferencesNotification'];
export type Tache = Schemas['Tache'];
export type PageTache = Schemas['PageTache'];
export type DefinitionCircuit = Schemas['DefinitionCircuit'];
export type PageDefinitionCircuit = Schemas['PageDefinitionCircuit'];
export type EtapeCircuit = Schemas['EtapeCircuit'];
export type StatutDefinitionCircuit = Schemas['StatutDefinitionCircuit'];
export type CreationDefinitionCircuit = Schemas['CreationDefinitionCircuit'];
export type ModificationDefinitionCircuit = Schemas['ModificationDefinitionCircuit'];
export type Reprise = Schemas['Reprise'];
export type PageReprise = Schemas['PageReprise'];
export type ExportReversibilite = Schemas['ExportReversibilite'];
export type DemandeExportReversibilite = Schemas['DemandeExportReversibilite'];
export type Manifeste = Schemas['Manifeste'];
export type Probleme = Schemas['Probleme'];
export type CodeErreur = Schemas['CodeErreur'];

export type {
  Bail,
  CompteRendu,
  CompteServiceBi,
  ControleConformite,
  AppelLoyer,
  ContentieuxFoncier,
  CreationAppelLoyer,
  CreationBail,
  CreationCompteRendu,
  CreationCompteServiceBi,
  CreationContentieuxFoncier,
  CreationControleConformite,
  CreationDemandeEquipement,
  CreationDemandeIntervention,
  CreationEvenementVehicule,
  CreationExigenceConformite,
  CreationFicheImmeuble,
  CreationFicheVehicule,
  CreationInfractionVehicule,
  CreationOccupationImmeuble,
  CreationOrdreTravail,
  CreationPieceMro,
  CreationPlanMaintenance,
  CreationPoliceAssurance,
  CreationPretBien,
  CreationReservationVehicule,
  CreationSinistre,
  CriticiteBien,
  DemandeEquipement,
  DemandeIntervention,
  EvenementVehicule,
  ExigenceConformite,
  FeatureCollectionGeoJson,
  FicheImmeuble,
  FicheVehicule,
  IndicateursGmao,
  InfractionVehicule,
  AnomalieConsolidation,
  ConsolidationGroupe,
  ContributionEntiteConsolidation,
  CycleDeVie,
  StatutCycleVie,
  TransitionCycleVie,
  EliminationIntraGroupe,
  LigneConsolidation,
  MontantsConsolides,
  OrigineTauxConsolidation,
  OccupationImmeuble,
  OrdreTravail,
  PageAppelLoyer,
  PageBail,
  PageCompteServiceBi,
  PageConsolidation,
  PageContentieuxFoncier,
  PageDemandeEquipement,
  PageDemandeIntervention,
  PageEvenementVehicule,
  PageExigenceConformite,
  PageFicheImmeuble,
  PageFicheVehicule,
  PageInfractionVehicule,
  PageOccupationImmeuble,
  PageOrdreTravail,
  PagePieceMro,
  PagePlanMaintenance,
  PagePoliceAssurance,
  PagePretBien,
  PageReservationVehicule,
  PageSinistre,
  PieceMro,
  PlanMaintenance,
  PoliceAssurance,
  PretBien,
  ReservationVehicule,
  Sinistre,
  StatutOrdreTravail,
  TableauBordFlotte,
  TypeEvenementVehicule,
  TypeOrdreTravail,
  UrgenceIntervention,
  ValideurPossible,
} from './l2.js';

/** Préfixe de toutes les ressources métier (guide-api.md §1). */
export const PREFIXE_API = '/api/v1';

export type { Parcours } from './parcours.js';
