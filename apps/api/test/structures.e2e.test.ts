import 'reflect-metadata';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { PageStructure, Probleme, Structure } from '@sigp/contracts';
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
const STRUCTURE_RACINE = '30000000-0000-0000-0000-000000000001';
const STRUCTURE_DAF = '30000000-0000-0000-0000-000000000003';
const STRUCTURE_DPAT = '30000000-0000-0000-0000-000000000002';

describe('Référentiel : structures (US-010)', () => {
  let application: NestFastifyApplication;
  let base: string;
  let jetonAfo: string;
  let jetonGes: string;

  beforeAll(async () => {
    if (!(await environnementDisponible())) {
      if (process.env['CI']) throw new Error('Keycloak est absent.');
      return;
    }
    jetonAfo = await jeton('f.konate');
    jetonGes = await jeton('a.bamba');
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
    options: {
      method?: string;
      jeton?: string;
      corps?: unknown;
      ifMatch?: string;
      contentType?: string;
    } = {},
  ): Promise<Response> {
    return fetch(`${base}${chemin}`, {
      method: options.method ?? 'GET',
      headers: {
        authorization: `Bearer ${options.jeton ?? jetonAfo}`,
        'x-entite-id': ENTITE_PILOTE,
        ...(options.corps !== undefined ? { 'content-type': options.contentType ?? 'application/json' } : {}),
        ...(options.ifMatch ? { 'if-match': options.ifMatch } : {}),
      },
      ...(options.corps !== undefined ? { body: JSON.stringify(options.corps) } : {}),
    });
  }

  it('crée un service sous la DAF et refuse un code en double', async ({ skip }) => {
    if (!base) skip();
    const code = `CPT${Date.now().toString().slice(-6)}`;
    const creation = await appeler('/api/v1/referentiels/structures', {
      method: 'POST',
      corps: {
        code,
        libelle: 'Comptabilité',
        niveau: 'SERVICE',
        parentId: STRUCTURE_DAF,
        centreCout: 'CC-120',
      },
    });
    expect(creation.status).toBe(201);
    const structure = (await creation.json()) as Structure;
    expect(structure.code).toBe(code);
    expect(structure.centreCout).toBe('CC-120');
    expect(creation.headers.get('etag')).toBe(`"${structure.version}"`);

    const doublon = await appeler('/api/v1/referentiels/structures', {
      method: 'POST',
      corps: { code, libelle: 'Autre', niveau: 'SERVICE', parentId: STRUCTURE_DAF },
    });
    expect(doublon.status).toBe(409);
    expect(((await doublon.json()) as Probleme).code).toBe('DOUBLON');
  });

  it('refuse la création au gestionnaire (structure:gerer réservé à AFO)', async ({ skip }) => {
    if (!base) skip();
    const refuse = await appeler('/api/v1/referentiels/structures', {
      method: 'POST',
      jeton: jetonGes,
      corps: { code: 'X', libelle: 'X', niveau: 'SERVICE', parentId: STRUCTURE_DAF },
    });
    expect(refuse.status).toBe(403);
  });

  it('désactive une feuille et refuse de désactiver un parent encore peuplé', async ({ skip }) => {
    if (!base) skip();
    const code = `TMP${Date.now().toString().slice(-6)}`;
    const creee = (await (
      await appeler('/api/v1/referentiels/structures', {
        method: 'POST',
        corps: { code, libelle: 'Temporaire', niveau: 'SERVICE', parentId: STRUCTURE_DPAT },
      })
    ).json()) as Structure;

    const parentRefuse = await appeler(`/api/v1/referentiels/structures/${STRUCTURE_DPAT}/desactivation`, {
      method: 'POST',
      ifMatch: '"0"',
      corps: { dateEffet: '2026-12-31', motif: 'Fusion dans la DSI' },
    });
    expect(parentRefuse.status).toBe(422);
    expect(((await parentRefuse.json()) as Probleme).code).toBe('TRANSITION_INTERDITE');

    const ok = await appeler(`/api/v1/referentiels/structures/${creee.id}/desactivation`, {
      method: 'POST',
      ifMatch: `"${creee.version}"`,
      corps: { dateEffet: '2026-12-31', motif: 'Fusion dans la DSI' },
    });
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as Structure).statut).toBe('INACTIF');
  });

  it('déplace un service et liste l’arborescence', async ({ skip }) => {
    if (!base) skip();
    const code = `MOV${Date.now().toString().slice(-6)}`;
    const creee = (await (
      await appeler('/api/v1/referentiels/structures', {
        method: 'POST',
        corps: { code, libelle: 'À déplacer', niveau: 'SERVICE', parentId: STRUCTURE_DAF },
      })
    ).json()) as Structure;

    const deplacee = await appeler(`/api/v1/referentiels/structures/${creee.id}/deplacement`, {
      method: 'POST',
      ifMatch: `"${creee.version}"`,
      corps: { nouveauParentId: STRUCTURE_DPAT, dateEffet: '2027-03-01', motif: 'Réorganisation' },
    });
    expect(deplacee.status).toBe(200);
    expect(((await deplacee.json()) as Structure).parentId).toBe(STRUCTURE_DPAT);

    const page = await appeler(`/api/v1/referentiels/structures?parentId=${STRUCTURE_RACINE}&statut=ACTIF`);
    expect(page.status).toBe(200);
    const corps = (await page.json()) as PageStructure;
    expect(corps.total).toBeGreaterThanOrEqual(2);
    const donnees = corps.donnees as Structure[];
    expect(donnees.some((s) => s.code === 'DAF' || s.code === 'DPAT')).toBe(true);
  });
});
