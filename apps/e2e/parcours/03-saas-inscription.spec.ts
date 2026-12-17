import { expect, test } from '@playwright/test';

import { bandeau, cliquer, connexionClient, pause, suffixe, taper } from './outils.js';

/**
 * Partie 3 — Parcours SaaS d'un prospect : site vitrine → tarifs → inscription → premier accès.
 * Crée un nouvel espace client réel (organisation et e-mail uniques à chaque exécution).
 */
const SITE = process.env['SIGP_SITE'] ?? 'http://localhost:5174';

test('Partie 3 — un prospect découvre SIGP et crée son espace', async ({ page }) => {
  const s = suffixe();
  const email = `dg.${s.toLowerCase()}@entreprise-demo.ci`;
  const motDePasse = 'Patrimoine2026Saas';

  await page.goto(`${SITE}/#/`);
  await bandeau(page, 'Site vitrine SIGP', 'Page d’accueil vue par un prospect');
  await pause(page, 2500);
  for (let i = 0; i < 4; i++) {
    await page.mouse.wheel(0, 700);
    await pause(page, 900);
  }

  await bandeau(page, 'Page Tarifs', 'Quatre offres par paliers de biens, prix HT en FCFA');
  await cliquer(page.locator('header').getByRole('link', { name: 'Tarifs' }));
  await pause(page, 2000);
  await bandeau(page, 'Facturation annuelle', '2 mois offerts : le prix bascule instantanément');
  await cliquer(page.getByRole('radio', { name: /Annuel/ }));
  await pause(page, 2000);
  await page.mouse.wheel(0, 900);
  await bandeau(page, 'Tableau comparatif', 'Modules inclus selon l’offre');
  await pause(page, 2500);
  await page.mouse.wheel(0, -900);

  await bandeau(page, 'Choix de l’offre Professionnel', 'Essai gratuit 14 jours, sans carte bancaire');
  await cliquer(page.locator('.carte-offre.en-avant').getByRole('link', { name: 'Essayer 14 jours' }));
  const formulaire = page.locator('form.formulaire');
  await expect(formulaire).toBeVisible();

  // [attribut name, libellé affiché, valeur, aide]
  const saisies: Array<[string, string, string, string]> = [
    ['organisation', 'Nom de l’organisation', `Société Démo Patrimoine ${s}`, 'Raison sociale du client'],
    ['prenom', 'Prénom', 'Mariam', ''],
    ['nom', 'Nom', 'Coulibaly', ''],
    ['email', 'E-mail professionnel', email, 'Deviendra l’identifiant de connexion'],
    ['telephone', 'Téléphone', '+225 07 08 09 10 11', 'Facultatif'],
    ['motDePasse', 'Mot de passe', motDePasse, '12 caractères minimum, lettres et chiffres'],
  ];
  await bandeau(page, 'Type d’organisation', 'Entreprise privée (SYSCOHADA) ou administration');
  await cliquer(formulaire.getByText('Une entreprise', { exact: true }));
  for (const [nom, libelle, valeur, aide] of saisies) {
    await bandeau(page, `Saisie : ${libelle}`, aide);
    await taper(formulaire.locator(`[name=${nom}]`), valeur);
    if (nom === 'organisation') await cliquer(formulaire.getByRole('button', { name: 'Continuer' }));
  }
  await bandeau(page, 'Conditions générales', 'Acceptation obligatoire');
  await cliquer(formulaire.locator('[name=accepteConditions]'));

  await bandeau(
    page,
    'Création de l’espace',
    'Groupe, entité, administrateur, abonnement d’essai, compte de connexion',
  );
  await cliquer(formulaire.getByRole('button', { name: /Créer mon espace/ }));
  await expect(page.getByRole('heading', { name: 'Votre espace est prêt' })).toBeVisible({ timeout: 30_000 });
  const code = await page.locator('.recap code').innerText();
  await bandeau(page, 'Espace créé', `Code client ${code} — essai de 14 jours actif`);
  await pause(page, 3500);

  await bandeau(page, 'Premier accès', 'Connexion à l’application avec le compte tout juste créé');
  await cliquer(page.getByRole('link', { name: 'Accéder à mon espace' }));
  // Connexion + vérification de l'adresse e-mail (lien reçu dans Mailpit).
  await connexionClient(page, email, motDePasse);
  await bandeau(
    page,
    'Bienvenue dans SIGP',
    'Espace vide et isolé : seules les données de ce client sont visibles',
  );
  await expect(page.getByText('Bonjour, Mariam')).toBeVisible();
  await pause(page, 4000);
});
