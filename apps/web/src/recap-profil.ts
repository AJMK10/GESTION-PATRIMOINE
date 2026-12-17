/** Accueil simple : quels chiffres montrer, dans quel ordre et avec quels mots, selon le profil. */

import type { Indicateur } from './api.js';

export type ProfilUi = 'PATRIMOINE' | 'DIRECTION' | 'FINANCES' | 'MAINTENANCE';

export const TITRE_RECAP: Record<ProfilUi, string> = {
  DIRECTION: 'Récapitulatif général',
  PATRIMOINE: 'Récapitulatif de vos biens',
  FINANCES: 'Récapitulatif financier',
  MAINTENANCE: 'Récapitulatif des réparations',
};

/** Les quatre chiffres qui comptent d'abord pour chaque profil. */
export const RECAP_PAR_PROFIL: Record<ProfilUi, readonly string[]> = {
  DIRECTION: ['NB_BIENS_ACTIFS', 'VALEUR_BRUTE', 'VNC', 'NB_SANS_DETENTEUR'],
  PATRIMOINE: ['NB_BIENS_ACTIFS', 'NB_SANS_DETENTEUR', 'NB_SANS_ETIQUETTE', 'INV_AVANCEMENT'],
  FINANCES: ['VALEUR_BRUTE', 'VNC', 'DOTATIONS_PERIODE', 'ACQUISITIONS_EXERCICE'],
  MAINTENANCE: ['NB_OT_OUVERTS', 'NB_OT_RETARD', 'NB_EN_MAINTENANCE', 'COUT_OT_PERIODE'],
};

/** Les chiffres d'un foyer : combien de biens, pour quelle valeur, et ce qui demande attention. */
export const RECAP_PARTICULIER: readonly string[] = [
  'NB_BIENS_ACTIFS',
  'VALEUR_BRUTE',
  'NB_EN_MAINTENANCE',
  'NB_MANQUANTS',
];

const SECTIONS: readonly {
  titre: string;
  picto: string;
  profil: ProfilUi;
  permission?: string;
  codes: readonly string[];
}[] = [
  {
    titre: 'Les biens',
    picto: 'biens',
    profil: 'DIRECTION',
    codes: [
      'NB_BIENS_ACTIFS',
      'VALEUR_BRUTE',
      'VNC',
      'TAUX_VETUSTE',
      'NB_EN_SERVICE',
      'NB_EN_STOCK',
      'NB_EN_TRANSIT',
      'NB_EN_MAINTENANCE',
    ],
  },
  {
    titre: 'À contrôler',
    picto: 'declarations-perte',
    profil: 'PATRIMOINE',
    codes: [
      'NB_SANS_DETENTEUR',
      'NB_SANS_ETIQUETTE',
      'NB_MANQUANTS',
      'NB_TRANSIT_RETARD',
      'INV_AVANCEMENT',
      'NB_ECARTS',
      'VALEUR_ECARTS',
      'NB_PIECES_ATTENTE',
    ],
  },
  {
    titre: 'Finances',
    picto: 'valorisation',
    profil: 'FINANCES',
    permission: 'bien:lire-valorisation',
    codes: [
      'ACQUISITIONS_EXERCICE',
      'SORTIES_EXERCICE',
      'DOTATIONS_PERIODE',
      'NB_RENOUVELER',
      'VALEUR_RENOUVELER',
      'NB_IEC_OUVERTES',
      'NB_LOTS_ECHEC',
    ],
  },
  {
    titre: 'Réparations et entretien',
    picto: 'gmao',
    profil: 'MAINTENANCE',
    permission: 'ordre-travail:lire',
    codes: ['NB_OT_OUVERTS', 'NB_OT_RETARD', 'COUT_OT_PERIODE', 'PCT_PM_OK', 'NB_CONFORMITE_RETARD'],
  },
];

const LIBELLES_SIMPLES: Record<string, string> = {
  NB_BIENS_ACTIFS: 'Biens',
  VALEUR_BRUTE: 'Valeur d’achat',
  VNC: 'Valeur actuelle',
  TAUX_VETUSTE: 'Usure',
  NB_EN_SERVICE: 'Utilisés',
  NB_EN_STOCK: 'En stock',
  NB_EN_TRANSIT: 'En cours de transport',
  NB_EN_MAINTENANCE: 'En réparation',
  NB_SANS_DETENTEUR: 'Sans responsable',
  NB_SANS_ETIQUETTE: 'À étiqueter',
  NB_MANQUANTS: 'Manquants',
  NB_TRANSIT_RETARD: 'Transport de plus de 7 jours',
  INV_AVANCEMENT: 'Inventaire en cours',
  NB_ECARTS: 'Écarts d’inventaire',
  VALEUR_ECARTS: 'Valeur des écarts',
  NB_PIECES_ATTENTE: 'Réceptions en attente',
  ACQUISITIONS_EXERCICE: 'Achats de l’année',
  SORTIES_EXERCICE: 'Sorties de l’année',
  DOTATIONS_PERIODE: 'Amortissements de l’année',
  NB_RENOUVELER: 'Biens à renouveler',
  VALEUR_RENOUVELER: 'Valeur à renouveler',
  NB_IEC_OUVERTES: 'Achats en cours',
  NB_LOTS_ECHEC: 'Envois comptables en échec',
  NB_OT_OUVERTS: 'Réparations en cours',
  NB_OT_RETARD: 'Réparations en retard',
  COUT_OT_PERIODE: 'Coût du mois',
  PCT_PM_OK: 'Entretiens à jour',
  NB_CONFORMITE_RETARD: 'Contrôles en retard',
};

const PICTOS: Record<string, string> = {
  NB_BIENS_ACTIFS: 'biens',
  VALEUR_BRUTE: 'valorisation',
  VNC: 'loyers',
  TAUX_VETUSTE: 'dotations',
  NB_EN_SERVICE: 'service',
  NB_EN_STOCK: 'nomenclature',
  NB_EN_TRANSIT: 'deplacer-bien',
  NB_EN_MAINTENANCE: 'gmao',
  NB_SANS_DETENTEUR: 'personne',
  NB_SANS_ETIQUETTE: 'etiquetage',
  NB_MANQUANTS: 'declarations-perte',
  NB_TRANSIT_RETARD: 'temps',
  INV_AVANCEMENT: 'campagnes',
  NB_ECARTS: 'declarer',
  VALEUR_ECARTS: 'rapprochements',
  NB_PIECES_ATTENTE: 'pieces-entree',
  ACQUISITIONS_EXERCICE: 'commandes',
  SORTIES_EXERCICE: 'sorties',
  DOTATIONS_PERIODE: 'dotations',
  NB_RENOUVELER: 'reprendre-bien',
  VALEUR_RENOUVELER: 'loyers',
  NB_IEC_OUVERTES: 'iec',
  NB_LOTS_ECHEC: 'echec',
  NB_OT_OUVERTS: 'gmao',
  NB_OT_RETARD: 'temps',
  COUT_OT_PERIODE: 'loyers',
  PCT_PM_OK: 'circuits',
  NB_CONFORMITE_RETARD: 'historique',
};

/** Icône d'un chiffre du tableau de bord (fichier de public/pictos). */
export function pictoIndicateur(code: string): string {
  return PICTOS[code] ?? 'rapports';
}

export const PICTOS_MOUVEMENT: Record<string, string> = {
  PV_PRISE_EN_CHARGE: 'affecter-bien',
  BORDEREAU_TRANSFERT: 'deplacer-bien',
  PV_DECHARGE: 'reprendre-bien',
  PIECE_ANNULATION: 'echec',
};

export const LIBELLES_MOUVEMENT: Record<string, string> = {
  PV_PRISE_EN_CHARGE: 'Affecté à',
  BORDEREAU_TRANSFERT: 'Déplacé vers',
  PV_DECHARGE: 'Rendu',
  PIECE_ANNULATION: 'Mouvement annulé',
};

export const LIBELLES_STATUT: Record<string, string> = {
  SOUMIS: 'à valider',
  EN_VALIDATION: 'à valider',
  VALIDE: 'à signer',
  EXPEDIE: 'en route',
  REJETE: 'refusé',
};

/** Indicateurs demandés, dans l'ordre demandé et en mots simples. */
export function choisirIndicateurs(indicateurs: Indicateur[], codes: readonly string[]): Indicateur[] {
  return codes.flatMap((code) => {
    const ind = indicateurs.find((i) => i.code === code);
    return ind ? [{ ...ind, libelle: LIBELLES_SIMPLES[code] ?? ind.libelle }] : [];
  });
}

/**
 * Tout ce qui n'est pas déjà dans le récapitulatif, par thème. Le thème du profil passe en premier ;
 * un thème sans droit de lecture est omis.
 */
export function sectionsPourProfil(
  indicateurs: Indicateur[],
  profil: ProfilUi,
  permissions: readonly string[],
): { titre: string; picto: string; indicateurs: Indicateur[] }[] {
  const dejaVus = RECAP_PAR_PROFIL[profil];
  return [...SECTIONS]
    .sort((a, b) => Number(b.profil === profil) - Number(a.profil === profil))
    .filter((s) => !s.permission || permissions.includes(s.permission))
    .map((s) => ({
      titre: s.titre,
      picto: s.picto,
      indicateurs: choisirIndicateurs(
        indicateurs,
        s.codes.filter((c) => !dejaVus.includes(c)),
      ),
    }))
    .filter((s) => s.indicateurs.length > 0);
}
