const echapper = (texte: string): string => texte.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * Page affichée quand la connexion aboutit chez le fournisseur d'identité mais pas dans SIGP.
 * Le navigateur est arrivé par une redirection : une réponse JSON y serait illisible.
 */
export function pageConnexionRefusee(
  motif: { type: 'EXPIREE' } | { type: 'SUSPENDU' } | { type: 'SANS_ESPACE'; compte: string; jeton?: string },
  urlSite: string,
): string {
  const sansEspace = motif.type === 'SANS_ESPACE';
  const suspendu = motif.type === 'SUSPENDU';
  const titre = sansEspace
    ? 'Ce compte n’a pas d’espace SIGP'
    : suspendu
      ? 'Votre compte est suspendu'
      : 'La page de connexion a expiré';
  const texte = suspendu
    ? 'Vous ne pouvez pas vous connecter pour le moment. Les données de votre organisation ne sont pas touchées. ' +
      'Contactez l’administrateur de votre espace ou l’équipe SIGP.'
    : sansEspace
      ? `Vous êtes connecté avec « ${echapper(motif.compte)} », mais ce compte n’a aucun espace actif. ` +
        'Créez votre espace avec la même adresse e-mail. Si votre entreprise utilise déjà SIGP, demandez un accès à votre administrateur.'
      : 'Trop de temps s’est écoulé, ou la page a été ouverte deux fois. Reconnectez-vous.';
  const suite = sansEspace && motif.jeton ? `?jeton=${encodeURIComponent(motif.jeton)}` : '';
  const creer = `<a class="principal" href="${echapper(urlSite)}/#/inscription${suite}">Créer mon espace</a>`;
  const connexion = `<a class="${sansEspace || suspendu ? '' : 'principal'}" href="/auth/connexion?force=1">${
    sansEspace || suspendu ? 'Utiliser un autre compte' : 'Se connecter'
  }</a>`;
  const site = `<a class="principal" href="${echapper(urlSite)}">Retour au site</a>`;
  return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${titre} — SIGP</title>
<style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f4f6fb;color:#1f2d3d;font:16px/1.5 system-ui,sans-serif}
main{max-width:30rem;margin:1rem;padding:2rem;background:#fff;border-radius:.75rem;box-shadow:0 2px 14px rgba(31,45,61,.1)}
h1{margin:0 0 .75rem;font-size:1.35rem}p{margin:0 0 1.5rem;color:#51606f}
nav{display:flex;flex-wrap:wrap;gap:.75rem}
a{padding:.65rem 1.1rem;border:1px solid #cfd6dd;border-radius:.4rem;color:#1f2d3d;text-decoration:none;font-weight:600}
a.principal{background:#2f6fd6;border-color:#2f6fd6;color:#fff}
</style></head>
<body><main><h1>${titre}</h1><p>${texte}</p><nav>${sansEspace ? creer : suspendu ? site : ''}${connexion}</nav></main></body></html>`;
}
