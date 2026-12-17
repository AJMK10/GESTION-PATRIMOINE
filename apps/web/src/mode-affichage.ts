/** Menu simple (par défaut) ou avancé : préférence propre à ce navigateur. */

export type EntreeSimple = 'tableau' | 'biens' | 'campagnes' | 'portail' | 'parametres';

const CLE = 'sigp.mode.avance';

/** Page de chaque entrée du menu simple, pour garder l'entrée allumée sur ses sous-pages. */
const PAGES_PAR_ENTREE: Record<EntreeSimple, readonly string[]> = {
  tableau: ['tableau', 'taches', 'notifications'],
  biens: [
    'biens',
    'ajouter-bien',
    'etiquetage',
    'iec',
    'rapports',
    'mouvements',
    'affecter-bien',
    'deplacer-bien',
    'reprendre-bien',
    'declarer',
    'panier',
    'pieces-entree',
    'commandes',
    'prets',
    'demandes-equipement',
    'declarations-perte',
    'dossiers-sortie',
    'sorties',
    'gmao',
  ],
  campagnes: ['campagnes'],
  portail: ['portail'],
  parametres: [],
};

/**
 * Simple utilisateur : il ne fait que détenir des biens. Son menu tient en deux entrées, « Accueil »
 * et « Mes biens ».
 */
export function estSimpleUtilisateur(permissions: readonly string[]): boolean {
  return (
    permissions.includes('portail:consulter') &&
    !['piece-mouvement:creer', 'bien:exporter', 'campagne:lire'].some((p) => permissions.includes(p))
  );
}

/** Entrée du menu simple à mettre en évidence ; les pages de réglage et avancées relèvent de Réglages. */
export function entreeSimplePourVue(vue: string): EntreeSimple {
  for (const [entree, pages] of Object.entries(PAGES_PAR_ENTREE)) {
    if (pages.includes(vue)) return entree as EntreeSimple;
  }
  return 'parametres';
}

export function lireModeAvance(): boolean {
  try {
    return localStorage.getItem(CLE) === '1';
  } catch {
    return false;
  }
}

export function ecrireModeAvance(avance: boolean): void {
  try {
    localStorage.setItem(CLE, avance ? '1' : '0');
  } catch {
    // Stockage indisponible : le choix vaut pour la page ouverte.
  }
}
