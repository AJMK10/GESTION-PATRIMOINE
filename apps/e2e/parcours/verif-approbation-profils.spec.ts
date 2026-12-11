import { execFileSync } from 'node:child_process';

import { expect, test, type Page } from '@playwright/test';

import { MOT_DE_PASSE_DEMO } from './outils.js';

/**
 * Vérification technique (sans affichage) — approbation des profils sensibles (Q-46).
 *  1. Amorçage : k.traore est le seul approbateur actif de l'entité de démonstration ; il peut
 *     approuver le profil Directeur du patrimoine qu'il demande pour f.konate (exception tracée).
 *  2. f.konate devient approbatrice : k.traore ne peut plus approuver ses propres demandes.
 * Les attributions créées sont retirées en fin de test (conteneur sigp-postgres-1).
 */
const ENTITE_DEMO = '20000000-0000-0000-0000-000000000001';
const A_BAMBA = '50000000-0000-0000-0000-000000000002';
const F_KONATE = '50000000-0000-0000-0000-000000000005';
const entetes = { 'x-entite-id': ENTITE_DEMO, 'content-type': 'application/json' };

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

async function demander(page: Page, utilisateurId: string, profilId: string): Promise<string> {
  const r = await page.request.post(`/api/v1/utilisateurs/${utilisateurId}/profils`, {
    headers: entetes,
    data: {
      profilId,
      perimetre: { entiteIds: [ENTITE_DEMO], inclureSousStructures: true },
      dateDebut: new Date().toISOString().slice(0, 10),
      motif: 'Vérification automatique Q-46',
    },
  });
  expect(r.status()).toBe(201);
  const a = (await r.json()) as { id: string; statut: string };
  expect(a.statut).toBe('EN_ATTENTE_APPROBATION');
  return a.id;
}

test('profils sensibles : amorçage puis séparation des tâches', async ({ page }) => {
  const creees: string[] = [];
  try {
    await page.goto('/');
    await page.fill('#username', 'k.traore');
    await page.fill('#password', MOT_DE_PASSE_DEMO);
    await page.click('#kc-login');
    await page
      .getByRole('button', { name: 'Tableau de bord', exact: true })
      .first()
      .waitFor({ timeout: 30_000 });

    const profils = (await (await page.request.get('/api/v1/profils', { headers: entetes })).json()) as {
      id: string;
      code: string;
    }[];
    const idProfil = (code: string) => profils.find((p) => p.code === code)!.id;

    // 1. Amorçage : seul approbateur actif → approbation acceptée.
    const pourKonate = await demander(page, F_KONATE, idProfil('DIRECTEUR_PATRIMOINE'));
    creees.push(pourKonate);
    const amorcage = await page.request.post(`/api/v1/attributions/${pourKonate}/approbation`, {
      headers: entetes,
      data: {},
    });
    expect(amorcage.status()).toBe(200);
    expect(((await amorcage.json()) as { statut: string }).statut).toBe('ACTIVE');

    // 2. Un second approbateur existe : l'auto-approbation est refusée.
    const pourBamba = await demander(page, A_BAMBA, idProfil('AUDITEUR'));
    creees.push(pourBamba);
    const auto = await page.request.post(`/api/v1/attributions/${pourBamba}/approbation`, {
      headers: entetes,
      data: {},
    });
    expect(auto.status()).toBe(403);
    expect(((await auto.json()) as { code: string }).code).toBe('SEPARATION_DES_TACHES');

    // Le rejet motivé reste possible.
    const rejet = await page.request.post(`/api/v1/attributions/${pourBamba}/rejet`, {
      headers: entetes,
      data: { motif: 'Demande de test refermée' },
    });
    expect(rejet.status()).toBe(200);
    expect(((await rejet.json()) as { statut: string }).statut).toBe('REJETEE');
  } finally {
    if (creees.length) {
      sql(
        `UPDATE identite.attribution_profil SET statut = 'RETIREE', modifie_le = now()
         WHERE id IN (${creees.map((id) => `'${id}'`).join(',')}) AND statut <> 'REFUSEE'`,
      );
    }
  }
});
