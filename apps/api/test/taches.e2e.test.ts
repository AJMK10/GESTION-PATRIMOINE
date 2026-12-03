import 'reflect-metadata';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { PageTache, Tache } from '@sigp/contracts';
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
const TACHE_DEMO = 'c3000000-0000-0000-0000-000000000031';

describe('Tâches / corbeille (US-091)', () => {
  let application: NestFastifyApplication;
  let base: string;
  let jetonDpat: string;

  beforeAll(async () => {
    if (!(await environnementDisponible())) {
      if (process.env['CI']) throw new Error('Keycloak est absent.');
      return;
    }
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
    options: { method?: string; corps?: unknown; ifMatch?: string } = {},
  ): Promise<Response> {
    return fetch(`${base}${chemin}`, {
      method: options.method ?? 'GET',
      headers: {
        authorization: `Bearer ${jetonDpat}`,
        'x-entite-id': ENTITE_PILOTE,
        ...(options.corps !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(options.ifMatch ? { 'if-match': options.ifMatch } : {}),
      },
      ...(options.corps !== undefined ? { body: JSON.stringify(options.corps) } : {}),
    });
  }

  it('liste la corbeille, prend en charge et approuve une tâche démo', async ({ skip }) => {
    if (!base) skip();

    const liste = await appeler('/api/v1/taches?page=1&taille=50');
    expect(liste.status).toBe(200);
    const page = (await liste.json()) as PageTache;
    const enAttente =
      (page.donnees as Tache[]).find((t) => t.statut === 'A_TRAITER') ?? (page.donnees as Tache[])[0];

    // Si la graine démo a déjà été consommée, on lit quand même la fiche si accessible.
    if (!enAttente) {
      const lecture = await appeler(`/api/v1/taches/${TACHE_DEMO}`);
      // Déjà traitée → 200 ou 404 selon RLS / statut filtré
      expect([200, 404]).toContain(lecture.status);
      return;
    }

    const prise = await appeler(`/api/v1/taches/${enAttente.id}/prise-en-charge`, {
      method: 'POST',
      ifMatch: `"${enAttente.version}"`,
      corps: {},
    });
    expect(prise.status).toBe(200);
    const priseOk = (await prise.json()) as Tache;
    expect(priseOk.id).toBe(enAttente.id);

    const approbation = await appeler(`/api/v1/taches/${priseOk.id}/approbation`, {
      method: 'POST',
      ifMatch: `"${priseOk.version}"`,
      corps: {},
    });
    expect(approbation.status).toBe(200);
    const decidee = (await approbation.json()) as Tache;
    expect(decidee.statut).toBe('APPROUVEE');
  });
});
