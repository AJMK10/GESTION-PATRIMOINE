import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { PieceEntree, Probleme } from '@sigp/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module.js';
import { preparer } from '../src/preparer.js';
import { BaseDeDonnees } from '../src/socle/base-de-donnees.service.js';
import { environnementDisponible, jeton } from './jeton-test.js';

process.env['DATABASE_URL'] ??= 'postgres://sigp_api:sigp_api_dev@localhost:5432/sigp';
process.env['VALKEY_URL'] ??= 'redis://localhost:6379';
process.env['OIDC_EMETTEUR'] ??= 'http://localhost:8080/realms/sigp';
process.env['OIDC_CLIENT_ID'] ??= 'sigp-web';
process.env['OIDC_CLIENT_SECRET'] ??= 'sigp-web-dev-secret';
process.env['OIDC_URI_RAPPEL'] ??= 'http://localhost:5173/auth/rappel';

const ENTITE_PILOTE = '20000000-0000-0000-0000-000000000001';
const FOURNISSEUR = '90000000-0000-0000-0000-000000000001';
const PORT = '96000000-0000-0000-0000-000000000003';
const MAG = '80000000-0000-0000-0000-000000000007';
const METHODE_VENALE = 'b1000000-0000-0000-0000-000000000001';

describe('Acquisition : entrées hors achat (US-022)', () => {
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
    options: { method?: string; corps?: unknown; ifMatch?: string; cle?: string; jeton?: string } = {},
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

  it('valide un don en deux étapes, refuse sans méthode, et bloque le crédit-bail', async ({ skip }) => {
    if (!base) skip();
    const s = Date.now().toString().slice(-6);

    const sansMethode = await appeler('/api/v1/pieces-entree', {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        typePiece: 'PV_ACCEPTATION_DON',
        modeEntree: 'DON',
        fournisseurId: FOURNISSEUR,
        dateReception: '2026-11-12',
        localisationReceptionId: MAG,
        devise: 'XOF',
        referenceActe: `DON-${s}`,
        lignes: [
          {
            categorieId: PORT,
            libelle: 'Portable don',
            quantiteRecue: '1',
            quantiteConforme: '1',
            prixUnitaireHt: '1200000',
          },
        ],
      },
    });
    expect(sansMethode.status).toBe(201);
    const brouillon = (await sansMethode.json()) as PieceEntree;
    const refuse = await appeler(`/api/v1/pieces-entree/${brouillon.id}/soumission`, {
      method: 'POST',
      ifMatch: `"${brouillon.version}"`,
    });
    expect(refuse.status).toBe(400);
    expect(((await refuse.json()) as Probleme).detail).toMatch(/méthode d’estimation/i);

    const cree = await appeler('/api/v1/pieces-entree', {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        typePiece: 'PV_ACCEPTATION_DON',
        modeEntree: 'DON',
        fournisseurId: FOURNISSEUR,
        dateReception: '2026-11-12',
        localisationReceptionId: MAG,
        devise: 'XOF',
        referenceActe: `RAPPORT-EST-${s}`,
        methodeEstimationId: METHODE_VENALE,
        dateActe: '2026-11-01',
        lignes: [
          {
            categorieId: PORT,
            libelle: 'Portable donné',
            quantiteRecue: '1',
            quantiteConforme: '1',
            prixUnitaireHt: '1200000',
            numerosSerie: [`SN-DON-${s}`],
          },
        ],
      },
    });
    expect(cree.status, await cree.clone().text()).toBe(201);
    let piece = (await cree.json()) as PieceEntree;
    expect(piece.modeEntree).toBe('DON');

    const soumise = await appeler(`/api/v1/pieces-entree/${piece.id}/soumission`, {
      method: 'POST',
      ifMatch: `"${piece.version}"`,
    });
    expect(soumise.status).toBe(200);
    piece = (await soumise.json()) as PieceEntree;

    const etape1 = await appeler(`/api/v1/pieces-entree/${piece.id}/validation`, {
      method: 'POST',
      ifMatch: `"${piece.version}"`,
      jeton: jetonDpat,
    });
    expect(etape1.status, await etape1.clone().text()).toBe(200);
    piece = (await etape1.json()) as PieceEntree;
    expect(piece.statut).toBe('EN_VALIDATION');

    const etape2 = await appeler(`/api/v1/pieces-entree/${piece.id}/validation`, {
      method: 'POST',
      ifMatch: `"${piece.version}"`,
      jeton: jetonDaf,
    });
    expect(etape2.status, await etape2.clone().text()).toBe(200);
    piece = (await etape2.json()) as PieceEntree;
    expect(piece.statut).toBe('VALIDEE');
    expect(piece.numero).toMatch(/^PEN-/);
    expect(piece.lignes[0]?.biensCreesIds?.length).toBe(1);

    const biens = await application.get(BaseDeDonnees).avecEntites([ENTITE_PILOTE], async (client) => {
      const r = await client.query<{ mode_entree: string; statut: string }>(
        `SELECT mode_entree, statut FROM patrimoine.bien WHERE piece_entree_id = $1`,
        [piece.id],
      );
      return r.rows;
    });
    expect(biens[0]?.mode_entree).toBe('DON');
    expect(biens[0]?.statut).toBe('RECEPTIONNE');

    const mad = await appeler('/api/v1/pieces-entree', {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        typePiece: 'CONVENTION_MISE_A_DISPOSITION',
        fournisseurId: FOURNISSEUR,
        dateReception: '2026-11-15',
        localisationReceptionId: MAG,
        devise: 'XOF',
        referenceActe: `CONV-${s}`,
        lignes: [
          {
            categorieId: PORT,
            libelle: 'Groupe électrogène MAD',
            quantiteRecue: '1',
            quantiteConforme: '1',
            prixUnitaireHt: '500000',
          },
        ],
      },
    });
    expect(mad.status).toBe(201);
    let pieceMad = (await mad.json()) as PieceEntree;
    pieceMad = (await (
      await appeler(`/api/v1/pieces-entree/${pieceMad.id}/soumission`, {
        method: 'POST',
        ifMatch: `"${pieceMad.version}"`,
      })
    ).json()) as PieceEntree;
    const valMad = await appeler(`/api/v1/pieces-entree/${pieceMad.id}/validation`, {
      method: 'POST',
      ifMatch: `"${pieceMad.version}"`,
      jeton: jetonDpat,
    });
    expect(valMad.status, await valMad.clone().text()).toBe(200);
    pieceMad = (await valMad.json()) as PieceEntree;
    expect(pieceMad.statut).toBe('VALIDEE');
    const ecrituresMad = await application.get(BaseDeDonnees).avecEntites([ENTITE_PILOTE], async (client) => {
      const r = await client.query(`SELECT 1 FROM comptabilite.ecriture WHERE source_id = $1`, [pieceMad.id]);
      return r.rowCount ?? 0;
    });
    expect(ecrituresMad).toBe(0);

    const creditBail = await appeler('/api/v1/pieces-entree', {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        typePiece: 'CONTRAT_CREDIT_BAIL',
        fournisseurId: FOURNISSEUR,
        dateReception: '2026-11-20',
        localisationReceptionId: MAG,
        devise: 'XOF',
        referenceActe: `CB-${s}`,
        lignes: [
          {
            categorieId: PORT,
            libelle: 'Crédit-bail',
            quantiteRecue: '1',
            quantiteConforme: '1',
            prixUnitaireHt: '2000000',
          },
        ],
      },
    });
    expect(creditBail.status).toBe(422);
    expect(((await creditBail.json()) as Probleme).code).toBe('PARAMETRES_ENTITE_NON_VALIDES');
  });
});
