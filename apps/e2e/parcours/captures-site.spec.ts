import { mkdirSync } from 'node:fs';

import { test } from '@playwright/test';

/** Captures du site vitrine (contrôle visuel, sans affichage). */
const SITE = process.env['SIGP_SITE'] ?? 'http://localhost:5174';

for (const [nom, largeur, hauteur] of [
  ['bureau', 1440, 900],
  ['mobile', 390, 844],
] as const) {
  test(`captures ${nom}`, async ({ browser }) => {
    mkdirSync('captures-site', { recursive: true });
    const page = await browser.newPage({ viewport: { width: largeur, height: hauteur } });
    for (const route of ['', 'tarifs', 'fonctionnalites', 'inscription?offre=PROFESSIONNEL', 'demo']) {
      await page.goto(`${SITE}/#/${route}`);
      await page.waitForTimeout(800);
      // Défilement complet : déclenche les apparitions animées avant la capture pleine page.
      const hauteur = await page.evaluate(() => document.body.scrollHeight);
      for (let y = 0; y < hauteur; y += 500) {
        await page.mouse.wheel(0, 500);
        await page.waitForTimeout(120);
      }
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(1500);
      const fichier = route.split('?')[0] || 'accueil';
      await page.screenshot({ path: `captures-site/${nom}-${fichier}.png`, fullPage: true });
    }
    await page.close();
  });
}
