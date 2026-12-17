import { expect, test } from '@playwright/test';

import { attendreCourriel, connexionExploitation } from './outils.js';

/**
 * Espace de l'équipe Burinfort : chiffres de la plateforme, biens ajoutés à une offre, problèmes
 * signalés, et aucun accès aux données des clients.
 * Prérequis : compte Keycloak local « equipe.burinfort », API avec SAAS_ADMINS_PLATEFORME=equipe.burinfort.
 */
const MDP = 'Foyer2026Test';

test.use({ storageState: { cookies: [], origins: [] }, actionTimeout: 20_000 });

test('un client signale un problème, Burinfort répond et lui ajoute des biens', async ({ page, browser }) => {
  test.setTimeout(240_000);
  const s = Date.now().toString(36);
  const email = `aide${s}@client-demo.ci`;
  const inscription = await page.request.post('/api/v1/public/inscriptions', {
    data: {
      typeOrganisation: 'PARTICULIER',
      offre: 'PARTICULIER',
      pays: 'CI',
      periodicite: 'MENSUELLE',
      prenom: 'Awa',
      nom: 'Kouamé',
      email,
      motDePasse: MDP,
      accepteConditions: true,
    },
  });
  expect(inscription.ok(), await inscription.text()).toBeTruthy();

  // Un visiteur du site demande une démo.
  const prospect = `prospect${s}@exemple.ci`;
  const demande = await page.request.post('/api/v1/public/demandes-demo', {
    data: {
      nom: 'Koffi Yao',
      organisation: `Mairie Essai ${s}`,
      email: prospect,
      telephone: '+2250700000000',
      pays: 'CI',
      nombreBiens: '500',
      message: 'Nous voulons voir l’inventaire avec le téléphone.',
    },
  });
  expect(demande.ok(), await demande.text()).toBeTruthy();

  // Le client écrit à l'équipe.
  await page.goto('/auth/connexion?force=1');
  await page.locator('#username').fill(email);
  await page.locator('#password').fill(MDP);
  await page.locator('#kc-login').click();
  const courriel = await attendreCourriel(page, email, 'rifi');
  const lien = /https?:\/\/[^\s"<>]+login-actions\/action-token[^\s"<>]+/.exec(courriel.Text)![0];
  await page.goto(lien.replaceAll('&amp;', '&'));
  await expect(page.locator('.guide-demarrage')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Menu compte' }).click();
  await page.getByRole('button', { name: 'Aide et problèmes' }).click();
  await page.getByLabel('En quelques mots').fill(`Étiquette illisible ${s}`);
  await page.getByLabel('Votre message').fill('Le code imprimé est trop petit.\nPage : Étiquettes.');
  await page.getByRole('button', { name: 'Envoyer', exact: true }).click();
  await expect(page.locator('.messages-aide')).toContainText('Envoyé');
  await expect(page.locator('.flash-pile > *')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/console-1-aide.png', fullPage: true });
  // Un client n'ouvre pas la console.
  expect((await page.request.get('/api/v1/plateforme/synthese')).status()).toBe(403);
  expect((await page.request.get('/api/v1/plateforme/utilisateurs')).status()).toBe(403);

  // L'équipe Burinfort.
  const bureau = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const console_ = await bureau.newPage();
  await connexionExploitation(console_);
  const menu = console_.locator('.nav-simple');
  await expect(menu.locator('.nav-label')).toHaveText([
    'Vue d’ensemble',
    'Clients',
    'Utilisateurs',
    'Offres',
    'Nos gains',
    'Problèmes signalés',
    'Demandes de démo',
  ]);
  await expect(console_.locator('.console-kpi', { hasText: 'Biens enregistrés' })).toBeVisible();
  await console_.screenshot({ path: 'test-results/console-2-ensemble.png', fullPage: true });

  // Le serveur lui refuse tout ce qui appartient aux clients, même en le demandant directement.
  const entite = await page.evaluate(
    async () => (await (await fetch('/api/v1/moi')).json()).entites[0].id as string,
  );
  for (const chemin of [
    'biens',
    'tableau-de-bord',
    'referentiels/agents',
    'utilisateurs',
    'moi/permissions',
  ]) {
    const r = await console_.request.get(`/api/v1/${chemin}`, { headers: { 'x-entite-id': entite } });
    expect(r.status(), chemin).toBe(403);
  }
  const moi = await (await console_.request.get('/api/v1/moi')).json();
  expect(moi.entites).toEqual([]);

  // Ajouter 50 biens à l'offre Particulier (200).
  await menu.getByRole('button', { name: 'Clients' }).click();
  await console_.locator('.console-recherche').fill(s);
  const ligne = console_.locator('tbody tr', { hasText: email });
  await expect(ligne).toContainText('0 / 200');
  await ligne.getByRole('button', { name: 'Ajouter des biens' }).click();
  await console_.getByLabel('Biens en plus de l’offre').fill('50');
  await expect(console_.getByRole('dialog')).toContainText('250 biens');
  await console_.screenshot({ path: 'test-results/console-3-biens.png' });
  await console_.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(ligne).toContainText('0 / 250');
  await console_.locator('.console-recherche').fill('');
  await console_.screenshot({ path: 'test-results/console-4-clients.png' });

  await menu.getByRole('button', { name: 'Utilisateurs' }).click();
  await console_.locator('.console-recherche').fill(email);
  await expect(console_.locator('tbody tr')).toHaveCount(1);
  await expect(console_.locator('tbody tr')).toContainText('A créé l’espace');
  await console_.screenshot({ path: 'test-results/console-5-utilisateurs.png' });

  await menu.getByRole('button', { name: 'Nos gains' }).click();
  await expect(console_.getByText('Ce qui nous reste')).toBeVisible();
  await console_.locator('.console-barre').last().hover();
  await console_.screenshot({ path: 'test-results/console-6-gains.png', fullPage: true });

  await menu.getByRole('button', { name: /Problèmes signalés/ }).click();
  const probleme = console_.locator('.messages-aide > li', { hasText: `Étiquette illisible ${s}` });
  await probleme.getByRole('textbox').fill('Client à rappeler, imprimante ancienne.');
  await probleme.getByRole('button', { name: 'Garder comme note interne' }).click();
  await expect(probleme.locator('.echange-note')).toContainText('imprimante ancienne');
  await probleme.getByRole('textbox').fill('Choisissez le grand format dans « Codes et étiquettes ».');
  await console_.screenshot({ path: 'test-results/console-7-problemes.png', fullPage: true });
  await probleme.getByRole('button', { name: 'Envoyer et marquer résolu' }).click();
  await expect(probleme).toHaveCount(0);

  // Répondre à la demande de démo : réponse toute prête, e-mail, statut qui avance seul.
  await menu.getByRole('button', { name: /Demandes de démo/ }).click();
  const demo = console_.locator('.messages-aide > li', { hasText: `Mairie Essai ${s}` });
  await demo.getByRole('button', { name: 'Proposer un rendez-vous' }).click();
  await expect(demo.getByRole('textbox')).toHaveValue(/démonstration en ligne de 30 minutes/);
  await console_.screenshot({ path: 'test-results/console-9-demos.png' });
  await demo.getByRole('button', { name: 'Envoyer la réponse' }).click();
  await expect(demo.locator('.echange-equipe')).toContainText('30 minutes');
  await expect(demo.getByRole('combobox')).toHaveValue('CONTACTEE');

  await console_.setViewportSize({ width: 390, height: 800 });
  await menu.getByRole('button', { name: 'Vue d’ensemble' }).click();
  await console_.screenshot({ path: 'test-results/console-8-mobile.png', fullPage: true });
  await bureau.close();

  const courrielDemo = await attendreCourriel(page, prospect, 'Votre demande de démonstration');
  expect(courrielDemo.Text).toContain('Koffi Yao');
  // Le client reçoit la réponse (e-mail, cloche, page) et sa nouvelle limite.
  expect((await attendreCourriel(page, email, 'Réponse à votre message')).Text).toContain('grand format');
  await page.reload();
  await expect(page.locator('.messages-aide')).toContainText('Choisissez le grand format');
  await expect(page.locator('.messages-aide')).toContainText('Résolu');
  await expect(page.locator('.messages-aide')).not.toContainText('imprimante ancienne');
  const messages = await page.request.get('/api/v1/assistance/signalements', {
    headers: { 'x-entite-id': entite },
  });
  expect(await messages.text()).not.toContain('imprimante ancienne');

  // Il répond : le problème, pourtant résolu, revient à traiter.
  await page.getByLabel('Répondre à l’équipe').fill('Merci, mais c’est encore flou.');
  await page.getByRole('button', { name: 'Répondre', exact: true }).click();
  await expect(page.locator('.echange-client')).toContainText('encore flou');
  await expect(page.locator('.messages-aide')).toContainText('Envoyé');
  await expect(page.locator('.flash-pile > *')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/console-10-conversation.png', fullPage: true });
  await page.getByTitle('Notifications').click();
  await expect(page.locator('.notif-item')).toContainText(['L’équipe SIGP vous a répondu']);
  const abonnement = await page.request.get('/api/v1/abonnement', { headers: { 'x-entite-id': entite } });
  expect((await abonnement.json()).offre.plafondBiens).toBe(250);
});

test('l’équipe modifie une offre : le site suit aussitôt, rien d’impossible n’est accepté', async ({
  page,
}) => {
  test.setTimeout(120_000);
  type Publique = { code: string; prixMensuel: number; plafondBiens: number; avantages: string[] };
  const surLeSite = async () =>
    ((await (await page.request.get('/api/v1/public/offres')).json()) as Publique[]).find(
      (o) => o.code === 'ESSENTIEL',
    )!;
  await connexionExploitation(page);
  const lire = async () =>
    (await (await page.request.get('/api/v1/plateforme/offres')).json()).offres.find(
      (o: { code: string }) => o.code === 'ESSENTIEL',
    );
  const origine = await lire();
  const corps = (o: typeof origine, version: number) => ({
    version,
    libelle: o.libelle,
    accroche: o.accroche,
    prixMensuel: o.prix_mensuel,
    prixAnnuel: o.prix_annuel,
    plafondBiens: o.plafond_biens,
    plafondUtilisateurs: o.plafond_utilisateurs,
    plafondEntites: o.plafond_entites,
    modules: [],
    avantages: o.avantages,
    miseEnAvant: o.mise_en_avant,
    publique: o.publique,
  });
  try {
    await page.locator('.nav-simple').getByRole('button', { name: 'Offres' }).click();
    const carte = page.locator('.offres-console .ak-card', {
      has: page.getByRole('heading', { name: 'Essentiel' }),
    });
    await expect(carte).toContainText('1 000 biens');
    await page.screenshot({ path: 'test-results/offres-1-liste.png', fullPage: true });
    await carte.getByRole('button', { name: 'Modifier' }).click();
    const fenetre = page.getByRole('dialog');
    await fenetre.getByLabel('Par mois').fill('90');
    await fenetre.getByLabel('Par an').fill('990');
    await expect(fenetre).toContainText('1 mois offert');
    await fenetre.getByLabel('Biens', { exact: true }).fill('1200');
    await expect(fenetre.getByLabel('Points affichés')).toHaveValue(/Jusqu'à 1 200 biens/);
    await page.screenshot({ path: 'test-results/offres-2-modifier.png' });
    await fenetre.getByLabel('Points affichés').scrollIntoViewIfNeeded();
    await page.screenshot({ path: 'test-results/offres-3-textes.png' });
    await fenetre.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(fenetre).toHaveCount(0);
    await expect(carte).toContainText('90 FCFA');
    await expect(page.locator('.messages-aide > li').first()).toContainText(
      'Prix par mois : 75 FCFA → 90 FCFA',
    );
    await page.screenshot({ path: 'test-results/offres-4-historique.png', fullPage: true });

    const site = await surLeSite();
    expect(site.prixMensuel).toBe(90);
    expect(site.plafondBiens).toBe(1200);
    expect(site.avantages[0]).toBe("Jusqu'à 1 200 biens");

    // Page ouverte avant la modification d'un collègue, et prix nul : refusés.
    const perimee = await page.request.post('/api/v1/plateforme/offres/ESSENTIEL', {
      data: corps(origine, origine.version),
    });
    expect(perimee.status()).toBe(422);
    const gratuite = await page.request.post('/api/v1/plateforme/offres/ESSENTIEL', {
      data: { ...corps(origine, origine.version + 1), prixMensuel: 0 },
    });
    expect(gratuite.ok()).toBeFalsy();
  } finally {
    const actuelle = await lire();
    const retour = await page.request.post('/api/v1/plateforme/offres/ESSENTIEL', {
      data: corps(origine, actuelle.version),
    });
    expect(retour.ok(), await retour.text()).toBeTruthy();
  }
  expect((await surLeSite()).prixMensuel).toBe(origine.prix_mensuel);
});
