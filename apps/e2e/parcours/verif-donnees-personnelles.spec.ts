import { execFileSync } from 'node:child_process';

import { expect, test, type Browser, type Page } from '@playwright/test';

import { MOT_DE_PASSE_DEMO } from './outils.js';

/**
 * Vérification technique — matrice de conformité SEC-07 (ARTCI) :
 * droit d'accès (export), demande de rectification traitée par le correspondant (séparation des
 * tâches, réponse notifiée), durée de conservation et anonymisation d'un agent parti.
 * Remise en état : demandes, notifications et agent de test supprimés.
 */
const ENTITE_DEMO = '20000000-0000-0000-0000-000000000001';
const AGENT_TEST = '4a000000-0000-0000-0000-00000000a907';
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

type Demande = { id: string; statut: string; version: number; reponse: string | null; typeDroit: string };

test('données personnelles : accès, demande traitée, anonymisation', async ({ browser }) => {
  const personne = await connecter(browser, 'a.bamba');
  const dpo = await connecter(browser, 'f.konate');
  let demandeId: string | null = null;
  try {
    // Droit d'accès
    const acces = await personne.request.get('/api/v1/moi/donnees-personnelles', { headers: entetes });
    expect(acces.status(), await acces.text()).toBe(200);
    const donnees = (await acces.json()) as {
      agent: { matricule: string };
      compte: { email: string };
      profils: { code: string }[];
      conservation: { donneesAgentApresDepartMois: number };
    };
    expect(donnees.agent.matricule).toBe('M0002');
    expect(donnees.compte.email).toBe('a.bamba@pilote.example');
    expect(donnees.profils.map((p) => p.code)).toContain('GESTIONNAIRE_PATRIMOINE');
    expect(donnees.conservation.donneesAgentApresDepartMois).toBe(60);

    // Demande de rectification
    const depot = await personne.request.post('/api/v1/moi/demandes-droits', {
      headers: entetes,
      data: {
        typeDroit: 'RECTIFICATION',
        message: 'Ma fonction affichée est erronée (vérification SEC-07).',
      },
    });
    expect(depot.status(), await depot.text()).toBe(201);
    let demande = (await depot.json()) as Demande;
    demandeId = demande.id;
    expect(demande.statut).toBe('RECUE');
    const doublon = await personne.request.post('/api/v1/moi/demandes-droits', {
      headers: entetes,
      data: { typeDroit: 'RECTIFICATION', message: 'Seconde demande identique' },
    });
    expect(doublon.status()).toBe(409);
    expect(
      sql(`SELECT count(*) FROM notification.notification WHERE objet_id = '${demandeId}' AND destinataire_id =
           '50000000-0000-0000-0000-000000000005' AND canal = 'APPLICATION'`),
    ).toBe('1');

    const sansDroit = await personne.request.get('/api/v1/donnees-personnelles/demandes', {
      headers: entetes,
    });
    expect(sansDroit.status()).toBe(403);

    // Traitement par le correspondant
    const liste = (await (
      await dpo.request.get('/api/v1/donnees-personnelles/demandes?ouvertes=true', { headers: entetes })
    ).json()) as Demande[];
    expect(liste.map((d) => d.id)).toContain(demandeId);
    const sansReponse = await dpo.request.post(
      `/api/v1/donnees-personnelles/demandes/${demandeId}/traitement`,
      {
        headers: { ...entetes, 'if-match': `"${demande.version}"` },
        data: { statut: 'TRAITEE' },
      },
    );
    expect(sansReponse.status()).toBe(400);
    const cloture = await dpo.request.post(`/api/v1/donnees-personnelles/demandes/${demandeId}/traitement`, {
      headers: { ...entetes, 'if-match': `"${demande.version}"` },
      data: { statut: 'TRAITEE', reponse: 'Fonction corrigée dans le référentiel des agents.' },
    });
    expect(cloture.status(), await cloture.text()).toBe(200);
    demande = (await cloture.json()) as Demande;
    expect(demande.statut).toBe('TRAITEE');
    const miennes = (await (
      await personne.request.get('/api/v1/moi/demandes-droits', { headers: entetes })
    ).json()) as Demande[];
    expect(miennes.find((d) => d.id === demandeId)?.reponse).toContain('Fonction corrigée');

    // Conservation et anonymisation d'un agent parti depuis plus de 60 mois
    sql(`INSERT INTO referentiel.agent (id, entite_id, matricule, nom, prenoms, structure_id, fonction,
           email_professionnel, telephone_professionnel, statut, date_depart, cree_par)
         SELECT '${AGENT_TEST}', '${ENTITE_DEMO}', 'TEST-SEC07', 'DUPONT', 'Jean', structure_id, 'Comptable',
                'j.dupont@exemple.ci', '0102030405', 'PARTI', DATE '2020-06-30', '00000000-0000-0000-0000-000000000000'
         FROM referentiel.agent WHERE id = '40000000-0000-0000-0000-000000000002'`);
    const echeances = (await (
      await dpo.request.get('/api/v1/donnees-personnelles/echeances', { headers: entetes })
    ).json()) as { agentId: string; blocages: string[] }[];
    const cible = echeances.find((e) => e.agentId === AGENT_TEST);
    expect(cible?.blocages).toEqual([]);
    const bloque = echeances.find((e) => e.agentId === '40000000-0000-0000-0000-000000000001');
    if (bloque) expect(bloque.blocages.join(' ')).toContain('compte de connexion encore actif');

    const anonymise = await dpo.request.post(
      `/api/v1/donnees-personnelles/agents/${AGENT_TEST}/anonymisation`,
      {
        headers: entetes,
        data: { motif: 'Fin de la durée de conservation (vérification SEC-07)' },
      },
    );
    expect(anonymise.status(), await anonymise.text()).toBe(200);
    expect(
      sql(`SELECT nom || '|' || prenoms || '|' || (matricule LIKE 'ANON-%') || '|' || coalesce(email_professionnel, 'null')
           || '|' || coalesce(telephone_professionnel, 'null') || '|' || (anonymise_le IS NOT NULL)
           FROM referentiel.agent WHERE id = '${AGENT_TEST}'`),
    ).toBe('ANONYMISÉ|Agent|true|null|null|true');
    const encore = await dpo.request.post(`/api/v1/donnees-personnelles/agents/${AGENT_TEST}/anonymisation`, {
      headers: entetes,
      data: { motif: 'Seconde tentative' },
    });
    expect(encore.status()).toBe(422);
  } finally {
    if (demandeId) {
      sql(`DELETE FROM notification.notification WHERE objet_id = '${demandeId}'`);
      sql(`DELETE FROM identite.demande_droit_personne WHERE id = '${demandeId}'`);
    }
    sql(`DELETE FROM referentiel.agent WHERE id = '${AGENT_TEST}'`);
  }
});
