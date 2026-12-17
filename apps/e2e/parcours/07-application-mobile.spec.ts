import { execFileSync } from 'node:child_process';

import { expect, test } from '@playwright/test';

import { bandeau, cliquer, connexionClient, menu, pause, suffixe, taper } from './outils.js';

/**
 * Partie 7 — Application mobile d'inventaire : présentation sur le site, installation depuis
 * l'espace client (QR code), rappel d'essai dans l'application web et dans l'application mobile.
 */
const SITE = process.env['SIGP_SITE'] ?? 'http://localhost:5174';
const MOBILE = process.env['SIGP_MOBILE'] ?? 'http://localhost:5175';

function sql(requete: string): void {
  execFileSync('docker', [
    'exec',
    'sigp-postgres-1',
    'psql',
    '-U',
    'postgres',
    '-d',
    'sigp',
    '-v',
    'ON_ERROR_STOP=1',
    '-c',
    requete,
  ]);
}

test('Partie 7 — application mobile et rappels d’essai', async ({ page, browser }) => {
  test.setTimeout(6 * 60 * 1000);
  const s = suffixe().toLowerCase();
  const email = `logistique.${s}@pme-demo.ci`;
  const motDePasse = 'MobileInventaire2026';

  // 1. Le site présente l'application mobile
  await page.goto(`${SITE}/#/`);
  await bandeau(page, 'Site vitrine', 'Nouvelle entrée « Application mobile »');
  await cliquer(page.locator('header').getByRole('link', { name: 'Application mobile' }));
  await expect(page.getByRole('heading', { name: /Inventoriez vos biens en scannant/ })).toBeVisible();
  await pause(page, 2500);
  await page.mouse.wheel(0, 900);
  await bandeau(page, 'Accès réservé aux clients', 'Essai gratuit ou abonnement — installation en 3 étapes');
  await pause(page, 3000);

  // 2. Client en essai (fin dans 2 jours) : bandeau dans l'application web + QR code
  const r = await page.request.post(`${SITE}/api/v1/public/inscriptions`, {
    data: {
      organisation: `Logistique Ivoire ${s}`,
      typeOrganisation: 'PRIVE',
      pays: 'CI',
      prenom: 'Fanta',
      nom: 'Touré',
      email,
      offre: 'ESSENTIEL',
      periodicite: 'MENSUELLE',
      motDePasse,
      accepteConditions: true,
    },
  });
  expect(r.status(), await r.text()).toBe(201);
  sql(
    `UPDATE saas.abonnement SET fin_essai_le = now() + interval '2 days'
     WHERE groupe_id = (SELECT groupe_id FROM saas.inscription WHERE email = '${email}')`,
  );
  await connexionClient(page, email, motDePasse, 'Connexion du client en essai');
  await bandeau(page, 'Bandeau d’essai sur tous les écrans', 'Orange : il reste 2 jours');
  await expect(page.locator('.bandeau-abonnement.alerte')).toContainText('plus que 2 jours');
  await pause(page, 3000);
  await menu(page, null, 'Biens');
  await expect(page.locator('.bandeau-abonnement')).toBeVisible();
  await pause(page, 1500);

  await bandeau(page, 'Menu « Application mobile »', 'QR code à scanner avec le téléphone + instructions');
  await menu(page, 'Réglages', 'Application mobile');
  await expect(page.getByRole('heading', { name: 'Application mobile d’inventaire' })).toBeVisible();
  await expect(page.locator('.mobile-qr img')).toBeVisible();
  await expect(page.locator('.mobile-qr a')).toHaveAttribute('href', /:5175/);
  await pause(page, 4000);

  // 3. Même client dans l'application mobile (format téléphone)
  const telephone = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  await telephone.goto(MOBILE);
  await bandeau(telephone, 'Application mobile', 'Connexion avec le même compte');
  await taper(telephone.locator('#identifiant'), email);
  await cliquer(telephone.getByRole('button', { name: 'Continuer' }));
  const mdp = telephone.locator('input[type=password]').first();
  await mdp.waitFor({ timeout: 20_000 });
  await taper(mdp, motDePasse);
  await cliquer(telephone.getByRole('button', { name: /Se connecter|Connexion/ }).first());
  await bandeau(telephone, 'Rappel d’essai dans l’application mobile', 'Même information que sur le web');
  await expect(telephone.locator('.bandeau-abonnement.alerte')).toContainText('plus que 2 jours', {
    timeout: 20_000,
  });
  await pause(telephone, 4000);
  await telephone.close();
});
