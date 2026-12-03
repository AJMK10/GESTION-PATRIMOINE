import 'reflect-metadata';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Agent, Probleme, Structure } from '@sigp/contracts';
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

describe('Référentiel : agents (US-017)', () => {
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

  async function appeler(
    chemin: string,
    options: { method?: string; corps?: unknown; ifMatch?: string } = {},
  ): Promise<Response> {
    return fetch(`${base}${chemin}`, {
      method: options.method ?? 'GET',
      headers: {
        authorization: `Bearer ${jetonAfo}`,
        'x-entite-id': ENTITE_PILOTE,
        ...(options.corps !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(options.ifMatch ? { 'if-match': options.ifMatch } : {}),
      },
      ...(options.corps !== undefined ? { body: JSON.stringify(options.corps) } : {}),
    });
  }

  it('crée un agent, refuse un matricule en double et enregistre un départ', async ({ skip }) => {
    if (!base) skip();
    const s = Date.now().toString().slice(-5);
    const structures = await appeler('/api/v1/referentiels/structures?taille=20&statut=ACTIF');
    const service = ((await structures.json()) as { donnees: Structure[] }).donnees.find(
      (x) => x.niveau === 'DIRECTION',
    );
    expect(service).toBeTruthy();

    const cree = await appeler('/api/v1/referentiels/agents', {
      method: 'POST',
      corps: {
        matricule: `M${s}`,
        nom: 'YAO',
        prenoms: 'Kouadio',
        structureId: service!.id,
        fonction: 'Comptable',
      },
    });
    expect(cree.status).toBe(201);
    const agent = (await cree.json()) as Agent;
    expect(agent.matricule).toBe(`M${s}`);
    expect(agent.utilisateurId).toBeNull();
    expect(agent.statut).toBe('ACTIF');

    const doublon = await appeler('/api/v1/referentiels/agents', {
      method: 'POST',
      corps: { matricule: `M${s}`, nom: 'Autre', prenoms: 'Personne', structureId: service!.id },
    });
    expect(doublon.status).toBe(409);
    expect(((await doublon.json()) as Probleme).detail).toMatch(/matricule/i);

    const depart = await appeler(`/api/v1/referentiels/agents/${agent.id}/depart`, {
      method: 'POST',
      ifMatch: `"${agent.version}"`,
      corps: { dateDepart: '2026-12-31', motif: 'Fin de contrat' },
    });
    expect(depart.status).toBe(200);
    expect(((await depart.json()) as Agent).statut).toBe('PARTI');
  });
});
