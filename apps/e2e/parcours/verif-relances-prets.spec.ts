import { execFileSync } from 'node:child_process';

import { expect, test, type Browser, type Page } from '@playwright/test';

import { COMPTES, MOT_DE_PASSE_DEMO } from './outils.js';

/**
 * Vérification technique (sans affichage) — matrice de conformité, EF-MVT-03 (prêts, relances
 * automatiques) : un prêt en retard déclenche une relance (notification « cloche ») une fois par
 * jour, idempotente (pas de doublon sur un second déclenchement le même jour) ; un prêt à échéance
 * proche (3 jours) déclenche un rappel ; un prêt déjà rendu n'est jamais relancé.
 * Remise en état en fin de test (conteneur sigp-postgres-1).
 */
const ENTITE = '20000000-0000-0000-0000-000000000001';
const CATEGORIE = 'd007ac6a-4fa3-4f83-8de7-6c4a9073fd57';
const U1 = '50000000-0000-0000-0000-000000000001';
const BIEN_RETARD = 'c1000000-0000-0000-0000-00000000df01';
const BIEN_PROCHE = 'c1000000-0000-0000-0000-00000000df02';
const BIEN_RENDU = 'c1000000-0000-0000-0000-00000000df03';
const PRET_RETARD = 'c1000000-0000-0000-0000-00000000df11';
const PRET_PROCHE = 'c1000000-0000-0000-0000-00000000df12';
const PRET_RENDU = 'c1000000-0000-0000-0000-00000000df13';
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

const BIENS_TEST = `('${BIEN_RETARD}', '${BIEN_PROCHE}', '${BIEN_RENDU}')`;
const PRETS_TEST = `('${PRET_RETARD}', '${PRET_PROCHE}', '${PRET_RENDU}')`;

function nettoyage(): string {
  return `
SET session_replication_role = replica;
DELETE FROM notification.notification WHERE objet_type = 'pret_bien' AND objet_id IN ${PRETS_TEST};
DELETE FROM exploitation.pret_relance WHERE pret_id IN ${PRETS_TEST};
DELETE FROM exploitation.pret_bien WHERE id IN ${PRETS_TEST};
DELETE FROM patrimoine.bien WHERE id IN ${BIENS_TEST};
SET session_replication_role = origin;
`;
}

function seed(): string {
  const bien = (id: string, code: string) =>
    `INSERT INTO patrimoine.bien (id, entite_id, code_bien, libelle, categorie_id, nature, origine_creation, mode_entree,
       regime_detention, statut, date_acquisition, date_mise_en_service, valeur_origine, cree_par)
     VALUES ('${id}', '${ENTITE}', '${code}', 'Ordinateur ${code}', '${CATEGORIE}', 'IMMOBILISATION', 'PIECE_ENTREE',
       'ACHAT', 'PROPRIETE', 'EN_PRET', '2026-01-01', '2026-01-01', 500000, '${U1}');`;
  const pret = (
    id: string,
    bienId: string,
    dateRetour: string,
    statut: string,
    dateRetourReelle: string | null,
  ) =>
    `INSERT INTO exploitation.pret_bien (id, entite_id, numero, bien_id, emprunteur_libelle, date_debut,
       date_retour_prevue, date_retour_reelle, statut, initie_par, cree_par)
     VALUES ('${id}', '${ENTITE}', 'PRT-E2E-${id.slice(-2)}', '${bienId}', 'Agent E2E', '2026-01-01',
       ${dateRetour}, ${dateRetourReelle ? `${dateRetourReelle}` : 'NULL'}, '${statut}', '${U1}', '${U1}');`;
  return `SET session_replication_role = replica;
${bien(BIEN_RETARD, 'E2E-PRET-1')}
${bien(BIEN_PROCHE, 'E2E-PRET-2')}
${bien(BIEN_RENDU, 'E2E-PRET-3')}
${pret(PRET_RETARD, BIEN_RETARD, "(current_date - interval '2 days')::date", 'EN_COURS', null)}
${pret(PRET_PROCHE, BIEN_PROCHE, "(current_date + interval '3 days')::date", 'EN_COURS', null)}
${pret(PRET_RENDU, BIEN_RENDU, "(current_date - interval '5 days')::date", 'RETOURNE', 'current_date')}`;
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

function notificationsPour(pretId: string): string {
  return sql(
    `SELECT type_evenement || ':' || priorite FROM notification.notification
     WHERE objet_type = 'pret_bien' AND objet_id = '${pretId}' ORDER BY type_evenement`,
  );
}

test('relances automatiques des prêts : en retard, à échéance proche, idempotentes (EF-MVT-03)', async ({
  browser,
}) => {
  try {
    sql(nettoyage());
    sql(seed());

    const gestionnaire = await connecter(browser, COMPTES.gestionnaire);

    // 1. Premier déclenchement : le prêt en retard et le prêt à échéance proche sont relancés ;
    //    le prêt déjà rendu ne l'est jamais.
    const premier = await gestionnaire.request.post('/api/v1/prets-biens/relances/executer', {
      headers: entetes,
      data: {},
    });
    expect(premier.status(), await premier.text()).toBe(200);
    const resultatPremier = (await premier.json()) as { envoyees: number };
    expect(resultatPremier.envoyees).toBeGreaterThanOrEqual(2);

    expect(notificationsPour(PRET_RETARD)).toBe('PRET_RETARD:HAUTE');
    expect(notificationsPour(PRET_PROCHE)).toBe('PRET_AVANT_ECHEANCE:NORMALE');
    expect(notificationsPour(PRET_RENDU)).toBe('');

    const nbNotifsRetardApresPremier = Number(
      sql(
        `SELECT count(*) FROM notification.notification WHERE objet_type='pret_bien' AND objet_id='${PRET_RETARD}'`,
      ),
    );

    // 2. Second déclenchement le même jour : idempotent, aucune notification supplémentaire.
    const second = await gestionnaire.request.post('/api/v1/prets-biens/relances/executer', {
      headers: entetes,
      data: {},
    });
    expect(second.status()).toBe(200);
    const resultatSecond = (await second.json()) as { envoyees: number };
    expect(resultatSecond.envoyees).toBe(0);

    const nbNotifsRetardApresSecond = Number(
      sql(
        `SELECT count(*) FROM notification.notification WHERE objet_type='pret_bien' AND objet_id='${PRET_RETARD}'`,
      ),
    );
    expect(nbNotifsRetardApresSecond).toBe(nbNotifsRetardApresPremier);

    expect(
      sql(
        `SELECT count(*) FROM exploitation.pret_relance WHERE pret_id = '${PRET_RETARD}' AND echeance = current_date`,
      ),
    ).toBe('1');
  } finally {
    sql(nettoyage());
  }
});
