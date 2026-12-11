import { expect, test } from '@playwright/test';

/** Vérification technique (sans affichage) : un client inscrit se connecte et ne voit que son espace. */
test('client inscrit : connexion et isolation', async ({ page }) => {
  await page.goto('/');
  await page.fill('#username', process.env['SIGP_VERIF_EMAIL'] ?? 'essai.saas1@example.ci');
  await page.fill('#password', 'EssaiSaas2026x');
  await page.click('#kc-login');
  await page
    .getByRole('button', { name: 'Tableau de bord', exact: true })
    .first()
    .waitFor({ timeout: 30_000 });
  const texte = await page.locator('body').innerText();
  // Seule l'entité du client est proposée dans le sélecteur d'entité.
  const entites = await page
    .locator('header select, .topbar select')
    .first()
    .locator('option')
    .allInnerTexts();
  console.log('Entités visibles :', entites);
  expect(entites).toHaveLength(1);
  expect(texte).not.toContain('Société pilote SA');
  expect(texte).not.toContain('Filiale de démonstration');
  await page.goto('/#biens');
  await page.waitForTimeout(2500);
  await expect(page.getByText('0 bien(s)')).toBeVisible();
  const biens = await page.locator('body').innerText();
  expect(biens).not.toContain('PILOTE-LAPTOP');
  expect(biens).not.toContain('BIEN-000001');
});
