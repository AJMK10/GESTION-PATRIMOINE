import 'reflect-metadata';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Categorie, DefinitionAttribut, Probleme } from '@sigp/contracts';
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

describe('Référentiel : attributs dynamiques (US-013)', () => {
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
    options: { method?: string; corps?: unknown } = {},
  ): Promise<Response> {
    return fetch(`${base}${chemin}`, {
      method: options.method ?? 'GET',
      headers: {
        authorization: `Bearer ${jetonAfo}`,
        'x-entite-id': ENTITE_PILOTE,
        ...(options.corps !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      ...(options.corps !== undefined ? { body: JSON.stringify(options.corps) } : {}),
    });
  }

  it('ajoute un attribut sur une famille et l’hérite sur la catégorie fille', async ({ skip }) => {
    if (!base) skip();
    const s = Date.now().toString().slice(-5);
    const famille = (await (
      await appeler('/api/v1/referentiels/categories', {
        method: 'POST',
        corps: {
          code: `V${s}`,
          libelle: 'Véhicules',
          niveau: 'FAMILLE',
          typeBien: 'VEHICULE',
          natureParDefaut: 'IMMOBILISATION',
        },
      })
    ).json()) as Categorie;
    const sous = (await (
      await appeler('/api/v1/referentiels/categories', {
        method: 'POST',
        corps: { code: `S${s}`, libelle: 'Service', niveau: 'SOUS_FAMILLE', parentId: famille.id },
      })
    ).json()) as Categorie;
    const categorie = (await (
      await appeler('/api/v1/referentiels/categories', {
        method: 'POST',
        corps: { code: `C${s}`, libelle: 'Berline', niveau: 'CATEGORIE', parentId: sous.id },
      })
    ).json()) as Categorie;

    const cree = await appeler(`/api/v1/referentiels/categories/${sous.id}/attributs`, {
      method: 'POST',
      corps: {
        code: 'numeroChassis',
        libelle: 'Numéro de châssis (VIN)',
        type: 'TEXTE',
        obligatoire: true,
        format: '^[A-HJ-NPR-Z0-9]{17}$',
        filtrable: true,
        ordre: 1,
      },
    });
    expect(cree.status).toBe(201);
    const attribut = (await cree.json()) as DefinitionAttribut;
    expect(attribut.code).toBe('numeroChassis');
    expect(attribut.heritee).toBe(false);

    const surFille = await appeler(`/api/v1/referentiels/categories/${categorie.id}/attributs`);
    expect(surFille.status).toBe(200);
    const liste = (await surFille.json()) as DefinitionAttribut[];
    const herite = liste.find((a) => a.code === 'numeroChassis');
    expect(herite?.heritee).toBe(true);
    expect(herite?.obligatoire).toBe(true);

    const doublon = await appeler(`/api/v1/referentiels/categories/${categorie.id}/attributs`, {
      method: 'POST',
      corps: { code: 'numeroChassis', libelle: 'Doublon', type: 'TEXTE' },
    });
    expect(doublon.status).toBe(409);
    expect(((await doublon.json()) as Probleme).code).toBe('DOUBLON');
  });
});
