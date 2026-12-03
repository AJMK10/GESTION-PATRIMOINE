import 'reflect-metadata';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Contrat, Fournisseur, Probleme } from '@sigp/contracts';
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

describe('Référentiel : contrats (US-015)', () => {
  let application: NestFastifyApplication;
  let base: string;
  let jetonGestionnaire: string;

  beforeAll(async () => {
    if (!(await environnementDisponible())) {
      if (process.env['CI']) throw new Error('Keycloak est absent.');
      return;
    }
    jetonGestionnaire = await jeton('a.bamba');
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
    options: { method?: string; corps?: unknown } = {},
  ): Promise<Response> {
    return fetch(`${base}${chemin}`, {
      method: options.method ?? 'GET',
      headers: {
        authorization: `Bearer ${jetonGestionnaire}`,
        'x-entite-id': ENTITE_PILOTE,
        ...(options.corps !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      ...(options.corps !== undefined ? { body: JSON.stringify(options.corps) } : {}),
    });
  }

  it('crée un contrat de maintenance et refuse des dates incohérentes', async ({ skip }) => {
    if (!base) skip();
    const s = Date.now().toString().slice(-6);
    const pageF = await appeler('/api/v1/referentiels/fournisseurs?taille=1&statut=ACTIF');
    expect(pageF.status).toBe(200);
    const fournisseur = ((await pageF.json()) as { donnees: Fournisseur[] }).donnees[0];
    expect(fournisseur).toBeTruthy();

    const refuse = await appeler('/api/v1/contrats', {
      method: 'POST',
      corps: {
        type: 'MAINTENANCE',
        numero: `CTR-${s}-X`,
        fournisseurId: fournisseur!.id,
        dateDebut: '2026-07-01',
        dateFin: '2026-06-30',
        conditions: 'Climatiseurs',
      },
    });
    expect(refuse.status).toBe(400);
    expect(((await refuse.json()) as Probleme).detail).toMatch(/date de fin/i);

    const cree = await appeler('/api/v1/contrats', {
      method: 'POST',
      corps: {
        type: 'MAINTENANCE',
        numero: `CTR-2026-${s}`,
        fournisseurId: fournisseur!.id,
        dateDebut: '2026-01-01',
        dateFin: '2026-12-31',
        conditions: 'Maintenance climatiseurs',
        montant: '1200000.00',
        devise: 'XOF',
      },
    });
    expect(cree.status).toBe(201);
    const contrat = (await cree.json()) as Contrat;
    expect(contrat.numero).toBe(`CTR-2026-${s}`);
    expect(contrat.statut).toBe('EN_COURS');
    expect(contrat.nombreBiens).toBe(0);

    const liste = await appeler('/api/v1/contrats?type=MAINTENANCE&taille=50');
    expect(liste.status).toBe(200);
    const page = (await liste.json()) as { donnees: Contrat[] };
    expect(page.donnees.some((c) => c.id === contrat.id)).toBe(true);
  });
});
