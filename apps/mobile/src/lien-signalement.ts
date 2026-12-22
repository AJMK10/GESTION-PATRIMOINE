/**
 * Liens des QR de signalement sans compte. Le QR d'une étiquette ouvre l'application mobile sur
 * `/signaler/<clé du bien>?c=<code de l'étiquette>` : la clé aléatoire identifie le bien sans compte,
 * le code permet aux scanners d'inventaire de reconnaître le bien même hors ligne.
 */
export function lienSignalementBien(urlMobile: string, jeton: string, code: string): string {
  return `${urlMobile.replace(/\/$/, '')}/signaler/${jeton}?c=${encodeURIComponent(code)}`;
}

/** Lien de l'affiche d'un service (suggestions et signalements sans bien précis). */
export function lienSignalementOrganisation(urlMobile: string, jeton: string): string {
  return `${urlMobile.replace(/\/$/, '')}/signaler/${jeton}`;
}

/**
 * Code d'étiquette lu par un scanner : le texte brut (ancienne étiquette, code-barres) ou le
 * paramètre `c` d'un lien de signalement (nouvelle étiquette QR).
 */
export function codeDepuisScan(texte: string): string {
  const brut = texte.trim();
  if (!/^https?:\/\//i.test(brut) || !brut.includes('/signaler/')) return brut;
  try {
    return new URL(brut).searchParams.get('c')?.trim() || brut;
  } catch {
    return brut;
  }
}

/** Clé d'un lien de signalement (ou la clé saisie telle quelle), null si ce n'en est pas une. */
export function jetonDepuisTexte(texte: string): string | null {
  const brut = texte.trim();
  const m = /\/signaler\/([0-9a-f]{32})(?:[/?#]|$)/i.exec(brut) ?? /^([0-9a-f]{32})$/i.exec(brut);
  return m ? m[1]!.toLowerCase() : null;
}
