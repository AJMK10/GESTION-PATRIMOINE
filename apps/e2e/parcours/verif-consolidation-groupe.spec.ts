import { execFileSync } from 'node:child_process';

import { expect, test, type Browser, type Page } from '@playwright/test';

import { MOT_DE_PASSE_DEMO } from './outils.js';

/**
 * Vérification technique — matrice de conformité ENT-01 : consolidation de groupe.
 * Groupe DEMO = PILOTE + FILIALE. Un bien (brut 1 000 000, amorti 400 000) est transféré de PILOTE
 * à FILIALE pour 900 000 ; FILIALE l'a amorti de 300 000 depuis. Attendu : marge interne 300 000,
 * dont 100 000 déjà amortis → élimination de VNC de −200 000 ; conversion EUR à la parité fixe.
 * Puis liaison d'un transfert entrant à son bordereau (unicité). Données de test retirées en fin.
 */
const PILOTE = '20000000-0000-0000-0000-000000000001';
const FILIALE = '20000000-0000-0000-0000-000000000002';
const ATTRIBUTION_DAF = '60000000-0000-0000-0000-000000000005';
const CATEGORIE = 'd007ac6a-4fa3-4f83-8de7-6c4a9073fd57';
const LOCAL = '58e75e43-9721-4812-bd54-b440388167a1';
const U1 = '50000000-0000-0000-0000-000000000001';
const U2 = '50000000-0000-0000-0000-000000000002';
const id = (n: string) => `c0000000-0000-0000-0000-00000000${n}`;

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

const NETTOYAGE = `
SET session_replication_role = replica;
DELETE FROM acquisition.ligne_piece_entree WHERE piece_entree_id IN
  (SELECT id FROM acquisition.piece_entree WHERE piece_mouvement_origine_id IN ('${id('c010')}', '${id('c050')}'));
DELETE FROM acquisition.piece_entree WHERE piece_mouvement_origine_id IN ('${id('c010')}', '${id('c050')}');
DELETE FROM comptabilite.ligne_amortissement WHERE bien_id IN ('${id('c001')}', '${id('c002')}');
DELETE FROM comptabilite.plan_amortissement WHERE bien_id IN ('${id('c001')}', '${id('c002')}');
DELETE FROM mouvement.ligne_mouvement WHERE piece_id IN ('${id('c010')}', '${id('c050')}');
DELETE FROM mouvement.piece_mouvement WHERE id IN ('${id('c010')}', '${id('c050')}');
DELETE FROM patrimoine.bien WHERE id IN ('${id('c001')}', '${id('c002')}');
DELETE FROM identite.perimetre_attribution WHERE id = '${id('c040')}';
`;

const JEU_DE_DONNEES = `
SET session_replication_role = replica;
INSERT INTO identite.perimetre_attribution (id, attribution_id, type_element, element_id, entite_id, cree_par)
VALUES ('${id('c040')}', '${ATTRIBUTION_DAF}', 'ENTITE', '${FILIALE}', '${FILIALE}', '${U1}');
-- Bien d'origine chez PILOTE, sorti par transfert le 30/06/2026 (cumul 400 000 à cette date).
INSERT INTO patrimoine.bien (id, entite_id, code_bien, libelle, categorie_id, nature, origine_creation, mode_entree,
  statut, date_acquisition, valeur_origine, mode_sortie, date_sortie, cree_par)
VALUES ('${id('c001')}', '${PILOTE}', 'E2E-CONSO-O', 'Groupe électrogène (cédé)', '${CATEGORIE}', 'IMMOBILISATION',
  'PIECE_ENTREE', 'ACHAT', 'SORTI', '2024-01-01', 1000000, 'TRANSFERT_SORTANT', '2026-06-30', '${U1}');
INSERT INTO comptabilite.plan_amortissement (id, entite_id, bien_id, type_plan, numero_version, courant, origine, methode,
  duree_mois, base_amortissable, cumul_initial, date_debut, date_arret, convention_prorata, mode_arrondi, statut, cree_par)
VALUES ('${id('c030')}', '${PILOTE}', '${id('c001')}', 'COMPTABLE', 1, false, 'MISE_EN_SERVICE', 'LINEAIRE', 60,
  1000000, 400000, '2024-01-01', '2026-06-30', 'JOURS_REELS', 'DEMI_SUPERIEUR', 'ARRETE', '${U1}');
INSERT INTO mouvement.piece_mouvement (id, entite_id, entite_destination_id, type_piece, type_transfert, numero, statut,
  date_effet, date_reception, initie_par, valide_par, valide_le, receptionne_par, receptionne_le, cree_par)
VALUES ('${id('c010')}', '${PILOTE}', '${FILIALE}', 'BORDEREAU_TRANSFERT', 'INTER_ENTITES', 'BTR-E2E-CONSO', 'RECEPTIONNE',
  '2026-06-25', '2026-06-30', '${U1}', '${U2}', now(), '${U2}', now(), '${U1}');
INSERT INTO mouvement.ligne_mouvement (id, date_effet, entite_id, entite_destination_id, piece_id, rang, bien_id, cree_par)
VALUES ('${id('c011')}', '2026-06-25', '${PILOTE}', '${FILIALE}', '${id('c010')}', 1, '${id('c001')}', '${U1}');
-- Transfert entrant validé chez FILIALE pour 900 000, amorti de 300 000 depuis le 01/07/2026.
INSERT INTO acquisition.piece_entree (id, entite_id, type_piece, mode_entree, numero, statut, entite_cedante_id,
  piece_mouvement_origine_id, date_reception, date_acquisition, reference_acte, localisation_id, devise, initie_par,
  valide_par, valide_le, cree_par)
VALUES ('${id('c020')}', '${FILIALE}', 'BORDEREAU_TRANSFERT_ENTRANT', 'TRANSFERT_ENTRANT', 'PEN-E2E-CONSO', 'VALIDEE',
  '${PILOTE}', '${id('c010')}', '2026-07-01', '2026-07-01', 'BTR-E2E-CONSO', '${LOCAL}', 'XOF', '${U1}', '${U2}', now(), '${U1}');
INSERT INTO patrimoine.bien (id, entite_id, code_bien, libelle, categorie_id, nature, origine_creation, mode_entree,
  piece_entree_id, statut, date_acquisition, date_mise_en_service, valeur_origine, cree_par)
VALUES ('${id('c002')}', '${FILIALE}', 'E2E-CONSO-D', 'Groupe électrogène (reçu)', '${CATEGORIE}', 'IMMOBILISATION',
  'PIECE_ENTREE', 'TRANSFERT_ENTRANT', '${id('c020')}', 'EN_SERVICE', '2026-07-01', '2026-07-01', 900000, '${U1}');
INSERT INTO comptabilite.plan_amortissement (id, entite_id, bien_id, type_plan, numero_version, courant, origine, methode,
  duree_mois, base_amortissable, cumul_initial, date_debut, convention_prorata, mode_arrondi, statut, cree_par)
VALUES ('${id('c031')}', '${FILIALE}', '${id('c002')}', 'COMPTABLE', 1, true, 'TRANSFERT_ENTRANT', 'LINEAIRE', 36,
  900000, 0, '2026-07-01', 'JOURS_REELS', 'DEMI_SUPERIEUR', 'ACTIF', '${U1}');
INSERT INTO comptabilite.ligne_amortissement (id, date_fin_periode, entite_id, plan_id, bien_id, type_plan,
  date_debut_periode, nb_jours, base, dotation, cumul_debut, cumul_fin, vnc_fin, type_ligne, statut, traitement_id, cree_par)
VALUES ('${id('c032')}', '2026-11-30', '${FILIALE}', '${id('c031')}', '${id('c002')}', 'COMPTABLE', '2026-07-01', 153,
  900000, 300000, 0, 300000, 600000, 'DOTATION', 'COMPTABILISEE', '${id('c033')}', '${U1}');
-- Bordereau FILIALE → PILOTE expédié, à reprendre en transfert entrant chez PILOTE (partie liaison).
INSERT INTO mouvement.piece_mouvement (id, entite_id, entite_destination_id, type_piece, type_transfert, numero, statut,
  date_effet, initie_par, valide_par, valide_le, cree_par)
VALUES ('${id('c050')}', '${FILIALE}', '${PILOTE}', 'BORDEREAU_TRANSFERT', 'INTER_ENTITES', 'BTR-E2E-RETOUR', 'EXPEDIE',
  '2026-12-01', '${U1}', '${U2}', now(), '${U1}');
INSERT INTO mouvement.ligne_mouvement (id, date_effet, entite_id, entite_destination_id, piece_id, rang, bien_id, cree_par)
VALUES ('${id('c051')}', '2026-12-01', '${FILIALE}', '${PILOTE}', '${id('c050')}', 1, '${id('c002')}', '${U1}');
`;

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

type Montants = { brut: string; amortissements: string; vnc: string };
type Conso = {
  statut: string;
  devise: string;
  entites: {
    code: string;
    nombreBiens: number;
    local: Montants;
    converti: Montants | null;
    origineTaux: string | null;
  }[];
  horsPerimetre: { code: string }[];
  eliminations: {
    type: string;
    bordereauNumero: string;
    cedant: string;
    receveur: string;
    vncCedee: string;
    valeurEntree: string;
    marge: string;
    amortissementMarge: string;
    ajustement: Montants;
  }[];
  anomalies: { type: string }[];
  totaux: { cumul: Montants; eliminations: Montants; consolide: Montants };
};

test.afterAll(() => {
  sql(NETTOYAGE);
});

test('consolidation de groupe : conversion, marge interne éliminée, liaison du transfert entrant', async ({
  browser,
}) => {
  sql(NETTOYAGE);
  sql(JEU_DE_DONNEES);
  const daf = await connecter(browser, 'm.ouedraogo');
  const entetes = { 'x-entite-id': PILOTE };

  // 1. Consolidation en XOF au 11/12/2026.
  const rep = await daf.request.get('/api/v1/consolidation-groupe?dateArrete=2026-12-11', {
    headers: entetes,
  });
  expect(rep.status(), await rep.text()).toBe(200);
  const conso = (await rep.json()) as Conso;
  expect(conso.devise).toBe('XOF');
  expect(conso.statut).toBe('COMPLETE');
  expect(conso.horsPerimetre).toEqual([]);
  const filiale = conso.entites.find((e) => e.code === 'FILIALE')!;
  expect(filiale).toMatchObject({
    nombreBiens: 1,
    converti: { brut: '900000', amortissements: '300000', vnc: '600000' },
  });
  const elim = conso.eliminations.find((e) => e.bordereauNumero === 'BTR-E2E-CONSO')!;
  expect(elim).toMatchObject({
    type: 'MARGE_INTERNE',
    cedant: 'PILOTE',
    receveur: 'FILIALE',
    vncCedee: '600000',
    valeurEntree: '900000',
    marge: '300000',
    amortissementMarge: '100000',
    ajustement: { brut: '100000', amortissements: '300000', vnc: '-200000' },
  });
  const somme = (cle: keyof Montants) =>
    conso.entites.reduce((s, e) => s + Number(e.converti?.[cle] ?? 0), 0);
  expect(Number(conso.totaux.cumul.vnc)).toBe(somme('vnc'));
  expect(Number(conso.totaux.consolide.vnc)).toBe(
    Number(conso.totaux.cumul.vnc) + Number(conso.totaux.eliminations.vnc),
  );
  // Le bordereau retour (bien encore chez FILIALE, aucune entrée validée chez PILOTE) n'est ni éliminé ni en anomalie.
  expect(conso.eliminations.some((e) => e.bordereauNumero === 'BTR-E2E-RETOUR')).toBe(false);

  // 2. Conversion en EUR au cours de clôture (parité fixe 655,957).
  const eur = (await (
    await daf.request.get('/api/v1/consolidation-groupe?dateArrete=2026-12-11&devise=EUR', {
      headers: entetes,
    })
  ).json()) as Conso;
  const filialeEur = eur.entites.find((e) => e.code === 'FILIALE')!;
  expect(filialeEur.converti).toEqual({ brut: '1372.04', amortissements: '457.35', vnc: '914.69' });
  expect(filialeEur.origineTaux).not.toBeNull();
  expect(eur.eliminations.find((e) => e.bordereauNumero === 'BTR-E2E-CONSO')!.ajustement.vnc).toBe('-304.90');

  // 3. Arrêté avant le transfert : pas d'élimination, le bien est chez PILOTE.
  const avant = (await (
    await daf.request.get('/api/v1/consolidation-groupe?dateArrete=2026-06-01', { headers: entetes })
  ).json()) as Conso;
  expect(avant.eliminations.some((e) => e.bordereauNumero === 'BTR-E2E-CONSO')).toBe(false);

  // 4. Écran de consolidation.
  await daf.goto('/#/consolidation');
  await expect(daf.getByRole('heading', { name: 'Consolidation de groupe' })).toBeVisible();
  await daf.getByLabel('Date d’arrêté').fill('2026-12-11');
  await daf.getByRole('button', { name: 'Consolider' }).click();
  await expect(daf.getByRole('cell', { name: 'BTR-E2E-CONSO' })).toBeVisible();
  await expect(daf.getByText('Marge interne', { exact: true }).first()).toBeVisible();
  await daf.screenshot({ path: 'test-results/consolidation-groupe.png', fullPage: true });

  // 5. Liaison du transfert entrant au bordereau inter-entités, une seule fois.
  const gestionnaire = await connecter(browser, 'a.bamba');
  const recus = (await (
    await gestionnaire.request.get('/api/v1/pieces-entree/bordereaux-transfert-recus', { headers: entetes })
  ).json()) as { id: string; numero: string; entiteCedanteId: string }[];
  expect(recus.find((b) => b.id === id('c050'))).toMatchObject({
    numero: 'BTR-E2E-RETOUR',
    entiteCedanteId: FILIALE,
  });
  const corps = {
    typePiece: 'BORDEREAU_TRANSFERT_ENTRANT',
    pieceMouvementOrigineId: id('c050'),
    dateReception: '2026-12-11',
    localisationReceptionId: LOCAL,
    devise: 'XOF',
    lignes: [
      {
        categorieId: CATEGORIE,
        libelle: 'Groupe électrogène (retour)',
        quantiteRecue: 1,
        quantiteConforme: 1,
        prixUnitaireHt: '550000',
      },
    ],
  };
  const creer = (cle: string) =>
    gestionnaire.request.post('/api/v1/pieces-entree', {
      headers: { ...entetes, 'content-type': 'application/json', 'idempotency-key': cle },
      data: corps,
    });
  const premiere = await creer(`e2e-conso-${Date.now()}-1`);
  expect(premiere.status(), await premiere.text()).toBe(201);
  expect(await premiere.json()).toMatchObject({
    modeEntree: 'TRANSFERT_ENTRANT',
    pieceMouvementOrigineId: id('c050'),
    entiteCedanteId: FILIALE,
    referenceActe: 'BTR-E2E-RETOUR',
  });
  const seconde = await creer(`e2e-conso-${Date.now()}-2`);
  expect(seconde.status()).toBeGreaterThanOrEqual(400);
  expect(((await seconde.json()) as { code: string }).code).toBe('BORDEREAU_DEJA_REPRIS');
  const apres = (await (
    await gestionnaire.request.get('/api/v1/pieces-entree/bordereaux-transfert-recus', { headers: entetes })
  ).json()) as { id: string }[];
  expect(apres.some((b) => b.id === id('c050'))).toBe(false);
});
