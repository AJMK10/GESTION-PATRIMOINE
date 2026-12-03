import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { CampagneInventaire, PageCampagneInventaire } from '@sigp/contracts';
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
const AGENT = '40000000-0000-0000-0000-000000000001';

describe('US-070 : campagnes inventaire', () => {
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

  async function appeler(
    chemin: string,
    options: { method?: string; corps?: unknown; cle?: string } = {},
  ): Promise<Response> {
    return fetch(`${base}${chemin}`, {
      method: options.method ?? 'GET',
      headers: {
        authorization: `Bearer ${jetonGest}`,
        'x-entite-id': ENTITE_PILOTE,
        ...(options.corps !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(options.cle ? { 'idempotency-key': options.cle } : {}),
      },
      ...(options.corps !== undefined ? { body: JSON.stringify(options.corps) } : {}),
    });
  }

  it('crée et lit une campagne en PREPARATION', async ({ skip }) => {
    if (!base) skip();
    const code = `INV-${Date.now().toString().slice(-6)}`;
    const cree = await appeler('/api/v1/campagnes-inventaire', {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        code,
        libelle: `Campagne test ${code}`,
        typeCampagne: 'PARTIEL',
        perimetre: { siteIds: [SITE] },
        modeComptage: 'SIMPLE',
        politiqueMouvements: 'AVERTIR',
        dateDebutPrevue: '2026-12-01',
        dateFinPrevue: '2026-12-15',
        membresCommission: [{ agentId: AGENT, role: 'PRESIDENT' }],
      },
    });
    expect(cree.status, await cree.clone().text()).toBe(201);
    const campagne = (await cree.json()) as CampagneInventaire;
    expect(campagne.statut).toBe('PREPARATION');
    expect(campagne.code).toBe(code);
    expect(campagne.perimetre.siteIds).toContain(SITE);

    const lire = await appeler(`/api/v1/campagnes-inventaire/${campagne.id}`);
    expect(lire.status).toBe(200);

    const liste = await appeler('/api/v1/campagnes-inventaire?taille=50');
    expect(liste.status).toBe(200);
    const page = (await liste.json()) as PageCampagneInventaire;
    expect((page.donnees as CampagneInventaire[] | undefined)?.some((c) => c.id === campagne.id)).toBe(true);
  });
});
