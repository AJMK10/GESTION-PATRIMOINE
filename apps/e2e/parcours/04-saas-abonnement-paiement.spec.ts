import { execFileSync } from 'node:child_process';

import { expect, test } from '@playwright/test';

import { bandeau, cliquer, connexionClient, menu, pause, suffixe, taper } from './outils.js';

/**
 * Partie 4 — Fin d'essai, lecture seule, paiement Mobile Money (Jèko, mode SIMULATION) et facture.
 * Prérequis : API en SAAS_PAIEMENT_MODE=SIMULATION (défaut hors production), conteneur sigp-postgres-1.
 */
const SITE = process.env['SIGP_SITE'] ?? 'http://localhost:5174';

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

test('Partie 4 — essai expiré, paiement Wave et facture', async ({ page }) => {
  const s = suffixe();
  const email = `daf.${s.toLowerCase()}@client-demo.ci`;
  const motDePasse = 'Abonnement2026Pay';

  // Espace client créé par l'API publique (comme depuis le site vitrine).
  const inscription = await page.request.post(`${SITE}/api/v1/public/inscriptions`, {
    data: {
      organisation: `Groupe Ivoire Logistique ${s}`,
      typeOrganisation: 'PRIVE',
      pays: 'CI',
      prenom: 'Koffi',
      nom: 'Yao',
      email,
      offre: 'PROFESSIONNEL',
      periodicite: 'MENSUELLE',
      motDePasse,
      accepteConditions: true,
    },
  });
  expect(inscription.status()).toBe(201);
  // Fin d'essai simulée : l'essai s'est terminé hier.
  sql(
    `UPDATE saas.abonnement SET fin_essai_le = now() - interval '1 day'
     WHERE groupe_id = (SELECT groupe_id FROM saas.inscription WHERE email = '${email}')`,
  );

  await connexionClient(page, email, motDePasse, 'Connexion du client — essai terminé depuis hier');
  await pause(page);

  await bandeau(page, 'Tentative de saisie', 'Création d’un fournisseur alors que l’essai est expiré');
  await menu(page, 'Plus de fonctions', 'Fournisseurs et marques');
  await cliquer(page.locator('.contenu').getByRole('button', { name: 'Ajouter' }).first());
  const formulaire = page.locator('form.formulaire').first();
  await taper(formulaire.getByLabel('Code', { exact: true }), `F${s}`);
  await taper(formulaire.getByLabel('Raison sociale', { exact: true }), 'Fournisseur bloqué');
  await cliquer(formulaire.getByRole('button', { name: 'Créer' }));
  await bandeau(
    page,
    'Espace en lecture seule',
    'Les données restent consultables et exportables, les saisies sont bloquées',
  );
  await expect(page.getByText(/période d’essai est terminée/).first()).toBeVisible();
  await pause(page, 3000);
  await cliquer(page.getByRole('button', { name: 'Fermer' }).first());

  await bandeau(page, 'Menu Compte → Abonnement', 'État, consommation, paiement et factures');
  await menu(page, 'Réglages', 'Abonnement');
  await expect(page.locator('.abonnement h1', { hasText: 'Mon abonnement' })).toBeVisible();
  await expect(page.getByText('Essai terminé').first()).toBeVisible();
  await pause(page, 2500);

  await bandeau(page, 'Choix du paiement', 'Offre Professionnel, mensuelle, via Wave');
  await cliquer(page.locator('label.abo-moyen', { hasText: 'Wave' }));
  await pause(page, 1200);
  await bandeau(page, 'Redirection vers Jèko', 'Le client est envoyé sur la page de paiement de l’opérateur');
  await cliquer(page.getByRole('button', { name: /Payer avec Wave/ }));

  await expect(page.getByText('MODE SIMULATION')).toBeVisible({ timeout: 20_000 });
  await bandeau(
    page,
    'Page de paiement',
    'En production : page Jèko, validation sur le téléphone Wave du client',
  );
  await pause(page, 3000);
  await cliquer(page.getByRole('button', { name: 'Confirmer le paiement' }));

  await bandeau(page, 'Retour dans SIGP', 'Webhook signé reçu → paiement vérifié → facture numérotée');
  await expect(page.getByText(/Paiement de .* confirmé — facture FAC-/)).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.abo-statut')).toHaveText('Actif');
  await pause(page, 3500);

  await bandeau(page, 'Facture', 'Facture définitive : HT, TVA 18 %, TTC — imprimable en PDF');
  const [onglet] = await Promise.all([
    page.context().waitForEvent('page'),
    cliquer(page.getByRole('button', { name: 'Voir' }).first()),
  ]);
  await onglet.waitForLoadState();
  await expect(onglet.getByText(/Facture FAC-/).first()).toBeVisible();
  await pause(onglet, 4000);
  await onglet.close();

  await bandeau(page, 'Saisie à nouveau possible', 'L’abonnement est actif : le fournisseur peut être créé');
  await menu(page, 'Plus de fonctions', 'Fournisseurs et marques');
  await cliquer(page.locator('.contenu').getByRole('button', { name: 'Ajouter' }).first());
  const nouveau = page.locator('form.formulaire').first();
  await taper(nouveau.getByLabel('Code', { exact: true }), `F${s}`);
  await taper(nouveau.getByLabel('Raison sociale', { exact: true }), `Transit Express ${s}`);
  await cliquer(nouveau.getByRole('button', { name: 'Créer' }));
  await expect(page.locator('.contenu').getByText(`Transit Express ${s}`)).toBeVisible({ timeout: 15_000 });
  await bandeau(page, 'Fin de la partie 4', 'Essai → lecture seule → paiement Wave → facture → espace actif');
  await pause(page, 3500);
});
