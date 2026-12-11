import { execFileSync } from 'node:child_process';

import { expect, test, type Browser, type Page } from '@playwright/test';

import { MOT_DE_PASSE_DEMO } from './outils.js';

/**
 * Vérification technique — matrice de conformité PUB-03 : domanialité des biens mobiliers.
 * Qualification « domaine public » sur la fiche, sortie du domaine public refusée hors
 * déclassement, déclassement sur acte par le directeur du patrimoine. Remise en état en fin de test.
 */
const ENTITE_DEMO = '20000000-0000-0000-0000-000000000001';
const BIEN = 'eb4e1155-cd1f-45c9-b2ee-50b08d1cc512';
const entetes = { 'x-entite-id': ENTITE_DEMO, 'content-type': 'application/json' };

function sql(requete: string): string {
  return execFileSync('docker', [
    'exec',
    'sigp-postgres-1',
    'psql',
    '-U',
    'postgres',
    '-d',
    'sigp',
    '-Atc',
    requete,
  ])
    .toString()
    .trim();
}

async function connecter(browser: Browser, identifiant: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/');
  await page.fill('#username', identifiant);
  await page.fill('#password', MOT_DE_PASSE_DEMO);
  await page.click('#kc-login');
  await page
    .getByRole('button', { name: 'Tableau de bord', exact: true })
    .first()
    .waitFor({ timeout: 30_000 });
  return page;
}

type Bien = {
  version: number;
  domaine: string | null;
  declassement: { acteReference: string; dateActe: string } | null;
};

test('domaine public : qualification, refus de sortie sans acte, déclassement', async ({ browser }) => {
  const gestionnaire = await connecter(browser, 'a.bamba');
  const dpat = await connecter(browser, 'k.traore');
  const lire = async (p: Page): Promise<Bien> =>
    (await (await p.request.get(`/api/v1/biens/${BIEN}`, { headers: entetes })).json()) as Bien;
  const modifier = (p: Page, b: Bien, corps: Record<string, unknown>) =>
    p.request.patch(`/api/v1/biens/${BIEN}`, {
      headers: { ...entetes, 'content-type': 'application/merge-patch+json', 'if-match': `"${b.version}"` },
      data: corps,
    });

  try {
    let bien = await lire(gestionnaire);
    const qualif = await modifier(gestionnaire, bien, { domaine: 'PUBLIC' });
    expect(qualif.status(), await qualif.text()).toBe(200);
    bien = (await qualif.json()) as Bien;
    expect(bien.domaine).toBe('PUBLIC');

    const sortieDirecte = await modifier(gestionnaire, bien, { domaine: 'PRIVE' });
    expect(sortieDirecte.status()).toBe(422);
    expect(await sortieDirecte.text()).toContain('DECLASSEMENT_REQUIS');

    const sansDroit = await gestionnaire.request.post(`/api/v1/biens/${BIEN}/declassement`, {
      headers: { ...entetes, 'if-match': `"${bien.version}"` },
      data: { acteReference: 'ARR-2026-014', dateActe: '2026-12-01' },
    });
    expect(sansDroit.status()).toBe(403);

    const declasse = await dpat.request.post(`/api/v1/biens/${BIEN}/declassement`, {
      headers: { ...entetes, 'if-match': `"${bien.version}"` },
      data: {
        acteReference: 'ARR-2026-014',
        dateActe: '2026-12-01',
        motif: 'Matériel réformé, vérification PUB-03',
      },
    });
    expect(declasse.status(), await declasse.text()).toBe(200);
    bien = (await declasse.json()) as Bien;
    expect(bien.domaine).toBe('PRIVE');
    expect(bien.declassement).toMatchObject({ acteReference: 'ARR-2026-014', dateActe: '2026-12-01' });
    expect(
      sql(
        `SELECT count(*) FROM audit.journal_audit WHERE objet_id = '${BIEN}' AND motif LIKE '%vérification PUB-03%'`,
      ),
    ).toBe('1');
  } finally {
    sql(
      `UPDATE patrimoine.bien SET domaine = NULL, declassement_acte = NULL, declassement_date = NULL,
         declassement_motif = NULL, declasse_par = NULL, declasse_le = NULL WHERE id = '${BIEN}'`,
    );
  }
});
