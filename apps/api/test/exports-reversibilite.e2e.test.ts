import 'reflect-metadata';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { ExportReversibilite, TacheAsynchrone } from '@sigp/contracts';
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

describe('US-103 : export réversibilité', () => {
  let application: NestFastifyApplication;
  let base: string;
  let jetonGest: string;
  let jetonDpat: string;

  beforeAll(async () => {
    if (!(await environnementDisponible())) {
      if (process.env['CI']) throw new Error('Keycloak est absent.');
      return;
    }
    jetonGest = await jeton('a.bamba');
    jetonDpat = await jeton('k.traore');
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

  it('demande puis approuve (SoD)', async ({ skip }) => {
    if (!base) skip();
    const cle = `exp-rev-${Date.now()}`;
    const creation = await fetch(`${base}/api/v1/exports-reversibilite`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${jetonGest}`,
        'x-entite-id': ENTITE_PILOTE,
        'content-type': 'application/json',
        'idempotency-key': cle,
      },
      body: JSON.stringify({ format: 'CSV_ZIP', inclureDocuments: false }),
    });
    expect(creation.status, await creation.clone().text()).toBe(201);
    const demande = (await creation.json()) as ExportReversibilite;
    expect(demande.statut).toBe('EN_ATTENTE_APPROBATION');

    const lecture = await fetch(`${base}/api/v1/exports-reversibilite/${demande.id}`, {
      headers: { authorization: `Bearer ${jetonGest}`, 'x-entite-id': ENTITE_PILOTE },
    });
    expect(lecture.status).toBe(200);

    const approbation = await fetch(`${base}/api/v1/exports-reversibilite/${demande.id}/approbation`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${jetonDpat}`,
        'x-entite-id': ENTITE_PILOTE,
        'idempotency-key': `${cle}-ok`,
        'if-match': `"${demande.version}"`,
      },
    });
    expect(approbation.status, await approbation.clone().text()).toBe(202);
    const tache = (await approbation.json()) as TacheAsynchrone;
    expect(tache.statut).toBe('TERMINEE');

    const finale = (await (
      await fetch(`${base}/api/v1/exports-reversibilite/${demande.id}`, {
        headers: { authorization: `Bearer ${jetonGest}`, 'x-entite-id': ENTITE_PILOTE },
      })
    ).json()) as ExportReversibilite;
    expect(finale.statut).toBe('TERMINE');
  });
});
