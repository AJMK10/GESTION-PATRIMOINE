import { test } from '@playwright/test';

/** Capture de contrôle d'une facture rendue (fichier HTML passé par SIGP_FACTURE). */
test('capture facture', async ({ browser }) => {
  const fichier = process.env['SIGP_FACTURE'];
  test.skip(!fichier, 'SIGP_FACTURE non renseigné');
  const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
  await page.goto(`file:///${fichier!.replaceAll('\\', '/')}`);
  await page.screenshot({ path: 'captures-site/marque-facture.png', fullPage: true });
  await page.close();
});
