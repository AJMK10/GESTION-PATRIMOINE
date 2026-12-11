import { execFileSync } from 'node:child_process';

import { expect, test, type Browser, type Page } from '@playwright/test';

import { COMPTES, MOT_DE_PASSE_DEMO } from './outils.js';

/**
 * Vérification technique (sans affichage) — ajout de photos sur la fiche d'un bien : dépôt (stocké
 * comme document de type PHOTO), listage filtré par image, téléchargement, quota de 10 photos par
 * bien déjà en place côté API. Remise en état en fin de test (conteneur sigp-postgres-1).
 */
const ENTITE = '20000000-0000-0000-0000-000000000001';
const CATEGORIE = 'd007ac6a-4fa3-4f83-8de7-6c4a9073fd57';
const U1 = '50000000-0000-0000-0000-000000000001';
const BIEN = 'c1000000-0000-0000-0000-00000000e001';
const entetes = { 'x-entite-id': ENTITE };

// PNG 1x1 minimal (signature + IHDR/IDAT/IEND valides).
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUAAScy0FUAAAAASUVORK5CYII=',
  'base64',
);

function sql(requete: string): string {
  return execFileSync(
    'docker',
    [
      'exec',
      '-i',
      'sigp-postgres-1',
      'psql',
      '-U',
      'postgres',
      '-d',
      'sigp',
      '-Atq',
      '-v',
      'ON_ERROR_STOP=1',
    ],
    { input: requete },
  )
    .toString()
    .trim();
}

function nettoyage(): string {
  return `
SET session_replication_role = replica;
DELETE FROM document.version_document WHERE document_id IN (SELECT id FROM document.document WHERE objet_type='BIEN' AND objet_id='${BIEN}');
DELETE FROM document.document WHERE objet_type = 'BIEN' AND objet_id = '${BIEN}';
DELETE FROM patrimoine.bien WHERE id = '${BIEN}';
SET session_replication_role = origin;
`;
}

function seed(): string {
  return `SET session_replication_role = replica;
INSERT INTO patrimoine.bien (id, entite_id, code_bien, libelle, categorie_id, nature, origine_creation, mode_entree,
   regime_detention, statut, date_acquisition, date_mise_en_service, valeur_origine, cree_par)
 VALUES ('${BIEN}', '${ENTITE}', 'E2E-PHOTO-1', 'Bien photo E2E', '${CATEGORIE}', 'IMMOBILISATION', 'PIECE_ENTREE',
   'ACHAT', 'PROPRIETE', 'EN_SERVICE', '2026-01-01', '2026-01-01', 100000, '${U1}');`;
}

async function connecter(browser: Browser, identifiant: string): Promise<Page> {
  const contexte = await browser.newContext();
  const page = await contexte.newPage();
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

test('photos d’un bien : dépôt, listage, téléchargement, quota de 10', async ({ browser }) => {
  try {
    sql(nettoyage());
    sql(seed());

    const gestionnaire = await connecter(browser, COMPTES.gestionnaire);

    async function deposer(suffixe: number) {
      return gestionnaire.request.post('/api/v1/documents', {
        headers: { ...entetes, 'idempotency-key': `photo-${suffixe}-${Date.now()}` },
        multipart: {
          objetType: 'BIEN',
          objetId: BIEN,
          typeDocument: 'PHOTO',
          titre: `Photo ${suffixe}`,
          fichier: { name: `photo-${suffixe}.png`, mimeType: 'image/png', buffer: PNG_1X1 },
        },
      });
    }

    // 1. Dépôt d'une photo, listée parmi les documents du bien.
    const premiere = await deposer(1);
    expect(premiere.status(), await premiere.text()).toBe(201);
    const doc = (await premiere.json()) as { id: string; typeMime: string };
    expect(doc.typeMime).toBe('image/png');

    const liste = await gestionnaire.request.get(`/api/v1/biens/${BIEN}/documents?taille=50`, {
      headers: entetes,
    });
    const page = (await liste.json()) as { donnees: { id: string; typeMime: string }[] };
    expect(page.donnees.some((d) => d.id === doc.id && d.typeMime.startsWith('image/'))).toBe(true);

    // 2. Téléchargement du fichier déposé.
    const fichier = await gestionnaire.request.get(`/api/v1/documents/${doc.id}/fichier`, {
      headers: { ...entetes, accept: 'image/png' },
    });
    expect(fichier.status()).toBe(200);
    expect(Buffer.from(await fichier.body())).toEqual(PNG_1X1);

    // 3. Quota de 10 photos par bien (déjà en place côté API) : la 10e passe, la 11e est refusée.
    for (let i = 2; i <= 10; i++) {
      const r = await deposer(i);
      expect(r.status(), `photo ${i}`).toBe(201);
    }
    const onzieme = await deposer(11);
    expect(onzieme.status()).toBe(422);
    expect(((await onzieme.json()) as { code: string }).code).toBe('REQUETE_INVALIDE');
  } finally {
    sql(nettoyage());
  }
});
