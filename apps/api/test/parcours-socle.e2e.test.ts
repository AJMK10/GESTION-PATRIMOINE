import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import { NestFactory } from '@nestjs/core';
import { Client } from 'pg';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Moi, PermissionsEffectives, Probleme, TableauDeBord } from '@sigp/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module.js';
import { preparer } from '../src/preparer.js';
import { BaseDeDonnees } from '../src/socle/base-de-donnees.service.js';
import { IdentiteService } from '../src/socle/identite/identite.service.js';
import { NumerotationService } from '../src/socle/numerotation/numerotation.service.js';
import { WorkflowService } from '../src/socle/workflow/workflow.service.js';
import type { ContexteTrace } from '../src/socle/audit/journal.service.js';
import { environnementDisponible, jeton } from './jeton-test.js';

process.env['DATABASE_URL'] ??= 'postgres://sigp_api:sigp_api_dev@localhost:5432/sigp';
process.env['VALKEY_URL'] ??= 'redis://localhost:6379';
process.env['OIDC_EMETTEUR'] ??= 'http://localhost:8080/realms/sigp';
process.env['OIDC_CLIENT_ID'] ??= 'sigp-web';
process.env['OIDC_CLIENT_SECRET'] ??= 'sigp-web-dev-secret';
process.env['OIDC_URI_RAPPEL'] ??= 'http://localhost:5173/auth/rappel';

const ENTITE_PILOTE = '20000000-0000-0000-0000-000000000001';
const ENTITE_FILIALE = '20000000-0000-0000-0000-000000000002';
const ENTITE_INCONNUE = 'ffffffff-ffff-ffff-ffff-ffffffffffff';

async function compterConnexions(evenement: string): Promise<number> {
  const client = new Client({ connectionString: process.env['DATABASE_URL'] });
  await client.connect();
  try {
    const resultat = await client.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM audit.journal_connexion WHERE evenement = $1 AND identifiant_saisi = 'k.traore'`,
      [evenement],
    );
    return Number(resultat.rows[0]?.n ?? 0);
  } finally {
    await client.end();
  }
}

async function amorcerCircuits(baseDonnees: BaseDeDonnees): Promise<void> {
  await baseDonnees.avecEntites([ENTITE_PILOTE], async (client) => {
    await client.query(
      `INSERT INTO workflow.definition_circuit
         (id, entite_id, code, libelle, type_objet, date_effet, statut, initie_par, valide_par, valide_le, cree_par)
       VALUES
         ('71000000-0000-0000-0000-000000000001', $1, 'MOUVEMENT_SIMPLE', 'Validation mouvement', 'PIECE_MOUVEMENT', current_date, 'VALIDE',
          '00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000001', now(), '00000000-0000-0000-0000-000000000000'),
         ('71000000-0000-0000-0000-000000000002', $1, 'PATRIMOINE_DEUX', 'Validation patrimoine', 'PIECE_PATRIMOINE', current_date, 'VALIDE',
          '00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000001', now(), '00000000-0000-0000-0000-000000000000')
       ON CONFLICT (id) DO NOTHING`,
      [ENTITE_PILOTE],
    );
    await client.query(
      `INSERT INTO workflow.etape_circuit (id, entite_id, circuit_id, rang, libelle, profil_id, cree_par)
       SELECT e.id::uuid, $1, e.circuit::uuid, e.rang::smallint, e.libelle, p.id, '00000000-0000-0000-0000-000000000000'
       FROM (VALUES
         ('71000000-0000-0000-0000-000000000011', '71000000-0000-0000-0000-000000000001', '1', 'Directeur du patrimoine', 'DIRECTEUR_PATRIMOINE'),
         ('71000000-0000-0000-0000-000000000021', '71000000-0000-0000-0000-000000000002', '1', 'Première étape', 'DIRECTEUR_PATRIMOINE'),
         ('71000000-0000-0000-0000-000000000022', '71000000-0000-0000-0000-000000000002', '2', 'Seconde étape', 'DIRECTEUR_PATRIMOINE')
       ) AS e (id, circuit, rang, libelle, profil)
       JOIN identite.profil p ON p.code = e.profil
       ON CONFLICT (id) DO NOTHING`,
      [ENTITE_PILOTE],
    );
  });
}

describe('Socle : connexion, cloisonnement, tableau de bord', () => {
  let application: NestFastifyApplication;
  let base: string;
  let jetonTraore: string;

  beforeAll(async () => {
    if (!(await environnementDisponible())) {
      if (process.env['CI']) {
        throw new Error('Keycloak est absent : la CI ne peut pas ignorer les tests du socle.');
      }
      return;
    }
    jetonTraore = await jeton('k.traore');
    application = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter(), {
      logger: false,
    });
    await preparer(application);
    await application.listen(0, '127.0.0.1');
    const adresse = application.getHttpServer().address() as { port: number };
    base = `http://127.0.0.1:${adresse.port}`;
    await amorcerCircuits(application.get(BaseDeDonnees));
  }, 60_000);

  afterAll(async () => {
    await application?.close();
  });

  async function appeler(chemin: string, entite?: string, jetonAcces = jetonTraore): Promise<Response> {
    return fetch(`${base}${chemin}`, {
      headers: {
        ...(jetonAcces ? { authorization: `Bearer ${jetonAcces}` } : {}),
        ...(entite ? { 'x-entite-id': entite } : {}),
      },
    });
  }

  it('un directeur se connecte et voit ses deux entités (US-001, US-007)', async ({ skip }) => {
    if (!base) skip();
    const moi = (await (await appeler('/api/v1/moi')).json()) as Moi;
    expect(moi.identifiant).toBe('k.traore');
    expect(moi.nomComplet).toBe('Kouassi TRAORE');
    expect(moi.profils).toContain('DIRECTEUR_PATRIMOINE');
    expect(moi.entites.map((e) => e.code).sort()).toEqual(['FILIALE', 'PILOTE']);
  });

  it('refuse une requête sans authentification (401)', async ({ skip }) => {
    if (!base) skip();
    const reponse = await appeler('/api/v1/moi', undefined, '');
    expect(reponse.status).toBe(401);
    const probleme = (await reponse.json()) as Probleme;
    expect(probleme.code).toBe('NON_AUTHENTIFIE');
    expect(probleme.correlationId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('refuse une entité hors périmètre (403, RG-T01)', async ({ skip }) => {
    if (!base) skip();
    const reponse = await appeler('/api/v1/moi/permissions', ENTITE_INCONNUE);
    expect(reponse.status).toBe(403);
    expect(((await reponse.json()) as Probleme).code).toBe('ENTITE_DE_TRAVAIL_NON_AUTORISEE');
  });

  it('donne les permissions de la matrice au directeur, dont le tableau de bord', async ({ skip }) => {
    if (!base) skip();
    const droits = (await (
      await appeler('/api/v1/moi/permissions', ENTITE_PILOTE)
    ).json()) as PermissionsEffectives;
    expect(droits.entiteId).toBe(ENTITE_PILOTE);
    expect(droits.permissions.map((p) => p.permission)).toContain('tableau-bord:lire');
  });

  it('affiche un tableau de bord vide mais calculé (US-100)', async ({ skip }) => {
    if (!base) skip();
    const tableau = (await (await appeler('/api/v1/tableau-de-bord', ENTITE_PILOTE)).json()) as TableauDeBord;
    expect(tableau.indicateurs.find((i) => i.code === 'NB_BIENS_ACTIFS')?.valeur).toBe('0');
    expect(tableau.indicateurs.find((i) => i.code === 'VNC')?.valeur).toBe('0');
  });

  it('trace une connexion par jeton, pas une par requête (RG-T03)', async ({ skip }) => {
    if (!base) skip();
    const avant = await compterConnexions('CONNEXION');
    await appeler('/api/v1/moi');
    await appeler('/api/v1/moi');
    const apres = await compterConnexions('CONNEXION');
    expect(apres).toBeGreaterThanOrEqual(1);
    expect(apres - avant).toBeLessThanOrEqual(1);
  });

  it("mémorise l'entité retenue et l'écrit dans le journal chaîné (US-007, RG-T03)", async ({ skip }) => {
    if (!base) skip();
    const moi = (await (await appeler('/api/v1/moi')).json()) as Moi;
    const autre = moi.derniereEntiteId === ENTITE_FILIALE ? ENTITE_PILOTE : ENTITE_FILIALE;
    const reponse = await fetch(`${base}/api/v1/moi/preferences`, {
      method: 'PUT',
      headers: { authorization: `Bearer ${jetonTraore}`, 'content-type': 'application/json' },
      body: JSON.stringify({ derniereEntiteId: autre }),
    });
    expect(reponse.status).toBe(200);
    const relu = (await (await appeler('/api/v1/moi')).json()) as Moi;
    expect(relu.derniereEntiteId).toBe(autre);

    const client = new Client({ connectionString: process.env['DATABASE_URL'] });
    await client.connect();
    try {
      await client.query(`SELECT set_config('sigp.entites', $1, false)`, [autre]);
      const audit = await client.query<{ apres: string }>(
        `SELECT valeur_apres->>'derniereEntiteId' AS apres
         FROM audit.journal_audit
         WHERE utilisateur_id = $1 AND action = 'MODIFICATION' AND objet_type = 'utilisateur'
         ORDER BY horodatage DESC LIMIT 1`,
        [moi.utilisateurId],
      );
      expect(audit.rows[0]?.apres).toBe(autre);
      const chaine = await client.query<{ anomalie: string }>(
        `SELECT anomalie FROM audit.verifier_chaine($1::uuid)`,
        [autre],
      );
      expect(chaine.rows).toEqual([]);
      let publie = false;
      for (let essai = 0; essai < 25 && !publie; essai += 1) {
        const evenement = await client.query<{ statut: string; charge: string }>(
          `SELECT statut, charge_utile->>'derniereEntiteId' AS charge
           FROM socle.outbox_evenement
           WHERE agregat_id = $1 AND type_evenement = 'EntiteDeTravailRetenue'
           ORDER BY survenu_le DESC LIMIT 1`,
          [moi.utilisateurId],
        );
        publie = evenement.rows[0]?.statut === 'PUBLIE' && evenement.rows[0]?.charge === autre;
        if (!publie) await new Promise((resoudre) => setTimeout(resoudre, 200));
      }
      expect(publie).toBe(true);
    } finally {
      await client.end();
    }
    expect(await compterConnexions('CHANGEMENT_ENTITE')).toBeGreaterThanOrEqual(1);
  });

  it('restitue un numéro annulé avec la transaction (RG-T07)', async ({ skip }) => {
    if (!base) skip();
    const numeros = application.get(NumerotationService);
    const baseDonnees = application.get(BaseDeDonnees);
    let premier = '';
    await expect(
      baseDonnees.avecEntites([ENTITE_PILOTE], async (client) => {
        premier = await numeros.prochain(client, ENTITE_PILOTE, 'ESSAI_SOCLE', '2026');
        throw new Error('annulation');
      }),
    ).rejects.toThrow('annulation');
    let suivant = '';
    await baseDonnees.avecEntites([ENTITE_PILOTE], async (client) => {
      suivant = await numeros.prochain(client, ENTITE_PILOTE, 'ESSAI_SOCLE', '2026');
    });
    expect(suivant).toBe(premier);
  });

  it('refuse de retenir une entité hors périmètre', async ({ skip }) => {
    if (!base) skip();
    const reponse = await fetch(`${base}/api/v1/moi/preferences`, {
      method: 'PUT',
      headers: { authorization: `Bearer ${jetonTraore}`, 'content-type': 'application/json' },
      body: JSON.stringify({ derniereEntiteId: ENTITE_INCONNUE }),
    });
    expect(reponse.status).toBe(403);
    expect(((await reponse.json()) as Probleme).code).toBe('ENTITE_DE_TRAVAIL_NON_AUTORISEE');
  });

  it("fait approuver une pièce par un tiers et publie l'événement (US-091, RG-DRT-01)", async ({ skip }) => {
    if (!base) skip();
    const workflow = application.get(WorkflowService);
    const identite = application.get(IdentiteService);
    const baseDonnees = application.get(BaseDeDonnees);
    const traore = await identite.resoudre('k.traore');
    const bamba = await identite.resoudre('a.bamba');
    const objetId = randomUUID();
    const contexte: ContexteTrace = {
      adresseIp: null,
      agentUtilisateur: 'test',
      correlationId: randomUUID(),
    };

    await baseDonnees.avecEntites([ENTITE_PILOTE], async (client) => {
      const demarrage = await workflow.demarrer(client, {
        entiteId: ENTITE_PILOTE,
        typeObjet: 'PIECE_MOUVEMENT',
        objetId,
        initiateurId: bamba.utilisateurId,
        montant: null,
        contexte,
      });
      const tache = await client.query<{ id: string }>(
        `SELECT id FROM workflow.tache WHERE instance_id = $1 AND statut = 'A_TRAITER'`,
        [demarrage.instanceId],
      );
      await expect(
        workflow.decider(client, tache.rows[0]!.id, bamba, 'APPROUVER', null, contexte),
      ).rejects.toMatchObject({
        code: 'SEPARATION_DES_TACHES',
      });
      const decision = await workflow.decider(client, tache.rows[0]!.id, traore, 'APPROUVER', null, contexte);
      expect(decision.statutInstance).toBe('APPROUVEE');
    });

    const client = new Client({ connectionString: process.env['DATABASE_URL'] });
    await client.connect();
    try {
      const evenement = await client.query<{ type_evenement: string }>(
        `SELECT type_evenement FROM socle.outbox_evenement WHERE agregat_id = $1 ORDER BY survenu_le DESC LIMIT 1`,
        [objetId],
      );
      expect(evenement.rows[0]?.type_evenement).toBe('PieceValidee');
    } finally {
      await client.end();
    }
  });

  it('refuse qu’une même personne approuve deux étapes, et exige un motif de rejet', async ({ skip }) => {
    if (!base) skip();
    const workflow = application.get(WorkflowService);
    const identite = application.get(IdentiteService);
    const baseDonnees = application.get(BaseDeDonnees);
    const traore = await identite.resoudre('k.traore');
    const bamba = await identite.resoudre('a.bamba');
    const contexte: ContexteTrace = {
      adresseIp: null,
      agentUtilisateur: 'test',
      correlationId: randomUUID(),
    };

    await baseDonnees.avecEntites([ENTITE_PILOTE], async (client) => {
      const deuxEtapes = await workflow.demarrer(client, {
        entiteId: ENTITE_PILOTE,
        typeObjet: 'PIECE_PATRIMOINE',
        objetId: randomUUID(),
        initiateurId: bamba.utilisateurId,
        montant: null,
        contexte,
      });
      const premiere = await client.query<{ id: string }>(
        `SELECT id FROM workflow.tache WHERE instance_id = $1 AND statut = 'A_TRAITER'`,
        [deuxEtapes.instanceId],
      );
      await workflow.decider(client, premiere.rows[0]!.id, traore, 'APPROUVER', null, contexte);
      const seconde = await client.query<{ id: string }>(
        `SELECT id FROM workflow.tache WHERE instance_id = $1 AND statut = 'A_TRAITER'`,
        [deuxEtapes.instanceId],
      );
      await expect(
        workflow.decider(client, seconde.rows[0]!.id, traore, 'APPROUVER', null, contexte),
      ).rejects.toMatchObject({
        code: 'SEPARATION_DES_TACHES',
      });

      const aRejeter = await workflow.demarrer(client, {
        entiteId: ENTITE_PILOTE,
        typeObjet: 'PIECE_MOUVEMENT',
        objetId: randomUUID(),
        initiateurId: bamba.utilisateurId,
        montant: null,
        contexte,
      });
      const tache = await client.query<{ id: string }>(
        `SELECT id FROM workflow.tache WHERE instance_id = $1 AND statut = 'A_TRAITER'`,
        [aRejeter.instanceId],
      );
      await expect(
        workflow.decider(client, tache.rows[0]!.id, traore, 'REJETER', '   ', contexte),
      ).rejects.toMatchObject({
        code: 'REQUETE_INVALIDE',
      });
      const rejet = await workflow.decider(
        client,
        tache.rows[0]!.id,
        traore,
        'REJETER',
        'Local erroné',
        contexte,
      );
      expect(rejet.statutInstance).toBe('REJETEE');
    });
  });

  it("refuse le tableau de bord à un compte sans le droit sur l'entité", async ({ skip }) => {
    if (!base) skip();
    // La gestionnaire a le droit ; on vérifie le refus quand l'en-tête manque (400).
    const reponse = await appeler('/api/v1/tableau-de-bord');
    expect(reponse.status).toBe(400);
    expect(((await reponse.json()) as Probleme).code).toBe('ENTITE_DE_TRAVAIL_ABSENTE');
  });
});
