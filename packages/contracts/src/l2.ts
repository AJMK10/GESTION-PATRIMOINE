/** Types L2 (Vague 2 GMAO + Vague 3 exploitation) — contrats applicatifs. */

export type CriticiteBien = 'A' | 'B' | 'C';
export type UrgenceIntervention = 'BASSE' | 'NORMALE' | 'HAUTE' | 'CRITIQUE';
export type TypeOrdreTravail = 'CORRECTIF' | 'PREVENTIF' | 'CONFORMITE' | 'AMELIORATION';
export type StatutOrdreTravail =
  'BROUILLON' | 'SOUMIS' | 'VALIDE' | 'EN_COURS' | 'CLOTURE' | 'REJETE' | 'ANNULE';

export type DemandeIntervention = {
  id: string;
  entiteId: string;
  numero?: string | null;
  bienId: string;
  incidentId?: string | null;
  libelle: string;
  description?: string | null;
  urgence: UrgenceIntervention;
  statut: 'OUVERTE' | 'CONVERTIE' | 'REJETEE' | 'ANNULEE';
  ordreTravailId?: string | null;
  version: number;
};

export type CreationDemandeIntervention = {
  bienId: string;
  libelle: string;
  description?: string;
  urgence?: UrgenceIntervention;
  incidentId?: string;
};

export type PageDemandeIntervention = {
  donnees: DemandeIntervention[];
  page: number;
  taille: number;
  total: number;
};

export type OrdreTravail = {
  id: string;
  entiteId: string;
  numero?: string | null;
  bienId: string;
  demandeInterventionId?: string | null;
  planOccurrenceId?: string | null;
  contratId?: string | null;
  typeOt: TypeOrdreTravail;
  libelle: string;
  description?: string | null;
  priorite: UrgenceIntervention;
  criticiteBien?: CriticiteBien | null;
  statut: StatutOrdreTravail;
  datePlanifiee?: string | null;
  dateLimiteSla?: string | null;
  assigneA?: string | null;
  prestataireId?: string | null;
  checklist: unknown[];
  coutMainOeuvre: string;
  coutPieces: string;
  coutExterne: string;
  initiePar?: string | null;
  /** Personne choisie pour valider (validation contrôlée). */
  valideurDesigneId?: string | null;
  valideurDesigneNom?: string | null;
  version: number;
};

export type ValideurPossible = { id: string; nom: string };

export type CreationOrdreTravail = {
  bienId: string;
  libelle: string;
  description?: string;
  typeOt?: TypeOrdreTravail;
  priorite?: UrgenceIntervention;
  contratId?: string;
  datePlanifiee?: string;
  demandeInterventionId?: string;
  checklist?: unknown[];
};

export type PageOrdreTravail = {
  donnees: OrdreTravail[];
  page: number;
  taille: number;
  total: number;
};

export type CreationCompteRendu = {
  resume: string;
  travauxRealises?: string;
  checklistResultat?: unknown[];
  compteurReleve?: number;
  documentId?: string;
  photoAvantDocumentId?: string;
  photoApresDocumentId?: string;
  signatureBase64?: string;
};

export type CompteRendu = {
  id: string;
  ordreTravailId: string;
  resume: string;
  travauxRealises?: string | null;
  checklistResultat: unknown[];
  compteurReleve?: string | null;
  documentId?: string | null;
  photoAvantDocumentId?: string | null;
  photoApresDocumentId?: string | null;
  signatureBase64?: string | null;
  version: number;
};

export type PlanMaintenance = {
  id: string;
  entiteId: string;
  code: string;
  libelle: string;
  bienId?: string | null;
  categorieId?: string | null;
  contratId?: string | null;
  typeDeclencheur: 'CALENDAIRE' | 'COMPTEUR' | 'MIXTE';
  periodiciteJours?: number | null;
  seuilCompteur?: string | null;
  uniteCompteur?: 'HEURES' | 'KM' | 'CYCLES' | null;
  checklist: unknown[];
  priorite: UrgenceIntervention;
  actif: boolean;
  prochaineEcheance?: string | null;
  version: number;
};

export type CreationPlanMaintenance = {
  code: string;
  libelle: string;
  bienId?: string;
  categorieId?: string;
  contratId?: string;
  typeDeclencheur: 'CALENDAIRE' | 'COMPTEUR' | 'MIXTE';
  periodiciteJours?: number;
  seuilCompteur?: number;
  uniteCompteur?: 'HEURES' | 'KM' | 'CYCLES';
  checklist?: unknown[];
  priorite?: UrgenceIntervention;
  prochaineEcheance?: string;
};

export type PagePlanMaintenance = {
  donnees: PlanMaintenance[];
  page: number;
  taille: number;
  total: number;
};

export type ExigenceConformite = {
  id: string;
  entiteId: string;
  code: string;
  libelle: string;
  domaine: string;
  periodiciteJours: number;
  bienId?: string | null;
  categorieId?: string | null;
  localisationId?: string | null;
  actif: boolean;
  prochaineEcheance?: string | null;
  alerteJoursAvant: number;
  version: number;
};

export type CreationExigenceConformite = {
  code: string;
  libelle: string;
  domaine: string;
  periodiciteJours: number;
  bienId?: string;
  categorieId?: string;
  localisationId?: string;
  prochaineEcheance?: string;
  alerteJoursAvant?: number;
};

export type PageExigenceConformite = {
  donnees: ExigenceConformite[];
  page: number;
  taille: number;
  total: number;
};

export type CreationControleConformite = {
  exigenceConformiteId: string;
  dateControle: string;
  resultat: 'CONFORME' | 'NON_CONFORME' | 'A_SURVEILLER';
  observations?: string;
  documentId?: string;
};

export type ControleConformite = {
  id: string;
  exigenceConformiteId: string;
  dateControle: string;
  resultat: string;
  observations?: string | null;
  documentId?: string | null;
  version: number;
};

export type PoliceAssurance = {
  id: string;
  entiteId: string;
  numeroPolice: string;
  assureur: string;
  typeCouverture: string;
  dateDebut: string;
  dateFin: string;
  primeAnnuelle?: string | null;
  actif: boolean;
  bienIds: string[];
  version: number;
};

export type CreationPoliceAssurance = {
  numeroPolice: string;
  assureur: string;
  typeCouverture?: string;
  dateDebut: string;
  dateFin: string;
  primeAnnuelle?: number;
  contratId?: string;
  bienIds?: string[];
};

export type PagePoliceAssurance = {
  donnees: PoliceAssurance[];
  page: number;
  taille: number;
  total: number;
};

export type FicheVehicule = {
  id: string;
  entiteId: string;
  bienId: string;
  immatriculation?: string | null;
  compteurKm: string;
  affecteAgentId?: string | null;
  prochainControle?: string | null;
  prochainEntretien?: string | null;
  version: number;
};

export type CreationFicheVehicule = {
  bienId: string;
  immatriculation?: string;
  numeroCarteGrise?: string;
  dateMiseCirculation?: string;
  compteurKm?: number;
  affecteAgentId?: string;
  prochainControle?: string;
  prochainEntretien?: string;
};

export type PageFicheVehicule = {
  donnees: FicheVehicule[];
  page: number;
  taille: number;
  total: number;
};

export type Bail = {
  id: string;
  entiteId: string;
  libelle: string;
  typeBail: string;
  localisationId?: string | null;
  bailleur?: string | null;
  surfaceM2?: string | null;
  loyerMensuel?: string | null;
  dateDebut: string;
  dateFin?: string | null;
  prochaineEcheance?: string | null;
  statut: string;
  version: number;
};

export type CreationBail = {
  libelle: string;
  typeBail?: string;
  localisationId?: string;
  bailleur?: string;
  surfaceM2?: number;
  loyerMensuel?: number;
  dateDebut: string;
  dateFin?: string;
  prochaineEcheance?: string;
  contratId?: string;
};

export type PageBail = {
  donnees: Bail[];
  page: number;
  taille: number;
  total: number;
};

export type PieceMro = {
  id: string;
  entiteId: string;
  code: string;
  libelle: string;
  stockMinimal: string;
  stockActuel: string;
  unite: string;
  coutUnitaire: string;
  actif: boolean;
  version: number;
};

export type CreationPieceMro = {
  code: string;
  libelle: string;
  stockMinimal?: number;
  stockActuel?: number;
  unite?: string;
  coutUnitaire?: number;
};

export type PagePieceMro = {
  donnees: PieceMro[];
  page: number;
  taille: number;
  total: number;
};

export type DemandeEquipement = {
  id: string;
  entiteId: string;
  numero?: string | null;
  libelle: string;
  justification?: string | null;
  quantite: number;
  statut: string;
  version: number;
};

export type CreationDemandeEquipement = {
  libelle: string;
  justification?: string;
  categorieId?: string;
  quantite?: number;
};

export type PageDemandeEquipement = {
  donnees: DemandeEquipement[];
  page: number;
  taille: number;
  total: number;
};

export type PretBien = {
  id: string;
  entiteId: string;
  numero?: string | null;
  bienId: string;
  emprunteurAgentId?: string | null;
  emprunteurLibelle?: string | null;
  dateDebut: string;
  dateRetourPrevue: string;
  dateRetourReelle?: string | null;
  statut: string;
  version: number;
};

export type CreationPretBien = {
  bienId: string;
  emprunteurAgentId?: string;
  emprunteurLibelle?: string;
  dateDebut: string;
  dateRetourPrevue: string;
};

export type PagePretBien = {
  donnees: PretBien[];
  page: number;
  taille: number;
  total: number;
};

export type CompteServiceBi = {
  id: string;
  entiteId: string;
  libelle: string;
  clientId: string;
  perimetreEntites: string[];
  statut: string;
  version: number;
};

export type CreationCompteServiceBi = {
  libelle: string;
  clientId: string;
  perimetreEntites: string[];
};

export type PageCompteServiceBi = {
  donnees: CompteServiceBi[];
  page: number;
  taille: number;
  total: number;
};

export type LigneConsolidation = {
  groupeId: string;
  entiteId: string;
  entiteCode: string;
  raisonSociale: string;
  deviseTenue: string;
  nbBiensActifs: string;
  valeurBrute: string;
};

export type PageConsolidation = {
  donnees: LigneConsolidation[];
  mention: string;
};

/** Consolidation de groupe des immobilisations (ENT-01). Montants en chaînes décimales. */
export type MontantsConsolides = { brut: string; amortissements: string; vnc: string };

export type OrigineTauxConsolidation = 'IDENTITE' | 'SAISIE' | 'IMPORT' | 'PARITE_FIXE';

export type ContributionEntiteConsolidation = {
  entiteId: string;
  code: string;
  raisonSociale: string;
  deviseTenue: string;
  taux: string | null;
  origineTaux: OrigineTauxConsolidation | null;
  dateTaux: string | null;
  nombreBiens: number;
  local: MontantsConsolides;
  converti: MontantsConsolides | null;
};

export type EliminationIntraGroupe = {
  type: 'MARGE_INTERNE' | 'DOUBLE_COMPTE';
  bordereauId: string;
  bordereauNumero: string | null;
  pieceEntreeId: string;
  pieceEntreeNumero: string | null;
  cedant: string;
  receveur: string;
  dateTransfert: string;
  nombreBiens: number;
  vncCedee: string | null;
  valeurEntree: string | null;
  marge: string | null;
  amortissementMarge: string | null;
  ajustement: MontantsConsolides;
};

export type AnomalieConsolidation = {
  type: 'TAUX_MANQUANT' | 'TRANSFERT_SANS_ENTREE';
  message: string;
  entiteCode?: string;
  bordereauNumero?: string | null;
  montant?: string | null;
};

export type ConsolidationGroupe = {
  groupe: { id: string; code: string; libelle: string };
  dateArrete: string;
  devise: string;
  decimales: number;
  methode: 'COURS_DE_CLOTURE';
  statut: 'COMPLETE' | 'PARTIELLE' | 'INCOMPLETE';
  entites: ContributionEntiteConsolidation[];
  horsPerimetre: { entiteId: string; code: string; raisonSociale: string }[];
  eliminations: EliminationIntraGroupe[];
  anomalies: AnomalieConsolidation[];
  totaux: { cumul: MontantsConsolides; eliminations: MontantsConsolides; consolide: MontantsConsolides };
  mention: string;
};

export type TypeEvenementVehicule =
  'MISSION' | 'CARBURANT' | 'CONTROLE' | 'SINISTRE' | 'AFFECTATION' | 'ENTRETIEN';

export type EvenementVehicule = {
  id: string;
  entiteId: string;
  ficheVehiculeId: string;
  typeEvenement: TypeEvenementVehicule;
  dateEvenement: string;
  libelle: string;
  compteurKm?: string | null;
  montant?: string | null;
  litres?: string | null;
  litresAux100?: string | null;
  alerteConsommation: boolean;
  destination?: string | null;
  motifMission?: string | null;
  ordreTravailId?: string | null;
  statut: string;
  version: number;
};

export type CreationEvenementVehicule = {
  ficheVehiculeId: string;
  typeEvenement: TypeEvenementVehicule;
  dateEvenement: string;
  libelle: string;
  compteurKm?: number;
  montant?: number;
  litres?: number;
  destination?: string;
  motifMission?: string;
  ordreTravailId?: string;
};

export type PageEvenementVehicule = {
  donnees: EvenementVehicule[];
  page: number;
  taille: number;
  total: number;
};

export type Sinistre = {
  id: string;
  entiteId: string;
  policeId?: string | null;
  bienId: string;
  dateSinistre: string;
  libelle: string;
  montantEstime?: string | null;
  montantIndemnise?: string | null;
  statut: string;
  referenceAssureur?: string | null;
  version: number;
};

export type CreationSinistre = {
  bienId: string;
  dateSinistre: string;
  libelle: string;
  policeId?: string;
  montantEstime?: number;
  referenceAssureur?: string;
};

export type PageSinistre = {
  donnees: Sinistre[];
  page: number;
  taille: number;
  total: number;
};

export type FicheImmeuble = {
  id: string;
  entiteId: string;
  bienId: string;
  localisationId?: string | null;
  typeImmeuble: string;
  adresse?: string | null;
  superficieTerrainM2?: string | null;
  superficieBatieM2?: string | null;
  titreFoncier?: string | null;
  acdReference?: string | null;
  lot?: string | null;
  ilot?: string | null;
  statutJuridique: string;
  domaine?: string | null;
  anneeConstruction?: number | null;
  nbNiveaux?: number | null;
  valeurVenale?: string | null;
  dateExpertise?: string | null;
  latitude?: string | null;
  longitude?: string | null;
  version: number;
};

export type CreationFicheImmeuble = {
  bienId: string;
  typeImmeuble?: string;
  localisationId?: string;
  adresse?: string;
  superficieTerrainM2?: number;
  superficieBatieM2?: number;
  titreFoncier?: string;
  acdReference?: string;
  lot?: string;
  ilot?: string;
  statutJuridique?: string;
  domaine?: string;
  anneeConstruction?: number;
  nbNiveaux?: number;
  valeurVenale?: number;
  dateExpertise?: string;
  latitude?: number;
  longitude?: number;
};

export type PageFicheImmeuble = {
  donnees: FicheImmeuble[];
  page: number;
  taille: number;
  total: number;
};

export type IndicateursGmao = {
  otOuverts: number;
  otEnRetardSla: number;
  mttrHeures: number | null;
  mtbfJours: number | null;
  partPreventifPct: number | null;
  coutMaintenanceCumule: string;
  garantiesEcheanceJ90: number;
  garantiesEcheanceJ30: number;
  garantiesEcheanceJ7: number;
};

export type ReservationVehicule = {
  id: string;
  entiteId: string;
  numero?: string | null;
  ficheVehiculeId?: string | null;
  dateDebut: string;
  dateFin: string;
  destination: string;
  motif?: string | null;
  nbPassagers: number;
  kmDepart?: string | null;
  kmRetour?: string | null;
  statut: string;
  version: number;
};

export type CreationReservationVehicule = {
  dateDebut: string;
  dateFin: string;
  destination: string;
  motif?: string;
  nbPassagers?: number;
  ficheVehiculeId?: string;
  chauffeurAgentId?: string;
};

export type PageReservationVehicule = {
  donnees: ReservationVehicule[];
  page: number;
  taille: number;
  total: number;
};

export type InfractionVehicule = {
  id: string;
  entiteId: string;
  ficheVehiculeId: string;
  agentId?: string | null;
  dateInfraction: string;
  libelle: string;
  montantAmende?: string | null;
  imputee: boolean;
  statut: string;
  version: number;
};

export type CreationInfractionVehicule = {
  ficheVehiculeId: string;
  dateInfraction: string;
  libelle: string;
  agentId?: string;
  montantAmende?: number;
};

export type PageInfractionVehicule = {
  donnees: InfractionVehicule[];
  page: number;
  taille: number;
  total: number;
};

export type TableauBordFlotte = {
  nbVehicules: number;
  immobilises: number;
  coutCarburant: string;
  kmParcourus: string;
  coutAuKm: string | null;
  reservationsActives: number;
  infractionsOuvertes: number;
  alertesDocuments: number;
};

export type OccupationImmeuble = {
  id: string;
  entiteId: string;
  ficheImmeubleId: string;
  occupantLibelle: string;
  typeOccupant: string;
  surfaceM2?: string | null;
  dateDebut: string;
  dateFin?: string | null;
  actif: boolean;
  version: number;
};

export type CreationOccupationImmeuble = {
  ficheImmeubleId: string;
  occupantLibelle: string;
  typeOccupant?: string;
  surfaceM2?: number;
  dateDebut: string;
  dateFin?: string;
};

export type PageOccupationImmeuble = {
  donnees: OccupationImmeuble[];
  page: number;
  taille: number;
  total: number;
};

export type AppelLoyer = {
  id: string;
  entiteId: string;
  bailId: string;
  periodeDebut: string;
  periodeFin: string;
  montantDu: string;
  montantPaye: string;
  dateEcheance: string;
  datePaiement?: string | null;
  statut: string;
  version: number;
};

export type CreationAppelLoyer = {
  bailId: string;
  periodeDebut: string;
  periodeFin: string;
  montantDu: number;
  dateEcheance: string;
};

export type PageAppelLoyer = {
  donnees: AppelLoyer[];
  page: number;
  taille: number;
  total: number;
};

export type ContentieuxFoncier = {
  id: string;
  entiteId: string;
  ficheImmeubleId?: string | null;
  libelle: string;
  parties?: string | null;
  juridiction?: string | null;
  etape: string;
  dateOuverture: string;
  decision?: string | null;
  version: number;
};

export type CreationContentieuxFoncier = {
  libelle: string;
  ficheImmeubleId?: string;
  parties?: string;
  juridiction?: string;
  dateOuverture?: string;
};

export type PageContentieuxFoncier = {
  donnees: ContentieuxFoncier[];
  page: number;
  taille: number;
  total: number;
};

export type FeatureCollectionGeoJson = {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    geometry: { type: 'Point'; coordinates: [number, number] } | null;
    properties: Record<string, unknown>;
  }>;
};

/** Cycle de vie documenté (AJ-09, AJ-10) : statuts à libellé unique et transitions autorisées. */
export type StatutCycleVie = {
  objet: 'BIEN' | 'IMMOBILISATION_EN_COURS' | 'REGIME';
  code: string;
  libelle: string;
  description: string;
  ordre: number;
  terminal: boolean;
};

export type TransitionCycleVie = {
  code: string;
  de: string | null;
  vers: string;
  declencheur: string;
  modeSortieRequis: string | null;
  source: string;
};

export type CycleDeVie = {
  statuts: StatutCycleVie[];
  transitions: TransitionCycleVie[];
  transitionsRegime: TransitionCycleVie[];
};
