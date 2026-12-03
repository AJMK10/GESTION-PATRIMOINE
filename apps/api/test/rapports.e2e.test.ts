import 'reflect-metadata';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { DefinitionEtat } from '@sigp/contracts';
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

describe('US-101 : états standards', () => {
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

  it('catalogue puis production E01 et E02 CSV', async ({ skip }) => {
    if (!base) skip();
    const cat = await fetch(`${base}/api/v1/rapports`, {
      headers: { authorization: `Bearer ${jetonGest}`, 'x-entite-id': ENTITE_PILOTE },
    });
    expect(cat.status).toBe(200);
    const etats = (await cat.json()) as DefinitionEtat[];
    expect(etats.some((e) => e.code === 'E01')).toBe(true);
    expect(etats.some((e) => e.code === 'E02')).toBe(true);

    const prod = await fetch(`${base}/api/v1/rapports/E01?format=csv`, {
      headers: { authorization: `Bearer ${jetonGest}`, 'x-entite-id': ENTITE_PILOTE },
    });
    expect(prod.status).toBe(200);
    expect(prod.headers.get('content-type')).toMatch(/text\/csv/);
    const csv = await prod.text();
    expect(csv).toContain('code_bien;libelle;statut');

    const e02 = await fetch(`${base}/api/v1/rapports/E02?format=csv&exercice=2026&plan=COMPTABLE`, {
      headers: { authorization: `Bearer ${jetonGest}`, 'x-entite-id': ENTITE_PILOTE },
    });
    expect(e02.status, await e02.clone().text()).toBe(200);
    expect(await e02.text()).toContain('code_bien;libelle;type_plan');

    const e05 = await fetch(`${base}/api/v1/rapports/E05?format=csv`, {
      headers: { authorization: `Bearer ${jetonGest}`, 'x-entite-id': ENTITE_PILOTE },
    });
    expect(e05.status, await e05.clone().text()).toBe(200);
    expect(await e05.text()).toContain('code_bien;libelle;mode_entree');

    const e06 = await fetch(`${base}/api/v1/rapports/E06?format=csv`, {
      headers: { authorization: `Bearer ${jetonGest}`, 'x-entite-id': ENTITE_PILOTE },
    });
    expect(e06.status, await e06.clone().text()).toBe(200);
    expect(await e06.text()).toContain('code_bien;libelle;execution');

    for (const code of ['E07', 'E08', 'E09', 'E10', 'E16', 'E18'] as const) {
      const r = await fetch(`${base}/api/v1/rapports/${code}?format=csv`, {
        headers: { authorization: `Bearer ${jetonGest}`, 'x-entite-id': ENTITE_PILOTE },
      });
      expect(r.status, await r.clone().text()).toBe(200);
    }
  });
});
