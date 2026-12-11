import { execFileSync } from 'node:child_process';

import { expect, test, type Browser, type Page } from '@playwright/test';

import { MOT_DE_PASSE_DEMO } from './outils.js';

/**
 * Vérification technique (sans affichage) — matrice de conformité, lot comptable :
 *  CPT-05  nouvelle version du schéma comptable préparée par l'administration fonctionnelle,
 *          règle déséquilibrée refusée, validation réservée au DAF (séparation des tâches) ;
 *  AJ-01   déclaration d'une subvention d'investissement sur un bien ;
 *  AJ-03   indemnisation d'un sinistre → écriture INDEMNITE_ASSURANCE (4711 / 822).
 * Remise en état en fin de test (conteneur sigp-postgres-1).
 */
const ENTITE_DEMO = '20000000-0000-0000-0000-000000000001';
const BIEN = '177e4714-5fd0-4610-a313-d3c4b9dab429';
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

type Detail = {
  id: string;
  statut: string;
  version: number;
  regles: { evenement: string; categorieId: string | null; lignes: { compteFixe: string | null }[] }[];
  evenementsManquants: string[];
};

test('schéma comptable, subvention et indemnité d’assurance', async ({ browser }) => {
  const aujourdhui = new Date().toISOString().slice(0, 10);
  let versionTest: string | null = null;
  let subvention: string | null = null;
  try {
    // 1. Le comptable (administration fonctionnelle) prépare une nouvelle version.
    const fonctionnel = await connecter(browser, 'f.konate');
    const versions = (await (
      await fonctionnel.request.get('/api/v1/schemas-comptables/versions', { headers: entetes })
    ).json()) as { id: string; enVigueur: boolean }[];
    const enVigueur = versions.find((v) => v.enVigueur);
    expect(enVigueur, 'un schéma doit être en vigueur').toBeTruthy();

    const creation = await fonctionnel.request.post(`/api/v1/schemas-comptables/${enVigueur!.id}/versions`, {
      headers: entetes,
      data: { dateEffet: aujourdhui },
    });
    expect(creation.status()).toBe(201);
    let d = (await creation.json()) as Detail;
    versionTest = d.id;
    expect(d.statut).toBe('BROUILLON');
    expect(d.evenementsManquants).toEqual([]);

    const desequilibree = await fonctionnel.request.put(`/api/v1/schemas-comptables/${d.id}/regles`, {
      headers: { ...entetes, 'if-match': `"${d.version}"` },
      data: {
        evenement: 'ENTREE_APPORT',
        lignes: [
          { sens: 'DEBIT', variableCompte: 'COMPTE_IMMOBILISATION', montantSource: 'VALEUR_ORIGINE' },
          { sens: 'CREDIT', compteFixe: '1013', montantSource: 'VNC' },
        ],
      },
    });
    expect(desequilibree.status()).toBe(400);

    const regle = await fonctionnel.request.put(`/api/v1/schemas-comptables/${d.id}/regles`, {
      headers: { ...entetes, 'if-match': `"${d.version}"` },
      data: {
        evenement: 'ENTREE_APPORT',
        lignes: [
          {
            sens: 'DEBIT',
            variableCompte: 'COMPTE_IMMOBILISATION',
            montantSource: 'VALEUR_ORIGINE',
            gabaritLibelle: 'Apport — {{libelle}}',
          },
          {
            sens: 'CREDIT',
            compteFixe: '1013',
            montantSource: 'VALEUR_ORIGINE',
            gabaritLibelle: 'Capital — {{libelle}}',
          },
        ],
      },
    });
    expect(regle.status()).toBe(200);
    d = (await regle.json()) as Detail;

    const soumission = await fonctionnel.request.post(`/api/v1/schemas-comptables/${d.id}/soumission`, {
      headers: { ...entetes, 'if-match': `"${d.version}"` },
      data: {},
    });
    expect(soumission.status()).toBe(200);
    d = (await soumission.json()) as Detail;
    expect(d.statut).toBe('SOUMIS');

    const autoValidation = await fonctionnel.request.post(`/api/v1/schemas-comptables/${d.id}/validation`, {
      headers: { ...entetes, 'if-match': `"${d.version}"` },
      data: {},
    });
    expect(autoValidation.status()).toBe(403);

    // 2. Le DAF valide.
    const daf = await connecter(browser, 'm.ouedraogo');
    const validation = await daf.request.post(`/api/v1/schemas-comptables/${d.id}/validation`, {
      headers: { ...entetes, 'if-match': `"${d.version}"` },
      data: {},
    });
    expect(validation.status()).toBe(200);
    d = (await validation.json()) as Detail;
    expect(d.statut).toBe('VALIDE');
    const apport = d.regles.find((r) => r.evenement === 'ENTREE_APPORT' && r.categorieId == null);
    expect(apport?.lignes.map((l) => l.compteFixe)).toContain('1013');

    // 3. Subvention d'un bailleur déclarée par le DAF.
    const sub = await daf.request.post(`/api/v1/biens/${BIEN}/subventions`, {
      headers: entetes,
      data: {
        origine: 'SUBVENTION_BAILLEUR',
        organisme: 'Bailleur de vérification',
        compte: '1417',
        montant: '100000',
        dateOctroi: aujourdhui,
      },
    });
    expect(sub.status()).toBe(201);
    subvention = ((await sub.json()) as { id: string }).id;
    const liste = (await (
      await daf.request.get(`/api/v1/subventions?bienId=${BIEN}`, { headers: entetes })
    ).json()) as { id: string; resteAReprendre: string }[];
    expect(liste.find((s) => s.id === subvention)?.resteAReprendre).toBe('100000.00');

    // 4. Sinistre indemnisé → écriture d'indemnité d'assurance.
    const patrimoine = await connecter(browser, 'k.traore');
    const sinistre = await patrimoine.request.post('/api/v1/sinistres', {
      headers: entetes,
      data: {
        bienId: BIEN,
        dateSinistre: aujourdhui,
        libelle: 'Vérification indemnisation',
        montantEstime: 250000,
      },
    });
    expect(sinistre.status()).toBe(201);
    const s = (await sinistre.json()) as { id: string; version: number };
    const indemnisation = await patrimoine.request.post(`/api/v1/sinistres/${s.id}/decision`, {
      headers: { ...entetes, 'if-match': `"${s.version}"` },
      data: { decision: 'INDEMNISE', montantIndemnise: '200000', dateIndemnisation: aujourdhui },
    });
    expect(indemnisation.status()).toBe(200);
    expect(((await indemnisation.json()) as { statut: string }).statut).toBe('INDEMNISE');
    const lignes = sql(
      `SELECT string_agg(l.compte || ':' || l.debit || ':' || l.credit, ' ' ORDER BY l.rang)
       FROM comptabilite.ecriture e JOIN comptabilite.ligne_ecriture l ON l.ecriture_id = e.id
       WHERE e.source_type = 'SINISTRE' AND e.source_id = '${s.id}'`,
    );
    expect(lignes).toBe('4711:200000.00:0.00 822:0.00:200000.00');
  } finally {
    if (versionTest)
      sql(`UPDATE comptabilite.schema_comptable SET statut = 'REMPLACE' WHERE id = '${versionTest}'`);
    if (subvention)
      sql(`UPDATE comptabilite.subvention_investissement SET statut = 'ANNULEE' WHERE id = '${subvention}'`);
  }
});
