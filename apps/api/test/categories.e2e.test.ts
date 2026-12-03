import 'reflect-metadata';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Categorie, Probleme } from '@sigp/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module.js';
import { preparer } from '../src/preparer.js';
import { BaseDeDonnees } from '../src/socle/base-de-donnees.service.js';
import { IdentiteService } from '../src/socle/identite/identite.service.js';
import { environnementDisponible, jeton } from './jeton-test.js';

process.env['DATABASE_URL'] ??= 'postgres://sigp_api:sigp_api_dev@localhost:5432/sigp';
process.env['VALKEY_URL'] ??= 'redis://localhost:6379';
process.env['OIDC_EMETTEUR'] ??= 'http://localhost:8080/realms/sigp';
process.env['OIDC_CLIENT_ID'] ??= 'sigp-web';
process.env['OIDC_CLIENT_SECRET'] ??= 'sigp-web-dev-secret';
process.env['OIDC_URI_RAPPEL'] ??= 'http://localhost:5173/auth/rappel';

const ENTITE_PILOTE = '20000000-0000-0000-0000-000000000001';

describe('Référentiel : catégories (US-012)', () => {
  let application: NestFastifyApplication;
  let base: string;
  let jetonAfo: string;
  let jetonDaf: string;

  beforeAll(async () => {
    if (!(await environnementDisponible())) {
      if (process.env['CI']) throw new Error('Keycloak est absent.');
      return;
    }
    jetonAfo = await jeton('f.konate');
    jetonDaf = await jeton('m.ouedraogo');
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
    options: { method?: string; jeton?: string; corps?: unknown; ifMatch?: string } = {},
  ): Promise<Response> {
    return fetch(`${base}${chemin}`, {
      method: options.method ?? 'GET',
      headers: {
        authorization: `Bearer ${options.jeton ?? jetonAfo}`,
        'x-entite-id': ENTITE_PILOTE,
        ...(options.corps !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(options.ifMatch ? { 'if-match': options.ifMatch } : {}),
      },
      ...(options.corps !== undefined ? { body: JSON.stringify(options.corps) } : {}),
    });
  }

  it('crée une branche, soumet des paramètres et refuse un compte hors classe 2', async ({ skip }) => {
    if (!base) skip();
    const s = Date.now().toString().slice(-5);
    const famille = (await (
      await appeler('/api/v1/referentiels/categories', {
        method: 'POST',
        corps: {
          code: `M${s}`,
          libelle: 'Matériel informatique',
          niveau: 'FAMILLE',
          typeBien: 'INFORMATIQUE',
          natureParDefaut: 'IMMOBILISATION',
        },
      })
    ).json()) as Categorie;

    const sous = (await (
      await appeler('/api/v1/referentiels/categories', {
        method: 'POST',
        corps: { code: `P${s}`, libelle: 'Postes', niveau: 'SOUS_FAMILLE', parentId: famille.id },
      })
    ).json()) as Categorie;

    const categorie = (await (
      await appeler('/api/v1/referentiels/categories', {
        method: 'POST',
        corps: { code: `O${s}`, libelle: 'Ordinateur portable', niveau: 'CATEGORIE', parentId: sous.id },
      })
    ).json()) as Categorie;
    expect(categorie.statutParametresComptables).toBe('A_SAISIR');
    expect(categorie.utilisable).toBe(false);

    const horsClasse = await appeler(
      `/api/v1/referentiels/categories/${categorie.id}/parametres-comptables`,
      {
        method: 'POST',
        ifMatch: `"${categorie.version}"`,
        corps: {
          seuilImmobilisation: '300000',
          devise: 'XOF',
          compteImmobilisation: '6054',
          planComptable: { methode: 'LINEAIRE', dureeMois: 36 },
        },
      },
    );
    expect(horsClasse.status).toBe(400);

    const soumis = await appeler(`/api/v1/referentiels/categories/${categorie.id}/parametres-comptables`, {
      method: 'POST',
      ifMatch: `"${categorie.version}"`,
      corps: {
        seuilImmobilisation: '300000',
        devise: 'XOF',
        compteImmobilisation: '2441',
        compteAmortissement: '28441',
        compteDotation: '6811',
        planComptable: { methode: 'LINEAIRE', dureeMois: 36 },
        dateEffet: '2026-01-01',
      },
    });
    expect(soumis.status).toBe(200);
    const apres = (await soumis.json()) as Categorie;
    expect(apres.statutParametresComptables).toBe('EN_ATTENTE_VALIDATION');
  });

  it('valide les paramètres par la DAF et refuse l’auto-validation (RG-DRT-01)', async ({ skip }) => {
    if (!base) skip();
    const s = `V${Date.now().toString().slice(-4)}`;
    const famille = (await (
      await appeler('/api/v1/referentiels/categories', {
        method: 'POST',
        corps: {
          code: s,
          libelle: 'Famille validation',
          niveau: 'FAMILLE',
          typeBien: 'MOBILIER',
          natureParDefaut: 'IMMOBILISATION',
        },
      })
    ).json()) as Categorie;

    const soumis = (await (
      await appeler(`/api/v1/referentiels/categories/${famille.id}/parametres-comptables`, {
        method: 'POST',
        ifMatch: `"${famille.version}"`,
        corps: {
          seuilImmobilisation: '100000',
          devise: 'XOF',
          compteImmobilisation: '244',
          compteAmortissement: '2844',
          compteDotation: '6811',
          planComptable: { methode: 'LINEAIRE', dureeMois: 60 },
        },
      })
    ).json()) as Categorie;

    const sansDroit = await appeler(
      `/api/v1/referentiels/categories/${famille.id}/parametres-comptables/validation`,
      {
        method: 'POST',
        ifMatch: `"${soumis.version}"`,
        corps: {},
      },
    );
    expect(sansDroit.status).toBe(403);
    expect(((await sansDroit.json()) as Probleme).code).toBe('ACCES_REFUSE');

    const daf = await application.get(IdentiteService).resoudre('m.ouedraogo');
    await application.get(BaseDeDonnees).avecEntites([ENTITE_PILOTE], async (client) => {
      await client.query(
        `UPDATE referentiel.parametre_comptable_categorie
         SET initie_par = $2 WHERE categorie_id = $1 AND statut = 'SOUMIS'`,
        [famille.id, daf.utilisateurId],
      );
    });
    const sod = await appeler(
      `/api/v1/referentiels/categories/${famille.id}/parametres-comptables/validation`,
      {
        method: 'POST',
        jeton: jetonDaf,
        ifMatch: `"${soumis.version}"`,
        corps: {},
      },
    );
    expect(sod.status).toBe(403);
    expect(((await sod.json()) as Probleme).code).toBe('SEPARATION_DES_TACHES');

    await application.get(BaseDeDonnees).avecEntites([ENTITE_PILOTE], async (client) => {
      await client.query(
        `UPDATE referentiel.parametre_comptable_categorie
         SET initie_par = $2 WHERE categorie_id = $1 AND statut = 'SOUMIS'`,
        [famille.id, (await application.get(IdentiteService).resoudre('f.konate')).utilisateurId],
      );
    });

    const ok = await appeler(
      `/api/v1/referentiels/categories/${famille.id}/parametres-comptables/validation`,
      {
        method: 'POST',
        jeton: jetonDaf,
        ifMatch: `"${soumis.version}"`,
        corps: { commentaire: 'Validé pour le pilote' },
      },
    );
    expect(ok.status).toBe(200);
    const validee = (await ok.json()) as Categorie;
    expect(validee.statutParametresComptables).toBe('VALIDES');
    expect(validee.utilisable).toBe(true);
    expect(validee.parametresComptables?.compteImmobilisation).toBe('244');
  });
});
