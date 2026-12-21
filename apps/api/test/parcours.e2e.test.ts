import 'reflect-metadata';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Parcours } from '@sigp/contracts';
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

describe('Parcours de A à Z (tutoriel guidé)', () => {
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

  it('donne l’avancement de chaque étape', async ({ skip }) => {
    if (!base) skip();
    const r = await fetch(`${base}/api/v1/demarrage/parcours`, {
      headers: { authorization: `Bearer ${jetonGest}`, 'x-entite-id': ENTITE_PILOTE },
    });
    const texte = await r.text();
    expect(r.status, texte).toBe(200);
    const p = JSON.parse(texte) as Parcours;
    expect(typeof p.validationSimple).toBe('boolean');
    expect(p.nbLieux).toBeGreaterThan(0);
    expect(p.nbBiens).toBeGreaterThan(0);
    expect(p.nbBiensSansPhoto).toBeLessThanOrEqual(p.nbBiens);
    expect(p.nbBiensNonEtiquetes).toBeLessThanOrEqual(p.nbBiens);
  });
});
