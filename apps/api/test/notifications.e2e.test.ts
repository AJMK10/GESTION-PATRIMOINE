import 'reflect-metadata';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Notification, PageNotification, PreferencesNotification, Probleme } from '@sigp/contracts';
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

describe('Notifications (US-095)', () => {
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
    options: { method?: string; corps?: unknown } = {},
  ): Promise<Response> {
    return fetch(`${base}${chemin}`, {
      method: options.method ?? 'GET',
      headers: {
        authorization: `Bearer ${jetonGest}`,
        'x-entite-id': ENTITE_PILOTE,
        ...(options.corps !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      ...(options.corps !== undefined ? { body: JSON.stringify(options.corps) } : {}),
    });
  }

  it('liste, marque une notification lue et enregistre les préférences', async ({ skip }) => {
    if (!base) skip();

    const liste = await appeler('/api/v1/notifications?page=1&taille=50');
    expect(liste.status).toBe(200);
    const page = (await liste.json()) as PageNotification;
    expect(page.total).toBeGreaterThan(0);
    const nonLue = (page.donnees as Notification[]).find((n) => !n.lue);
    expect(nonLue).toBeTruthy();

    const lecture = await appeler(`/api/v1/notifications/${nonLue!.id}/lecture`, {
      method: 'POST',
      corps: {},
    });
    expect(lecture.status).toBe(200);
    const lue = (await lecture.json()) as Notification;
    expect(lue.lue).toBe(true);

    const prefs = await appeler('/api/v1/moi/preferences-notification');
    expect(prefs.status).toBe(200);

    const sauve = await appeler('/api/v1/moi/preferences-notification', {
      method: 'PUT',
      corps: {
        recapitulatifQuotidien: false,
        parType: [
          { type: 'TACHE_A_TRAITER', canaux: ['IN_APP', 'EMAIL'] },
          { type: 'PIECE_VALIDEE', canaux: ['IN_APP'] },
        ],
      } satisfies PreferencesNotification,
    });
    expect(sauve.status).toBe(200);
    const apres = (await sauve.json()) as PreferencesNotification;
    expect(apres.parType?.some((p) => p.type === 'TACHE_A_TRAITER' && p.canaux.includes('IN_APP'))).toBe(
      true,
    );

    const globale = await appeler('/api/v1/notifications/lecture-globale', { method: 'POST', corps: {} });
    expect(globale.status).toBe(204);
  });

  it('refuse sans authentification', async ({ skip }) => {
    if (!base) skip();
    const r = await fetch(`${base}/api/v1/notifications`, {
      headers: { 'x-entite-id': ENTITE_PILOTE },
    });
    expect(r.status).toBe(401);
    const probleme = (await r.json()) as Probleme;
    expect(probleme.status).toBe(401);
  });
});
