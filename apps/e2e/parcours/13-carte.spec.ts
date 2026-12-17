import { expect, test, type Page } from '@playwright/test';

import { attendreCourriel } from './outils.js';

/**
 * Carte des biens : une organisation neuve place ses lieux, puis retrouve ses biens. Le fond de
 * carte est remplacé par une image vide : le test ne sollicite pas les serveurs d'OpenStreetMap.
 */
const MDP = 'Carte2026Test';
const ICI = { latitude: 5.3364, longitude: -4.0267 };
const VIDE = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

test.use({
  storageState: { cookies: [], origins: [] },
  geolocation: ICI,
  permissions: ['geolocation'],
});

async function ajouterBiens(page: Page) {
  await page.evaluate(async () => {
    const lire = async (url: string, options: RequestInit = {}) => {
      const r = await fetch(url, options);
      if (!r.ok) throw new Error(`${url} : ${r.status} ${await r.text()}`);
      return r.json();
    };
    const entite = (await lire('/api/v1/moi')).entites[0].id as string;
    const headers = { 'content-type': 'application/json', 'x-entite-id': entite };
    const lieux: Record<string, string> = {};
    for (const libelle of ['Siège Plateau', 'Agence Bouaké']) {
      const l = await lire('/api/v1/demarrage/lieux', {
        method: 'POST',
        headers,
        body: JSON.stringify({ libelle }),
      });
      lieux[libelle] = l.id;
    }
    const cats = (await lire('/api/v1/referentiels/categories?taille=200', { headers })).donnees as {
      id: string;
      libelle: string;
    }[];
    const categorieId = cats.find((c) => c.libelle === 'Matériel informatique')!.id;
    for (const [libelle, lieu] of [
      ['Ordinateur HP', 'Siège Plateau'],
      ['Imprimante Canon', 'Siège Plateau'],
      ['Ordinateur Dell', 'Agence Bouaké'],
    ] as const) {
      await lire('/api/v1/biens/ajout-simple', {
        method: 'POST',
        headers: { ...headers, 'Idempotency-Key': crypto.randomUUID() },
        body: JSON.stringify({ libelle, categorieId, localisationId: lieux[lieu], date: '2025-01-15' }),
      });
    }
  });
}

test('placer ses lieux sur la carte puis y retrouver un bien', async ({ page, request }) => {
  test.setTimeout(180_000);
  if (!process.env['SIGP_CARTE_REELLE']) {
    await page.route('https://tile.openstreetmap.org/**', (r) =>
      r.fulfill({ contentType: 'image/png', body: VIDE }),
    );
  }
  const suffixe = Date.now().toString(36);
  const email = `carte${suffixe}@client-demo.ci`;
  const inscription = await request.post('/api/v1/public/inscriptions', {
    data: {
      organisation: `Carte ${suffixe}`,
      typeOrganisation: 'PRIVE',
      pays: 'CI',
      offre: 'ESSENTIEL',
      periodicite: 'MENSUELLE',
      prenom: 'Awa',
      nom: 'Kouamé',
      email,
      motDePasse: MDP,
      accepteConditions: true,
    },
  });
  expect(inscription.ok(), await inscription.text()).toBeTruthy();

  await page.goto('/auth/connexion?force=1');
  await page.locator('#username').fill(email);
  await page.locator('#password').fill(MDP);
  await page.locator('#kc-login').click();
  const courriel = await attendreCourriel(page, email, 'rifi');
  const lien = /https?:\/\/[^\s"<>]+login-actions\/action-token[^\s"<>]+/.exec(courriel.Text)![0];
  await page.goto(lien.replaceAll('&amp;', '&'));
  await expect(page.locator('.guide-demarrage')).toBeVisible({ timeout: 30_000 });
  await ajouterBiens(page);

  // Carte vide : elle dit quoi placer, les lieux qui contiennent le plus de biens d'abord.
  await page.locator('.nav-simple').getByRole('button', { name: 'Biens' }).click();
  await page.getByRole('button', { name: 'Carte', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Carte des biens' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'À placer (2)' })).toBeVisible();
  await expect(page.locator('.carte-a-placer li').first()).toContainText('Siège Plateau');
  await page.screenshot({ path: 'test-results/carte-1-vide.png' });

  // Premier lieu : position de l'appareil.
  await page.getByRole('button', { name: 'Placer : Siège Plateau' }).click();
  await expect(page.getByRole('button', { name: 'Enregistrer ici' })).toBeDisabled();
  await page.getByRole('button', { name: 'Utiliser ma position' }).click();
  await expect(page.locator('.carte-point.nouveau')).toBeVisible();
  await page.screenshot({ path: 'test-results/carte-2-placement.png' });
  await page.getByRole('button', { name: 'Enregistrer ici' }).click();
  await expect(page.getByTitle('Siège Plateau : 2 biens')).toBeVisible();
  await expect(page.locator('.carte-biens')).toContainText('Ordinateur HP');
  await expect(page.getByRole('heading', { name: 'À placer (1)' })).toBeVisible();

  // Second lieu : un clic sur la carte, puis le point se déplace à la main.
  await page.getByRole('button', { name: 'Placer : Agence Bouaké' }).click();
  await page.locator('.carte-zone').click({ position: { x: 150, y: 120 } });
  const nouveau = page.locator('.carte-point.nouveau');
  const avant = (await nouveau.boundingBox())!;
  await page.mouse.move(avant.x + 15, avant.y + 15);
  await page.mouse.down();
  await page.mouse.move(avant.x + 95, avant.y + 75, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => Math.round((await nouveau.boundingBox())!.x - avant.x)).toBe(80);
  await page.getByRole('button', { name: 'Enregistrer ici' }).click();
  await expect(page.getByTitle('Agence Bouaké : 1 bien')).toBeVisible();
  await expect(page.getByRole('heading', { name: /À placer/ })).toHaveCount(0);

  // La position enregistrée est bien celle de l'appareil.
  const carte = await page.evaluate(async () => {
    const entite = (await (await fetch('/api/v1/moi')).json()).entites[0].id as string;
    return (await fetch('/api/v1/biens/carte', { headers: { 'x-entite-id': entite } })).json();
  });
  const siege = carte.lieux.find((l: { libelle: string }) => l.libelle === 'Siège Plateau');
  expect(siege).toMatchObject({ ...ICI, nbBiens: 2 });
  expect(carte.pays).toBe('CI');

  // Recherche : plusieurs réponses, on choisit ; une seule, la carte y va.
  await page.getByLabel('Chercher un bien').fill('ordinateur');
  await page.getByRole('button', { name: 'Localiser' }).click();
  await expect(page.getByRole('heading', { name: 'Quel bien ?' })).toBeVisible();
  await page.locator('.carte-biens button', { hasText: 'Ordinateur Dell' }).click();
  await expect(page.locator('.carte-biens button.actif')).toContainText('Ordinateur Dell');
  await page.getByLabel('Chercher un bien').fill('canon');
  await page.getByRole('button', { name: 'Localiser' }).click();
  await expect(page.locator('.carte-biens button.actif')).toContainText('Imprimante Canon');
  await page.screenshot({ path: 'test-results/carte-3-bien.png' });

  // De la carte à la fiche, et retour sur la carte au bon endroit.
  await page.locator('.carte-biens button.actif').click();
  await expect(page.locator('.fiche-actions')).toBeVisible();
  await page.getByRole('button', { name: 'Voir sur la carte' }).click();
  await expect(page.locator('.carte-biens button.actif')).toContainText('Imprimante Canon');
  await expect(page.locator('.carte-point.choisi')).toBeVisible();

  // Téléphone : la carte tient dans la largeur.
  await page.setViewportSize({ width: 390, height: 800 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/carte-4-mobile.png', fullPage: true });
  const largeur = (await page.locator('.carte-zone').boundingBox())!.width;
  expect(largeur).toBeLessThanOrEqual(390);
});
