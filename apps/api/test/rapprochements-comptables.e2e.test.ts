import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { PageAmortissementDerogatoire, RapprochementComptable, TacheAsynchrone } from '@sigp/contracts';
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
const EXERCICE = 'a1000000-0000-0000-0000-000000000001';

describe('US-059 / US-060 / E04', () => {
  let application: NestFastifyApplication;
  let base: string;
  let jetonGest: string;
  let jetonDaf: string;

  beforeAll(async () => {
    if (!(await environnementDisponible())) {
      if (process.env['CI']) throw new Error('Keycloak est absent.');
      return;
    }
    jetonGest = await jeton('a.bamba');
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

  it('E04 CSV dotations', async ({ skip }) => {
    if (!base) skip();
    const e04 = await fetch(`${base}/api/v1/rapports/E04?format=csv&exercice=2026&plan=COMPTABLE`, {
      headers: { authorization: `Bearer ${jetonGest}`, 'x-entite-id': ENTITE_PILOTE },
    });
    expect(e04.status, await e04.clone().text()).toBe(200);
    expect(await e04.text()).toContain('categorie;centre_cout;type_plan');
  });

  it('US-060 liste dérogatoires (vide OK)', async ({ skip }) => {
    if (!base) skip();
    const liste = await fetch(`${base}/api/v1/amortissements-derogatoires`, {
      headers: { authorization: `Bearer ${jetonGest}`, 'x-entite-id': ENTITE_PILOTE },
    });
    expect(liste.status, await liste.clone().text()).toBe(200);
    const page = (await liste.json()) as PageAmortissementDerogatoire;
    expect(Array.isArray(page.donnees)).toBe(true);
  });

  it('US-059 rapprochement balance → soumission → validation SoD', async ({ skip }) => {
    if (!base) skip();
    const csv = [
      'compte;solde',
      '14;-2400000.00',
      '23;189000000.00',
      '2441;67610000.00',
      '401;-254210000.00',
    ].join('\n');
    const creation = await fetch(
      `${base}/api/v1/rapprochements-comptables?exerciceId=${EXERCICE}&dateArrete=2026-11-30`,
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${jetonGest}`,
          'x-entite-id': ENTITE_PILOTE,
          'content-type': 'application/json',
          'idempotency-key': randomUUID(),
        },
        body: JSON.stringify({ csv }),
      },
    );
    expect(creation.status, await creation.clone().text()).toBe(202);
    const tache = (await creation.json()) as TacheAsynchrone;
    const id = (tache.resultat as { ressourceId?: string } | undefined)?.ressourceId;
    expect(id).toBeTruthy();

    const detail0 = await fetch(`${base}/api/v1/rapprochements-comptables/${id}`, {
      headers: { authorization: `Bearer ${jetonGest}`, 'x-entite-id': ENTITE_PILOTE },
    });
    expect(detail0.status).toBe(200);
    let rap = (await detail0.json()) as RapprochementComptable;
    expect((rap.lignes ?? []).length).toBeGreaterThanOrEqual(1);
    const etag = detail0.headers.get('etag') ?? `"${rap.version}"`;

    const soumission = await fetch(`${base}/api/v1/rapprochements-comptables/${id}/soumission`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${jetonGest}`,
        'x-entite-id': ENTITE_PILOTE,
        'if-match': etag,
      },
    });
    expect(soumission.status, await soumission.clone().text()).toBe(200);
    rap = (await soumission.json()) as RapprochementComptable;
    expect(rap.statut).toBe('SOUMIS');
    const etag2 = soumission.headers.get('etag') ?? `"${rap.version}"`;

    const validation = await fetch(`${base}/api/v1/rapprochements-comptables/${id}/validation`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${jetonDaf}`,
        'x-entite-id': ENTITE_PILOTE,
        'if-match': etag2,
      },
    });
    expect(validation.status, await validation.clone().text()).toBe(200);
    rap = (await validation.json()) as RapprochementComptable;
    expect(rap.statut).toBe('VALIDE');
  });
});
