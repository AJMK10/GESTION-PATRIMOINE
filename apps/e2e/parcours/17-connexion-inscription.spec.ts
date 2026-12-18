import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { expect, test } from '@playwright/test';

/** Pages de connexion et d'inscription : images défilantes, étapes, téléphone. */
const SITE = process.env['SIGP_SITE'] ?? 'http://localhost:5174';
const RACINE = resolve(process.cwd(), '../..');
const THEME = 'infra/keycloak/themes/sigp/login/resources';

test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 1366, height: 800 } });

test('connexion et inscription ont exactement le même décor', () => {
  const lire = (chemin: string) => readFileSync(resolve(RACINE, chemin), 'utf8');
  expect(lire(`${THEME}/js/defile-2.js`)).toBe(lire('apps/site/src/defile.js'));
  expect(lire(`${THEME}/css/connexion-2.css`)).toBe(lire('apps/site/src/connexion.css'));
});

test('connexion : les images défilent et le formulaire répond', async ({ page }) => {
  await page.goto('/auth/connexion?force=1');
  const vue = page.locator('.sigp-vue.active strong');
  await expect(vue).toHaveText('Tous vos biens au même endroit');
  // Toujours visibles, en service ou annoncés.
  await expect(page.locator('#social-google')).toContainText('Google');
  await expect(page.locator('#social-microsoft')).toContainText('Microsoft');
  await page.waitForTimeout(1800);
  await page.screenshot({ path: 'test-results/connexion-1.png' });
  await expect(vue).toHaveText('L’inventaire avec un téléphone', { timeout: 8_000 });
  await page.getByRole('button', { name: 'Chaque bien retrouvé sur la carte' }).click();
  await page.getByRole('button', { name: 'Arrêter le défilement' }).click();
  await page.waitForTimeout(1800);
  await page.screenshot({ path: 'test-results/connexion-2.png' });
  await page.waitForTimeout(5_000);
  await expect(vue).toHaveText('Chaque bien retrouvé sur la carte');
  // Aucune image manquante.
  const cassees = await page
    .locator('.sigp-defile img')
    .evaluateAll((l) => l.filter((i) => (i as HTMLImageElement).naturalWidth === 0).length);
  expect(cassees).toBe(0);

  await page.locator('#username').fill('personne@exemple.ci');
  await page.locator('#password').fill('mauvais');
  await page.locator('#kc-login').click();
  await expect(page.locator('#input-error-container-username, #input-error')).toContainText(
    /invalide|incorrect/i,
  );
  await page.screenshot({ path: 'test-results/connexion-3-erreur.png' });
  await page.getByRole('link', { name: 'Mot de passe oublié ?' }).click();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: 'test-results/connexion-4-oublie.png' });
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/auth/connexion?force=1');
  await page.waitForTimeout(1200);
  await page.screenshot({ path: 'test-results/connexion-5-telephone.png' });
});

test('inscription : deux étapes, avec retour sans rien perdre', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 1000 });
  await page.goto(`${SITE}/#/inscription?offre=ESSENTIEL`);
  await expect(page.getByRole('button', { name: /Google/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Microsoft/ })).toBeVisible();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: 'test-results/inscription-1.png' });
  await page.getByRole('button', { name: 'Continuer' }).click();
  await expect(page.getByText('Indiquez le nom.')).toBeVisible();
  await page.locator('[name=organisation]').fill('Société Essai');
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.locator('[name=motDePasse]').fill('Foyer2026');
  await expect(page.locator('.regles .ok')).toHaveCount(2);
  await page.locator('[name=prenom]').fill('Awa');
  await page.waitForTimeout(600);
  await page.screenshot({ path: 'test-results/inscription-2.png' });
  await page.getByRole('button', { name: 'Retour', exact: true }).click();
  await expect(page.locator('[name=organisation]')).toHaveValue('Société Essai');
  await page.getByRole('button', { name: 'Continuer' }).click();
  await expect(page.locator('[name=prenom]')).toHaveValue('Awa');
  await page.setViewportSize({ width: 390, height: 800 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'test-results/inscription-3-telephone.png', fullPage: true });
  const debord = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(debord).toBeLessThanOrEqual(0);
});
