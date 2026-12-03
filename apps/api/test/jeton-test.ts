const EMETTEUR = process.env['OIDC_EMETTEUR'] ?? 'http://localhost:8080/realms/sigp';

/** Jeton d'accès via le client de test ; quelques tentatives si Keycloak est encore chaud. */
export async function jeton(utilisateur: string): Promise<string> {
  let dernier = 0;
  for (let tentative = 0; tentative < 5; tentative++) {
    const reponse = await fetch(`${EMETTEUR}/protocol/openid-connect/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'password',
        client_id: 'sigp-test',
        username: utilisateur,
        password: 'Patrimoine-Dev-2026',
      }),
    });
    if (reponse.ok) return ((await reponse.json()) as { access_token: string }).access_token;
    dernier = reponse.status;
    await new Promise((r) => setTimeout(r, 500 * (tentative + 1)));
  }
  throw new Error(`Jeton refusé pour ${utilisateur} : ${dernier}`);
}

export async function environnementDisponible(): Promise<boolean> {
  try {
    return (await fetch(`${EMETTEUR}/.well-known/openid-configuration`)).ok;
  } catch {
    return false;
  }
}
