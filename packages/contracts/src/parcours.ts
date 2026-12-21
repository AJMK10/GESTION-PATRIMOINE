/** Avancement de l'organisation dans le parcours SIGP de A à Z (tutoriel guidé). */
export type Parcours = {
  validationSimple: boolean;
  nbLieux: number;
  nbServices: number;
  nbAgents: number;
  nbUtilisateurs: number;
  nbBiens: number;
  /** Biens physiques encore sans photo. */
  nbBiensSansPhoto: number;
  nbBiensNonEtiquetes: number;
  /** Biens étiquetés mais pas encore confiés à quelqu'un (en stock). */
  nbBiensNonAffectes: number;
  nbBiensEnService: number;
  nbReparations: number;
  nbInventairesTermines: number;
  nbInventairesEnCours: number;
  nbProposesReforme: number;
  nbSortis: number;
  nbExercicesClotures: number;
};
