/** Affichage simple (par défaut) ou détaillé : préférence propre à ce navigateur. */

const CLE = 'sigp.affichage.detaille';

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

export function lireAffichageDetaille(): boolean {
  try {
    return localStorage.getItem(CLE) === '1';
  } catch {
    return false;
  }
}

export function ecrireAffichageDetaille(detaille: boolean): void {
  try {
    localStorage.setItem(CLE, detaille ? '1' : '0');
  } catch {
    // Stockage indisponible : le choix vaut pour la page ouverte.
  }
}
