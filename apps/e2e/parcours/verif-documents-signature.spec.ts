import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

import { expect, test, type Browser, type Page } from '@playwright/test';

import { MOT_DE_PASSE_DEMO } from './outils.js';

/**
 * Vérification technique — matrice de conformité :
 *  WKF-04  modèle de PV personnalisé : brouillon contrôlé (contenu actif et variables inconnues
 *          refusés), aperçu, validation par un autre utilisateur (séparation des tâches) ;
 *  WKF-03  signature simple du PV depuis le portail : empreinte du document contrôlée, seul le
 *  MVT-01  détenteur désigné peut signer, signature tracée et PV réimprimable à l'identique.
 * Remise en état : restitution du bien (PV de décharge) et modèle de test retiré.
 */
const ENTITE_DEMO = '20000000-0000-0000-0000-000000000001';
const BIEN = 'eb4e1155-cd1f-45c9-b2ee-50b08d1cc512'; // PILOTE-LAPTOP-2026-000014, en stock, étiqueté
const AGENT_BAMBA = '40000000-0000-0000-0000-000000000002'; // détentrice (compte a.bamba)
const BUREAU = 'af8a26f4-c4d9-4c44-9fd9-7000f0a6b280'; // Local 2 (site KOPA)
const MAG = '58e75e43-9721-4812-bd54-b440388167a1'; // Local 1, emplacement d'origine du bien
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

type Piece = { id: string; statut: string; version: number; numero: string | null; typePiece: string };
type Doc = { empreinte: string; modele: string; signe: boolean; html: string; typeDocument: string };

test('modèle de PV personnalisé et signature simple contrôlée', async ({ browser }) => {
  test.setTimeout(180_000);
  const aujourdhui = new Date().toISOString().slice(0, 10);
  const fonctionnel = await connecter(browser, 'f.konate');
  const dpat = await connecter(browser, 'k.traore');
  const gestionnaire = await connecter(browser, 'a.bamba');
  let modeleId: string | null = null;
  let affecte = false;

  const avancer = async (p: Page, piece: Piece, action: 'soumission' | 'validation'): Promise<Piece> => {
    const r = await p.request.post(`/api/v1/pieces-mouvement/${piece.id}/${action}`, {
      headers: { ...entetes, 'if-match': `"${piece.version}"` },
      data: {},
    });
    expect(r.status(), await r.text()).toBe(200);
    return (await r.json()) as Piece;
  };
  const signer = (p: Page, piece: Piece, corps: Record<string, unknown>) =>
    p.request.post(`/api/v1/pieces-mouvement/${piece.id}/signatures`, {
      headers: { ...entetes, 'idempotency-key': randomUUID() },
      data: corps,
    });

  try {
    // --- WKF-04 : modèle personnalisé ---
    const catalogue = await fonctionnel.request.get('/api/v1/modeles-documents/catalogue', {
      headers: entetes,
    });
    expect(catalogue.status()).toBe(200);
    const { types } = (await catalogue.json()) as { types: { code: string; gabaritStandard: string }[] };
    const standard = types.find((t) => t.code === 'PV_PRISE_EN_CHARGE')!.gabaritStandard;
    const clause = `Clause interne de test ${randomUUID().slice(0, 8)}`;

    const actif = await fonctionnel.request.post('/api/v1/modeles-documents', {
      headers: entetes,
      data: { code: 'PV_PRISE_EN_CHARGE', gabarit: `${standard}<script>alert(1)</script>` },
    });
    expect(actif.status()).toBe(400);
    expect(await actif.text()).toContain('balise active');

    const creation = await fonctionnel.request.post('/api/v1/modeles-documents', {
      headers: entetes,
      data: { code: 'PV_PRISE_EN_CHARGE', gabarit: `${standard}<p class="clause">${clause}</p>` },
    });
    expect(creation.status(), await creation.text()).toBe(201);
    let modele = (await creation.json()) as {
      id: string;
      version: number;
      statut: string;
      numeroVersion: number;
    };
    modeleId = modele.id;
    expect(modele.statut).toBe('BROUILLON');

    const inconnue = await fonctionnel.request.put(`/api/v1/modeles-documents/${modele.id}`, {
      headers: { ...entetes, 'if-match': `"${modele.version}"` },
      data: { gabarit: `${standard}<p>{{piece.inexistante}}</p>` },
    });
    expect(inconnue.status()).toBe(400);
    expect(await inconnue.text()).toContain('piece.inexistante');

    const apercu = await fonctionnel.request.post('/api/v1/modeles-documents/apercu', {
      headers: entetes,
      data: { code: 'PV_PRISE_EN_CHARGE', gabarit: `${standard}<p>${clause}</p>` },
    });
    expect(apercu.status()).toBe(200);
    expect(((await apercu.json()) as { html: string }).html).toContain('Ibrahim Koné');

    const auto = await fonctionnel.request.post(`/api/v1/modeles-documents/${modele.id}/validation`, {
      headers: { ...entetes, 'if-match': `"${modele.version}"` },
      data: {},
    });
    expect(auto.status()).toBe(403); // l'auteur ne valide pas son propre modèle

    const validation = await dpat.request.post(`/api/v1/modeles-documents/${modele.id}/validation`, {
      headers: { ...entetes, 'if-match': `"${modele.version}"` },
      data: {},
    });
    expect(validation.status(), await validation.text()).toBe(200);
    modele = (await validation.json()) as typeof modele;
    expect(modele.statut).toBe('VALIDE');

    // --- MVT-01 / WKF-03 : PV de prise en charge signé par le détenteur ---
    const cree = await gestionnaire.request.post(`/api/v1/biens/${BIEN}/affectations`, {
      headers: { ...entetes, 'idempotency-key': randomUUID() },
      data: {
        typeAffectation: 'INDIVIDUELLE',
        detenteur: { type: 'AGENT', id: AGENT_BAMBA },
        localisationId: BUREAU,
        dateEffet: aujourdhui,
        etatConstate: 'BON',
        modeSignature: 'PORTAIL',
        motif: 'Vérification WKF-03',
      },
    });
    expect(cree.status(), await cree.text()).toBe(201);
    let pv = (await cree.json()) as Piece;
    pv = await avancer(gestionnaire, pv, 'soumission');
    pv = await avancer(dpat, pv, 'validation');
    expect(pv.statut).toBe('VALIDEE');

    const lecture = await dpat.request.get(`/api/v1/pieces-mouvement/${pv.id}/document`, {
      headers: entetes,
    });
    expect(lecture.status(), await lecture.text()).toBe(200);
    const doc = (await lecture.json()) as Doc;
    expect(doc.modele).toBe(`PV_PRISE_EN_CHARGE v${modele.numeroVersion}`);
    expect(doc.empreinte).toMatch(/^[0-9a-f]{64}$/);
    expect(doc.signe).toBe(false);
    expect(doc.html).toContain(clause);
    expect(doc.html).toContain('PILOTE-LAPTOP-2026-000014');
    expect(doc.html).toContain(pv.numero!);

    const usurpation = await signer(dpat, pv, {
      decision: 'SIGNER',
      mode: 'PORTAIL',
      empreinteDocument: doc.empreinte,
      attestationVerification: true,
    });
    expect(usurpation.status()).toBe(403);
    expect(await usurpation.text()).toContain('SIGNATAIRE_NON_AUTORISE');

    const fausse = await signer(gestionnaire, pv, {
      decision: 'SIGNER',
      mode: 'PORTAIL',
      empreinteDocument: 'a'.repeat(64),
      attestationVerification: true,
    });
    expect(fausse.status()).toBe(409);
    expect(await fausse.text()).toContain('DOCUMENT_MODIFIE');

    const signee = await signer(gestionnaire, pv, {
      decision: 'SIGNER',
      mode: 'PORTAIL',
      empreinteDocument: doc.empreinte,
      attestationVerification: true,
    });
    expect(signee.status(), await signee.text()).toBe(200);
    pv = (await signee.json()) as Piece;
    expect(pv.statut).toBe('CLOTUREE');
    affecte = true;

    const trace = sql(
      `SELECT mode_signature || ':' || qualite || ':' || empreinte_signee || ':' || (signataire_utilisateur_id IS NOT NULL)
       FROM document.signature WHERE objet_id = '${pv.id}'`,
    );
    expect(trace).toBe(`SIMPLE_PORTAIL:DETENTEUR:${doc.empreinte}:true`);

    const reimpression = (await (
      await dpat.request.get(`/api/v1/pieces-mouvement/${pv.id}/document`, { headers: entetes })
    ).json()) as Doc;
    expect(reimpression.signe).toBe(true);
    expect(reimpression.empreinte).toBe(doc.empreinte);
    expect(reimpression.html).toContain('Signé par Awa');
    expect(reimpression.html).toContain(clause);
  } finally {
    // Modèle de test retiré (le PV signé garde son contenu figé dans la preuve de signature).
    if (modeleId) sql(`DELETE FROM document.modele_document WHERE id = '${modeleId}'`);
    if (affecte) {
      // Remise en stock : PV de décharge (signature papier recueillie par le gestionnaire).
      const r = await gestionnaire.request.post(`/api/v1/biens/${BIEN}/restitutions`, {
        headers: { ...entetes, 'idempotency-key': randomUUID() },
        data: {
          dateEffet: aujourdhui,
          localisationRetourId: MAG,
          etatConstate: 'BON',
          constat: 'RESTITUE',
          observations: 'Remise en état après vérification WKF-03',
          modeSignature: 'PAPIER_SCANNE',
        },
      });
      expect(r.status(), await r.text()).toBe(201);
      let pvd = (await r.json()) as Piece;
      pvd = await avancer(gestionnaire, pvd, 'soumission');
      pvd = await avancer(dpat, pvd, 'validation');
      const docDecharge = (await (
        await gestionnaire.request.get(`/api/v1/pieces-mouvement/${pvd.id}/document`, { headers: entetes })
      ).json()) as Doc;
      expect(docDecharge.html).toContain('Procès-verbal de décharge');
      expect(docDecharge.modele).toBe('PV_DECHARGE standard');
      const s = await signer(gestionnaire, pvd, {
        decision: 'SIGNER',
        mode: 'PAPIER_SCANNE',
        empreinteDocument: docDecharge.empreinte,
        attestationVerification: true,
      });
      expect(s.status(), await s.text()).toBe(200);
      expect(sql(`SELECT statut FROM patrimoine.bien WHERE id = '${BIEN}'`)).toBe('EN_STOCK');
    }
  }
});
