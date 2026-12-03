import 'reflect-metadata';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Exercice, PagePeriode, Periode } from '@sigp/contracts';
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

describe('US-058 : clôture de période', () => {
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
    options: { method?: string; ifMatch?: string; corps?: unknown; cle?: string } = {},
  ): Promise<Response> {
    return fetch(`${base}${chemin}`, {
      method: options.method ?? 'GET',
      headers: {
        authorization: `Bearer ${jetonDaf}`,
        'x-entite-id': ENTITE_PILOTE,
        ...(options.ifMatch ? { 'if-match': options.ifMatch } : {}),
        ...(options.corps !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(options.cle ? { 'idempotency-key': options.cle } : {}),
      },
      ...(options.corps !== undefined ? { body: JSON.stringify(options.corps) } : {}),
    });
  }

  it('refuse hors séquence puis clôture la 1re période d’un exercice dédié', async ({ skip }) => {
    if (!base) skip();
    const annee = 2040 + (Date.now() % 50);
    const cree = await appeler('/api/v1/exercices', {
      method: 'POST',
      cle: crypto.randomUUID(),
      corps: {
        code: String(annee),
        dateDebut: `${annee}-01-01`,
        dateFin: `${annee}-12-31`,
      },
    });
    expect(cree.status, await cree.clone().text()).toBe(201);
    const exercice = (await cree.json()) as Exercice;

    const periodes = (await (
      await appeler(`/api/v1/exercices/${exercice.id}/periodes`)
    ).json()) as PagePeriode;
    const donnees = (periodes.donnees as Periode[]) ?? [];
    const p1 = donnees.find((p) => p.numero === 1)!;
    const p2 = donnees.find((p) => p.numero === 2)!;
    expect(p1).toBeTruthy();
    expect(p2).toBeTruthy();

    const horsSeq = await appeler(`/api/v1/periodes/${p2.id}/cloture`, {
      method: 'POST',
      ifMatch: `"${p2.version}"`,
    });
    expect(horsSeq.status).toBe(422);

    const ok = await appeler(`/api/v1/periodes/${p1.id}/cloture`, {
      method: 'POST',
      ifMatch: `"${p1.version}"`,
    });
    expect(ok.status, await ok.clone().text()).toBe(200);
    expect(((await ok.json()) as Periode).statut).toBe('CLOTUREE');
  });
});
