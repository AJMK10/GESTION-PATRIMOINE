/**
 * Rangement des pages : un seul menu, et des pages de cartes classées par besoin. Une page n'a
 * qu'une place ; le menu allumé, le fil d'Ariane et la recherche en découlent.
 */

export type Entree =
  'tableau' | 'portail' | 'biens' | 'campagnes' | 'etats' | 'comptabilite' | 'mouvements' | 'parametres';

export interface GroupePages {
  titre: string;
  /** Groupe replié au départ : réglages que l'on touche rarement. */
  replie?: boolean;
  /** Page, et ce qu'elle permet de faire en quelques mots. */
  pages: readonly (readonly [vue: string, sous: string])[];
}

export type Rubriques = Record<'comptabilite' | 'mouvements' | 'parametres', readonly GroupePages[]>;

export const RUBRIQUES: Rubriques = {
  comptabilite: [
    {
      titre: 'Chaque année',
      pages: [
        ['dotations', 'Calculer la perte de valeur des biens'],
        ['ecritures', 'Les préparer pour votre logiciel comptable'],
        ['rapprochements', 'Comparer SIGP et votre balance'],
        ['exercices', 'Ouvrir une année, clôturer un mois'],
      ],
    },
    {
      titre: 'De temps en temps',
      pages: [
        ['valorisation', 'Changer la valeur ou la durée d’un bien'],
        ['schema-comptable', 'Le numéro de compte de chaque opération'],
        ['passations', 'Changer de comptable-matières'],
      ],
    },
  ],
  mouvements: [
    {
      titre: 'Suivre',
      pages: [
        ['rapports', 'Les imprimer ou les exporter'],
        ['pipeline', 'Où en est chaque opération'],
        ['portail', 'Ceux à mon nom, et les remises à signer'],
        ['consolidation', 'Réunir les chiffres de vos sociétés'],
      ],
    },
    {
      titre: 'Acheter',
      pages: [
        ['commandes', 'Commander à un fournisseur'],
        ['pieces-entree', 'Enregistrer un achat et sa facture'],
        ['iec', 'Suivre un achat payé en plusieurs fois'],
        ['fournisseurs', 'À qui vous achetez'],
        ['contrats', 'Entretien, assurance, location, garantie'],
      ],
    },
    {
      titre: 'Donner et prêter',
      pages: [
        ['panier', 'Affecter ou déplacer un groupe de biens'],
        ['etiquetage', 'Les imprimer et confirmer leur pose'],
        ['prets', 'Prêter un bien et suivre son retour'],
        ['demandes-equipement', 'Demander un nouveau matériel'],
      ],
    },
    {
      titre: 'Sortir un bien',
      pages: [
        ['declarations-perte', 'Déclarer et suivre'],
        ['dossiers-sortie', 'Proposer, faire approuver, sortir'],
        ['sorties', 'La liste des biens qui sont partis'],
      ],
    },
    {
      titre: 'Entretenir et assurer',
      pages: [
        ['gmao', 'Pannes, interventions et contrôles'],
        ['signalements-agents', 'Pannes et idées envoyées par les agents'],
        ['agent-sigp', 'Ordinateurs qui signalent eux-mêmes leurs pannes'],
        ['mro', 'Le stock pour les réparations'],
        ['assurances', 'Vos polices et leurs échéances'],
        ['sinistres', 'Accidents et dégâts déclarés'],
      ],
    },
    {
      titre: 'Véhicules',
      pages: [
        ['flotte', 'Kilométrage, carburant, documents'],
        ['reservations', 'Réserver un véhicule pour un trajet'],
        ['infractions', 'Les enregistrer et les suivre'],
      ],
    },
    {
      titre: 'Immobilier',
      pages: [
        ['immeubles', 'Vos bâtiments et terrains'],
        ['occupations', 'Qui occupe quel local'],
        ['baux', 'Locaux et terrains loués'],
        ['loyers', 'Ceux à payer et ceux déjà payés'],
        ['contentieux', 'Suivre un désaccord'],
      ],
    },
  ],
  parametres: [
    {
      titre: 'Mon équipe',
      pages: [
        ['utilisateurs', 'Créer un compte, donner un rôle'],
        ['agents', 'Celles à qui vous remettez des biens'],
      ],
    },
    {
      titre: 'Mon entreprise',
      pages: [
        ['localisations', 'Bureaux, magasins, agences'],
        ['organisation', 'Directions et services'],
        ['nomenclature', 'Types de biens et durées d’amortissement'],
        ['reprises', 'Charger vos biens depuis un fichier CSV'],
        ['mobile', 'Faire l’inventaire avec un téléphone'],
      ],
    },
    {
      titre: 'Mon compte',
      pages: [
        ['profil', 'Photo et mot de passe'],
        ['abonnement', 'Offre, paiements et factures'],
        ['tutoriel', 'Les étapes de A à Z, dans l’ordre'],
        ['assistance', 'Écrire à l’équipe SIGP et lire ses réponses'],
      ],
    },
    {
      titre: 'Réglages détaillés',
      replie: true,
      pages: [
        ['circuits', 'Qui valide quoi, et dans quel ordre'],
        ['codification', 'Le format des codes et des étiquettes'],
        ['listes', 'Les choix proposés dans les formulaires'],
        ['axes-analytiques', 'Répartir les coûts'],
        ['modeles-documents', 'L’aspect des documents imprimés'],
        ['imports', 'Personnes, services, lieux, fournisseurs'],
        ['cycle-de-vie', 'De l’achat à la sortie'],
        ['donnees-personnelles', 'Répondre aux demandes des personnes'],
        ['connecteurs-bi', 'Relier vos tableaux de bord'],
        ['cles-api', 'Relier un autre logiciel à SIGP'],
      ],
    },
  ],
};

/** Espace d'un particulier : les fonctions utiles à un foyer, avec des mots de tous les jours. */
export const RUBRIQUES_PARTICULIER: Rubriques = {
  comptabilite: [],
  mouvements: [
    {
      titre: 'Protéger mes biens',
      pages: [
        ['assurances', 'Mes contrats et leurs échéances'],
        ['sinistres', 'Accidents et dégâts à déclarer'],
        ['declarations-perte', 'Ce que j’ai perdu ou qu’on m’a volé'],
        ['contrats', 'Garanties, entretien, location'],
      ],
    },
    {
      titre: 'Au quotidien',
      pages: [
        ['prets', 'Ce que j’ai prêté, à qui et jusqu’à quand'],
        ['gmao', 'Pannes et entretien de mes appareils'],
        ['etiquetage', 'Coller un code à scanner sur mes biens'],
        ['rapports', 'La liste de mes biens à imprimer'],
      ],
    },
    {
      titre: 'Ma voiture',
      pages: [
        ['flotte', 'Kilométrage, carburant, documents'],
        ['infractions', 'Les enregistrer et les suivre'],
      ],
    },
    {
      titre: 'Ma maison et mes locations',
      pages: [
        ['immeubles', 'Maisons, appartements et terrains'],
        ['occupations', 'Qui habite où'],
        ['baux', 'Les contrats avec mes locataires'],
        ['loyers', 'Ceux à payer et ceux déjà payés'],
      ],
    },
    {
      titre: 'Vendre ou donner',
      pages: [
        ['dossiers-sortie', 'Vendre, donner ou jeter un bien'],
        ['sorties', 'Ce que je n’ai plus'],
      ],
    },
  ],
  parametres: [
    {
      titre: 'Ma famille',
      pages: [
        ['agents', 'Ceux à qui je confie ou prête des biens'],
        ['utilisateurs', 'Donner un accès à un proche'],
      ],
    },
    {
      titre: 'Ma maison',
      pages: [
        ['localisations', 'Salon, chambre, garage…'],
        ['nomenclature', 'Meubles, téléphones, voitures…'],
        ['reprises', 'Charger mes biens depuis un fichier CSV'],
        ['mobile', 'Faire l’inventaire avec mon téléphone'],
      ],
    },
    {
      titre: 'Mon compte',
      pages: [
        ['profil', 'Ma photo et mes accès'],
        ['abonnement', 'Offre, paiements et factures'],
        ['tutoriel', 'Les étapes de A à Z, dans l’ordre'],
        ['assistance', 'Écrire à l’équipe SIGP et lire ses réponses'],
      ],
    },
  ],
};

/** Pages du menu d'un particulier ; les pages sans carte (ajouter, carte, tâches…) restent ouvertes. */
export function pageDuParticulier(vue: string): boolean {
  return !ENTREE_DES_CARTES.has(vue) || PAGES_PARTICULIER.has(vue);
}

/** Pages ouvertes depuis la page d'une entrée, sans carte à elles. */
const AUTRES_PAGES: Partial<Record<Entree, readonly string[]>> = {
  biens: ['ajouter-bien', 'affecter-bien', 'deplacer-bien', 'reprendre-bien', 'declarer', 'carte'],
  tableau: ['taches', 'notifications'],
};

const ENTREE_DES_CARTES = new Map<string, Entree>(
  (Object.entries(RUBRIQUES) as [Entree, readonly GroupePages[]][]).flatMap(([entree, groupes]) =>
    groupes.flatMap((g) => g.pages.map(([vue]) => [vue, entree] as const)),
  ),
);

const PAGES_PARTICULIER = new Set(
  Object.values(RUBRIQUES_PARTICULIER).flatMap((groupes) =>
    groupes.flatMap((g) => g.pages.map(([vue]) => vue)),
  ),
);

const ENTREE_PAR_PAGE = new Map<string, Entree>([
  ...ENTREE_DES_CARTES,
  ...(Object.entries(AUTRES_PAGES) as [Entree, readonly string[]][]).flatMap(([entree, pages]) =>
    pages.map((vue) => [vue, entree] as const),
  ),
]);

const ENTREES: readonly string[] = [
  'tableau',
  'biens',
  'campagnes',
  'etats',
  'comptabilite',
  'mouvements',
  'parametres',
] satisfies Entree[];

/** Entrée du menu où se range une page. */
export function entreePourVue(vue: string): Entree {
  if (ENTREES.includes(vue)) return vue as Entree;
  return ENTREE_PAR_PAGE.get(vue) ?? 'tableau';
}

/** Vrai si au moins une page de la rubrique est ouverte à la personne. */
export function rubriqueVisible(
  groupes: readonly GroupePages[],
  peutOuvrir: (vue: string) => boolean,
): boolean {
  return groupes.some((g) => g.pages.some(([vue]) => peutOuvrir(vue)));
}
