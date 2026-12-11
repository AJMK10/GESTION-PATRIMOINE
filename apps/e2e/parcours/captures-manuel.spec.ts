import { mkdirSync } from 'node:fs';

import { expect, test, type Locator, type Page } from '@playwright/test';

import {
  attendreCourriel,
  bandeau,
  choisir,
  cliquer,
  connexion,
  connexionClient,
  menu,
  pause,
  suffixe,
  taper,
} from './outils.js';

/**
 * Captures pour le manuel utilisateur : parcours client complet, à regarder en temps réel et
 * photographié à chaque étape — site vitrine → inscription → vérification e-mail → tableau de
 * bord → paiement → vue Burinfort → référentiel → invitation d'un collègue → activation →
 * validation → commande → réception → biens au registre → fiche d'un bien → ajout d'une photo.
 * Copie annotée de 08-parcours-client-complet.spec.ts (captures uniquement, aucune assertion retirée).
 * Crée un nouvel espace client réel à chaque exécution.
 */
test.use({ actionTimeout: 30_000 });

const SITE = process.env['SIGP_SITE'] ?? 'http://localhost:5174';
const DOSSIER = 'captures-manuel';
let compteur = 0;

async function capter(p: Page, nom: string): Promise<void> {
  compteur += 1;
  await p.screenshot({ path: `${DOSSIER}/${String(compteur).padStart(2, '0')}-${nom}.png` });
}

/** Sélectionne l'option dont le texte commence par `debut` (libellés composés « CODE — Libellé (Niveau) »). */
async function choisirOption(select: Locator, debut: string): Promise<void> {
  const option = select.locator('option').filter({ hasText: debut }).first();
  const valeur = await option.getAttribute('value');
  if (valeur === null) throw new Error(`Option « ${debut} » introuvable`);
  await select.scrollIntoViewIfNeeded();
  await select.selectOption(valeur);
}

/** Crée une localisation via la fenêtre « Ajouter une localisation ». */
async function creerLocalisation(
  page: Page,
  l: { niveau: string; code: string; libelle: string; parent?: string; typeSite?: string },
): Promise<void> {
  const vide = page.getByRole('button', { name: 'Créer le pays' });
  await cliquer(
    (await vide.isVisible())
      ? vide
      : page.locator('.contenu').getByRole('button', { name: 'Ajouter', exact: true }).first(),
  );
  const fenetre = page.getByRole('dialog');
  await choisir(fenetre.getByRole('combobox', { name: 'Niveau' }), { label: l.niveau });
  await taper(fenetre.getByLabel('Code', { exact: true }), l.code);
  await taper(fenetre.getByLabel('Libellé', { exact: true }), l.libelle);
  if (l.typeSite)
    await choisir(fenetre.getByRole('combobox', { name: 'Type de site' }), { label: l.typeSite });
  if (l.parent) await choisirOption(fenetre.getByLabel('Rattaché à'), `${l.parent} —`);
  await cliquer(fenetre.getByRole('button', { name: 'Créer', exact: true }));
  await expect(fenetre).toBeHidden();
  await expect(page.locator('.contenu').getByText(l.libelle, { exact: true }).first()).toBeVisible();
  await pause(page, 900);
}

/** Crée un nœud de nomenclature via la fenêtre « Ajouter une catégorie ». */
async function creerCategorie(
  page: Page,
  c: { niveau: string; code: string; libelle: string; parent?: string; typeBien?: string },
): Promise<void> {
  const vide = page.getByRole('button', { name: 'Créer la famille' });
  await cliquer(
    (await vide.isVisible())
      ? vide
      : page.locator('.contenu').getByRole('button', { name: 'Ajouter', exact: true }).first(),
  );
  const fenetre = page.getByRole('dialog');
  await choisir(fenetre.getByRole('combobox', { name: 'Niveau' }), { label: c.niveau });
  await taper(fenetre.getByLabel('Code', { exact: true }), c.code);
  await taper(fenetre.getByLabel('Libellé', { exact: true }), c.libelle);
  if (c.typeBien)
    await choisir(fenetre.getByRole('combobox', { name: 'Type de bien' }), { label: c.typeBien });
  if (c.parent) await choisirOption(fenetre.getByLabel('Rattaché à'), `${c.parent} —`);
  await cliquer(fenetre.getByRole('button', { name: 'Créer', exact: true }));
  await expect(fenetre).toBeHidden();
  await expect(page.locator('.contenu').getByText(c.libelle, { exact: true }).first()).toBeVisible();
  await pause(page, 900);
}

// PNG 1x1 minimal (signature + IHDR/IDAT/IEND valides) pour illustrer l'ajout de photo sur un bien.
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUAAScy0FUAAAAASUVORK5CYII=',
  'base64',
);

test('Captures manuel — parcours client complet jusqu’à la fiche d’un bien', async ({ page, browser }) => {
  test.setTimeout(30 * 60 * 1000);
  mkdirSync(DOSSIER, { recursive: true });
  const s = suffixe();
  const organisation = `Ivoire Équipements ${s}`;
  const email = `dg.${s.toLowerCase()}@ivoire-equipements.ci`;
  const motDePasse = 'ParcoursClient2026';

  // ── 1. Le prospect découvre SIGP ─────────────────────────────────────────────
  await page.goto(`${SITE}/#/`);
  await bandeau(page, '1 · Site vitrine', 'Un prospect arrive sur le site de SIGP');
  await pause(page, 1500);
  await capter(page, 'site-accueil');
  for (let i = 0; i < 3; i++) {
    await page.mouse.wheel(0, 700);
    await pause(page, 500);
  }
  await bandeau(page, '1 · Tarifs', 'Il compare les offres');
  await cliquer(page.locator('header').getByRole('link', { name: 'Tarifs' }));
  await pause(page, 1500);
  await capter(page, 'site-tarifs');

  // ── 2. Inscription ───────────────────────────────────────────────────────────
  await bandeau(page, '2 · Inscription', 'Offre Professionnel — essai gratuit de 14 jours');
  await cliquer(page.locator('.carte-offre.en-avant').getByRole('link', { name: 'Essayer 14 jours' }));
  const formulaire = page.locator('form.formulaire');
  await expect(formulaire).toBeVisible();
  await capter(page, 'inscription-formulaire-vide');
  await choisir(formulaire.locator('[name=typeOrganisation]'), { label: 'Entreprise privée' });
  const saisies: Array<[string, string]> = [
    ['organisation', organisation],
    ['prenom', 'Aïcha'],
    ['nom', 'Diallo'],
    ['email', email],
    ['telephone', '+225 07 01 02 03 04'],
    ['motDePasse', motDePasse],
  ];
  for (const [nom, valeur] of saisies) await taper(formulaire.locator(`[name=${nom}]`), valeur);
  await cliquer(formulaire.locator('[name=accepteConditions]'));
  await capter(page, 'inscription-formulaire-rempli');
  await bandeau(
    page,
    '2 · Création de l’espace',
    'Espace isolé, compte administrateur et abonnement d’essai',
  );
  await cliquer(formulaire.getByRole('button', { name: /Créer mon espace/ }));
  await expect(page.getByRole('heading', { name: 'Votre espace est prêt' })).toBeVisible({ timeout: 30_000 });
  const code = await page.locator('.recap code').innerText();
  await bandeau(page, '2 · Espace créé', `Code client ${code}`);
  await pause(page, 1200);
  await capter(page, 'inscription-espace-pret');

  // ── 3. Premier accès (vérification de l'e-mail) ─────────────────────────────
  await cliquer(page.getByRole('link', { name: 'Accéder à mon espace' }));
  await connexionClient(page, email, motDePasse, '3 · Première connexion');
  await capter(page, 'connexion-keycloak');
  await expect(page.getByText('Bonjour, Aïcha')).toBeVisible();
  await bandeau(page, '3 · Tableau de bord', 'L’espace est vide : aucun bien, aucun référentiel');
  await pause(page, 1500);
  await capter(page, 'tableau-de-bord-vide');

  // ── 4. Paiement de l'abonnement ─────────────────────────────────────────────
  await bandeau(page, '4 · Abonnement', 'La cliente règle son abonnement sans attendre la fin de l’essai');
  await menu(page, null, 'Abonnement');
  await expect(page.locator('.abonnement h1', { hasText: 'Mon abonnement' })).toBeVisible();
  await pause(page, 1000);
  await capter(page, 'abonnement-essai');
  await cliquer(page.locator('label.abo-moyen', { hasText: 'Wave' }));
  await cliquer(page.getByRole('button', { name: /Payer avec Wave/ }));
  await expect(page.getByText('MODE SIMULATION')).toBeVisible({ timeout: 20_000 });
  await bandeau(
    page,
    '4 · Page de paiement Jèko',
    'En production : validation sur le téléphone Wave de la cliente',
  );
  await pause(page, 1200);
  await capter(page, 'abonnement-paiement-wave');
  await cliquer(page.getByRole('button', { name: 'Confirmer le paiement' }));
  await expect(page.getByText(/Paiement de .* confirmé — facture FAC-/)).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.abo-statut')).toHaveText('Actif');
  await bandeau(page, '4 · Paiement confirmé', 'Facture émise, abonnement actif');
  await pause(page, 1200);
  await capter(page, 'abonnement-actif');

  // ── 5. Ce que voit Burinfort au même moment ─────────────────────────────────
  const contexteBurinfort = await browser.newContext({ viewport: page.viewportSize() ?? null });
  const console_ = await contexteBurinfort.newPage();
  await connexion(console_, 'k.traore');
  await menu(console_, null, 'Console Burinfort');
  await expect(console_.getByRole('heading', { name: 'Console Burinfort' })).toBeVisible();
  await bandeau(console_, '5 · Côté Burinfort', 'Le nouveau client apparaît dans la console plateforme');
  await taper(console_.getByPlaceholder(/Rechercher une organisation/), organisation);
  await expect(console_.getByText(organisation).first()).toBeVisible({ timeout: 15_000 });
  await pause(console_, 1500);
  await capter(console_, 'console-burinfort-client');
  await contexteBurinfort.close();

  // ── 6. Localisations ────────────────────────────────────────────────────────
  await page.bringToFront();
  await bandeau(
    page,
    '6 · Localisations',
    'Où se trouvent les biens : pays → ville → site → bâtiment → local',
  );
  await menu(page, 'Référentiel', 'Localisations');
  await capter(page, 'localisations-vide');
  await creerLocalisation(page, { niveau: 'Pays', code: 'CI', libelle: 'Côte d’Ivoire' });
  await creerLocalisation(page, { niveau: 'Ville', code: 'ABJ', libelle: 'Abidjan', parent: 'CI' });
  await creerLocalisation(page, {
    niveau: 'Site',
    code: 'SIEGE',
    libelle: 'Siège — Plateau',
    parent: 'ABJ',
    typeSite: 'Siège',
  });
  await creerLocalisation(page, {
    niveau: 'Bâtiment',
    code: 'BAT-A',
    libelle: 'Immeuble principal',
    parent: 'SIEGE',
  });
  await creerLocalisation(page, {
    niveau: 'Local',
    code: 'A-101',
    libelle: 'Bureau de la direction',
    parent: 'BAT-A',
  });
  await bandeau(page, '6 · Localisations créées', 'Arborescence prête à recevoir des biens');
  await pause(page, 1200);
  await capter(page, 'localisations-arborescence');

  // ── 7. Nomenclature ─────────────────────────────────────────────────────────
  await bandeau(page, '7 · Nomenclature', 'Classement des biens : famille → sous-famille → catégorie');
  await menu(page, 'Référentiel', 'Nomenclature');
  await capter(page, 'nomenclature-vide');
  await creerCategorie(page, {
    niveau: 'Famille',
    code: 'INFO',
    libelle: 'Informatique',
    typeBien: 'Informatique',
  });
  await creerCategorie(page, {
    niveau: 'Sous-famille',
    code: 'ORDI',
    libelle: 'Ordinateurs',
    parent: 'INFO',
  });
  await creerCategorie(page, {
    niveau: 'Catégorie',
    code: 'PORTABLE',
    libelle: 'Ordinateur portable',
    parent: 'ORDI',
  });
  await capter(page, 'nomenclature-arborescence');

  await bandeau(
    page,
    '7 · Paramètres comptables',
    'Comptes SYSCOHADA, seuil et durée d’amortissement de la catégorie',
  );
  await cliquer(
    page.locator('tr', { hasText: 'Ordinateur portable' }).getByRole('button', { name: /À saisir/ }),
  );
  const parametres = page.getByRole('dialog');
  await cliquer(parametres.getByRole('button', { name: /Appliquer suggestion/ }));
  await taper(parametres.getByLabel(/Seuil d’immobilisation/), '300000');
  await pause(page, 600);
  await capter(page, 'parametres-comptables-remplis');
  await cliquer(parametres.getByRole('button', { name: 'Soumettre', exact: true }));
  await expect(parametres.getByText('Paramètres soumis — en attente de validation DAF.')).toBeVisible();
  await bandeau(
    page,
    '7 · En attente du DAF',
    'Séparation des tâches : l’auteur ne peut pas valider ses propres paramètres',
  );
  await pause(page, 1200);
  await capter(page, 'parametres-comptables-en-attente');
  await cliquer(parametres.getByRole('button', { name: 'Fermer' }).first());

  // ── 8. Fournisseur ──────────────────────────────────────────────────────────
  await bandeau(page, '8 · Fournisseur', 'Premier fournisseur du référentiel');
  await menu(page, 'Référentiel', 'Fournisseurs');
  await cliquer(page.locator('.contenu').getByRole('button', { name: 'Ajouter' }).first());
  const fournisseur = page.locator('form.formulaire').first();
  await taper(fournisseur.getByLabel('Code', { exact: true }), `F-${s}`);
  await taper(fournisseur.getByLabel('Raison sociale', { exact: true }), 'Bureautique Lagunaire SARL');
  await capter(page, 'fournisseur-formulaire');
  await cliquer(fournisseur.getByRole('button', { name: 'Créer' }));
  await expect(page.locator('.contenu').getByText('Bureautique Lagunaire SARL')).toBeVisible({
    timeout: 15_000,
  });
  await pause(page, 1200);
  await capter(page, 'fournisseur-cree');

  // ── 9. Invitation du collègue DAF ───────────────────────────────────────────
  const identifiantDaf = `a.kone.${s.toLowerCase()}`;
  const emailDaf = `daf.${s.toLowerCase()}@ivoire-equipements.ci`;
  const motDePasseDaf = 'DirectionFinance2026';
  await bandeau(
    page,
    '9 · Équipe',
    'La cliente invite son directeur financier, qui validera paramètres et réceptions',
  );
  await menu(page, 'Administration', 'Utilisateurs');
  await capter(page, 'utilisateurs-liste');
  await cliquer(page.locator('.contenu').getByRole('button', { name: 'Nouvel utilisateur' }).first());
  const compte = page.getByRole('dialog');
  await taper(compte.getByLabel('Matricule (ID)'), `DAF-${s}`);
  await taper(compte.getByLabel('Nom', { exact: true }), 'Koné');
  await taper(compte.getByLabel('Prénoms'), 'Awa');
  await taper(compte.getByLabel('Identifiant de connexion'), identifiantDaf);
  await taper(compte.getByLabel('E-mail'), emailDaf);
  await choisirOption(compte.getByLabel('Profil initial'), 'Directeur financier');
  await capter(page, 'utilisateurs-nouveau-compte');
  await cliquer(compte.getByRole('button', { name: 'Créer le compte' }));
  const fiche = page.getByRole('dialog', { name: 'Fiche utilisateur' });
  await expect(fiche.getByRole('heading', { name: 'Awa Koné' })).toBeVisible({ timeout: 15_000 });
  await bandeau(page, '9 · Second profil', 'Membre de commission : pour valider les réceptions');
  await choisirOption(fiche.getByLabel('Attribuer un profil'), 'Membre de commission');
  await cliquer(fiche.getByRole('button', { name: 'Attribuer', exact: true }));
  await expect(fiche.getByText('En attente d’approbation')).toHaveCount(2);
  await bandeau(
    page,
    '9 · Profils sensibles',
    'Approbation requise — la cliente est la seule approbatrice : règle d’amorçage tracée',
  );
  await pause(page, 1200);
  await capter(page, 'utilisateurs-profils-en-attente');
  for (let i = 0; i < 2; i++) {
    await cliquer(fiche.getByRole('button', { name: 'Approuver' }).first());
    await expect(fiche.getByText('En attente d’approbation')).toHaveCount(1 - i);
  }
  await expect(fiche.locator('.badge-attribution-succes')).toHaveCount(2);
  await bandeau(page, '9 · Profils actifs', 'Directeur financier et Membre de commission approuvés');
  await pause(page, 1200);
  await capter(page, 'utilisateurs-profils-approuves');
  await cliquer(fiche.getByRole('button', { name: 'Fermer' }));

  // ── 10. Le collègue active son compte et valide les paramètres ──────────────
  const invitation = await attendreCourriel(page, emailDaf, 'Invitation');
  const lienActivation = /https?:\/\/\S+#\/activation\?\S+/.exec(invitation.Text)?.[0];
  if (!lienActivation) throw new Error('Lien d’activation introuvable dans l’e-mail d’invitation.');
  const contexteDaf = await browser.newContext({ viewport: page.viewportSize() ?? null });
  const daf = await contexteDaf.newPage();
  await daf.goto(lienActivation);
  await bandeau(daf, '10 · Côté Awa Koné', 'Elle ouvre le lien reçu par e-mail et choisit son mot de passe');
  await capter(daf, 'activation-formulaire');
  await taper(daf.locator('[name=motDePasse]'), motDePasseDaf);
  await taper(daf.locator('[name=confirmation]'), motDePasseDaf);
  await cliquer(daf.getByRole('button', { name: 'Activer mon compte' }));
  await expect(daf.getByRole('heading', { name: 'Votre compte est activé' })).toBeVisible({
    timeout: 20_000,
  });
  await pause(daf, 1000);
  await capter(daf, 'activation-confirmee');
  await cliquer(daf.getByRole('link', { name: 'Se connecter à SIGP' }));
  await daf.locator('#username').waitFor();
  await taper(daf.locator('#username'), identifiantDaf);
  await taper(daf.locator('#password'), motDePasseDaf);
  await cliquer(daf.locator('#kc-login'));
  await daf
    .getByRole('button', { name: 'Tableau de bord', exact: true })
    .first()
    .waitFor({ timeout: 30_000 });
  await bandeau(daf, '10 · Validation DAF', 'Awa valide les paramètres comptables proposés par la cliente');
  await menu(daf, 'Référentiel', 'Nomenclature');
  await cliquer(daf.getByRole('button', { name: 'Tout déplier' }));
  await cliquer(
    daf.locator('tr', { hasText: 'Ordinateur portable' }).getByRole('button', { name: /En attente/ }),
  );
  const parametresDaf = daf.getByRole('dialog');
  await pause(daf, 800);
  await capter(daf, 'parametres-comptables-vus-par-daf');
  await cliquer(parametresDaf.getByRole('button', { name: 'Valider (DAF)' }));
  await expect(parametresDaf.getByText(/Paramètres comptables validés/)).toBeVisible({ timeout: 15_000 });
  await bandeau(
    daf,
    '10 · Catégorie utilisable',
    'Paramètres validés par une autre personne que leur auteur',
  );
  await pause(daf, 1200);
  await capter(daf, 'parametres-comptables-valides');
  await cliquer(parametresDaf.getByRole('button', { name: 'Fermer' }).first());

  await bandeau(
    daf,
    '10 · Exercice comptable',
    'Awa ouvre l’exercice de l’année : les écritures d’acquisition pourront être passées',
  );
  await menu(daf, 'Comptabilité', 'Exercices');
  await cliquer(daf.locator('.contenu').getByRole('button', { name: 'Nouvel exercice' }).first());
  const exercice = daf.getByRole('dialog');
  await exercice.getByLabel('Année').fill('');
  await taper(exercice.getByLabel('Année'), String(new Date().getFullYear()));
  await capter(daf, 'exercice-formulaire');
  await cliquer(exercice.getByRole('button', { name: 'Créer l’exercice' }));
  await expect(daf.getByText(/Exercice .* créé \(12 périodes\)/).first()).toBeVisible({ timeout: 15_000 });
  await pause(daf, 1200);
  await capter(daf, 'exercice-cree');

  // ── 11. Commande puis réception du premier bien ─────────────────────────────
  await page.bringToFront();
  await bandeau(page, '11 · Commande', 'La cliente enregistre sa commande de deux ordinateurs portables');
  await menu(page, 'Acquisition', 'Commandes');
  await cliquer(page.locator('.contenu').getByRole('button', { name: 'Nouvelle commande' }).first());
  const commande = page.getByRole('dialog');
  await taper(commande.getByLabel('N° commande'), `CMD-${s}`);
  await choisirOption(commande.getByLabel('Fournisseur'), 'Bureautique Lagunaire');
  await choisirOption(commande.getByLabel('Catégorie'), 'Ordinateur portable');
  await taper(commande.getByLabel('Désignation'), 'Ordinateur portable 14 pouces');
  await commande.getByLabel('Quantité').fill('2');
  await commande.getByLabel(/Prix unitaire HT/).fill('');
  await taper(commande.getByLabel(/Prix unitaire HT/), '750000');
  await capter(page, 'commande-formulaire');
  await cliquer(commande.getByRole('button', { name: 'Enregistrer', exact: true }));
  await expect(page.getByText(`CMD-${s}`).first()).toBeVisible({ timeout: 15_000 });
  await pause(page, 1000);
  await capter(page, 'commande-enregistree');

  await bandeau(page, '11 · Réception', 'PV de réception sur commande, livré au bureau de la direction');
  await menu(page, 'Acquisition', 'Réceptions');
  await cliquer(page.locator('.contenu').getByRole('button', { name: 'Nouvelle pièce' }).first());
  const reception = page.getByRole('dialog');
  await choisirOption(reception.getByLabel('Local de réception'), 'Bureau de la direction');
  await choisirOption(reception.getByLabel('Commande ouverte'), `CMD-${s}`);
  await reception.getByLabel('Quantité conforme').fill('2');
  await capter(page, 'reception-formulaire');
  await cliquer(reception.getByRole('button', { name: 'Enregistrer le brouillon' }));
  await expect(reception).toBeHidden({ timeout: 15_000 });
  await pause(page, 800);
  await bandeau(page, '11 · Soumission', 'Le PV part en validation chez un autre membre de l’équipe');
  await cliquer(page.locator('.contenu tbody tr').first().locator('button[title="Soumettre"]'));
  await expect(page.locator('.contenu tbody tr').first()).toContainText(/Soumise|En attente/);
  await pause(page, 1200);
  await capter(page, 'reception-soumise');

  // ── 12. Validation de la réception par le collègue ──────────────────────────
  await daf.bringToFront();
  await bandeau(
    daf,
    '12 · Validation du PV',
    'Awa, membre de la commission de réception, contrôle et valide',
  );
  await menu(daf, 'Acquisition', 'Réceptions');
  const ligneDaf = daf.locator('.contenu tbody tr').filter({ hasText: 'À valider' }).first();
  await expect(ligneDaf).toBeVisible({ timeout: 15_000 });
  await pause(daf, 800);
  await capter(daf, 'reception-a-valider');
  await cliquer(ligneDaf.locator('button[title="Valider"]'));
  await expect(daf.locator('.contenu tbody tr').first()).toContainText('Validée — biens créés', {
    timeout: 15_000,
  });
  await bandeau(daf, '12 · PV validé', 'Les biens sont immatriculés automatiquement');
  await pause(daf, 1200);
  await capter(daf, 'reception-validee');
  await contexteDaf.close();

  // ── 13. Les biens sont au registre ──────────────────────────────────────────
  await page.bringToFront();
  await bandeau(
    page,
    '13 · Registre des biens',
    'Deux ordinateurs portables immatriculés, rattachés au bureau de la direction',
  );
  await menu(page, null, 'Biens');
  await expect(page.getByRole('cell', { name: 'Ordinateur portable 14 pouces' })).toHaveCount(2, {
    timeout: 15_000,
  });
  await pause(page, 1200);
  await capter(page, 'biens-registre');

  // ── 14. Fiche d'un bien : identification puis ajout d'une photo ─────────────
  await bandeau(
    page,
    '14 · Fiche du bien',
    'Ouverture de la fiche du premier ordinateur portable immatriculé',
  );
  await cliquer(page.getByRole('cell', { name: 'Ordinateur portable 14 pouces' }).first());
  await expect(page.locator('.fiche, [class*=fiche]').first()).toBeVisible({ timeout: 15_000 });
  await pause(page, 1200);
  await capter(page, 'fiche-bien-identification');

  await bandeau(page, '14 · Photos du bien', 'Ajout d’une photo illustrant le bien (nouveauté)');
  await cliquer(page.getByRole('button', { name: 'Photos', exact: true }));
  await pause(page, 600);
  await capter(page, 'fiche-bien-photos-vide');
  await page
    .getByLabel(/Ajouter une photo/)
    .setInputFiles({ name: 'photo-ordinateur.png', mimeType: 'image/png', buffer: PNG_1X1 });
  await capter(page, 'fiche-bien-photos-fichier-choisi');
  await cliquer(page.getByRole('button', { name: 'Ajouter la photo' }));
  await expect(page.locator('.galerie-photos img').first()).toBeVisible({ timeout: 15_000 });
  await pause(page, 1500);
  await bandeau(page, '14 · Photo ajoutée', 'La vignette est visible sur la fiche du bien');
  await capter(page, 'fiche-bien-photos-ajoutee');

  await menu(page, null, 'Tableau de bord');
  await bandeau(
    page,
    '14 · Fin du parcours',
    'Inscription, paiement, référentiel, équipe, premiers biens et leurs photos : l’espace est opérationnel',
  );
  await pause(page, 1500);
  await capter(page, 'fin-tableau-de-bord');
});
