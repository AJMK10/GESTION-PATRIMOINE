import 'reflect-metadata';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Localisation, Probleme } from '@sigp/contracts';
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
const SITE = '80000000-0000-0000-0000-000000000003';
const BATIMENT = '80000000-0000-0000-0000-000000000004';
const LOCAL_DEMO = '80000000-0000-0000-0000-000000000006';

describe('Référentiel : localisations (US-011)', () => {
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

  it('crée un étage puis un local avec QR, et refuse une latitude hors bornes', async ({ skip }) => {
    if (!base) skip();
    const suffixe = Date.now().toString().slice(-6);
    const etage = await appeler('/api/v1/referentiels/localisations', {
      method: 'POST',
      corps: { code: `B2-E${suffixe}`, libelle: 'Étage test', niveau: 'ETAGE', parentId: BATIMENT },
    });
    expect(etage.status).toBe(201);
    const etageCree = (await etage.json()) as Localisation;

    const local = await appeler('/api/v1/referentiels/localisations', {
      method: 'POST',
      corps: {
        code: `B2-${suffixe}`,
        libelle: 'Bureau test',
        niveau: 'LOCAL',
        parentId: etageCree.id,
      },
    });
    expect(local.status).toBe(201);
    const localCree = (await local.json()) as Localisation;
    expect(localCree.identifiantQrLocal).toMatch(/^LOC-/);
    expect(localCree.chemin?.some((c) => c.code === 'SIEGE')).toBe(true);

    const invalide = await appeler('/api/v1/referentiels/localisations', {
      method: 'POST',
      corps: {
        code: `GPS-${suffixe}`,
        libelle: 'Hors bornes',
        niveau: 'SITE',
        parentId: '80000000-0000-0000-0000-000000000002',
        typeSite: 'SIEGE',
        latitude: 95,
      },
    });
    expect(invalide.status).toBe(400);
    expect(((await invalide.json()) as Probleme).detail).toMatch(/latitude/i);
  });

  it('imprime les QR des locaux sous le site', async ({ skip }) => {
    if (!base) skip();
    const pdf = await appeler('/api/v1/referentiels/localisations/etiquettes', {
      method: 'POST',
      corps: { localisationIds: [SITE] },
    });
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get('content-type')).toMatch(/pdf/);
    const octets = Buffer.from(await pdf.arrayBuffer());
    expect(octets.subarray(0, 5).toString('utf8')).toBe('%PDF-');
    expect(octets.toString('utf8')).toContain('LOC-DEMO-B2104');
  });

  it('désactive un local feuille', async ({ skip }) => {
    if (!base) skip();
    const suffixe = Date.now().toString().slice(-5);
    const cree = (await (
      await appeler('/api/v1/referentiels/localisations', {
        method: 'POST',
        corps: { code: `TMP-${suffixe}`, libelle: 'À fermer', niveau: 'LOCAL', parentId: BATIMENT },
      })
    ).json()) as Localisation;

    const parentRefuse = await appeler(`/api/v1/referentiels/localisations/${BATIMENT}/desactivation`, {
      method: 'POST',
      ifMatch: '"0"',
      corps: { dateEffet: '2026-12-31', motif: 'Bâtiment démoli' },
    });
    expect(parentRefuse.status).toBe(422);

    const ok = await appeler(`/api/v1/referentiels/localisations/${cree.id}/desactivation`, {
      method: 'POST',
      ifMatch: `"${cree.version}"`,
      corps: { dateEffet: '2026-12-31', motif: 'Local démoli' },
    });
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as Localisation).statut).toBe('INACTIF');

    const demo = await appeler(`/api/v1/referentiels/localisations/${LOCAL_DEMO}`);
    expect(demo.status).toBe(200);
  });
});
