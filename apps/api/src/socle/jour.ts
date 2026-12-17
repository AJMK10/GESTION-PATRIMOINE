/** Colonne de type date (lue à minuit, heure locale) au format AAAA-MM-JJ. */
export function jour(valeur: unknown): string {
  if (!(valeur instanceof Date)) return String(valeur).slice(0, 10);
  const deux = (n: number) => String(n).padStart(2, '0');
  return `${valeur.getFullYear()}-${deux(valeur.getMonth() + 1)}-${deux(valeur.getDate())}`;
}
