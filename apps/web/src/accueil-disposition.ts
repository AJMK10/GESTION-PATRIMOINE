/** Accueil personnalisé : blocs du tableau de bord, leur ordre, leur taille, ceux qui sont masqués. */

export type TailleBloc = 'petit' | 'moyen' | 'large';

export type IdBloc =
  | 'actions'
  | 'guide'
  | 'chiffres'
  | 'mon-recap'
  | 'themes'
  | 'evolution'
  | 'a-traiter'
  | 'repartition'
  | 'alertes'
  | 'mouvements'
  | 'biens-recents'
  | 'raccourcis';

export interface BlocAccueil {
  id: IdBloc;
  taille: TailleBloc;
  masque: boolean;
}

export interface DispositionAccueil {
  blocs: BlocAccueil[];
  chiffres: string[] | null;
}

export const TITRES_BLOCS: Record<IdBloc, string> = {
  actions: 'Actions rapides',
  guide: 'Guide pas à pas',
  chiffres: 'Chiffres clés',
  'mon-recap': 'Mon récapitulatif',
  themes: 'Chiffres par thème',
  evolution: 'Évolution du patrimoine',
  'a-traiter': 'À traiter',
  repartition: 'Répartition de la valeur',
  alertes: 'Alertes',
  mouvements: 'Derniers mouvements',
  'biens-recents': 'Derniers biens ajoutés',
  raccourcis: 'Accès rapides',
};

/** Disposition d'origine : celle de l'accueil avant personnalisation. */
export const BLOCS_PAR_DEFAUT: readonly BlocAccueil[] = [
  { id: 'actions', taille: 'large', masque: false },
  { id: 'guide', taille: 'large', masque: false },
  { id: 'mon-recap', taille: 'large', masque: false },
  { id: 'chiffres', taille: 'large', masque: false },
  { id: 'themes', taille: 'large', masque: false },
  { id: 'evolution', taille: 'moyen', masque: false },
  { id: 'a-traiter', taille: 'petit', masque: false },
  { id: 'repartition', taille: 'moyen', masque: false },
  { id: 'alertes', taille: 'petit', masque: false },
  { id: 'mouvements', taille: 'moyen', masque: false },
  { id: 'biens-recents', taille: 'petit', masque: false },
  { id: 'raccourcis', taille: 'moyen', masque: false },
];

export const NB_MAX_CHIFFRES = 8;

const IDS = new Set<string>(BLOCS_PAR_DEFAUT.map((b) => b.id));

/**
 * Blocs dans l'ordre choisi par la personne. Un bloc ajouté à SIGP après son choix prend sa place
 * d'origine (juste après le bloc qui le précède par défaut) ; un bloc inconnu est ignoré.
 */
export function fusionnerBlocs(
  sauves: readonly { id: string; taille: TailleBloc; masque: boolean }[] | null,
) {
  if (!sauves) return BLOCS_PAR_DEFAUT.map((b) => ({ ...b }));
  const resultat: BlocAccueil[] = sauves
    .filter((b): b is BlocAccueil => IDS.has(b.id))
    .map((b) => ({ id: b.id, taille: b.taille, masque: b.masque }));
  BLOCS_PAR_DEFAUT.forEach((defaut, i) => {
    if (resultat.some((b) => b.id === defaut.id)) return;
    const precedent = BLOCS_PAR_DEFAUT.slice(0, i)
      .reverse()
      .find((p) => resultat.some((b) => b.id === p.id));
    const position = precedent ? resultat.findIndex((b) => b.id === precedent.id) + 1 : 0;
    resultat.splice(position, 0, { ...defaut });
  });
  return resultat;
}

/** Déplace un bloc à la place d'un autre (glisser-déposer) parmi les blocs visibles. */
export function deplacerVers<T extends { id: string }>(
  liste: readonly T[],
  id: string,
  cibleId: string,
): T[] {
  const depart = liste.findIndex((b) => b.id === id);
  const arrivee = liste.findIndex((b) => b.id === cibleId);
  if (depart < 0 || arrivee < 0 || depart === arrivee) return [...liste];
  const copie = [...liste];
  const [bloc] = copie.splice(depart, 1);
  copie.splice(arrivee, 0, bloc!);
  return copie;
}

/** Monte (-1) ou descend (+1) un élément d'un cran, en sautant ceux qu'on ne voit pas. */
export function deplacerDUnCran<T extends { id: string }>(
  liste: readonly T[],
  id: string,
  sens: -1 | 1,
  visibles: ReadonlySet<string>,
): T[] {
  const ordreVisible = liste.filter((b) => visibles.has(b.id));
  const i = ordreVisible.findIndex((b) => b.id === id);
  const voisin = ordreVisible[i + sens];
  return voisin ? deplacerVers(liste, id, voisin.id) : [...liste];
}
