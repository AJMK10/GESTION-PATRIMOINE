import { expect, test } from '@playwright/test';

import { attendreCourriel, connexionClient, connexionExploitation } from './outils.js';

/**
 * Console Burinfort : l'équipe gère le compte d'une personne (corriger, suspendre, réactiver,
 * envoyer un lien), sans jamais voir ce qu'elle gère.
 * Prérequis : compte Keycloak local « equipe.burinfort », API avec SAAS_ADMINS_PLATEFORME=equipe.burinfort.
 */
const MDP = 'Foyer2026Test';

test.use({ storageState: { cookies: [], origins: [] }, actionTimeout: 20_000 });

test('l’équipe corrige, suspend, réactive et débloque un compte', async ({ page, browser }) => {
  test.setTimeout(240_000);
  const s = Date.now().toString(36);
  const email = `compte${s}@client-demo.ci`;
  const nouvelle = `nouveau${s}@client-demo.ci`;
  const inscription = await page.request.post('/api/v1/public/inscriptions', {
    data: {
      typeOrganisation: 'PARTICULIER',
      offre: 'PARTICULIER',
      pays: 'CI',
      periodicite: 'MENSUELLE',
      prenom: 'Ama',
      nom: 'Kouassi',
      email,
      motDePasse: MDP,
      accepteConditions: true,
    },
  });
  expect(inscription.ok(), await inscription.text()).toBeTruthy();
  await connexionClient(page, email, MDP);

  const bureau = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const console_ = await bureau.newPage();
  await connexionExploitation(console_);
  await console_.locator('.nav-simple').getByRole('button', { name: 'Utilisateurs' }).click();
  await console_.locator('.console-recherche').fill(email);
  const ligne = console_.locator('tbody tr', { hasText: email });
  await expect(ligne).toContainText('Actif');
  await console_.screenshot({ path: 'test-results/comptes-1-liste.png', fullPage: true });
  await ligne.getByRole('button', { name: 'Gérer' }).click();
  const fenetre = console_.getByRole('dialog');
  await expect(fenetre).toContainText('✓ confirmé');
  await expect(fenetre).toContainText('mot de passe choisi');
  await expect(fenetre).not.toContainText(/bien|patrimoine/i);
  await console_.screenshot({ path: 'test-results/comptes-2-fiche.png' });

  // Corriger le nom, le téléphone et l'adresse : l'ancienne adresse est prévenue.
  await fenetre.getByRole('button', { name: 'Modifier' }).click();
  await fenetre.getByLabel('Nom', { exact: true }).fill('Kouassi-Yao');
  await fenetre.getByLabel('Téléphone (facultatif)').fill('+225 07 11 22 33 44');
  await fenetre.getByLabel('E-mail').fill(nouvelle);
  await expect(fenetre).toContainText('L’ancienne adresse sera prévenue');
  await console_.screenshot({ path: 'test-results/comptes-3-modifier.png' });
  await fenetre.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(fenetre).toContainText('pas encore confirmé');
  await expect(fenetre.locator('.compte-historique')).toContainText(/Nom : KOUASSI → Kouassi-Yao/i);
  const avis = await attendreCourriel(page, email, 'Votre compte SIGP a été modifié');
  expect(avis.Text).toContain(nouvelle);

  // Suspendre : la personne est déconnectée et le voit clairement.
  await fenetre.getByRole('button', { name: 'Suspendre' }).click();
  await fenetre.getByRole('button', { name: 'Suspendre le compte' }).click();
  await expect(fenetre.getByLabel(/Pourquoi/)).toBeFocused();
  await fenetre.getByLabel(/Pourquoi/).fill('Demande de l’administrateur, départ de la société.');
  await console_.screenshot({ path: 'test-results/comptes-4-suspendre.png' });
  await fenetre.getByRole('button', { name: 'Suspendre le compte' }).click();
  await expect(fenetre).toContainText('par l’équipe Burinfort');
  await expect(fenetre.locator('.compte-historique')).toContainText('départ de la société');
  expect((await page.request.get('/api/v1/moi')).status()).toBe(401);
  await attendreCourriel(page, nouvelle, 'Votre accès à SIGP est suspendu');
  await page.context().clearCookies();
  await page.goto('/auth/connexion?force=1');
  await page.locator('#username').fill(nouvelle);
  await page.locator('#password').fill(MDP);
  await page.locator('#kc-login').click();
  // La nouvelle adresse se confirme d'abord ; ensuite seulement SIGP dit que le compte est suspendu.
  const confirmation = await attendreCourriel(page, nouvelle, 'rifi');
  const lienConfirmation = /https?:\/\/[^\s"<>]+login-actions\/action-token[^\s"<>]+/.exec(
    confirmation.Text,
  )![0];
  await page.goto(lienConfirmation.replaceAll('&amp;', '&'));
  await expect(page.getByRole('heading', { name: 'Votre compte est suspendu' })).toBeVisible();
  await page.screenshot({ path: 'test-results/comptes-5-suspendu.png' });

  // Une page ouverte avant la suspension ne peut plus rien changer.
  const vieille = await console_.request.post(
    `/api/v1/plateforme/utilisateurs/${await idDe(console_, nouvelle)}/actions`,
    { data: { action: 'REACTIVER', version: 0 } },
  );
  expect(vieille.status()).toBe(422);

  // Réactiver, puis envoyer un lien pour changer de mot de passe.
  await fenetre.getByRole('button', { name: 'Réactiver' }).click();
  await fenetre.getByRole('button', { name: 'Réactiver le compte' }).click();
  await expect(fenetre.locator('.badge')).toHaveText('Actif');
  await fenetre.getByRole('button', { name: 'Envoyer un lien pour changer de mot de passe' }).click();
  await expect(console_.locator('.flash-pile')).toContainText('valable 24 heures');
  await expect(fenetre.locator('.compte-historique li')).toHaveCount(4);
  await console_.screenshot({ path: 'test-results/comptes-6-historique.png' });
  const lien = await attendreCourriel(page, nouvelle, 'Mettre à jour votre compte');
  expect(lien.Text).toMatch(/action-token/);
  await bureau.close();

  // La personne se reconnecte avec sa nouvelle adresse, qu'elle confirme.
  await connexionClient(page, nouvelle, MDP);
  await expect(page.getByRole('button', { name: 'Accueil', exact: true }).first()).toBeVisible();
});

async function idDe(page: import('@playwright/test').Page, email: string): Promise<string> {
  const r = await page.request.get(`/api/v1/plateforme/utilisateurs?recherche=${encodeURIComponent(email)}`);
  return ((await r.json()) as { donnees: { id: string }[] }).donnees[0]!.id;
}
