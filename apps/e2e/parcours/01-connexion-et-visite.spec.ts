import { test } from '@playwright/test';

import { bandeau, COMPTES, connexion, menu, pause } from './outils.js';

/**
 * Partie 1 — Connexion et visite guidée des modules (lecture seule).
 * Compte : directeur du patrimoine.
 */
test('Partie 1 — connexion et visite des modules', async ({ page }) => {
  await connexion(page, COMPTES.directeur);

  await bandeau(page, 'Tableau de bord', 'Valeur brute, VNC, vétusté, alertes et répartition du parc');
  await page.mouse.wheel(0, 600);
  await pause(page, 2500);
  await page.mouse.wheel(0, -600);

  const visite: Array<[string | null, string, string]> = [
    [null, 'Biens', 'Registre des biens : recherche, filtres, fiche à onglets'],
    ['Plus de fonctions', 'Commandes', 'Acquisition : commandes rattachées aux marchés / contrats'],
    ['Plus de fonctions', 'Réceptions', 'Réceptions avec PV et immatriculation'],
    [null, 'Inventaire', 'Inventaire physique : campagnes, scans mobiles, écarts'],
    ['Plus de fonctions', 'Ventes et mises au rebut', 'Réforme : propositions et commission'],
    ['Comptabilité', 'Années comptables', 'Comptabilité : exercices et périodes'],
    ['Comptabilité', 'Amortissements', 'Dotations aux amortissements (simulation puis définitif)'],
    ['Plus de fonctions', 'Rapports', 'États standards E01–E21, dont la liasse SYSCOHADA'],
    [
      'Plus de fonctions',
      'Réparations et entretien',
      'Maintenance : ordres de travail, plans préventifs, MTBF/MTTR',
    ],
    ['Plus de fonctions', 'Assurances', 'Assurances : polices et garanties'],
    ['Plus de fonctions', 'Véhicules', 'Flotte : véhicules, carburant, sinistres'],
    ['Plus de fonctions', 'Immeubles', 'Immobilier : fiches immeubles, baux, loyers, contentieux'],
  ];
  for (const [groupe, lien, description] of visite) {
    await bandeau(page, lien, description);
    await menu(page, groupe, lien);
    await pause(page, 2200);
  }
  await bandeau(page, 'Fin de la partie 1', 'Visite terminée — aucun enregistrement modifié');
  await pause(page, 2500);
});
