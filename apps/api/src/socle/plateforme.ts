/**
 * Équipe d'exploitation de la plateforme SaaS (Burinfort SA) : identifiants (preferred_username)
 * listés dans SAAS_ADMINS_PLATEFORME=a,b,c. Donne accès à la console transverse ; n'accorde
 * aucun droit dans les espaces clients.
 */
export function estAdminPlateforme(identifiant: string, env: NodeJS.ProcessEnv = process.env): boolean {
  const liste = (env['SAAS_ADMINS_PLATEFORME'] ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return identifiant !== '' && liste.includes(identifiant.toLowerCase());
}
