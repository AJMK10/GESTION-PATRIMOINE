import { expect, test, type Page } from '@playwright/test';

/**
 * La personne qui a inscrit l'organisation ouvre toutes les fonctions, rangées dans un menu court.
 * Chaque carte est ouverte : aucun refus d'accès, aucune erreur. Compte : celui du parcours 10.
 */
const COMPTE = process.env['SIGP_SIMPLE_COMPTE'] ?? 'prorata.local@client-demo.ci';
const MOT_DE_PASSE = process.env['SIGP_SIMPLE_MDP'] ?? 'Paystack2026Test';

test.use({ storageState: { cookies: [], origins: [] } });

async function ouvrir(page: Page, rubrique: string) {
  await page.locator('.nav-simple').getByRole('button', { name: rubrique, exact: true }).click();
  await page.locator('details.rubrique-groupe').evaluateAll((groupes) => {
    for (const g of groupes) (g as HTMLDetailsElement).open = true;
  });
}

async function connecter(page: Page) {
  await page.goto('/auth/connexion?force=1');
  await page.locator('input[name="username"]').fill(COMPTE);
  await page.locator('input[name="password"]').fill(MOT_DE_PASSE);
  await page.locator('[type="submit"]').first().click();
  await expect(page.locator('.sidebar')).toBeVisible({ timeout: 30_000 });
}

test('menu court : toutes les fonctions s’ouvrent', async ({ page }) => {
  test.setTimeout(300_000);
  const erreurs: string[] = [];
  page.on('pageerror', (e) => erreurs.push(`${page.url()} ${e.message}`));
  page.on('response', (r) => {
    if (r.url().endsWith('/photo-profil')) return;
    if (r.url().includes('/api/') && r.status() >= 400) {
      erreurs.push(`${new URL(page.url()).hash} ${r.status()} ${r.url()}`);
    }
  });

  await connecter(page);
  await expect(page.locator('.nav-simple button')).toHaveText([
    'Accueil',
    'Biens',
    'Inventaire',
    'Comptabilité',
    'Plus de fonctions',
    'Réglages',
  ]);

  for (const rubrique of ['Comptabilité', 'Plus de fonctions', 'Réglages']) {
    await ouvrir(page, rubrique);
    await page.screenshot({ path: `test-results/menu-${rubrique}.png`, fullPage: true });
    const cartes = await page.locator('.rubrique-cartes button strong').allInnerTexts();
    expect(cartes.length).toBeGreaterThan(4);
    for (const carte of cartes) {
      await page
        .locator('.rubrique-cartes button')
        .filter({ has: page.getByText(carte, { exact: true }) })
        .click();
      await expect(page.locator('.topbar-title')).toHaveText(carte);
      await page.waitForTimeout(500);
      await page.waitForLoadState('networkidle');
      await page.screenshot({ path: `test-results/page-${carte}.png` });
      // Le fil d'Ariane ramène aux cartes.
      await page.locator('.topbar-breadcrumb').getByRole('button', { name: rubrique }).click();
      await page.locator('details.rubrique-groupe').evaluateAll((groupes) => {
        for (const g of groupes) (g as HTMLDetailsElement).open = true;
      });
    }
  }
  expect(erreurs).toEqual([]);
});

test('véhicules et immobilier : chaque fiche se rattache au bon véhicule ou immeuble', async ({ page }) => {
  test.setTimeout(180_000);
  await connecter(page);
  const s = Date.now().toString(36).slice(-5).toUpperCase();
  const fenetre = page.getByRole('dialog');
  const ajouter = async (vue: string) => {
    await page.goto(`/#${vue}`);
    await page.locator('.ak-card-header').getByRole('button', { name: 'Ajouter' }).click();
  };
  const enregistrer = async () => {
    await fenetre.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(fenetre).toBeHidden();
  };
  /** La première fois seulement : un bien n'a qu'une fiche véhicule ou immeuble. */
  const siVide = async (vue: string, remplir: () => Promise<void>) => {
    await page.goto(`/#${vue}`);
    const vide = page.getByText('Rien pour le moment');
    await expect(vide.or(page.locator('tbody tr').first())).toBeVisible();
    await page.waitForLoadState('networkidle');
    if (!(await vide.isVisible())) return;
    await ajouter(vue);
    await remplir();
    await enregistrer();
  };

  await siVide('flotte', async () => {
    await fenetre.getByLabel('Quel bien ?').selectOption({ index: 1 });
    await fenetre.getByLabel('Immatriculation').fill('AA-123-BB');
    await fenetre.getByLabel('Kilométrage actuel').fill('12 500');
  });
  await siVide('immeubles', async () => {
    await fenetre.getByLabel('Quel bien ?').selectOption({ index: 1 });
    await fenetre.getByLabel('Adresse').fill('Plateau');
  });

  await ajouter('infractions');
  await page.screenshot({ path: 'test-results/formulaire-amende.png' });
  await fenetre.getByLabel('Quel véhicule ?').selectOption({ index: 1 });
  await fenetre.getByLabel('Motif de l’amende').fill(`Excès de vitesse ${s}`);
  await fenetre.getByLabel('Montant (FCFA)').fill('25 000');
  await enregistrer();
  await expect(page.getByRole('cell', { name: `Excès de vitesse ${s}` })).toBeVisible();

  await ajouter('reservations');
  await fenetre.getByLabel('Où allez-vous ?').fill(`Bouaké ${s}`);
  await enregistrer();
  await expect(page.getByRole('row', { name: new RegExp(`Bouaké ${s}`) })).toContainText('À valider');

  await ajouter('occupations');
  await fenetre.getByLabel('Quel immeuble ?').selectOption({ index: 1 });
  await fenetre.getByLabel('Qui l’occupe ?').fill(`Service ${s}`);
  await enregistrer();
  await expect(page.getByRole('cell', { name: `Service ${s}` })).toBeVisible();

  await ajouter('contentieux');
  await fenetre.getByLabel('De quoi s’agit-il ?').fill(`Limite de terrain ${s}`);
  await enregistrer();
  await expect(page.getByRole('cell', { name: `Limite de terrain ${s}` })).toBeVisible();

  await ajouter('baux');
  await fenetre.getByLabel('Libellé').fill(`Bureau ${s}`);
  await fenetre.getByLabel('Loyer par mois (FCFA)').fill('175 000');
  await enregistrer();
  await ajouter('loyers');
  await fenetre.getByLabel('Quel contrat de location ?').selectOption({ label: `Bureau ${s}` });
  await expect(fenetre.getByLabel('Montant à payer (FCFA)')).toHaveValue(/^175000/);
  await page.screenshot({ path: 'test-results/formulaire-loyer.png' });
  await enregistrer();
  await expect(page.getByRole('cell', { name: /^175000/ }).first()).toBeVisible();
});
