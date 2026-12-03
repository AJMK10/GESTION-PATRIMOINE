import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Exercice, PageExercice, PagePeriode } from '@sigp/contracts';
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

describe('US-050 : exercices et périodes', () => {
  let application: NestFastifyApplication;
  let base: string;
  let jetonDaf: string;

  beforeAll(async () => {
    if (!(await environnementDisponible())) {
      if (process.env['CI']) throw new Error('Keycloak est absent.');
      return;
    }
    jetonDaf = await jeton('m.ouedraogo');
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
    options: { method?: string; corps?: unknown; cle?: string } = {},
  ): Promise<Response> {
    return fetch(`${base}${chemin}`, {
      method: options.method ?? 'GET',
      headers: {
        authorization: `Bearer ${jetonDaf}`,
        'x-entite-id': ENTITE_PILOTE,
        ...(options.corps !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(options.cle ? { 'idempotency-key': options.cle } : {}),
      },
      ...(options.corps !== undefined ? { body: JSON.stringify(options.corps) } : {}),
    });
  }

  it('liste 2026 et crée 2027 avec 12 périodes', async ({ skip }) => {
    if (!base) skip();

    const liste = await appeler('/api/v1/exercices');
    expect(liste.status, await liste.clone().text()).toBe(200);
    const page = (await liste.json()) as PageExercice;
    expect((page.donnees ?? []).some((e) => (e as Exercice).code === '2026')).toBe(true);

    const annee = 2030 + (Date.now() % 50);
    const cree = await appeler('/api/v1/exercices', {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        code: String(annee),
        dateDebut: `${annee}-01-01`,
        dateFin: `${annee}-12-31`,
      },
    });
    expect(cree.status, await cree.clone().text()).toBe(201);
    const exercice = (await cree.json()) as Exercice;
    expect(exercice.code).toBe(String(annee));
    expect(exercice.statut).toBe('OUVERT');
    expect(exercice.nombrePeriodes).toBe(12);

    const periodes = await appeler(`/api/v1/exercices/${exercice.id}/periodes`);
    expect(periodes.status).toBe(200);
    const pageP = (await periodes.json()) as PagePeriode;
    expect((pageP.donnees ?? []).length).toBe(12);
  });
});
