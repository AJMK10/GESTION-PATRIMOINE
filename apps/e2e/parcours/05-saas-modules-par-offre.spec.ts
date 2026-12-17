import { expect, type Page, test } from '@playwright/test';

import { bandeau, connexionClient, menu, pause, suffixe } from './outils.js';

/**
 * Partie 5 — Les modules suivent l'offre : un client Essentiel et un client Entreprise
 * n'ont pas les mêmes menus, états ni droits (API comprise).
 */
const SITE = process.env['SIGP_SITE'] ?? 'http://localhost:5174';
const MOT_DE_PASSE = 'ModulesOffre2026x';

async function inscrire(page: Page, offre: string, organisation: string, email: string): Promise<void> {
  const r = await page.request.post(`${SITE}/api/v1/public/inscriptions`, {
    data: {
      organisation,
      typeOrganisation: 'PRIVE',
      pays: 'SN',
      prenom: 'Aïssatou',
      nom: 'Diallo',
      email,
      offre,
      periodicite: 'MENSUELLE',
      motDePasse: MOT_DE_PASSE,
      accepteConditions: true,
    },
  });
  expect(r.status(), await r.text()).toBe(201);
}

async function connecter(page: Page, email: string, titre: string): Promise<void> {
  await connexionClient(page, email, MOT_DE_PASSE, titre);
}

const navigation = (page: Page) => page.locator('aside .nav-label').allInnerTexts();

test('Partie 5 — modules selon l’offre (Essentiel vs Entreprise)', async ({ page }) => {
  const s = suffixe().toLowerCase();
  const essentiel = `essentiel.${s}@pme-demo.sn`;
  const entreprise = `entreprise.${s}@groupe-demo.sn`;
  await inscrire(page, 'ESSENTIEL', `PME Dakar Services ${s}`, essentiel);
  await inscrire(page, 'ENTREPRISE', `Groupe Teranga Holding ${s}`, entreprise);

  // ---------------------------------------------------------------- Essentiel
  await connecter(page, essentiel, 'Client ESSENTIEL (49 000 FCFA / mois)');
  const navEssentiel = await navigation(page);
  await bandeau(
    page,
    'Menu de l’offre Essentiel',
    'Ni exercices / dotations / écritures, ni Maintenance, Flotte, Immobilier, Assurances — seuls les états de base',
  );
  await pause(page, 3500);
  for (const absent of [
    'Exercices',
    'Écritures',
    'Amortissements',
    'Valorisation',
    'Maintenance',
    'Flotte automobile',
    'Immobilier',
    'Assurances',
  ]) {
    expect(navEssentiel, `${absent} ne doit pas apparaître pour Essentiel`).not.toContain(absent);
  }
  expect(navEssentiel).toContain('États');
  expect(navEssentiel).toContain('Inventaire & sorties');

  await bandeau(
    page,
    'Même par l’API, c’est refusé',
    'Appel direct de /api/v1/exercices (module Comptabilité)',
  );
  const appel = await page.evaluate(async () => {
    const entite = document.querySelector<HTMLSelectElement>('header select')?.value ?? '';
    const r = await fetch('/api/v1/exercices?taille=5', { headers: { 'x-entite-id': entite } });
    return { statut: r.status, corps: (await r.json()) as { code?: string; detail?: string } };
  });
  expect(appel.statut).toBe(402);
  expect(appel.corps.code).toBe('MODULE_NON_INCLUS');
  await bandeau(page, 'Réponse de l’API : 402 MODULE_NON_INCLUS', appel.corps.detail ?? '');
  await pause(page, 3500);

  await bandeau(
    page,
    'Écran Abonnement',
    'Modules inclus ✓ et verrouillés 🔒 — incitation à monter en gamme',
  );
  await menu(page, null, 'Abonnement');
  await expect(page.locator('.abo-modules li.verrouille').first()).toBeVisible();
  await page.locator('.abo-modules').scrollIntoViewIfNeeded();
  await pause(page, 4000);

  // ---------------------------------------------------------------- Entreprise
  await connecter(page, entreprise, 'Client ENTREPRISE (390 000 FCFA / mois)');
  const navEntreprise = await navigation(page);
  await bandeau(
    page,
    'Menu de l’offre Entreprise',
    'Comptabilité, Maintenance, Flotte, Immobilier, Assurances inclus',
  );
  await pause(page, 3500);
  for (const present of ['Comptabilité', 'Maintenance', 'Flotte automobile', 'Immobilier', 'Assurances']) {
    expect(navEntreprise, `${present} doit apparaître pour Entreprise`).toContain(present);
  }
  await bandeau(
    page,
    'Comptabilité → États',
    'La liasse SYSCOHADA (E19–E21) est disponible ; la comptabilité-matières non',
  );
  await menu(page, 'Comptabilité', 'États');
  await expect(page.getByText('Note 3A').first()).toBeVisible();
  await expect(page.getByText('Compte de gestion-matières')).toHaveCount(0);
  await pause(page, 4000);
  await bandeau(
    page,
    'Fin de la partie 5',
    'Chaque offre n’ouvre que ses modules — dans l’interface comme dans l’API',
  );
  await pause(page, 3000);
});
