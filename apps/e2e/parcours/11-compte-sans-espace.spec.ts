import { expect, test } from '@playwright/test';

import { attendreCourriel } from './outils.js';

/**
 * Compte de connexion sans espace SIGP (créé chez Keycloak hors de l'inscription du site) :
 * page d'explication, puis création de l'espace avec la même adresse et connexion.
 * Réservé à l'environnement local (administration Keycloak et Mailpit de développement).
 */
const KC = process.env['SIGP_KEYCLOAK'] ?? 'http://localhost:8080';

test.use({ storageState: { cookies: [], origins: [] } });

test('un compte sans espace est guidé puis obtient son espace', async ({ page, request }) => {
  const suffixe = Date.now().toString(36);
  const identifiant = `orphelin${suffixe}`;
  const email = `${identifiant}@client-demo.ci`;
  const jeton = (
    (await (
      await request.post(`${KC}/realms/master/protocol/openid-connect/token`, {
        form: {
          grant_type: 'password',
          client_id: 'admin-cli',
          username: process.env['SIGP_KC_ADMIN'] ?? 'admin',
          password: process.env['SIGP_KC_ADMIN_MDP'] ?? 'admin_dev',
        },
      })
    ).json()) as { access_token: string }
  ).access_token;
  const cree = await request.post(`${KC}/admin/realms/sigp/users`, {
    headers: { authorization: `Bearer ${jeton}` },
    data: {
      username: identifiant,
      email,
      emailVerified: true,
      enabled: true,
      firstName: 'Awa',
      lastName: 'Orpheline',
      credentials: [{ type: 'password', value: 'Orphelin2026Test', temporary: false }],
    },
  });
  expect(cree.status()).toBe(201);

  const seConnecter = async (motDePasse: string) => {
    await page.goto('/auth/connexion?force=1');
    await expect(page.getByRole('link', { name: 'Créer mon espace' })).toHaveAttribute(
      'href',
      /#\/inscription$/,
    );
    await page.locator('#username').fill(email);
    await page.locator('#password').fill(motDePasse);
    await page.locator('#kc-login').click();
  };

  await seConnecter('Orphelin2026Test');
  await expect(page.getByRole('heading', { name: 'Ce compte n’a pas d’espace SIGP' })).toBeVisible();
  await expect(page.getByText(email)).toBeVisible();
  await page.screenshot({ path: 'test-results/sans-espace.png' });
  await expect(page.getByRole('link', { name: 'Créer mon espace' })).toHaveAttribute(
    'href',
    /#\/inscription\?jeton=[0-9a-f-]{36}$/,
  );
  // La page rechargée n'est plus une demande valable : message clair, pas du JSON.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'La page de connexion a expiré' })).toBeVisible();

  const inscription = await request.post('/api/v1/public/inscriptions', {
    data: {
      organisation: `Orphelin ${suffixe}`,
      typeOrganisation: 'PRIVE',
      pays: 'CI',
      prenom: 'Awa',
      nom: 'Orpheline',
      email,
      telephone: '+2250700000000',
      motDePasse: 'Nouveau2026Test',
      offre: 'ESSENTIEL',
      periodicite: 'MENSUELLE',
      accepteConditions: true,
    },
  });
  expect(inscription.status(), await inscription.text()).toBe(201);

  // Le compte repris doit prouver de nouveau son adresse avant d'ouvrir l'espace.
  await seConnecter('Nouveau2026Test');
  await expect(page.locator('.sidebar')).toBeHidden();
  const courriel = await attendreCourriel(page, email, 'rifi');
  const lien = /https?:\/\/[^\s"<>]+login-actions\/action-token[^\s"<>]+/.exec(courriel.Text)?.[0];
  if (!lien) throw new Error('Lien de vérification introuvable.');
  await page.goto(lien.replaceAll('&amp;', '&'));
  await expect(page.locator('.sidebar')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Bonjour, Awa')).toBeVisible();
});
