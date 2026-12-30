import { createHmac } from 'node:crypto';

import { expect, test, type Page } from '@playwright/test';

import { attendreCourriel } from './outils.js';

/**
 * Parcours simplifié d'un nouveau client : menu simple, guide de démarrage, ajout d'un bien en une
 * page, affectation, rôles simples.
 *
 * Un espace récent montre aussi le guide de démarrage. Compte : SIGP_SIMPLE_COMPTE / SIGP_SIMPLE_MDP.
 */
const COMPTE = process.env['SIGP_SIMPLE_COMPTE'] ?? 'prorata.local@client-demo.ci';
const MOT_DE_PASSE = process.env['SIGP_SIMPLE_MDP'] ?? 'Paystack2026Test';

async function connecter(page: Page) {
  await page.goto('/auth/connexion?force=1');
  await page.locator('input[name="username"]').fill(COMPTE);
  await page.locator('input[name="password"]').fill(MOT_DE_PASSE);
  await page.locator('[type="submit"]').first().click();
  await expect(page.locator('.sidebar')).toBeVisible({ timeout: 30_000 });
}

// Navigateur neuf : le menu simple est celui que voit un nouveau client.
test.use({ storageState: { cookies: [], origins: [] } });

/** Choisit la validation simple ou contrôlée dans Réglages. */
async function reglerValidation(page: Page, choix: 'Simple' | 'Contrôlée') {
  await page.locator('.nav-simple').getByRole('button', { name: 'Réglages' }).click();
  const option = page.getByRole('radio', { name: new RegExp(`^${choix}`) });
  // Le choix ne s’affiche qu’une fois enregistré par le serveur.
  await option.click();
  await expect(option).toBeChecked();
  await expect(page.locator('.simple-choix')).toBeEnabled();
  await capture(page, `07-validation-${choix === 'Simple' ? 'simple' : 'controlee'}`);
}

/** Photo d'un bien : obligatoire avant l'étiquetage (parcours imposé). */
async function joindrePhoto(page: Page) {
  await page.locator('input[type="file"]').setInputFiles({
    name: 'photo.png',
    mimeType: 'image/png',
    buffer: await page.screenshot({ clip: { x: 0, y: 0, width: 200, height: 200 } }),
  });
}

/** Imprime puis confirme l'étiquette du bien affiché (étape obligatoire avant l'affectation). */
async function etiqueter(page: Page, nomBien: string) {
  await page.evaluate(async (nom) => {
    const moi = (await (await fetch('/api/v1/moi')).json()) as { entites: { id: string }[] };
    const h = { 'content-type': 'application/json', 'x-entite-id': moi.entites[0]!.id };
    const liste = (await (
      await fetch(`/api/v1/biens?taille=5&q=${encodeURIComponent(nom)}`, { headers: h })
    ).json()) as { donnees: { id: string; codeBien: string }[] };
    const bien = liste.donnees[0]!;
    await fetch('/api/v1/biens/etiquettes', {
      method: 'POST',
      headers: { ...h, 'idempotency-key': crypto.randomUUID() },
      body: JSON.stringify({ bienIds: [bien.id], motif: 'PREMIERE_IMPRESSION' }),
    });
    const r = await fetch(`/api/v1/biens/${bien.id}/confirmation-etiquetage`, {
      method: 'POST',
      headers: { ...h, 'idempotency-key': crypto.randomUUID() },
      body: JSON.stringify({ identifiantEtiquetteScanne: bien.codeBien }),
    });
    if (!r.ok) throw new Error(await r.text());
  }, nomBien);
}

const capture = (page: Page, nom: string) =>
  page.screenshot({ path: `test-results/simple-${nom}.png`, fullPage: true });

test('nouveau client : du menu simple au premier bien', async ({ page }) => {
  const erreurs: string[] = [];
  page.on('pageerror', (e) => erreurs.push(e.message));
  page.on('response', (r) => {
    // Absence de photo de profil : réponse 404 attendue.
    if (r.url().endsWith('/photo-profil')) return;
    if (r.url().includes('/api/') && r.status() >= 400) erreurs.push(`${r.status()} ${r.url()}`);
  });

  await connecter(page);
  const menu = page.locator('.nav-simple button');
  await expect(menu).toHaveText([
    'Accueil',
    'Biens',
    'Inventaire',
    'Comptabilité',
    'Plus de fonctions',
    'Réglages',
  ]);
  await expect(page.locator('.accueil-actions button')).toHaveText([
    'Ajouter un bien',
    'Affecter un bien',
    'Faire un inventaire',
  ]);
  await reglerValidation(page, 'Simple');
  await page.locator('.nav-simple').getByRole('button', { name: 'Accueil' }).click();
  await capture(page, '01-accueil');

  // Un lieu par son seul nom, quand le guide est encore là.
  const guide = page.locator('.guide-demarrage');
  if (await guide.getByLabel('Nom du lieu').isVisible()) {
    await guide.getByLabel('Nom du lieu').fill('Bureau direction');
    await guide.getByRole('button', { name: 'Ajouter' }).click();
    await expect(guide.locator('li').first()).toHaveClass(/fait/);
    await page.waitForTimeout(3500);
  }

  // Un bien en une page.
  await page.locator('.accueil-actions').getByRole('button', { name: 'Ajouter un bien' }).click();
  await page.getByLabel('Nom du bien').fill('Ordinateur portable HP');
  await page.getByLabel('Catégorie').selectOption({ label: 'Matériel informatique' });
  await page.getByLabel('Valeur d’achat (FCFA)').fill('360 000');
  await page.getByLabel('Date d’achat').fill('2025-01-10');
  await joindrePhoto(page);
  await capture(page, '02-ajouter');
  await page.getByRole('button', { name: 'Enregistrer le bien' }).click();
  await expect(page.getByRole('heading', { name: /est enregistré/ })).toBeVisible();
  await expect(page.locator('.alerte')).toHaveCount(0);
  await capture(page, '03-ajoute');

  // Étape suivante imposée : l'étiquette. Tant qu'elle manque, Affecter est verrouillé.
  await page.getByRole('button', { name: 'Voir sa fiche' }).click();
  const actions = page.locator('.fiche-actions');
  await expect(page.locator('.parcours-bien li.courante')).toContainText('Étiquette');
  await expect(actions.getByRole('button', { name: /^Affecter/ })).toBeDisabled();
  await etiqueter(page, 'Ordinateur portable HP');

  // Affecter ce bien à un service : enregistré tout de suite, sans deuxième personne.
  await page.reload();
  await actions.getByRole('button', { name: /^Affecter/ }).click();
  await expect(page.locator('.choix-bien-retenu')).toContainText('Ordinateur portable HP');
  await page.getByLabel('Un service').check();
  await page.getByLabel('Quel service ?').selectOption({ index: 1 });
  await expect(page.getByLabel('Où sera-t-il ?')).not.toHaveValue('');
  await capture(page, '04-affecter');
  await page.getByRole('button', { name: 'Affecter le bien' }).click();
  await expect(page.getByRole('heading', { name: 'C’est enregistré' })).toBeVisible();

  // Depuis sa fiche : le confier à une personne, le déplacer, le reprendre.
  await page.getByRole('button', { name: 'Voir le bien' }).click();
  await expect(actions.locator('strong')).toHaveText([
    'Affecter',
    'Déplacer',
    'Reprendre',
    'Signaler',
    'Sortir',
  ]);
  await capture(page, '05-fiche');
  await actions.getByRole('button', { name: /^Affecter/ }).click();
  await page.getByLabel('À qui ?').selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Affecter le bien' }).click();
  await expect(page.getByRole('heading', { name: 'C’est enregistré' })).toBeVisible();

  const nouveauLieu = `Réserve ${Date.now().toString(36).slice(-5)}`;
  await page.evaluate(async (libelle) => {
    const moi = (await (await fetch('/api/v1/moi')).json()) as { entites: { id: string }[] };
    await fetch('/api/v1/demarrage/lieux', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-entite-id': moi.entites[0]!.id },
      body: JSON.stringify({ libelle }),
    });
  }, nouveauLieu);
  await page.getByRole('button', { name: 'Voir le bien' }).click();
  await actions.getByRole('button', { name: /^Déplacer/ }).click();
  await page.getByLabel('Où va-t-il ?').selectOption({ label: nouveauLieu });
  await capture(page, '05-deplacer');
  await page.getByRole('button', { name: 'Déplacer le bien' }).click();
  await expect(page.getByText(`est maintenant ici : ${nouveauLieu}`)).toBeVisible();

  await page.getByRole('button', { name: 'Voir le bien' }).click();
  // Sortir : la proposition s'ouvre avec ce bien.
  await actions.getByRole('button', { name: /^Sortir/ }).click();
  await expect(page.getByRole('dialog')).toContainText('Ordinateur portable HP');
  await capture(page, '05-sortir');
  await page.getByRole('dialog').getByRole('button', { name: 'Fermer' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await actions.getByRole('button', { name: /^Reprendre/ }).click();
  await expect(page.getByLabel('Où le rangez-vous ?')).not.toHaveValue('');
  await page.getByRole('button', { name: 'Reprendre le bien' }).click();
  await expect(page.getByRole('heading', { name: 'C’est enregistré' })).toBeVisible();
  await page.getByRole('button', { name: 'Voir le bien' }).click();
  await expect(actions.locator('strong')).toHaveText(['Affecter', 'Déplacer', 'Signaler', 'Sortir']);
  // Repris en stock : déplacer ou sortir attend une nouvelle affectation.
  await expect(actions.getByRole('button', { name: /^Déplacer/ })).toBeDisabled();

  // Un second bien, puis une panne dessus.
  await page.locator('.nav-simple').getByRole('button', { name: 'Accueil' }).click();
  await page.locator('.accueil-actions').getByRole('button', { name: 'Ajouter un bien' }).click();
  await page.getByLabel('Nom du bien').fill('Climatiseur Samsung');
  await page.getByLabel('Catégorie').selectOption({ label: 'Climatiseurs et groupes électrogènes' });
  await joindrePhoto(page);
  await page.getByRole('button', { name: 'Enregistrer le bien' }).click();
  await expect(page.getByText('Sa valeur reste à renseigner')).toBeVisible();
  await page.locator('.nav-simple').getByRole('button', { name: 'Biens' }).click();
  await expect(page.getByRole('cell', { name: 'Climatiseur Samsung' }).first()).toBeVisible();
  await capture(page, '06-biens');
  await page.getByRole('button', { name: 'Exporter', exact: true }).click();
  for (const format of [/^Liste de tous les biens en PDF/, /^Liste de tous les biens pour Excel/]) {
    const telechargement = page.waitForEvent('download');
    await page.getByRole('button', { name: format }).click();
    expect((await telechargement).suggestedFilename()).toContain('Liste de tous les biens');
  }
  await capture(page, '06-exporter');
  await page.getByRole('button', { name: 'Fermer' }).click();
  await page
    .getByRole('row', { name: /Climatiseur Samsung/ })
    .first()
    .click();
  await actions.getByRole('button', { name: /^Signaler/ }).click();
  await expect(page.locator('.choix-bien-retenu')).toContainText('Climatiseur Samsung');
  await page.getByLabel('Expliquez en quelques mots').fill('Il ne refroidit plus.');
  await capture(page, '06-declarer');
  await page.getByRole('button', { name: 'Envoyer la déclaration' }).click();
  await expect(page.getByRole('heading', { name: 'Déclaration envoyée' })).toBeVisible();

  // Quatre rôles à la création d'un utilisateur.
  await page.locator('.nav-simple').getByRole('button', { name: 'Réglages' }).click();
  await capture(page, '07-parametres');
  await page.getByRole('button', { name: /Comptes et accès/ }).click();
  await page
    .getByRole('button', { name: /(Nouvel|Nouveau|Créer|Ajouter)/ })
    .first()
    .click();
  await expect(page.locator('.simple-choix strong')).toHaveText([
    'Administrateur',
    'Gestionnaire',
    'Comptable',
    'Simple utilisateur',
  ]);
  await capture(page, '08-roles');
  await page.keyboard.press('Escape');

  await page.goto('/#tableau');
  await page.reload();

  // L'accueil montre tout : récapitulatif, thèmes, derniers mouvements.
  await expect(page.getByRole('heading', { name: 'Récapitulatif général' })).toBeVisible();
  for (const titre of ['Les biens', 'À contrôler', 'Finances', 'Derniers mouvements']) {
    await expect(page.getByRole('heading', { name: titre, exact: true })).toBeVisible();
  }
  await expect(page.locator('.dash2-recents').first()).toContainText('Ordinateur portable HP');
  await capture(page, '09-tableau');

  expect(erreurs).toEqual([]);
});

/** Code à 6 chiffres d'une application d'authentification (RFC 6238, SHA-1, 30 s). */
function codeTotp(secretBase32: string): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bits = [...secretBase32.replace(/\s/g, '').toUpperCase()]
    .map((c) => alphabet.indexOf(c).toString(2).padStart(5, '0'))
    .join('');
  const cle = Buffer.from((bits.match(/.{8}/g) ?? []).map((o) => parseInt(o, 2)));
  const compteur = Buffer.alloc(8);
  compteur.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const h = createHmac('sha1', cle).update(compteur).digest();
  const decalage = h[h.length - 1]! & 0xf;
  return String((h.readUInt32BE(decalage) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

async function inviter(page: Page, role: string, prenoms: string, nom: string, email: string) {
  await page.locator('.nav-simple').getByRole('button', { name: 'Réglages' }).click();
  await page.getByRole('button', { name: /Comptes et accès/ }).click();
  await page.getByRole('button', { name: 'Nouvel utilisateur' }).click();
  const formulaire = page.getByRole('dialog');
  await formulaire.getByLabel('Nom', { exact: true }).fill(nom);
  await formulaire.getByLabel('Prénoms').fill(prenoms);
  await formulaire.getByLabel('E-mail').fill(email);
  await formulaire.locator('.simple-choix label', { hasText: role }).click();
  await capture(page, `10-inviter-${role.split(' ')[0]!.toLowerCase()}`);
  await formulaire.getByRole('button', { name: 'Créer le compte' }).click();
  await expect(page.getByRole('heading', { name: `${prenoms} ${nom}` })).toBeVisible();
}

/** Le collègue ouvre le lien reçu, choisit son mot de passe et se connecte avec son e-mail. */
async function activer(page: Page, email: string) {
  const invitation = await attendreCourriel(page, email, 'Invitation');
  const lien = /https?:\/\/\S+#\/activation\?\S+/.exec(invitation.Text)?.[0];
  if (!lien) throw new Error('Lien d’activation introuvable dans l’invitation.');
  await page.goto(lien);
  await page.locator('[name=motDePasse]').fill('Collegue2026Test');
  await page.locator('[name=confirmation]').fill('Collegue2026Test');
  await page.getByRole('button', { name: 'Activer mon compte' }).click();
  await page.getByRole('link', { name: 'Se connecter à SIGP' }).click();
  await page.locator('#username').fill(email);
  await page.locator('#password').fill('Collegue2026Test');
  await page.locator('#kc-login').click();
  const enrolement = page.locator('#totp');
  const menu = page.locator('.sidebar');
  await enrolement.or(menu).first().waitFor({ timeout: 30_000 });
  if (await enrolement.isVisible()) {
    await page.locator('#mode-manual').click();
    const secret = await page.locator('#kc-totp-secret-key').innerText();
    await enrolement.fill(codeTotp(secret));
    await page.locator('[type="submit"]').first().click();
  }
  await expect(menu).toBeVisible({ timeout: 30_000 });
}

test('à trois : l’un prépare, l’administrateur valide, le détenteur signe', async ({ page, browser }) => {
  const s = Date.now().toString(36).slice(-5);
  const emailAdmin = `admin.${s}@client-demo.ci`;
  const emailSimple = `simple.${s}@client-demo.ci`;
  await connecter(page);
  await reglerValidation(page, 'Contrôlée');

  await inviter(page, 'Administrateur', 'Awa', `Koné ${s}`, emailAdmin);
  await page.getByRole('button', { name: 'Approuver ce rôle' }).click();
  await expect(page.locator('.badge-attribution-succes')).toHaveCount(3);
  await capture(page, '11-role-approuve');
  await page.reload();
  await inviter(page, 'Simple utilisateur', 'Yao', `Brou ${s}`, emailSimple);
  await expect(page.locator('.badge-attribution-succes')).toHaveCount(1);
  await page.reload();

  const contexteAdmin = await browser.newContext();
  const admin = await contexteAdmin.newPage();
  await activer(admin, emailAdmin);
  const contexteSimple = await browser.newContext();
  const simple = await contexteSimple.newPage();
  await activer(simple, emailSimple);
  await capture(admin, '12-accueil-admin');
  await expect(simple.locator('.nav-simple button')).toHaveText(['Accueil', 'Mes biens']);
  await expect(simple.getByRole('heading', { name: 'Mon récapitulatif' })).toBeVisible();
  await capture(simple, '13-accueil-simple-utilisateur');

  // Le propriétaire ajoute un bien et l'affecte au simple utilisateur.
  await page.locator('.nav-simple').getByRole('button', { name: 'Accueil' }).click();
  await page.locator('.accueil-actions').getByRole('button', { name: 'Ajouter un bien' }).click();
  await page.getByLabel('Nom du bien').fill(`Téléphone ${s}`);
  await page.getByLabel('Catégorie').selectOption({ index: 1 });
  await page.getByLabel('Valeur d’achat (FCFA)').fill('150 000');
  await joindrePhoto(page);
  await page.getByRole('button', { name: 'Enregistrer le bien' }).click();
  await etiqueter(page, `Téléphone ${s}`);
  await page.getByRole('button', { name: 'Voir sa fiche' }).click();
  await page
    .locator('.fiche-actions')
    .getByRole('button', { name: /^Affecter/ })
    .click();
  await page.getByLabel('À qui ?').selectOption({ label: `Yao Brou ${s}` });
  await page.getByRole('button', { name: 'Envoyer pour validation' }).click();
  await expect(page.getByRole('heading', { name: 'Demande envoyée' })).toBeVisible();

  // L'administrateur valide depuis sa notification.
  await admin.goto('/#notifications');
  await admin.reload();
  await admin
    .locator('.nc-ligne-corps', { hasText: /à valider/ })
    .first()
    .click();
  await capture(admin, '14-valider');
  await admin.getByRole('button', { name: 'Valider', exact: true }).click();
  await expect(admin.getByText(/PV validé/)).toBeVisible();

  // Le détenteur signe depuis son portail.
  await simple.reload();
  await simple.locator('.nav-simple').getByRole('button', { name: 'Accueil' }).click();
  await expect(simple.getByRole('button', { name: 'Remises à signer 1' })).toBeVisible();
  await simple.locator('.nav-simple').getByRole('button', { name: 'Mes biens' }).click();
  await simple.getByRole('button', { name: 'Signer / refuser' }).first().click();
  // Le document s'affiche d'abord : il décale la case à cocher.
  await expect(simple.getByRole('dialog').locator('iframe')).toBeVisible();
  await simple.getByLabel(/J’ai lu le document/).check();
  await capture(simple, '15-signer');
  await simple.getByRole('button', { name: 'Signer', exact: true }).click();
  await expect(simple.getByText('Pièce signée.')).toBeVisible();
  await expect(simple.getByText(`Téléphone ${s}`)).toBeVisible();

  await contexteAdmin.close();
  await contexteSimple.close();

  // Remise au propre : tant qu'un autre administrateur est actif, le propriétaire ne peut plus
  // approuver seul, et ce parcours ne serait pas rejouable.
  await page.locator('.nav-simple').getByRole('button', { name: 'Réglages' }).click();
  await page.getByRole('button', { name: /Comptes et accès/ }).click();
  await page
    .getByRole('group', { name: `Actions Awa Koné ${s}` })
    .getByRole('button', { name: 'Désactiver' })
    .click();
  await page.getByRole('button', { name: 'Mettre à la corbeille' }).click();
  await expect(page.getByText('Compte placé dans la corbeille.')).toBeVisible();
  await reglerValidation(page, 'Simple');
});
