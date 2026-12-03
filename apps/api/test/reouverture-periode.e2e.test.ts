import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { DemandeReouverture, Exercice, PagePeriode, Periode } from '@sigp/contracts';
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

describe('US-058 : réouverture de période', () => {
  let application: NestFastifyApplication;
  let base: string;
  let jetonDaf: string;
  let jetonDpat: string;

  beforeAll(async () => {
    if (!(await environnementDisponible())) {
      if (process.env['CI']) throw new Error('Keycloak est absent.');
      return;
    }
    jetonDaf = await jeton('m.ouedraogo');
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
      ifMatch?: string;
      corps?: unknown;
      cle?: string;
      jeton?: string;
    } = {},
  ): Promise<Response> {
    return fetch(`${base}${chemin}`, {
      method: options.method ?? 'GET',
      headers: {
        authorization: `Bearer ${options.jeton ?? jetonDaf}`,
        'x-entite-id': ENTITE_PILOTE,
        ...(options.ifMatch ? { 'if-match': options.ifMatch } : {}),
        ...(options.corps !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(options.cle ? { 'idempotency-key': options.cle } : {}),
      },
      ...(options.corps !== undefined ? { body: JSON.stringify(options.corps) } : {}),
    });
  }

  it('demande puis valide (SoD) une réouverture → période OUVERTE', async ({ skip }) => {
    if (!base) skip();
    const annee = 2100 + (Date.now() % 40);
    const cree = await appeler('/api/v1/exercices', {
      method: 'POST',
      cle: randomUUID(),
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
    let p1 = ((periodes.donnees as Periode[]) ?? []).find((p) => p.numero === 1)!;
    expect(p1).toBeTruthy();

    const cloture = await appeler(`/api/v1/periodes/${p1.id}/cloture`, {
      method: 'POST',
      ifMatch: `"${p1.version}"`,
    });
    expect(cloture.status).toBe(200);
    p1 = (await cloture.json()) as Periode;
    expect(p1.statut).toBe('CLOTUREE');

    const demandeResp = await appeler(`/api/v1/periodes/${p1.id}/reouvertures`, {
      method: 'POST',
      cle: randomUUID(),
      corps: { motif: 'Facture d’acquisition reçue tardivement' },
    });
    expect(demandeResp.status, await demandeResp.clone().text()).toBe(201);
    let demande = (await demandeResp.json()) as DemandeReouverture;
    expect(demande.statut).toBe('SOUMISE');
    expect(demande.objetType).toBe('PERIODE');

    const sod = await appeler(`/api/v1/reouvertures/${demande.id}/validation`, {
      method: 'POST',
      ifMatch: `"${demande.version}"`,
    });
    expect(sod.status).toBe(403);

    const ok = await appeler(`/api/v1/reouvertures/${demande.id}/validation`, {
      method: 'POST',
      ifMatch: `"${demande.version}"`,
      jeton: jetonDpat,
    });
    expect(ok.status, await ok.clone().text()).toBe(200);
    demande = (await ok.json()) as DemandeReouverture;
    expect(demande.statut).toBe('VALIDEE');
    expect(demande.numero).toMatch(/^ROU-/);

    const apres = (await (await appeler(`/api/v1/exercices/${exercice.id}/periodes`)).json()) as PagePeriode;
    const rouverte = ((apres.donnees as Periode[]) ?? []).find((p) => p.id === p1.id)!;
    expect(rouverte.statut).toBe('OUVERTE');
  });
});
