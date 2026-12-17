import { expect, test, type Page } from '@playwright/test';

import { attendreCourriel } from './outils.js';

/** Particulier et entreprise : inscription, menu et accès propres à chacun. */
const MDP = 'Foyer2026Test';
const SITE = process.env['SIGP_SITE_URL'] ?? 'http://localhost:5174';

test.use({ storageState: { cookies: [], origins: [] }, actionTimeout: 20_000 });

async function premiereConnexion(page: Page, email: string) {
  await page.goto('/auth/connexion?force=1');
  await page.locator('#username').fill(email);
  await page.locator('#password').fill(MDP);
  await page.locator('#kc-login').click();
  const courriel = await attendreCourriel(page, email, 'rifi');
  const lien = /https?:\/\/[^\s"<>]+login-actions\/action-token[^\s"<>]+/.exec(courriel.Text)![0];
  await page.goto(lien.replaceAll('&amp;', '&'));
  await expect(page.locator('.guide-demarrage')).toBeVisible({ timeout: 30_000 });
}

const ouvrirProfil = async (page: Page) => {
  await page.getByRole('button', { name: 'Menu compte' }).click();
  await page.getByRole('button', { name: 'Mon profil' }).click();
  await expect(page.getByRole('heading', { name: 'Mes accès' })).toBeVisible();
};

test('un particulier s’inscrit sans organisation et trouve un menu pour son foyer', async ({ page }) => {
  test.setTimeout(180_000);
  const email = `foyer${Date.now().toString(36)}@client-demo.ci`;
  await page.goto(`${SITE}/#/tarifs`);
  await page.getByRole('radio', { name: 'Particuliers' }).click();
  await page.screenshot({ path: 'test-results/type-1-tarifs.png' });
  await page.locator('.carte-offre').getByRole('link', { name: 'Essayer 14 jours' }).click();
  await expect(page.locator('[name=typeOrganisation][value=PARTICULIER]')).toBeChecked();
  await expect(page.locator('[name=organisation]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.locator('[name=prenom]').fill('Awa');
  await page.locator('[name=nom]').fill('Kouamé');
  await page.locator('[name=email]').fill(email);
  await page.locator('[name=motDePasse]').fill(MDP);
  await page.locator('[name=accepteConditions]').check();
  await page.screenshot({ path: 'test-results/type-2-inscription.png', fullPage: true });
  await page.getByRole('button', { name: 'Créer mon espace gratuitement' }).click();
  await expect(page.getByRole('heading', { name: 'Votre espace est prêt' })).toBeVisible({ timeout: 30_000 });

  await premiereConnexion(page, email);
  const menu = page.locator('.nav-simple');
  await expect(menu.getByRole('button')).toHaveText([
    'Accueil',
    'Biens',
    'Inventaire',
    'Plus de fonctions',
    'Réglages',
  ]);
  await page.screenshot({ path: 'test-results/type-3-accueil.png', fullPage: true });

  await menu.getByRole('button', { name: 'Plus de fonctions' }).click();
  await expect(page.getByRole('heading', { name: 'Ma voiture' })).toBeVisible();
  await expect(page.locator('.rubrique-cartes strong', { hasText: 'Commandes' })).toHaveCount(0);
  await page.screenshot({ path: 'test-results/type-4-fonctions.png', fullPage: true });
  await menu.getByRole('button', { name: 'Réglages' }).click();
  await expect(page.getByRole('heading', { name: 'Ma famille' })).toBeVisible();
  await expect(page.getByText('Validation des mouvements')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/type-5-reglages.png', fullPage: true });

  await page.evaluate(() => (window.location.hash = '#ajouter-bien'));
  await expect(page.locator('option', { hasText: 'Électroménager' })).toHaveCount(1);
  await page.screenshot({ path: 'test-results/type-6-ajouter.png', fullPage: true });

  await ouvrirProfil(page);
  await expect(page.locator('.badge-pro')).toHaveCount(0);
  await expect(page.locator('.mes-acces-ferme')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/type-7-profil.png', fullPage: true });

  await page.evaluate(() => (window.location.hash = '#abonnement'));
  await expect(page.locator('select[name=offre] option')).toHaveText([/Particulier/]);
});

test('une entreprise a son badge, tous ses accès, et pas l’offre des particuliers', async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  const suffixe = Date.now().toString(36);
  const email = `soc${suffixe}@client-demo.ci`;
  const demande = {
    organisation: `Sahel Distribution ${suffixe}`,
    typeOrganisation: 'PRIVE',
    pays: 'CI',
    periodicite: 'MENSUELLE',
    prenom: 'Moussa',
    nom: 'Traoré',
    email,
    motDePasse: MDP,
    accepteConditions: true,
  };
  const refus = await request.post('/api/v1/public/inscriptions', {
    data: { ...demande, offre: 'PARTICULIER' },
  });
  expect(refus.ok()).toBe(false);
  expect(await refus.text()).toContain('réservée aux particuliers');
  const ok = await request.post('/api/v1/public/inscriptions', {
    data: { ...demande, offre: 'PROFESSIONNEL' },
  });
  expect(ok.ok(), await ok.text()).toBeTruthy();

  await premiereConnexion(page, email);
  await ouvrirProfil(page);
  await expect(page.locator('.badge-pro')).toContainText('Administrateur');
  await expect(page.locator('.badge-pro footer img')).toBeVisible();
  // L'offre Professionnel ne comprend pas les véhicules ; tout le reste est ouvert par défaut.
  await expect(page.locator('.mes-acces-ferme', { hasText: 'Véhicules' })).toBeVisible();
  await expect(page.locator('.mes-acces-groupes button', { hasText: 'Écritures comptables' })).toBeVisible();
  await page.screenshot({ path: 'test-results/type-8-badge.png', fullPage: true });

  await page.evaluate(() => {
    window.print = () => undefined;
  });
  await page.getByRole('button', { name: 'Imprimer mon badge' }).click();
  await expect(page.locator('body.impression-badge > .badge-pro')).toHaveCount(1);
  if (process.env['SIGP_HEADLESS'] === 'true') {
    await page.pdf({ path: 'test-results/type-9-badge.pdf', preferCSSPageSize: true, printBackground: true });
  }
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await expect(page.locator('body > .badge-pro')).toHaveCount(0);

  // Matricules : attribués par le système, sans doublon même pour des créations simultanées.
  const matricules = await page.evaluate(async () => {
    const entite = (await (await fetch('/api/v1/moi')).json()).entites[0].id as string;
    const headers = { 'content-type': 'application/json', 'x-entite-id': entite };
    const s = await (await fetch('/api/v1/referentiels/structures?taille=1', { headers })).json();
    const structureId = (s.donnees ?? s)[0].id as string;
    const crees = await Promise.all(
      ['Un', 'Deux', 'Trois'].map(async (nom) => {
        const r = await fetch('/api/v1/referentiels/agents', {
          method: 'POST',
          headers,
          body: JSON.stringify({ nom, prenoms: 'Essai', structureId }),
        });
        return ((await r.json()) as { matricule: string }).matricule;
      }),
    );
    return crees.sort();
  });
  expect(matricules).toEqual(['M0002', 'M0003', 'M0004']);

  await page.evaluate(() => (window.location.hash = '#utilisateurs'));
  await page.getByRole('button', { name: 'Nouvel utilisateur' }).first().click();
  const compte = page.getByRole('dialog');
  await expect(compte.getByLabel(/Matricule/)).toHaveCount(0);
  await compte.getByLabel('Nom', { exact: true }).fill('Diallo');
  await compte.getByLabel('Prénoms').fill('Fatou');
  await compte.getByLabel('E-mail').fill(`fatou${suffixe}@client-demo.ci`);
  await page.screenshot({ path: 'test-results/type-10-compte.png' });
  await compte.getByRole('button', { name: 'Créer le compte' }).click();
  await expect(page.getByRole('dialog', { name: 'Fiche utilisateur' })).toContainText('M0005', {
    timeout: 20_000,
  });
  await page.screenshot({ path: 'test-results/type-11-fiche.png' });
});
