import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Decompte, ImmobilisationEnCours, PieceEntree, Probleme } from '@sigp/contracts';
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
const PORT = '96000000-0000-0000-0000-000000000003';
const MAG = '80000000-0000-0000-0000-000000000007';
const FOURNISSEUR = '90000000-0000-0000-0000-000000000001';

describe('Patrimoine : immobilisations en cours (US-024)', () => {
  let application: NestFastifyApplication;
  let base: string;
  let jetonGest: string;
  let jetonDpat: string;
  let jetonDaf: string;

  beforeAll(async () => {
    if (!(await environnementDisponible())) {
      if (process.env['CI']) throw new Error('Keycloak est absent.');
      return;
    }
    jetonGest = await jeton('a.bamba');
    jetonDpat = await jeton('k.traore');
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

  it('cumule des décomptes, refuse le dépassement et met en service partiellement', async ({ skip }) => {
    if (!base) skip();
    const s = Date.now().toString().slice(-6);

    const cree = await appeler('/api/v1/immobilisations-en-cours', {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        libelle: `Extension du bâtiment B2 ${s}`,
        categoriePrevueId: PORT,
        dateOuverture: '2026-11-10',
        nature: 'TRAVAUX',
        modeEntreeFiches: 'PRODUCTION_IMMOBILISEE',
        budgetPrevisionnel: '70000000',
      },
    });
    expect(cree.status).toBe(201);
    const iec = (await cree.json()) as ImmobilisationEnCours;
    expect(iec.numero).toMatch(/^IEC-PILOTE-2026-/);
    expect(iec.statut).toBe('OUVERTE');
    expect(iec.coutCumule).toBe('0.00');

    async function decompte(montant: string, facture: string): Promise<Decompte> {
      const r = await appeler(`/api/v1/immobilisations-en-cours/${iec.id}/decomptes`, {
        method: 'POST',
        cle: randomUUID(),
        corps: {
          fournisseurId: FOURNISSEUR,
          numeroFacture: facture,
          dateFacture: '2026-11-15',
          montantHt: montant,
          devise: 'XOF',
        },
      });
      expect(r.status).toBe(201);
      return (await r.json()) as Decompte;
    }

    const d1 = await decompte('40000000', `FAC-${s}-1`);
    const sod = await appeler(`/api/v1/immobilisations-en-cours/${iec.id}/decomptes/${d1.id}/validation`, {
      method: 'POST',
      ifMatch: `"${d1.version}"`,
      jeton: jetonGest,
    });
    expect(sod.status).toBe(403);
    expect(((await sod.json()) as Probleme).code).toBe('SEPARATION_DES_TACHES');

    const v1 = await appeler(`/api/v1/immobilisations-en-cours/${iec.id}/decomptes/${d1.id}/validation`, {
      method: 'POST',
      ifMatch: `"${d1.version}"`,
      jeton: jetonDaf,
    });
    expect(v1.status).toBe(200);
    expect(((await v1.json()) as Decompte).numero).toMatch(/^DIC-PILOTE-2026-/);

    const d2 = await decompte('25000000', `FAC-${s}-2`);
    const v2 = await appeler(`/api/v1/immobilisations-en-cours/${iec.id}/decomptes/${d2.id}/validation`, {
      method: 'POST',
      ifMatch: `"${d2.version}"`,
      jeton: jetonDaf,
    });
    expect(v2.status).toBe(200);

    const lu = await appeler(`/api/v1/immobilisations-en-cours/${iec.id}`);
    expect(lu.status).toBe(200);
    const dossier = (await lu.json()) as ImmobilisationEnCours;
    expect(dossier.coutCumule).toBe('65000000.00');
    expect(dossier.decomptes?.length).toBe(2);

    const trop = await appeler(`/api/v1/immobilisations-en-cours/${iec.id}/mises-en-service`, {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        dateMiseEnService: '2026-12-01',
        biens: [
          {
            libelle: 'Trop',
            categorieId: PORT,
            valeurOrigine: '70000000',
            localisationId: MAG,
            quantite: '1',
          },
        ],
      },
    });
    expect(trop.status).toBe(400);
    expect(((await trop.json()) as Probleme).detail).toMatch(/dépasse le solde/i);

    const mes = await appeler(`/api/v1/immobilisations-en-cours/${iec.id}/mises-en-service`, {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        dateMiseEnService: '2026-12-01',
        biens: [
          {
            libelle: 'Extension B2 — gros œuvre',
            categorieId: PORT,
            valeurOrigine: '50000000',
            localisationId: MAG,
            quantite: '1',
          },
        ],
      },
    });
    expect(mes.status).toBe(201);
    const piece = (await mes.json()) as PieceEntree;
    expect(piece.typePiece).toBe('PV_MISE_EN_SERVICE_IEC');
    expect(piece.statut).toBe('SOUMISE');

    const etape1 = await appeler(
      `/api/v1/immobilisations-en-cours/${iec.id}/mises-en-service/${piece.id}/validation`,
      {
        method: 'POST',
        ifMatch: `"${piece.version}"`,
        jeton: jetonDpat,
      },
    );
    expect(etape1.status).toBe(200);
    const apresDpat = (await etape1.json()) as PieceEntree;
    expect(apresDpat.statut).toBe('EN_VALIDATION');

    const etape2 = await appeler(
      `/api/v1/immobilisations-en-cours/${iec.id}/mises-en-service/${piece.id}/validation`,
      {
        method: 'POST',
        ifMatch: `"${apresDpat.version}"`,
        jeton: jetonDaf,
      },
    );
    expect(etape2.status).toBe(200);
    const apresDaf = (await etape2.json()) as PieceEntree;
    expect(apresDaf.statut).toBe('VALIDEE');
    expect(apresDaf.numero).toMatch(/^PMS-PILOTE-2026-/);
    expect(apresDaf.lignes[0]?.biensCreesIds?.length).toBe(1);

    const final = (await (
      await appeler(`/api/v1/immobilisations-en-cours/${iec.id}`)
    ).json()) as ImmobilisationEnCours;
    expect(final.statut).toBe('PARTIELLEMENT_MISE_EN_SERVICE');
    expect(final.montantMisEnService).toBe('50000000.00');
    expect(final.biensCreesIds?.length).toBe(1);
  });
});
