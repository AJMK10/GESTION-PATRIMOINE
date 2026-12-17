import { expect, test } from '@playwright/test';

import {
  attendreMessage,
  bandeau,
  cliquer,
  COMPTES,
  connexion,
  menu,
  pause,
  suffixe,
  taper,
} from './outils.js';

/**
 * Partie 2 — Référentiel : création d'un fournisseur, saisie visible champ par champ.
 * Compte : gestionnaire patrimoine (permission fournisseur:gerer).
 */
test('Partie 2 — création d’un fournisseur', async ({ page }) => {
  const s = suffixe();
  const code = `FDEMO${s}`;
  const raisonSociale = `Bureautique Ivoire ${s}`;

  await connexion(page, COMPTES.gestionnaire);

  await bandeau(page, 'Référentiel → Fournisseurs', 'Liste des fournisseurs du groupe');
  await menu(page, 'Plus de fonctions', 'Fournisseurs et marques');
  await pause(page);

  await bandeau(page, 'Nouveau fournisseur', 'Ouverture du formulaire de création');
  await cliquer(page.locator('.contenu').getByRole('button', { name: 'Ajouter' }).first());

  const formulaire = page.locator('form.formulaire').first();
  await expect(formulaire).toBeVisible();

  const champs: Array<[string, string, string]> = [
    ['Code', code, 'Code unique (mis en majuscules automatiquement)'],
    ['Raison sociale', raisonSociale, 'Nom légal du fournisseur'],
    ['Identifiant fiscal (NIF)', `CI${s}77`, 'Identifiant fiscal'],
    ['RCCM', `CI-ABJ-2026-B-${s}`, 'Registre du commerce'],
    ['Adresse', 'Plateau, Avenue Chardy, Abidjan', ''],
    ['Téléphone', '+225 27 20 30 40 50', ''],
    ['E-mail', `contact.${s.toLowerCase()}@bureautique.ci`, ''],
    ['Contact', 'Aminata Koné', 'Interlocuteur commercial'],
    ['Code tiers ERP', `TIER-${s}`, 'Utilisé par l’export comptable (FEC / CSV)'],
  ];
  for (const [libelle, valeur, aide] of champs) {
    await bandeau(page, `Saisie : ${libelle}`, aide);
    await taper(formulaire.getByLabel(libelle, { exact: true }), valeur);
  }

  await bandeau(page, 'Enregistrement', 'Clic sur « Créer »');
  await cliquer(formulaire.getByRole('button', { name: 'Créer' }));
  await attendreMessage(page, 'Fournisseur créé.');

  await bandeau(page, 'Vérification', `Recherche de ${code} dans la liste`);
  await taper(page.getByPlaceholder(/Rechercher code/), code);
  await cliquer(page.locator('.contenu').getByRole('button', { name: 'Filtrer' }));
  await expect(page.locator('.contenu').getByText(raisonSociale)).toBeVisible();
  await bandeau(page, 'Fin de la partie 2', `Fournisseur ${code} créé et retrouvé dans la liste`);
  await pause(page, 3000);
});
