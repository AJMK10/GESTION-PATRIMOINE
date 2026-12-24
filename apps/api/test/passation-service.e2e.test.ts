import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { MandatComptable, Passation, PvPassation } from '../src/inventaire/passation.types.js';
import { AppModule } from '../src/app.module.js';
import { preparer } from '../src/preparer.js';
import { avecAdmin, ENTITE_PILOTE } from './donnees-essai.js';
import { environnementDisponible, jeton } from './jeton-test.js';

process.env['DATABASE_URL'] ??= 'postgres://sigp_api:sigp_api_dev@localhost:5432/sigp';
process.env['VALKEY_URL'] ??= 'redis://localhost:6379';
process.env['OIDC_EMETTEUR'] ??= 'http://localhost:8080/realms/sigp';
process.env['OIDC_CLIENT_ID'] ??= 'sigp-web';
process.env['OIDC_CLIENT_SECRET'] ??= 'sigp-web-dev-secret';
process.env['OIDC_URI_RAPPEL'] ??= 'http://localhost:5173/auth/rappel';

/** Comptable sortant (gestionnaire : prépare aussi la passation). */
const SORTANT = { login: 'a.bamba', agent: '40000000-0000-0000-0000-000000000002' };
/** Comptable entrant (administrateur fonctionnel : sans droit d'approuver). */
const ENTRANT = { login: 'f.konate', agent: '40000000-0000-0000-0000-000000000005' };
/** Autorité qui approuve (directeur du patrimoine). */
const AUTORITE = { login: 'k.traore', utilisateur: '50000000-0000-0000-0000-000000000001' };
const UTILISATEUR_SORTANT = '50000000-0000-0000-0000-000000000002';

/** Efface les passations et mandats du pilote (données d'essai uniquement, base locale). */
async function effacer(): Promise<void> {
  await avecAdmin(async (db) => {
    await db.query('BEGIN');
    await db.query(`SET LOCAL session_replication_role = replica`);
    const campagnes = await db.query<{ campagne_id: string; pv_document_id: string | null }>(
      `SELECT campagne_id, pv_document_id FROM inventaire.passation_service WHERE entite_id = $1`,
      [ENTITE_PILOTE],
    );
    const ids = campagnes.rows.map((r) => r.campagne_id);
    const documents = campagnes.rows.map((r) => r.pv_document_id).filter((d): d is string => !!d);
    await db.query(`DELETE FROM inventaire.reserve_passation WHERE entite_id = $1`, [ENTITE_PILOTE]);
    await db.query(`DELETE FROM inventaire.passation_service WHERE entite_id = $1`, [ENTITE_PILOTE]);
    await db.query(`DELETE FROM inventaire.comptable_matieres WHERE entite_id = $1`, [ENTITE_PILOTE]);
    for (const table of ['resultat_rapprochement', 'instantane_theorique', 'membre_commission']) {
      await db.query(`DELETE FROM inventaire.${table} WHERE campagne_id = ANY ($1::uuid[])`, [ids]);
    }
    await db.query(`DELETE FROM inventaire.campagne WHERE id = ANY ($1::uuid[])`, [ids]);
    await db.query(`DELETE FROM document.document WHERE id = ANY ($1::uuid[])`, [documents]);
    await db.query(
      `DELETE FROM notification.notification WHERE entite_id = $1 AND objet_type = 'passation_service'`,
      [ENTITE_PILOTE],
    );
    await db.query('COMMIT');
  });
}

/**
 * Passation de service entre comptables-matières (EF-PUB-02, matrice n° 40) : désignation,
 * inventaire contradictoire, bilan, réserves, signatures, approbation par une autorité distincte,
 * PV figé et charge des biens transférée. Chaque étape essaie aussi le raccourci interdit.
 */
describe('Passation de service', () => {
  let application: NestFastifyApplication;
  let base: string;
  const jetons: Record<string, string> = {};
  let passation: Passation;
  /** État d'origine de l'agent entrant (parti dans les données de démo), rétabli à la fin. */
  let agentEntrantAvant: { statut: string; date_depart: Date | null } | undefined;

  beforeAll(async () => {
    if (!(await environnementDisponible())) {
      if (process.env['CI']) throw new Error('Keycloak est absent.');
      return;
    }
    await effacer();
    await avecAdmin(async (db) => {
      const r = await db.query<{ statut: string; date_depart: Date | null }>(
        `SELECT statut, date_depart FROM referentiel.agent WHERE id = $1`,
        [ENTRANT.agent],
      );
      agentEntrantAvant = r.rows[0];
      await db.query(`UPDATE referentiel.agent SET statut = 'ACTIF', date_depart = NULL WHERE id = $1`, [
        ENTRANT.agent,
      ]);
    });
    for (const p of [SORTANT.login, ENTRANT.login, AUTORITE.login]) jetons[p] = await jeton(p);
    application = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter(), {
      logger: false,
    });
    await preparer(application);
    await application.listen(0, '127.0.0.1');
    const adresse = application.getHttpServer().address() as { port: number };
    base = `http://127.0.0.1:${adresse.port}`;
  }, 60_000);

  afterAll(async () => {
    await application?.close();
    if (base) await effacer();
    if (agentEntrantAvant) {
      const avant = agentEntrantAvant;
      await avecAdmin((db) =>
        db.query(`UPDATE referentiel.agent SET statut = $2, date_depart = $3 WHERE id = $1`, [
          ENTRANT.agent,
          avant.statut,
          avant.date_depart,
        ]),
      );
    }
  });

  async function appeler<T = Record<string, unknown>>(
    qui: string,
    chemin: string,
    options: { methode?: string; corps?: unknown; version?: number } = {},
  ): Promise<{ statut: number; corps: T; texte: string }> {
    const methode = options.methode ?? (options.corps !== undefined ? 'POST' : 'GET');
    const reponse = await fetch(`${base}${chemin}`, {
      method: methode,
      headers: {
        authorization: `Bearer ${jetons[qui]}`,
        'x-entite-id': ENTITE_PILOTE,
        'idempotency-key': randomUUID(),
        ...(options.version !== undefined ? { 'if-match': `"${options.version}"` } : {}),
        ...(options.corps !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      ...(options.corps !== undefined ? { body: JSON.stringify(options.corps) } : {}),
    });
    const texte = await reponse.text();
    let corps: T = undefined as T;
    try {
      corps = texte ? (JSON.parse(texte) as T) : corps;
    } catch {
      /* CSV */
    }
    return { statut: reponse.status, corps, texte };
  }

  it('désigne le comptable-matières en poste (autorité seulement, un seul à la fois)', async ({ skip }) => {
    if (!base) skip();
    const sansComptable = await appeler(SORTANT.login, '/api/v1/passations', {
      corps: { entrantAgentId: ENTRANT.agent, datePassation: '2026-12-20' },
    });
    expect(sansComptable.statut).toBe(422);

    const corps = {
      agentId: SORTANT.agent,
      datePriseFonction: '2026-01-02',
      acteNomination: 'Arrêté n° 12/2026',
    };
    expect((await appeler(SORTANT.login, '/api/v1/comptables-matieres', { corps })).statut).toBe(403);
    const installe = await appeler<MandatComptable[]>(AUTORITE.login, '/api/v1/comptables-matieres', {
      corps,
    });
    expect(installe.statut, installe.texte).toBe(201);
    expect(installe.corps[0]).toMatchObject({ enPoste: true, origine: 'INSTALLATION' });
    expect(installe.corps[0]!.agent.agentId).toBe(SORTANT.agent);

    const deuxieme = await appeler(AUTORITE.login, '/api/v1/comptables-matieres', {
      corps: { ...corps, agentId: ENTRANT.agent },
    });
    expect(deuxieme.statut).toBe(422);
  });

  it('prépare la passation avec son inventaire contradictoire', async ({ skip }) => {
    if (!base) skip();
    const soiMeme = await appeler(SORTANT.login, '/api/v1/passations', {
      corps: { entrantAgentId: SORTANT.agent, datePassation: '2026-12-20' },
    });
    expect(soiMeme.statut).toBe(400);

    const cree = await appeler<Passation>(SORTANT.login, '/api/v1/passations', {
      corps: {
        entrantAgentId: ENTRANT.agent,
        datePassation: '2026-12-20',
        acteNominationEntrant: 'Arrêté n° 98/2026',
        observations: 'Départ à la retraite du comptable sortant.',
      },
    });
    expect(cree.statut, cree.texte).toBe(201);
    passation = cree.corps;
    expect(passation.numero).toMatch(/^PAS-.+-2026-\d{4}$/);
    expect(passation.statut).toBe('INVENTAIRE');
    expect(passation.campagne.statut).toBe('PREPARATION');

    const campagne = await avecAdmin((db) =>
      db.query<{ type_campagne: string; mode_mouvements: string; membres: string }>(
        `SELECT c.type_campagne, c.mode_mouvements,
                (SELECT string_agg(m.agent_id::text || ':' || m.role, ',' ORDER BY m.agent_id)
                 FROM inventaire.membre_commission m WHERE m.campagne_id = c.id) AS membres
         FROM inventaire.campagne c WHERE c.id = $1`,
        [passation.campagne.id],
      ),
    );
    expect(campagne.rows[0]).toMatchObject({
      type_campagne: 'CONTRADICTOIRE_PASSATION',
      mode_mouvements: 'BLOQUER',
    });
    expect(campagne.rows[0]!.membres).toBe(`${SORTANT.agent}:OBSERVATEUR,${ENTRANT.agent}:OBSERVATEUR`);

    const doublon = await appeler(SORTANT.login, '/api/v1/passations', {
      corps: { entrantAgentId: ENTRANT.agent, datePassation: '2026-12-21' },
    });
    expect(doublon.statut).toBe(422);
    // La cessation du comptable est bloquée tant que la passation est en cours.
    const cessation = await appeler(
      AUTORITE.login,
      `/api/v1/comptables-matieres/${passation.sortant.mandatId}/cessation`,
      {
        corps: { dateCessation: '2026-12-20', motif: 'Essai' },
      },
    );
    expect(cessation.statut).toBe(422);
  });

  it('n’établit le bilan qu’une fois l’inventaire clôturé', async ({ skip }) => {
    if (!base) skip();
    const tropTot = await appeler(SORTANT.login, `/api/v1/passations/${passation.id}/bilan`, {
      corps: {},
      version: passation.version,
    });
    expect(tropTot.statut).toBe(422);
    expect(
      (await appeler(SORTANT.login, `/api/v1/passations/${passation.id}/signature`, { corps: {} })).statut,
    ).toBe(422);

    // Inventaire mené et clôturé (simulé) : 3 biens attendus, 2 conformes, 1 manquant.
    await avecAdmin(async (db) => {
      const biens = await db.query<{
        id: string;
        code_bien: string;
        libelle: string;
        categorie_id: string;
        statut: string;
      }>(
        `SELECT id, code_bien, libelle, categorie_id, statut FROM patrimoine.bien
         WHERE entite_id = $1 AND statut = 'EN_SERVICE' ORDER BY code_bien LIMIT 3`,
        [ENTITE_PILOTE],
      );
      expect(biens.rows).toHaveLength(3);
      for (const [i, b] of biens.rows.entries()) {
        await db.query(
          `INSERT INTO inventaire.instantane_theorique
             (entite_id, campagne_id, bien_id, code_bien, libelle, statut_bien, categorie_id, valeur_brute, cree_par)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            ENTITE_PILOTE,
            passation.campagne.id,
            b.id,
            b.code_bien,
            b.libelle,
            b.statut,
            b.categorie_id,
            100_000 * (i + 1),
            UTILISATEUR_SORTANT,
          ],
        );
        await db.query(
          `INSERT INTO inventaire.resultat_rapprochement (entite_id, campagne_id, bien_id, resultat, cree_par)
           VALUES ($1, $2, $3, $4, $5)`,
          [
            ENTITE_PILOTE,
            passation.campagne.id,
            b.id,
            i === 2 ? 'MANQUANT' : 'CONFORME',
            UTILISATEUR_SORTANT,
          ],
        );
      }
      await db.query(
        `UPDATE inventaire.campagne SET statut = 'CLOTUREE', instantane_pris_le = now(), ouvert_par = $2,
                ouvert_le = now(), valide_par = $2, valide_le = now(), cloture_par = $2, cloture_le = now()
         WHERE id = $1`,
        [passation.campagne.id, AUTORITE.utilisateur],
      );
    });

    const perime = await appeler(SORTANT.login, `/api/v1/passations/${passation.id}/bilan`, {
      corps: {},
      version: passation.version + 7,
    });
    expect(perime.statut).toBe(412);

    const bilan = await appeler<Passation>(SORTANT.login, `/api/v1/passations/${passation.id}/bilan`, {
      corps: {},
      version: passation.version,
    });
    expect(bilan.statut, bilan.texte).toBe(200);
    passation = bilan.corps;
    expect(passation.statut).toBe('A_SIGNER');
    expect(passation.bilan).toMatchObject({
      theoriques: 3,
      valeurTheorique: 600_000,
      conformes: 2,
      manquants: 1,
      valeurManquants: 300_000,
    });
    expect(passation.bilan!.listeManquants).toHaveLength(1);

    // Les deux comptables sont prévenus (pas celui qui a établi le bilan).
    const notes = await avecAdmin((db) =>
      db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM notification.notification
         WHERE objet_type = 'passation_service' AND objet_id = $1 AND type_evenement = 'SIGNATURE_ATTENDUE'
           AND canal = 'APPLICATION'`,
        [passation.id],
      ),
    );
    expect(Number(notes.rows[0]!.n)).toBe(1);
  });

  it('recueille les réserves avant toute signature', async ({ skip }) => {
    if (!base) skip();
    const chemin = `/api/v1/passations/${passation.id}/reserves`;
    const r1 = await appeler<Passation>(SORTANT.login, chemin, {
      corps: { formuleePar: 'ENTRANT', nature: 'DETERIORE', description: 'Écran du poste 3 fissuré.' },
    });
    expect(r1.statut, r1.texte).toBe(201);
    const r2 = await appeler<Passation>(SORTANT.login, chemin, {
      corps: { formuleePar: 'ENTRANT', nature: 'AUTRE', description: 'Réserve saisie par erreur.' },
    });
    expect(r2.corps.reserves).toHaveLength(2);
    const retrait = await appeler<Passation>(SORTANT.login, `${chemin}/${r2.corps.reserves[1]!.id}`, {
      methode: 'DELETE',
    });
    expect(retrait.statut).toBe(200);
    expect(retrait.corps.reserves).toHaveLength(1);
    expect(
      (
        await appeler(SORTANT.login, chemin, {
          corps: { formuleePar: 'X', nature: 'AUTRE', description: 'abc' },
        })
      ).statut,
    ).toBe(400);
  });

  it('fait signer chaque comptable lui-même, sans personne d’autre à sa place', async ({ skip }) => {
    if (!base) skip();
    const signature = `/api/v1/passations/${passation.id}/signature`;
    // L'autorité n'est pas comptable : elle ne signe pas le PV.
    expect((await appeler(AUTORITE.login, signature, { corps: {} })).statut).toBe(403);
    // L'approbation attend les deux signatures.
    const lu = await appeler<Passation>(AUTORITE.login, `/api/v1/passations/${passation.id}`);
    expect(lu.corps.actions.approuver).toBe(false);

    const sortant = await appeler<Passation>(SORTANT.login, signature, { corps: {} });
    expect(sortant.statut, sortant.texte).toBe(200);
    expect(sortant.corps.signatureSortant).toMatchObject({ mode: 'COMPTE' });
    expect((await appeler(SORTANT.login, signature, { corps: {} })).statut).toBe(422);
    // Une fois signé, les réserves sont figées.
    const tard = await appeler(SORTANT.login, `/api/v1/passations/${passation.id}/reserves`, {
      corps: { formuleePar: 'SORTANT', nature: 'AUTRE', description: 'Trop tard.' },
    });
    expect(tard.statut).toBe(422);
    // Un comptable ne constate pas la signature papier de l'autre.
    const papier = await appeler(SORTANT.login, `/api/v1/passations/${passation.id}/signature-papier`, {
      corps: { qualite: 'ENTRANT', reference: 'Classeur 4, pièce 12' },
    });
    expect(papier.statut).toBe(403);

    const miennes = await appeler<Passation[]>(ENTRANT.login, '/api/v1/passations/miennes');
    expect(miennes.corps.map((p) => p.id)).toContain(passation.id);
    expect(miennes.corps.find((p) => p.id === passation.id)!.actions.signerComme).toBe('ENTRANT');
    const entrant = await appeler<Passation>(ENTRANT.login, signature, { corps: {} });
    expect(entrant.statut, entrant.texte).toBe(200);
    passation = entrant.corps;
  });

  it('fait approuver par une autorité distincte, puis transfère la charge des biens', async ({ skip }) => {
    if (!base) skip();
    const approbation = `/api/v1/passations/${passation.id}/approbation`;
    // L'entrant n'a pas le droit d'approuver ; le sortant non plus.
    expect(
      (await appeler(ENTRANT.login, approbation, { corps: {}, version: passation.version })).statut,
    ).toBe(403);
    expect(
      (await appeler(SORTANT.login, approbation, { corps: {}, version: passation.version })).statut,
    ).toBe(403);

    const projet = await appeler<PvPassation>(AUTORITE.login, `/api/v1/passations/${passation.id}/pv`);
    expect(projet.corps.definitif).toBe(false);
    expect(projet.corps.html).toContain('PROJET');

    const ok = await appeler<Passation>(AUTORITE.login, approbation, {
      corps: {},
      version: passation.version,
    });
    expect(ok.statut, ok.texte).toBe(200);
    expect(ok.corps.statut).toBe('APPROUVEE');
    expect(ok.corps.pvEmpreinte).toMatch(/^[0-9a-f]{64}$/);

    const mandats = await appeler<MandatComptable[]>(AUTORITE.login, '/api/v1/comptables-matieres');
    const enPoste = mandats.corps.filter((m) => m.enPoste);
    expect(enPoste).toHaveLength(1);
    expect(enPoste[0]).toMatchObject({
      origine: 'PASSATION',
      passationId: passation.id,
      datePriseFonction: '2026-12-20',
    });
    expect(enPoste[0]!.agent.agentId).toBe(ENTRANT.agent);
    const ancien = mandats.corps.find((m) => m.agent.agentId === SORTANT.agent)!;
    expect(ancien.dateCessation).toBe('2026-12-20');

    const pv = await appeler<PvPassation>(SORTANT.login, `/api/v1/passations/${passation.id}/pv`);
    expect(pv.corps.definitif).toBe(true);
    expect(pv.corps.empreinte).toBe(ok.corps.pvEmpreinte);
    expect(pv.corps.html).not.toContain('PROJET');
    expect(pv.corps.html).toContain('Écran du poste 3 fissuré.');
    expect(pv.corps.html).toContain('Approuvé par');

    // Une passation approuvée ne s'annule plus.
    const annulation = await appeler(SORTANT.login, `/api/v1/passations/${passation.id}/annulation`, {
      corps: { motif: 'Essai' },
    });
    expect(annulation.statut).toBe(422);
  });

  it('porte le comptable-matières sur le compte de gestion E15', async ({ skip }) => {
    if (!base) skip();
    const e15 = await appeler(AUTORITE.login, '/api/v1/rapports/E15?format=csv&exercice=2026');
    expect(e15.statut, e15.texte).toBe(200);
    const [entete, premiere] = e15.texte.split('\n');
    expect(entete).toContain('comptables_matieres');
    expect(premiere).toContain('(du 02/01/2026 au 20/12/2026) puis');
    const e14 = await appeler(AUTORITE.login, '/api/v1/rapports/E14?format=csv');
    expect(e14.texte.split('\n')[0]).toContain('comptable_matieres');
  });
});
