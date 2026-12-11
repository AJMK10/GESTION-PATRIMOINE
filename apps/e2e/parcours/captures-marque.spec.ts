import { mkdirSync } from 'node:fs';

import { test } from '@playwright/test';

/** Captures de contrôle du logo Burinfort SA : site, connexion, application, facture (sans affichage). */
const SITE = process.env['SIGP_SITE'] ?? 'http://localhost:5174';

test('captures marque Burinfort SA', async ({ browser }) => {
  mkdirSync('captures-site', { recursive: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(`${SITE}/#/`);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: 'captures-site/marque-site-entete.png' });
  await page.screenshot({ path: 'captures-site/marque-site-complet.png', fullPage: true });

  await page.goto('http://localhost:5173/');
  await page.locator('#username').waitFor();
  await page.screenshot({ path: 'captures-site/marque-connexion.png' });
  await page.fill('#username', process.env['SIGP_MARQUE_COMPTE'] ?? 'k.traore');
  await page.fill('#password', process.env['SIGP_MARQUE_MDP'] ?? 'Patrimoine-Dev-2026');
  await page.click('#kc-login');
  await page
    .getByRole('button', { name: 'Tableau de bord', exact: true })
    .first()
    .waitFor({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: 'captures-site/marque-application.png' });
  await page.close();
});
