import { mkdirSync } from 'node:fs';

import { test } from '@playwright/test';

/** Captures de l'application mobile (format téléphone, sans affichage) : contrôle du design. */
const MOBILE = process.env['SIGP_MOBILE'] ?? 'http://localhost:5175';
const DOSSIER = 'captures-site';

test('captures application mobile', async ({ browser }) => {
  test.setTimeout(180_000);
  mkdirSync(DOSSIER, { recursive: true });
  const contexte = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: 'block', // sinon le service worker de la PWA court-circuite l'interception
  });
  const page = await contexte.newPage();
  const capture = async (nom: string) => {
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${DOSSIER}/mobile-${nom}.png` });
  };
  // Données fictives (interceptées côté navigateur, rien n'est écrit en base) pour voir le
  // carrousel des zones même quand la base de développement n'a aucune campagne ouverte.
  if (process.env['SIGP_CAPTURES_REELLES'] !== '1') {
    await page.route(
      (u) => u.pathname === '/api/v1/campagnes-inventaire',
      (route) =>
        route.fulfill({
          json: {
            donnees: [
              {
                id: 'c1',
                code: 'INV-2026',
                libelle: 'Inventaire annuel 2026',
                statut: 'EN_COURS',
                nombreZones: 4,
                nombreBiensAttendus: 214,
              },
            ],
          },
        }),
    );
    await page.route(
      (u) => u.pathname === '/api/v1/campagnes-inventaire/c1/zones',
      (route) =>
        route.fulfill({
          json: {
            donnees: [
              {
                id: 'z1',
                code: 'SIEGE-A',
                libelle: 'Siège — Bâtiment A',
                statut: 'OUVERTE',
                campagneId: 'c1',
                nombreBiensAttendus: 86,
              },
              {
                id: 'z2',
                code: 'SIEGE-B',
                libelle: 'Siège — Bâtiment B',
                statut: 'OUVERTE',
                campagneId: 'c1',
                nombreBiensAttendus: 54,
              },
              {
                id: 'z3',
                code: 'ENTREPOT',
                libelle: 'Entrepôt Vridi',
                statut: 'OUVERTE',
                campagneId: 'c1',
                nombreBiensAttendus: 71,
              },
              {
                id: 'z4',
                code: 'AGENCE-BKE',
                libelle: 'Agence Bouaké',
                statut: 'OUVERTE',
                campagneId: 'c1',
                nombreBiensAttendus: 3,
              },
            ],
          },
        }),
    );
  }
  await page.goto(MOBILE);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await capture('1-connexion');
  await page.locator('#identifiant').fill(process.env['SIGP_MOBILE_COMPTE'] ?? 'a.bamba');
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.locator('input[type=password]').first().waitFor();
  await capture('2-mot-de-passe');
  await page.locator('input[type=password]').first().fill('Patrimoine-Dev-2026');
  await page
    .getByRole('button', { name: /Se connecter|Connexion/ })
    .first()
    .click();
  await page.waitForTimeout(3000);
  await capture('3-mission');
  const cartes = page.locator('.carte-zone');
  if ((await cartes.count()) > 1) await cartes.nth(1).click();
  await page.locator('.contenu').evaluate((el) => el.scrollIntoView());
  await capture('4-mission-zone');
  await page.mouse.wheel(0, 600);
  await capture('5-mission-bas');
  for (const [nom, libelle] of [
    ['6-scan', /Scanner|Scan/],
    ['7-envois', /Envois|File/],
    ['8-compte', /^Compte$/],
  ] as const) {
    const onglet = page.locator('.nav-bas').getByRole('button', { name: libelle });
    if (await onglet.isVisible().catch(() => false)) {
      await onglet.click();
      await capture(nom);
    }
  }
  await contexte.close();
});
