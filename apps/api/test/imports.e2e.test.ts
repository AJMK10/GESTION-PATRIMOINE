import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Import, PageAgent, Probleme, RapportImport, Structure, TacheAsynchrone } from '@sigp/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module.js';
import { preparer } from '../src/preparer.js';
import { environnementDisponible, jeton } from './jeton-test.js';

process.env['DATABASE_URL'] ??= 'postgres://sigp_api:sigp_api_dev@localhost:5432/sigp';
process.env['VALKEY_URL'] ??= 'redis://localhost:6379';
process.env['OIDC_EMETTEUR'] ??= 'http://localhost:8080/realms/sigp';
process.env['OIDC_CLIENT_ID'] ??= 'sigp-web';
process.env['OIDC_CLIENT_SECRET'] ??= 'sigp-web-dev-secret';
process.env['OIDC_URI_RAPPEL'] ??= 'http://localhost:5173/auth/rappel';

const ENTITE_PILOTE = '20000000-0000-0000-0000-000000000001';

describe('Référentiel : imports (US-019)', () => {
  let application: NestFastifyApplication;
  let base: string;
  let jetonAfo: string;

  beforeAll(async () => {
    if (!(await environnementDisponible())) {
      if (process.env['CI']) throw new Error('Keycloak est absent.');
      return;
    }
    jetonAfo = await jeton('f.konate');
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
  });

  async function importer(csv: string, mode: 'A_BLANC' | 'DEFINITIF', cle = randomUUID()): Promise<Response> {
    const corps = new FormData();
    corps.append('fichier', new Blob([csv], { type: 'text/csv' }), 'agents.csv');
    corps.append('type', 'AGENTS');
    corps.append('mode', mode);
    return fetch(`${base}/api/v1/imports`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${jetonAfo}`,
        'x-entite-id': ENTITE_PILOTE,
        'idempotency-key': cle,
      },
      body: corps,
    });
  }

  it('contrôle à blanc avec rejets puis charge un fichier propre', async ({ skip }) => {
    if (!base) skip();
    const s = Date.now().toString().slice(-5);
    const structures = await fetch(`${base}/api/v1/referentiels/structures?taille=20&statut=ACTIF`, {
      headers: { authorization: `Bearer ${jetonAfo}`, 'x-entite-id': ENTITE_PILOTE },
    });
    const service = ((await structures.json()) as { donnees: Structure[] }).donnees.find(
      (x) => x.niveau === 'DIRECTION',
    );
    expect(service).toBeTruthy();

    const csvRejets = [
      'matricule;nom;prenoms;codeStructure;fonction',
      `M${s}A;KOUASSI;Aya;INCONNU;Analyste`,
      `M${s}A;DUPONT;Jean;${service!.code};Doublon`,
      `M${s}B;TRAORE;Aminata;${service!.code};Gestionnaire`,
    ].join('\n');

    const blanc = await importer(csvRejets, 'A_BLANC');
    expect(blanc.status).toBe(202);
    const tache = (await blanc.json()) as TacheAsynchrone;
    expect(tache.statut).toBe('TERMINEE');
    expect(tache.type).toBe('IMPORT');

    const suivi = await fetch(`${base}/api/v1/taches-asynchrones/${tache.id}`, {
      headers: { authorization: `Bearer ${jetonAfo}`, 'x-entite-id': ENTITE_PILOTE },
    });
    expect(suivi.status).toBe(200);
    expect(((await suivi.json()) as TacheAsynchrone).statut).toBe('TERMINEE');

    const liste = await fetch(`${base}/api/v1/imports?taille=5`, {
      headers: { authorization: `Bearer ${jetonAfo}`, 'x-entite-id': ENTITE_PILOTE },
    });
    expect(liste.status).toBe(200);
    const page = (await liste.json()) as { donnees: Import[] };
    const lot = page.donnees[0]!;
    expect(lot.statut).toBe('TERMINE_AVEC_REJETS');
    expect(lot.lignesValides).toBe(1);
    expect(lot.lignesRejetees).toBe(2);

    const rapport = await fetch(`${base}/api/v1/imports/${lot.id}/rapport`, {
      headers: { authorization: `Bearer ${jetonAfo}`, 'x-entite-id': ENTITE_PILOTE },
    });
    expect(rapport.status).toBe(200);
    const detail = (await rapport.json()) as RapportImport;
    expect(detail.rejets.length).toBeGreaterThanOrEqual(2);

    const refuse = await importer(csvRejets, 'DEFINITIF');
    expect([400, 422]).toContain(refuse.status);
    expect(((await refuse.json()) as Probleme).detail).toMatch(/rejets/i);

    const csvOk = [
      'matricule;nom;prenoms;codeStructure;fonction',
      `M${s}C;KONE;Ibrahim;${service!.code};Comptable`,
      `M${s}D;OUATTARA;Awa;${service!.code};Assistante`,
    ].join('\n');

    const controle = await importer(csvOk, 'A_BLANC');
    expect(controle.status).toBe(202);
    const lotOkListe = await fetch(`${base}/api/v1/imports?taille=5`, {
      headers: { authorization: `Bearer ${jetonAfo}`, 'x-entite-id': ENTITE_PILOTE },
    });
    const lotOk = ((await lotOkListe.json()) as { donnees: Import[] }).donnees[0]!;
    expect(lotOk.statut).toBe('TERMINE');
    expect(lotOk.lignesValides).toBe(2);

    const charge = await importer(csvOk, 'DEFINITIF');
    expect(charge.status).toBe(202);
    const apres = await fetch(`${base}/api/v1/imports/${lotOk.id}`, {
      headers: { authorization: `Bearer ${jetonAfo}`, 'x-entite-id': ENTITE_PILOTE },
    });
    expect(((await apres.json()) as Import).mode).toBe('DEFINITIF');

    const agents = await fetch(`${base}/api/v1/referentiels/agents?taille=200&q=M${s}`, {
      headers: { authorization: `Bearer ${jetonAfo}`, 'x-entite-id': ENTITE_PILOTE },
    });
    const pageAgents = (await agents.json()) as PageAgent;
    const matricules = ((pageAgents.donnees ?? []) as { matricule: string }[]).map((a) => a.matricule);
    expect(matricules).toContain(`M${s}C`);
    expect(matricules).toContain(`M${s}D`);

    const change = await importer(csvOk + '\n', 'DEFINITIF', randomUUID());
    expect([400, 422]).toContain(change.status);
    expect(((await change.json()) as Probleme).detail).toMatch(/changé|contrôle/i);
  });
});
