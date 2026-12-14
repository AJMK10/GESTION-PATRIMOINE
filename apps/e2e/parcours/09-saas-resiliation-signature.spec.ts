import { execFileSync } from 'node:child_process';

import { expect, test } from '@playwright/test';

import {
  attendreCourriel,
  bandeau,
  cliquer,
  connexionClient,
  menu,
  pause,
  suffixe,
  taper,
} from './outils.js';

/**
 * Partie 9 — Résiliation signée électroniquement, historique des transactions, console Burinfort.
 * Prérequis : API en SAAS_PAIEMENT_MODE=SIMULATION, SAAS_ADMINS_PLATEFORME=k.traore, conteneur sigp-postgres-1.
 */
const SITE = process.env['SIGP_SITE'] ?? 'http://localhost:5173';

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

test('Partie 9 — résiliation signée, historique des transactions, console Burinfort', async ({ page }) => {
  test.setTimeout(6 * 60 * 1000);
  // window.confirm() déclenché juste après window.open() (ouverture de l'attestation) est
  // auto-annulé par Chrome : ouvrir un popup bascule l'onglet d'origine en arrière-plan, et
  // Chrome supprime silencieusement les dialogues natifs des onglets non actifs (aucun
  // événement 'dialog' n'est même émis). On neutralise donc prompt()/confirm() par script
  // d'initialisation plutôt que de dépendre d'un vrai dialogue natif, intrinsèquement
  // instable ici.
  await page.addInitScript(() => {
    window.prompt = () => 'Changement de besoins — démonstration';
    window.confirm = () => true;
  });
  const s = suffixe();
  const email = `daf.${s.toLowerCase()}@retrait-demo.ci`;
  const motDePasse = 'Resiliation2026Ok';
  const organisation = `Retrait Démo ${s}`;

  // 1. Inscription en libre-service (essai gratuit, offre Essentiel)
  const inscription = await page.request.post(`${SITE}/api/v1/public/inscriptions`, {
    data: {
      organisation,
      typeOrganisation: 'PRIVE',
      pays: 'CI',
      prenom: 'Aïcha',
      nom: 'Koné',
      email,
      offre: 'ESSENTIEL',
      periodicite: 'MENSUELLE',
      motDePasse,
      accepteConditions: true,
    },
  });
  expect(inscription.status(), await inscription.text()).toBe(201);

  await connexionClient(page, email, motDePasse, 'Connexion du client — essai gratuit');
  await bandeau(page, 'Menu Compte → Abonnement', 'État de l’essai et historique des transactions');
  await menu(page, null, 'Abonnement');
  await expect(page.locator('.abo-statut')).toHaveText('Essai gratuit');
  await pause(page, 1500);

  const historique = page.locator('section.ak-card', {
    has: page.getByRole('heading', { name: 'Historique des transactions' }),
  });
  await bandeau(page, 'Historique des transactions', 'Encore vide : aucun paiement effectué');
  await expect(historique.getByText('Aucune transaction pour le moment.')).toBeVisible();
  await pause(page, 2000);

  // 2. Paiement de l'offre pendant l'essai → abonnement actif, historique alimenté
  await bandeau(page, 'Paiement de l’offre Essentiel', 'Wave — mode simulation');
  await cliquer(page.locator('label.abo-moyen', { hasText: 'Wave' }));
  await cliquer(page.getByRole('button', { name: /Payer avec Wave/ }));
  await expect(page.getByText('MODE SIMULATION')).toBeVisible({ timeout: 20_000 });
  await pause(page, 2000);
  await cliquer(page.getByRole('button', { name: 'Confirmer le paiement' }));
  await expect(page.getByText(/Paiement de .* confirmé — facture FAC-/)).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.abo-statut')).toHaveText('Actif');
  await pause(page, 2000);

  await bandeau(
    page,
    'Historique des transactions',
    'La tentative réussie apparaît, avec accès direct à la facture',
  );
  await expect(historique.getByText('Réussie')).toBeVisible();
  await pause(page, 2500);

  // 3. Résiliation signée électroniquement (effet différé : abonnement payé jusqu'à l'échéance)
  await bandeau(page, 'Résiliation de l’abonnement', 'Le client clique « Résilier mon abonnement »');
  const [attestation] = await Promise.all([
    page.context().waitForEvent('page'),
    cliquer(page.getByRole('button', { name: 'Résilier mon abonnement' })),
  ]);
  await attestation.waitForLoadState();
  await bandeau(
    page,
    'Attestation de résiliation',
    'Lecture avant signature — empreinte SHA-256 en pied de page',
  );
  await expect(attestation.getByText(/Attestation de résiliation/i).first()).toBeVisible();
  await pause(attestation, 4000);
  await attestation.close();

  await bandeau(page, 'Signature électronique enregistrée', 'Confirmation après lecture de l’attestation');
  await bandeau(page, 'Résiliation différée', 'Abonnement payé jusqu’à l’échéance : pas de remboursement');
  await expect(page.getByText(/Résiliation enregistrée, à effet le/)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: 'Annuler la résiliation' })).toBeVisible();
  await pause(page, 3000);

  // 4. E-mail de confirmation (Mailpit)
  await bandeau(
    page,
    'E-mail de confirmation',
    'Reçu par le client (Mailpit, environnement de développement)',
  );
  const confirmation = await attendreCourriel(page, email, 'Confirmation de résiliation');
  expect(confirmation.Text).toMatch(/prendra effet le|effective immédiatement/);
  await pause(page, 2000);

  // 5. Console Burinfort : visibilité admin de la résiliation programmée + preuve de signature
  await page.context().clearCookies();
  await page.goto('/');
  await page.locator('#username').waitFor();
  await taper(page.locator('#username'), 'k.traore');
  await taper(page.locator('#password'), 'Patrimoine-Dev-2026');
  await cliquer(page.locator('#kc-login'));
  await page
    .getByRole('button', { name: 'Tableau de bord', exact: true })
    .first()
    .waitFor({ timeout: 30_000 });
  await bandeau(
    page,
    'Console Burinfort',
    'Vue d’exploitation : résiliations programmées, preuve de signature',
  );
  await menu(page, null, 'Console Burinfort');
  await expect(page.getByRole('heading', { name: 'Console Burinfort' })).toBeVisible();
  await taper(page.locator('.console-recherche'), s);
  const ligne = page.locator('tbody tr', { has: page.getByText(organisation) });
  await expect(ligne).toBeVisible();
  await expect(ligne.getByText(/Résiliation prévue le/)).toBeVisible();
  await pause(page, 2500);

  await bandeau(page, 'Preuve de signature', 'Attestation figée + métadonnées (signataire, mode, IP)');
  const [preuve] = await Promise.all([
    page.context().waitForEvent('page'),
    cliquer(ligne.getByRole('button', { name: 'Voir la signature' })),
  ]);
  await preuve.waitForLoadState();
  await pause(preuve, 3000);
  await preuve.close();
  await expect(page.getByText(/Signée par .* \(SIMPLE_PORTAIL/)).toBeVisible({ timeout: 10_000 });
  await pause(page, 3000);

  // 6. Finalisation automatique à l'échéance (ici simulée : échéance ramenée à aujourd'hui)
  await bandeau(
    page,
    'Finalisation à l’échéance',
    'Tâche horaire : la résiliation passe à effet automatiquement',
  );
  sql(
    `UPDATE saas.abonnement SET fin_prevue_le = current_date
     WHERE groupe_id = (SELECT groupe_id FROM saas.inscription WHERE email = '${email}')`,
  );
  await cliquer(page.getByRole('button', { name: 'Envoyer les relances dues' }));
  await pause(page, 2500);
  await expect(ligne.getByText('RESILIE')).toBeVisible({ timeout: 10_000 });
  await bandeau(page, 'Fin de la partie 9', 'Résiliation signée → historique → console : parcours complet');
  await pause(page, 3500);
});
