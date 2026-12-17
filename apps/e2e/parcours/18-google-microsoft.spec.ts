import { expect, type Page, request as requetes, test } from '@playwright/test';

import { attendreCourriel } from './outils.js';

/**
 * Connexion et inscription par Google ou Microsoft. Un second domaine du Keycloak local joue leur
 * rôle (mêmes alias, mêmes réglages de confiance que l'API) : aucune vraie clé n'est nécessaire.
 * Le parcours « sigp-apres-fournisseur » est créé par l'API quand GOOGLE_CLIENT_ID/SECRET sont posés :
 * la démarrer une fois avec des valeurs quelconques sur un Keycloak neuf.
 * Ne s'exécute pas si de vrais fournisseurs sont déjà réglés en local.
 */
const KC = process.env['SIGP_KEYCLOAK'] ?? 'http://localhost:8080';
const SITE = process.env['SIGP_SITE'] ?? 'http://localhost:5174';
const REALM = 'faux-fournisseurs';
const MDP = 'Fournisseur2026';
const s = Date.now().toString(36);
const personne = `google${s}@client-demo.ci`;
const cliente = `cliente${s}@client-demo.ci`;
const protegee = `code${s}@client-demo.ci`;

test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 1366, height: 1000 } });

async function administrer(methode: string, chemin: string, data?: unknown) {
  const api = await requetes.newContext();
  const jeton = (await (
    await api.post(`${KC}/realms/master/protocol/openid-connect/token`, {
      form: {
        grant_type: 'password',
        client_id: 'admin-cli',
        username: process.env['SIGP_KC_ADMIN'] ?? 'admin',
        password: process.env['SIGP_KC_ADMIN_MDP'] ?? 'admin_dev',
      },
    })
  ).json()) as { access_token: string };
  const r = await api.fetch(`${KC}/admin/realms${chemin}`, {
    method: methode,
    headers: { authorization: `Bearer ${jeton.access_token}` },
    ...(data === undefined ? {} : { data }),
  });
  return { statut: r.status(), corps: (await r.text()) || 'null' };
}

let poses = false;
test.beforeAll(async () => {
  const presents = JSON.parse((await administrer('GET', '/sigp/identity-provider/instances')).corps) as {
    alias: string;
    providerId: string;
  }[];
  test.skip(
    presents.some((p) => p.providerId !== 'oidc'),
    'De vrais fournisseurs sont réglés en local.',
  );
  await administrer('DELETE', `/${REALM}`);
  const compte = (email: string) => ({
    username: email,
    email,
    emailVerified: true,
    enabled: true,
    firstName: 'Awa',
    lastName: 'Kouamé',
    credentials: [{ type: 'password', value: MDP, temporary: false }],
  });
  const cree = await administrer('POST', '', {
    realm: REALM,
    enabled: true,
    clients: [{ clientId: 'sigp', secret: 'essai', redirectUris: [`${KC}/*`], standardFlowEnabled: true }],
    users: [compte(personne), compte(cliente), compte(protegee)],
  });
  expect(cree.statut, cree.corps).toBe(201);
  poses = true;
  for (const alias of ['google', 'microsoft']) {
    await administrer('DELETE', `/sigp/identity-provider/instances/${alias}`);
    const oidc = `${KC}/realms/${REALM}/protocol/openid-connect`;
    const r = await administrer('POST', '/sigp/identity-provider/instances', {
      alias,
      providerId: 'oidc',
      displayName: alias === 'google' ? 'Google' : 'Microsoft',
      enabled: true,
      trustEmail: alias === 'google',
      firstBrokerLoginFlowAlias: 'first broker login',
      postBrokerLoginFlowAlias: 'sigp-apres-fournisseur',
      config: {
        clientId: 'sigp',
        clientSecret: 'essai',
        clientAuthMethod: 'client_secret_post',
        authorizationUrl: `${oidc}/auth`,
        tokenUrl: `${oidc}/token`,
        userInfoUrl: `${oidc}/userinfo`,
        defaultScope: 'openid email profile',
        syncMode: 'IMPORT',
      },
    });
    expect(r.statut, r.corps).toBe(201);
  }
});

test.afterAll(async () => {
  if (!poses) return;
  for (const alias of ['google', 'microsoft']) {
    await administrer('DELETE', `/sigp/identity-provider/instances/${alias}`);
  }
  await administrer('DELETE', `/${REALM}`);
});

/** Page du faux Google ou Microsoft. */
async function chezLeFournisseur(page: Page, email: string) {
  await expect(page).toHaveURL(new RegExp(`/realms/${REALM}/`));
  await page.locator('#username').fill(email);
  await page.locator('#password').fill(MDP);
  await page.locator('#kc-login').click();
}

test('inscription avec Google, sans e-mail ni mot de passe à saisir, puis connexion', async ({ page }) => {
  test.setTimeout(180_000);
  // Les boutons apparaissent dans la minute qui suit l'activation.
  await expect
    .poll(async () => (await (await page.request.get('/api/v1/public/connexions')).json()).fournisseurs, {
      timeout: 75_000,
    })
    .toEqual(['google', 'microsoft']);

  await page.goto(`${SITE}/#/inscription?offre=ESSENTIEL`);
  await expect(page.getByRole('button', { name: 'S’inscrire avec Microsoft' })).toBeVisible();
  await page.locator('[name=organisation]').fill(`Société ${s}`);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: 'test-results/google-1-inscription.png' });
  await page.getByRole('button', { name: 'S’inscrire avec Google' }).click();
  await chezLeFournisseur(page, personne);

  await expect(page.locator('.compte-prouve')).toContainText(personne, { timeout: 30_000 });
  await expect(page.locator('[name=organisation]')).toHaveValue(`Société ${s}`);
  await page.getByRole('button', { name: 'Continuer' }).click();
  await expect(page.locator('[name=prenom]')).toHaveValue('Awa');
  await expect(page.locator('[name=motDePasse]')).toHaveCount(0);
  await expect(page.locator('[name=email]')).toHaveCount(0);
  await page.locator('[name=accepteConditions]').check();
  await page.screenshot({ path: 'test-results/google-2-compte.png' });
  const jeton = new URL(page.url()).hash.split('jeton=')[1];
  await page.getByRole('button', { name: 'Créer mon espace gratuitement' }).click();
  await expect(page.getByRole('heading', { name: 'Votre espace est prêt' })).toBeVisible({ timeout: 30_000 });
  // Le jeton ne sert qu'une fois.
  expect((await page.request.post('/api/v1/public/inscriptions/compte', { data: { jeton } })).ok()).toBe(
    false,
  );

  await page.goto('/auth/connexion?force=1');
  await page.waitForTimeout(1200);
  await page.screenshot({ path: 'test-results/google-3-connexion.png' });
  await page.locator('#social-google').click();
  // Le faux Google redemande le mot de passe ; le vrai propose seulement de choisir le compte.
  await page.locator('#password').fill(MDP);
  await page.locator('#kc-login').click();
  await expect(page.getByText('Bonjour, Awa')).toBeVisible({ timeout: 30_000 });
});

test('un compte existant n’est relié à Microsoft qu’après preuve de son adresse', async ({ page }) => {
  test.setTimeout(180_000);
  const r = await page.request.post('/api/v1/public/inscriptions', {
    data: {
      organisation: `Cliente ${s}`,
      typeOrganisation: 'PRIVE',
      pays: 'CI',
      prenom: 'Mariam',
      nom: 'Coulibaly',
      email: cliente,
      motDePasse: 'Cliente2026Test',
      offre: 'ESSENTIEL',
      periodicite: 'MENSUELLE',
      accepteConditions: true,
    },
  });
  expect(r.ok(), await r.text()).toBeTruthy();

  await page.goto('/auth/connexion?force=1');
  await page.locator('#social-microsoft').click();
  await chezLeFournisseur(page, cliente);
  // Microsoft a répondu, mais l'espace reste fermé : il faut prouver que l'adresse est la sienne.
  await expect(page.locator('#kc-page-title')).toBeVisible();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: 'test-results/google-4-relier.png' });
  expect((await page.request.get('/api/v1/moi')).status()).toBe(401);
  await page.locator('#linkAccount').click();
  const courriel = await attendreCourriel(page, cliente, 'Microsoft');
  const lien = /https?:\/\/[^\s"<>]+login-actions\/action-token[^\s"<>]+/.exec(courriel.Text)?.[0];
  await page.waitForTimeout(800);
  await page.screenshot({ path: 'test-results/google-5-courriel.png' });
  expect(lien, courriel.Text).toBeTruthy();
});

test('un compte protégé par un code à 6 chiffres doit aussi le donner après Google', async ({ page }) => {
  const secretOtp = {
    type: 'otp',
    secretData: JSON.stringify({ value: 'JBSWY3DPEHPK3PXP' }),
    credentialData: JSON.stringify({
      subType: 'totp',
      digits: 6,
      period: 30,
      counter: 0,
      algorithm: 'HmacSHA1',
    }),
  };
  const cree = await administrer('POST', '/sigp/users', {
    username: protegee,
    email: protegee,
    emailVerified: true,
    enabled: true,
    firstName: 'Awa',
    lastName: 'Kouamé',
    credentials: [secretOtp],
  });
  expect(cree.statut, cree.corps).toBe(201);
  const idDe = async (realm: string) =>
    (
      JSON.parse((await administrer('GET', `/${realm}/users?exact=true&email=${protegee}`)).corps) as {
        id: string;
      }[]
    )[0]!.id;
  const lie = await administrer('POST', `/sigp/users/${await idDe('sigp')}/federated-identity/google`, {
    identityProvider: 'google',
    userId: await idDe(REALM),
    userName: protegee,
  });
  expect(lie.statut, lie.corps).toBe(204);

  await page.goto('/auth/connexion?force=1');
  await page.locator('#social-google').click();
  await chezLeFournisseur(page, protegee);
  await expect(page.locator('#otp')).toBeVisible();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: 'test-results/google-6-code.png' });
  await page.locator('#otp').fill('000000');
  await page.locator('#kc-login').click();
  await expect(page.locator('#otp')).toBeVisible();
  expect((await page.request.get('/api/v1/moi')).status()).toBe(401);
});
