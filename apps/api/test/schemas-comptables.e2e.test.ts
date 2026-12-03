import 'reflect-metadata';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { SchemaComptable } from '@sigp/contracts';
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

describe('US-056 : schémas comptables', () => {
  let application: NestFastifyApplication;
  let base: string;
  let jetonGest: string;

  beforeAll(async () => {
    if (!(await environnementDisponible())) {
      if (process.env['CI']) throw new Error('Keycloak est absent.');
      return;
    }
    jetonGest = await jeton('a.bamba');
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

  it('liste et lit le schéma pilote', async ({ skip }) => {
    if (!base) skip();
    const liste = await fetch(`${base}/api/v1/schemas-comptables`, {
      headers: { authorization: `Bearer ${jetonGest}`, 'x-entite-id': ENTITE_PILOTE },
    });
    expect(liste.status, await liste.clone().text()).toBe(200);
    const schemas = (await liste.json()) as SchemaComptable[];
    expect(schemas.length).toBeGreaterThanOrEqual(1);
    const id = schemas[0]!.id;
    const detail = await fetch(`${base}/api/v1/schemas-comptables/${id}`, {
      headers: { authorization: `Bearer ${jetonGest}`, 'x-entite-id': ENTITE_PILOTE },
    });
    expect(detail.status).toBe(200);
    const schema = (await detail.json()) as SchemaComptable;
    expect(schema.id).toBe(id);
    expect(schema.journal).toBeTruthy();
  });
});
