import { execFileSync } from 'node:child_process';

import { expect, test, type Browser, type Page } from '@playwright/test';

import { MOT_DE_PASSE_DEMO } from './outils.js';

/**
 * Vérification technique — matrice de conformité AJ-09 / AJ-10 : cycle de vie complet.
 * Référentiel des statuts (libellé unique) et transitions ajoutées ; proposition à la réforme d'un
 * bien en stock ; transitions vers « manquant » depuis prêt, transit et stock ; régime de détention :
 * levée d'option d'un crédit-bail, restitution d'un bien mis à disposition et d'un crédit-bail
 * (écriture de sortie), refus de restituer un bien en propriété. Données de test retirées en fin.
 */
const PILOTE = '20000000-0000-0000-0000-000000000001';
const BIEN_LIBRE = 'eb4e1155-cd1f-45c9-b2ee-50b08d1cc512';
const COMMISSION = 'd1000000-0000-0000-0000-000000000001';
const CATEGORIE = 'd007ac6a-4fa3-4f83-8de7-6c4a9073fd57';
const U1 = '50000000-0000-0000-0000-000000000001';
const CB = 'c1000000-0000-0000-0000-00000000c101';
const CB2 = 'c1000000-0000-0000-0000-00000000c102';
const MAD = 'c1000000-0000-0000-0000-00000000c103';
const entetes = { 'x-entite-id': PILOTE, 'content-type': 'application/json' };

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
    {
      input: requete,
    },
  )
    .toString()
    .trim();
}

const BIENS_TEST = `('${CB}', '${CB2}', '${MAD}')`;
const NETTOYAGE = `
SET session_replication_role = replica;
DELETE FROM comptabilite.ligne_ecriture WHERE ecriture_id IN (SELECT id FROM comptabilite.ecriture WHERE bien_id IN ${BIENS_TEST});
DELETE FROM comptabilite.ecriture WHERE bien_id IN ${BIENS_TEST};
DELETE FROM comptabilite.plan_amortissement WHERE bien_id IN ${BIENS_TEST};
DELETE FROM patrimoine.bien WHERE id IN ${BIENS_TEST};
DELETE FROM sortie.ligne_dossier_sortie WHERE dossier_id IN (SELECT dossier_id FROM sortie.ligne_dossier_sortie WHERE bien_id = '${BIEN_LIBRE}');
DELETE FROM sortie.dossier_sortie d WHERE NOT EXISTS (SELECT 1 FROM sortie.ligne_dossier_sortie l WHERE l.dossier_id = d.id)
  AND d.entite_id = '${PILOTE}' AND d.nature = 'REFORME' AND d.cree_le > now() - interval '1 day' AND d.statut IN ('BROUILLON', 'PROPOSE');
UPDATE patrimoine.bien SET statut = 'EN_STOCK', statut_avant_proposition = NULL WHERE id = '${BIEN_LIBRE}';
`;

function biens(): string {
  const ligne = (id: string, code: string, mode: string, regime: string, statut: string, valeur: number) =>
    `INSERT INTO patrimoine.bien (id, entite_id, code_bien, libelle, categorie_id, nature, origine_creation, mode_entree,
       regime_detention, statut, date_acquisition, date_mise_en_service, valeur_origine, cree_par)
     VALUES ('${id}', '${PILOTE}', '${code}', 'Véhicule ${code}', '${CATEGORIE}', 'IMMOBILISATION', 'PIECE_ENTREE',
       '${mode}', '${regime}', '${statut}', '2025-01-01', ${statut === 'EN_SERVICE' ? "'2025-01-01'" : 'NULL'}, ${valeur}, '${U1}');`;
  const plan = (id: string, n: string) =>
    `INSERT INTO comptabilite.plan_amortissement (id, entite_id, bien_id, type_plan, numero_version, courant, origine,
       methode, duree_mois, base_amortissable, cumul_initial, date_debut, convention_prorata, mode_arrondi, statut, cree_par)
     VALUES ('c1000000-0000-0000-0000-00000000c${n}', '${PILOTE}', '${id}', 'COMPTABLE', 1, true, 'MISE_EN_SERVICE', 'LINEAIRE',
       48, 2400000, 600000, '2025-01-01', 'JOURS_REELS', 'DEMI_SUPERIEUR', 'ACTIF', '${U1}');`;
  return `SET session_replication_role = replica;
${ligne(CB, 'E2E-CB-1', 'CREDIT_BAIL', 'CREDIT_BAIL', 'EN_SERVICE', 2400000)}
${ligne(CB2, 'E2E-CB-2', 'CREDIT_BAIL', 'CREDIT_BAIL', 'EN_SERVICE', 2400000)}
${ligne(MAD, 'E2E-MAD-1', 'MISE_A_DISPOSITION', 'MISE_A_DISPOSITION', 'EN_STOCK', 0)}
${plan(CB, '201')}
${plan(CB2, '202')}`;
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
  statut: string;
  regimeDetention: string;
  optionLevee: { date: string; reference: string; prix: string | null } | null;
};

test.afterAll(() => {
  sql(NETTOYAGE);
});

test('cycle de vie : transitions ajoutées, réforme depuis le stock, régime de détention', async ({
  browser,
}) => {
  sql(NETTOYAGE);
  sql(biens());
  const gestionnaire = await connecter(browser, 'a.bamba');
  const daf = await connecter(browser, 'm.ouedraogo');

  // 1. Référentiel : libellés uniques (AJ-10) et transitions ajoutées (AJ-09).
  const cycle = (await (
    await gestionnaire.request.get('/api/v1/cycle-de-vie', { headers: entetes })
  ).json()) as {
    statuts: { objet: string; code: string; libelle: string }[];
    transitions: { code: string; de: string | null; vers: string }[];
    transitionsRegime: { code: string; de: string | null; vers: string }[];
  };
  const libelle = (code: string) => cycle.statuts.find((s) => s.objet === 'BIEN' && s.code === code)?.libelle;
  expect(libelle('REFORME')).toBe('Réformé, en attente de sortie');
  expect(libelle('SORTI')).toBe('Sorti de l’actif');
  expect(cycle.statuts.some((s) => s.objet === 'IMMOBILISATION_EN_COURS' && s.code === 'OUVERT')).toBe(true);
  for (const [de, vers] of [
    ['EN_PRET', 'MANQUANT'],
    ['EN_TRANSIT', 'MANQUANT'],
    ['EN_STOCK', 'PROPOSE_REFORME'],
    ['EN_MAINTENANCE', 'PROPOSE_REFORME'],
  ]) {
    expect(
      cycle.transitions.some((t) => t.de === de && t.vers === vers),
      `${de} → ${vers}`,
    ).toBe(true);
  }
  expect(cycle.transitionsRegime).toContainEqual(
    expect.objectContaining({ de: 'CREDIT_BAIL', vers: 'PROPRIETE' }),
  );

  // 2. Le contrôle en base accepte prêt / transit / stock → manquant (transaction annulée).
  sql(`BEGIN;
UPDATE patrimoine.bien SET statut = 'EN_PRET' WHERE id = '${CB}';
UPDATE patrimoine.bien SET statut = 'MANQUANT' WHERE id = '${CB}';
UPDATE patrimoine.bien SET statut = 'EN_TRANSIT' WHERE id = '${CB2}';
UPDATE patrimoine.bien SET statut = 'MANQUANT' WHERE id = '${CB2}';
UPDATE patrimoine.bien SET statut = 'MANQUANT' WHERE id = '${MAD}';
ROLLBACK;`);

  // 3. Proposition à la réforme d'un bien en stock (T26), jusque-là refusée.
  const dossier = await gestionnaire.request.post('/api/v1/dossiers-sortie', {
    headers: { ...entetes, 'idempotency-key': `e2e-cycle-${Date.now()}` },
    data: {
      type: 'REFORME',
      commissionId: COMMISSION,
      lignes: [{ bienId: BIEN_LIBRE, motif: 'OBSOLESCENCE', etatConstate: 'MOYEN' }],
    },
  });
  expect(dossier.status(), await dossier.text()).toBe(201);
  const d = (await dossier.json()) as { id: string; version: number };
  const soumis = await gestionnaire.request.post(`/api/v1/dossiers-sortie/${d.id}/soumission`, {
    headers: { ...entetes, 'if-match': `"${d.version}"` },
    data: {},
  });
  expect(soumis.status(), await soumis.text()).toBeLessThan(300);
  expect(
    sql(`SELECT statut || '|' || statut_avant_proposition FROM patrimoine.bien WHERE id = '${BIEN_LIBRE}'`),
  ).toBe('PROPOSE_REFORME|EN_STOCK');

  // 4. Régime de détention.
  const lire = async (id: string): Promise<Bien> =>
    (await (await daf.request.get(`/api/v1/biens/${id}`, { headers: entetes })).json()) as Bien;
  const agir = (id: string, action: string, b: Bien, corps: Record<string, unknown>) =>
    daf.request.post(`/api/v1/biens/${id}/${action}`, {
      headers: { ...entetes, 'if-match': `"${b.version}"` },
      data: corps,
    });
  const cb = await lire(CB);
  expect(cb.regimeDetention).toBe('CREDIT_BAIL');
  const levee = await agir(CB, 'levee-option', cb, {
    dateLevee: '2026-12-10',
    reference: 'AVENANT-LEVEE-E2E',
    prix: '150000',
  });
  expect(levee.status(), await levee.text()).toBe(200);
  expect(await levee.json()).toMatchObject({
    regimeDetention: 'PROPRIETE',
    optionLevee: { date: '2026-12-10', reference: 'AVENANT-LEVEE-E2E', prix: '150000.00' },
  });
  const deuxieme = await agir(CB, 'levee-option', await lire(CB), {
    dateLevee: '2026-12-10',
    reference: 'X',
  });
  expect(((await deuxieme.json()) as { code: string }).code).toBe('TRANSITION_INTERDITE');
  const restitutionPropriete = await agir(CB, 'restitution', await lire(CB), {
    dateRestitution: '2026-12-11',
    reference: 'PV-X',
  });
  expect(((await restitutionPropriete.json()) as { code: string }).code).toBe(
    'RESTITUTION_BIEN_EN_PROPRIETE',
  );

  const mad = await agir(MAD, 'restitution', await lire(MAD), {
    dateRestitution: '2026-12-11',
    reference: 'PV-RESTITUTION-MAD-E2E',
    motif: 'Fin de la convention',
  });
  expect(mad.status(), await mad.text()).toBe(200);
  expect(await mad.json()).toMatchObject({ statut: 'SORTI', regimeDetention: 'MISE_A_DISPOSITION' });
  expect(sql(`SELECT mode_sortie FROM patrimoine.bien WHERE id = '${MAD}'`)).toBe('RESTITUTION');
  expect(sql(`SELECT count(*) FROM comptabilite.ecriture WHERE bien_id = '${MAD}'`)).toBe('0');

  const cb2 = await agir(CB2, 'restitution', await lire(CB2), {
    dateRestitution: '2026-12-11',
    reference: 'PV-RESTITUTION-CB-E2E',
  });
  expect(cb2.status(), await cb2.text()).toBe(200);
  expect(
    sql(`SELECT statut || '|' || date_arret FROM comptabilite.plan_amortissement WHERE bien_id = '${CB2}'`),
  ).toBe('ARRETE|2026-12-11');
  expect(Number(sql(`SELECT count(*) FROM comptabilite.ecriture WHERE bien_id = '${CB2}'`))).toBeGreaterThan(
    0,
  );

  // 5. Écrans : référentiel du cycle de vie et libellés dans la liste des biens.
  await gestionnaire.goto('/#/cycle-de-vie');
  await expect(gestionnaire.getByRole('heading', { name: 'Cycle de vie du bien' })).toBeVisible();
  await expect(
    gestionnaire.getByRole('cell', { name: 'Réformé, en attente de sortie' }).first(),
  ).toBeVisible();
  await gestionnaire.screenshot({ path: 'test-results/cycle-de-vie.png', fullPage: true });
  await daf.goto('/#/biens');
  await expect(daf.locator('span.badge', { hasText: 'Proposé à la réforme' }).first()).toBeVisible();
  await expect(daf.locator('span.badge', { hasText: 'En stock' }).first()).toBeVisible();
});
