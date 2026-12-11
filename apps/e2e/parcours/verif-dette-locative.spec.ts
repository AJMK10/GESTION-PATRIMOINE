import { execFileSync } from 'node:child_process';

import { expect, test, type Browser, type Page } from '@playwright/test';

import { COMPTES, MOT_DE_PASSE_DEMO } from './outils.js';

/**
 * Vérification technique (sans affichage) — matrice de conformité, ENT-03 (IFRS 16, dette locative) :
 *  - déclaration sur un bien en crédit-bail : reclassement 4011 → 17x (CONSTATATION_DETTE_LOCATIVE) ;
 *  - comptabilisation d'une échéance : D 6762 (intérêt) / D 17x (principal) / C 4011 (loyer) ;
 *  - solde résiduel mis à jour ; refus sur un bien en pleine propriété.
 * Remise en état en fin de test (conteneur sigp-postgres-1).
 */
const ENTITE = '20000000-0000-0000-0000-000000000001';
const CATEGORIE = 'd007ac6a-4fa3-4f83-8de7-6c4a9073fd57';
const FOURNISSEUR = '128258cf-ea7b-41e8-8740-0961a8e1c765';
const U1 = '50000000-0000-0000-0000-000000000001';
const BIEN_CB = 'c1000000-0000-0000-0000-00000000de01';
const BIEN_PLEINE_PROPRIETE = 'c1000000-0000-0000-0000-00000000de02';
const entetes = { 'x-entite-id': ENTITE, 'content-type': 'application/json' };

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

function sqlValeur(requete: string): string {
  return sql(requete).split('\n')[0]!.trim();
}

const BIENS_TEST = `('${BIEN_CB}', '${BIEN_PLEINE_PROPRIETE}')`;

function nettoyage(): string {
  return `
SET session_replication_role = replica;
DELETE FROM comptabilite.ligne_ecriture WHERE ecriture_id IN (SELECT id FROM comptabilite.ecriture WHERE bien_id IN ${BIENS_TEST});
DELETE FROM comptabilite.ecriture WHERE bien_id IN ${BIENS_TEST};
DELETE FROM comptabilite.echeance_locative WHERE dette_id IN (SELECT id FROM comptabilite.dette_locative WHERE bien_id IN ${BIENS_TEST});
DELETE FROM comptabilite.dette_locative WHERE bien_id IN ${BIENS_TEST};
DELETE FROM patrimoine.bien WHERE id IN ${BIENS_TEST};
SET session_replication_role = origin;
`;
}

function biens(): string {
  const ligne = (id: string, code: string, mode: string, regime: string) =>
    `INSERT INTO patrimoine.bien (id, entite_id, code_bien, libelle, categorie_id, nature, origine_creation, mode_entree,
       regime_detention, statut, date_acquisition, date_mise_en_service, valeur_origine, fournisseur_id, cree_par)
     VALUES ('${id}', '${ENTITE}', '${code}', 'Véhicule ${code}', '${CATEGORIE}', 'IMMOBILISATION', 'PIECE_ENTREE',
       '${mode}', '${regime}', 'EN_SERVICE', '2026-02-01', '2026-02-01', 1000000, '${FOURNISSEUR}', '${U1}');`;
  return `SET session_replication_role = replica;
${ligne(BIEN_CB, 'E2E-DL-1', 'CREDIT_BAIL', 'CREDIT_BAIL')}
${ligne(BIEN_PLEINE_PROPRIETE, 'E2E-DL-2', 'ACHAT', 'PROPRIETE')}`;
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

function lignesEcriture(evenement: string, sourceType: string, sourceId: string): string {
  return sql(
    `SELECT string_agg(l.compte || ':' || l.debit || ':' || l.credit, ' ' ORDER BY l.rang)
     FROM comptabilite.ecriture e JOIN comptabilite.ligne_ecriture l ON l.ecriture_id = e.id
     WHERE e.source_type = '${sourceType}' AND e.source_id = '${sourceId}' AND e.evenement_comptable = '${evenement}'`,
  );
}

type Echeance = {
  id: string;
  rang: number;
  loyer: string;
  interet: string;
  principal: string;
  statut: string;
};
type Dette = { id: string; version: number; statut: string; soldeRestant: string; echeances: Echeance[] };

test('dette locative IFRS 16 : déclaration, échéancier, comptabilisation d’une échéance (ENT-03)', async ({
  browser,
}) => {
  let parametreEntiteId: string | null = null;
  try {
    sql(nettoyage());
    sql(biens());

    // 0. L'entité a un compte de dette locative paramétré (aucun écran livré : seedé directement).
    parametreEntiteId = sqlValeur(
      `INSERT INTO referentiel.parametre_entite
         (entite_id, date_effet, compte_dette_locative, statut, initie_par, valide_par, valide_le, cree_par)
       VALUES ('${ENTITE}', '2000-01-01', '1711', 'VALIDE',
               '00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000001', now(),
               '00000000-0000-0000-0000-000000000000')
       RETURNING id`,
    );

    const comptable = await connecter(browser, COMPTES.financiere);

    // 1. Refus sur un bien en pleine propriété (seul le crédit-bail porte une dette locative).
    const refus = await comptable.request.post(`/api/v1/biens/${BIEN_PLEINE_PROPRIETE}/dette-locative`, {
      headers: { ...entetes, 'idempotency-key': `dl-refus-${Date.now()}` },
      data: {
        dateDebut: '2026-02-01',
        dureeMois: 36,
        periodicite: 'MENSUELLE',
        tauxActualisation: '6',
        loyerPeriodique: '30000',
      },
    });
    expect(refus.status()).toBe(422);
    expect(((await refus.json()) as { code: string }).code).toBe('TRANSITION_INTERDITE');

    // 2. Déclaration sur le bien en crédit-bail : reclassement 4011 → 17x, échéancier généré.
    const declaration = await comptable.request.post(`/api/v1/biens/${BIEN_CB}/dette-locative`, {
      headers: { ...entetes, 'idempotency-key': `dl-declare-${Date.now()}` },
      data: {
        dateDebut: '2026-02-01',
        dureeMois: 36,
        periodicite: 'MENSUELLE',
        tauxActualisation: '6',
        loyerPeriodique: '30000',
      },
    });
    expect(declaration.status(), await declaration.text()).toBe(201);
    let dette = (await declaration.json()) as Dette;
    expect(dette.statut).toBe('ACTIVE');
    expect(dette.soldeRestant).toBe('1000000.00');
    expect(dette.echeances).toHaveLength(36);
    expect(dette.echeances[0]!.statut).toBe('A_ECHOIR');

    expect(lignesEcriture('CONSTATATION_DETTE_LOCATIVE', 'DETTE_LOCATIVE', dette.id)).toBe(
      '4011:1000000.00:0.00 1711:0.00:1000000.00',
    );

    // 3. Une seconde déclaration sur le même bien est refusée (dette active unique).
    const doublon = await comptable.request.post(`/api/v1/biens/${BIEN_CB}/dette-locative`, {
      headers: { ...entetes, 'idempotency-key': `dl-doublon-${Date.now()}` },
      data: {
        dateDebut: '2026-02-01',
        dureeMois: 12,
        periodicite: 'MENSUELLE',
        tauxActualisation: '6',
        loyerPeriodique: '30000',
      },
    });
    expect(doublon.status()).toBe(422);

    // 4. Comptabilisation de la première échéance : D 6762 (intérêt) / D 1711 (principal) / C 4011 (loyer).
    const premiere = dette.echeances[0]!;
    const comptabilisation = await comptable.request.post(
      `/api/v1/dettes-locatives/${dette.id}/echeances/${premiere.id}/comptabilisation`,
      { headers: entetes, data: {} },
    );
    expect(comptabilisation.status(), await comptabilisation.text()).toBe(200);
    dette = (await comptabilisation.json()) as Dette;
    const premiereApres = dette.echeances[0]!;
    expect(premiereApres.statut).toBe('COMPTABILISEE');
    expect(dette.soldeRestant).toBe((1_000_000 - Number(premiere.principal)).toFixed(2));

    expect(lignesEcriture('ECHEANCE_LOCATIVE', 'ECHEANCE_LOCATIVE', premiere.id)).toBe(
      `6762:${premiere.interet}:0.00 1711:${premiere.principal}:0.00 4011:0.00:${premiere.loyer}`,
    );

    // 5. Une échéance déjà comptabilisée ne peut pas être rejouée.
    const rejoue = await comptable.request.post(
      `/api/v1/dettes-locatives/${dette.id}/echeances/${premiere.id}/comptabilisation`,
      { headers: entetes, data: {} },
    );
    expect(rejoue.status()).toBe(422);
  } finally {
    sql(nettoyage());
    if (parametreEntiteId) sql(`DELETE FROM referentiel.parametre_entite WHERE id = '${parametreEntiteId}'`);
  }
});
