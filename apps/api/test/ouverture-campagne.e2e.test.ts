import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { CampagneInventaire, TacheAsynchrone, ZoneInventaire } from '@sigp/contracts';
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
const SITE = '80000000-0000-0000-0000-000000000001';
const BUREAU = '80000000-0000-0000-0000-000000000006';
const AGENT = '40000000-0000-0000-0000-000000000001';
const AGENT_BAMBA = '40000000-0000-0000-0000-000000000002';

describe('US-071 : ouverture campagne inventaire', () => {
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

  async function appeler(
    chemin: string,
    options: {
      method?: string;
      corps?: unknown;
      ifMatch?: string;
      cle?: string;
      jeton?: string;
    } = {},
  ): Promise<Response> {
    return fetch(`${base}${chemin}`, {
      method: options.method ?? 'GET',
      headers: {
        authorization: `Bearer ${options.jeton ?? jetonGest}`,
        'x-entite-id': ENTITE_PILOTE,
        ...(options.corps !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(options.ifMatch ? { 'if-match': options.ifMatch } : {}),
        ...(options.cle ? { 'idempotency-key': options.cle } : {}),
      },
      ...(options.corps !== undefined ? { body: JSON.stringify(options.corps) } : {}),
    });
  }

  it('crée une zone puis ouvre la campagne (SoD DPAT)', async ({ skip }) => {
    if (!base) skip();
    const code = `INV-OUV-${Date.now().toString().slice(-5)}`;
    const cree = await appeler('/api/v1/campagnes-inventaire', {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        code,
        libelle: `Ouverture ${code}`,
        typeCampagne: 'PARTIEL',
        perimetre: { siteIds: [SITE] },
        modeComptage: 'SIMPLE',
        politiqueMouvements: 'AVERTIR',
        dateDebutPrevue: '2026-12-01',
        dateFinPrevue: '2026-12-20',
        membresCommission: [{ agentId: AGENT, role: 'PRESIDENT' }],
      },
    });
    expect(cree.status, await cree.clone().text()).toBe(201);
    let campagne = (await cree.json()) as CampagneInventaire;

    const zone = await appeler(`/api/v1/campagnes-inventaire/${campagne.id}/zones`, {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        code: `Z-${code.slice(-5)}`,
        libelle: 'Zone bureau',
        localisationIds: [BUREAU],
        equipe: {
          chefEquipeAgentId: AGENT_BAMBA,
          inventoristeAgentIds: [AGENT_BAMBA],
        },
      },
    });
    expect(zone.status, await zone.clone().text()).toBe(201);
    const z = (await zone.json()) as ZoneInventaire;
    expect(z.statut).toBe('A_COMPTER');

    const sod = await appeler(`/api/v1/campagnes-inventaire/${campagne.id}/ouverture`, {
      method: 'POST',
      cle: randomUUID(),
      ifMatch: `"${campagne.version}"`,
    });
    expect(sod.status).toBe(403);

    const ouv = await appeler(`/api/v1/campagnes-inventaire/${campagne.id}/ouverture`, {
      method: 'POST',
      cle: randomUUID(),
      ifMatch: `"${campagne.version}"`,
      jeton: jetonDpat,
    });
    expect(ouv.status, await ouv.clone().text()).toBe(202);
    const tache = (await ouv.json()) as TacheAsynchrone;
    expect(tache.statut).toBe('TERMINEE');
    expect(ouv.headers.get('location')).toContain('/api/v1/taches-asynchrones/');

    const lire = await appeler(`/api/v1/campagnes-inventaire/${campagne.id}`);
    campagne = (await lire.json()) as CampagneInventaire;
    expect(campagne.statut).toBe('OUVERTE');
  });
});
