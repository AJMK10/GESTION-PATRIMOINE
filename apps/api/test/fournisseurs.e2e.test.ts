import 'reflect-metadata';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Fournisseur, Marque, Modele, Probleme } from '@sigp/contracts';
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

describe('Référentiel : fournisseurs, marques et modèles (US-014)', () => {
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

  it('refuse un NIF en double et fusionne deux marques', async ({ skip }) => {
    if (!base) skip();
    const s = Date.now().toString().slice(-6);
    const nif = `NIF${s}A`;

    const f1 = await appeler('/api/v1/referentiels/fournisseurs', {
      method: 'POST',
      corps: { code: `F${s}`, raisonSociale: `Bureau Plus ${s}`, identifiantFiscal: nif },
    });
    expect(f1.status).toBe(201);
    const fournisseur = (await f1.json()) as Fournisseur;
    expect(fournisseur.identifiantFiscal).toBe(nif);

    const doublonNif = await appeler('/api/v1/referentiels/fournisseurs', {
      method: 'POST',
      corps: { code: `G${s}`, raisonSociale: 'Autre', identifiantFiscal: nif },
    });
    expect(doublonNif.status).toBe(409);
    expect(((await doublonNif.json()) as Probleme).code).toBe('DOUBLON');

    const proche = await appeler('/api/v1/referentiels/fournisseurs', {
      method: 'POST',
      corps: { code: `H${s}`, raisonSociale: `Bureau Plus ${s}` },
    });
    expect(proche.status).toBe(409);
    const problemeProche = (await proche.json()) as Probleme & { confirmationRequise?: boolean };
    expect(problemeProche.confirmationRequise).toBe(true);
    expect(problemeProche.detail).toMatch(/Fournisseur similaire/i);

    const force = await appeler('/api/v1/referentiels/fournisseurs?confirmerSimilaire=true', {
      method: 'POST',
      corps: { code: `H${s}`, raisonSociale: `Bureau Plus ${s}` },
    });
    expect(force.status).toBe(201);

    const m1 = await appeler('/api/v1/referentiels/marques', {
      method: 'POST',
      corps: { libelle: `HP-${s}`, pays: 'US' },
    });
    expect(m1.status).toBe(201);
    const marque = (await m1.json()) as Marque;

    const m2 = await appeler('/api/v1/referentiels/marques', {
      method: 'POST',
      corps: { libelle: `Hewlett-Packard-${s}` },
    });
    expect(m2.status).toBe(201);
    const doublonMarque = (await m2.json()) as Marque;

    const modele = await appeler('/api/v1/referentiels/modeles', {
      method: 'POST',
      corps: { marqueId: doublonMarque.id, libelle: `EliteBook-${s}` },
    });
    expect(modele.status).toBe(201);
    const modeleCree = (await modele.json()) as Modele;
    expect(modeleCree.marqueId).toBe(doublonMarque.id);

    const fusion = await appeler(`/api/v1/referentiels/marques/${marque.id}/fusion`, {
      method: 'POST',
      ifMatch: `"${marque.version}"`,
      corps: { doublonIds: [doublonMarque.id], motif: 'Doublon de libellé commercial' },
    });
    expect(fusion.status).toBe(200);

    const modeleApres = await appeler(`/api/v1/referentiels/modeles/${modeleCree.id}`);
    expect(modeleApres.status).toBe(200);
    expect(((await modeleApres.json()) as Modele).marqueId).toBe(marque.id);

    const marqueAbsorbee = await appeler(`/api/v1/referentiels/marques/${doublonMarque.id}`);
    expect(((await marqueAbsorbee.json()) as Marque).statut).toBe('INACTIF');
  });
});
