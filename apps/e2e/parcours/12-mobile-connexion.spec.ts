import { createHmac } from 'node:crypto';

import { expect, test, type Page } from '@playwright/test';

/**
 * Application mobile : la connexion mène à l'application et y reste, même quand le jeton court a
 * expiré ; un compte à double authentification saisit son code. Environnement local uniquement.
 */
const MOBILE = process.env['SIGP_MOBILE'] ?? 'http://localhost:5175';
const KC = process.env['SIGP_KEYCLOAK'] ?? 'http://localhost:8080';
const SECRET = 'secretdetest12345678';
const MDP = 'Mobile2026Test';

test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 390, height: 844 } });

function code(): string {
  const compteur = Buffer.alloc(8);
  compteur.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const h = createHmac('sha1', SECRET).update(compteur).digest();
  const d = h[h.length - 1]! & 0xf;
  return String((h.readUInt32BE(d) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

async function saisir(page: Page, email: string) {
  await page.goto(MOBILE);
  await page.getByLabel('Identifiant').fill(email);
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.getByLabel('Mot de passe').fill(MDP);
  await page.getByRole('button', { name: 'Se connecter' }).click();
}

test('connexion mobile avec double authentification, puis renouvellement du jeton', async ({
  page,
  request,
}) => {
  const suffixe = Date.now().toString(36);
  const email = `mobile${suffixe}@client-demo.ci`;
  const admin = async () => {
    const r = await request.post(`${KC}/realms/master/protocol/openid-connect/token`, {
      form: {
        grant_type: 'password',
        client_id: 'admin-cli',
        username: process.env['SIGP_KC_ADMIN'] ?? 'admin',
        password: process.env['SIGP_KC_ADMIN_MDP'] ?? 'admin_dev',
      },
    });
    return { authorization: `Bearer ${((await r.json()) as { access_token: string }).access_token}` };
  };
  const cree = await request.post(`${KC}/admin/realms/sigp/users`, {
    headers: await admin(),
    data: {
      username: email,
      email,
      enabled: true,
      firstName: 'Awa',
      lastName: 'Mobile',
      credentials: [
        {
          type: 'otp',
          secretData: JSON.stringify({ value: SECRET }),
          credentialData: JSON.stringify({ subType: 'totp', digits: 6, period: 30, algorithm: 'HmacSHA1' }),
        },
      ],
    },
  });
  expect(cree.status()).toBe(201);
  const url = cree.headers()['location']!;
  const inscription = await request.post('/api/v1/public/inscriptions', {
    data: {
      organisation: `Mobile ${suffixe}`,
      typeOrganisation: 'PRIVE',
      pays: 'CI',
      prenom: 'Awa',
      nom: 'Mobile',
      email,
      motDePasse: MDP,
      offre: 'ESSENTIEL',
      periodicite: 'MENSUELLE',
      accepteConditions: true,
    },
  });
  expect(inscription.status(), await inscription.text()).toBe(201);

  // Adresse non vérifiée : le message dit quoi faire.
  await saisir(page, email);
  await expect(page.getByLabel(/Code à 6 chiffres/)).toBeVisible();
  await page.getByLabel(/Code à 6 chiffres/).fill(code());
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page.getByText(/Compte à finaliser/)).toBeVisible();

  const headers = await admin();
  const compte = (await (await request.get(url, { headers })).json()) as Record<string, unknown>;
  await request.put(url, { headers, data: { ...compte, emailVerified: true, requiredActions: [] } });

  // Un code ne sert qu'une fois : attendre le suivant.
  await page.waitForTimeout(31_000);
  await page.getByLabel(/Code à 6 chiffres/).fill(code());
  await page.getByRole('button', { name: 'Se connecter' }).click();
  const accueil = page.getByText('Aucune campagne d’inventaire ouverte');
  await expect(accueil).toBeVisible();
  await page.screenshot({ path: 'test-results/mobile-connecte.png' });
  await page.reload();
  await expect(page.getByText('Bonjour, Awa')).toBeVisible();
  await expect(accueil).toBeVisible();
  await page.waitForLoadState('networkidle');

  // Jeton expiré et réseau coupé : l'agent reste connecté.
  await page.route('**/realms/**', (route) => route.abort());
  await page.evaluate(() => localStorage.setItem('sigp-mobile-jeton', 'expire'));
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect(accueil).toBeVisible();
  await page.unroute('**/realms/**');

  // Jeton expiré : renouvelé sans redemander la connexion.
  await page.evaluate(() => localStorage.setItem('sigp-mobile-jeton', 'expire'));
  await page.reload();
  await expect(accueil).toBeVisible();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('sigp-mobile-jeton'))).toMatch(/^ey/);
  await expect(page.getByText('Bonjour, Awa')).toBeVisible();
  await expect(accueil).toBeVisible();

  await page.waitForLoadState('networkidle');
  // Session terminée : retour à la connexion, avec la raison.
  await page.evaluate(() => {
    localStorage.setItem('sigp-mobile-jeton', 'expire');
    localStorage.removeItem('sigp-mobile-renouvellement');
  });
  await page.reload();
  await expect(page.getByLabel('Identifiant')).toBeVisible();
  await expect(page.getByText(/Accès refusé|Session expirée/)).toBeVisible();
});
