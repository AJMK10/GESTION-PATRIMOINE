import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { test } from '@playwright/test';

/**
 * Outil : régénère les icônes PNG de l'application mobile à partir de public/icons/favicon.svg
 * (lancer à la main : SIGP_ICONES=1 npx playwright test parcours/icones-mobile.spec.ts).
 */
const DOSSIER = resolve(process.cwd(), '../mobile/public/icons');

test('icônes de l’application mobile', async ({ browser }) => {
  test.skip(process.env['SIGP_ICONES'] !== '1', 'Outil manuel (SIGP_ICONES=1).');
  const svg = readFileSync(`${DOSSIER}/favicon.svg`, 'utf8');
  const tailles: Array<[string, number, number]> = [
    ['icon-192.png', 192, 0],
    ['icon-512.png', 512, 0],
    ['apple-touch-icon.png', 180, 0],
    // « maskable » : logo dans la zone sûre (80 %) sur fond plein.
    ['icon-maskable-512.png', 512, 0.1],
  ];
  for (const [nom, taille, marge] of tailles) {
    const page = await browser.newPage({ viewport: { width: taille, height: taille } });
    const interieur = Math.round(taille * (1 - 2 * marge));
    await page.setContent(
      `<html><body style="margin:0;background:#1e3a8a;display:grid;place-items:center;width:${taille}px;height:${taille}px">
        <div style="width:${interieur}px;height:${interieur}px">${svg.replace('<svg ', `<svg width="${interieur}" height="${interieur}" `)}</div>
      </body></html>`,
    );
    await page.screenshot({ path: `${DOSSIER}/${nom}`, omitBackground: marge === 0 });
    await page.close();
  }
});
