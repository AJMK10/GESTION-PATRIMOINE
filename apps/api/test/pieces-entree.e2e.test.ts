import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Commande, PieceEntree, Probleme } from '@sigp/contracts';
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
const FOURNISSEUR = '90000000-0000-0000-0000-000000000001';
const PORT = '96000000-0000-0000-0000-000000000003';
const MAG = '80000000-0000-0000-0000-000000000007';

describe('Acquisition : pièces d’entrée / PV (US-021)', () => {
  let application: NestFastifyApplication;
  let base: string;
  let jetonGest: string;
  let jetonDpat: string;

  beforeAll(async () => {
    if (!(await environnementDisponible())) {
      if (process.env['CI']) throw new Error('Keycloak est absent.');
      return;
    }
    jetonGest = await jeton('a.bamba');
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

  async function commandeOuverte(quantite = '5'): Promise<Commande> {
    const s = Date.now().toString().slice(-6);
    const cree = await appeler('/api/v1/commandes', {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        typeEngagement: 'COMMANDE',
        numero: `BC-PV-${s}`,
        date: '2026-11-02',
        fournisseurId: FOURNISSEUR,
        devise: 'XOF',
        lignes: [
          {
            designation: 'Ordinateur portable',
            categorieId: PORT,
            quantiteCommandee: quantite,
            prixUnitaireHt: '650000',
          },
        ],
      },
    });
    expect(cree.status).toBe(201);
    return (await cree.json()) as Commande;
  }

  it('crée, soumet et valide un PV ; refuse le plafond et la SoD', async ({ skip }) => {
    if (!base) skip();
    const s = Date.now().toString().slice(-8);
    const commande = await commandeOuverte('5');
    const ligneId = commande.lignes[0]!.id;

    const trop = await appeler('/api/v1/pieces-entree', {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        typePiece: 'PV_RECEPTION',
        commandeId: commande.id,
        dateReception: '2026-11-10',
        localisationReceptionId: MAG,
        devise: 'XOF',
        lignes: [
          {
            ligneCommandeId: ligneId,
            categorieId: PORT,
            libelle: 'Ordinateur portable',
            quantiteRecue: '6',
            quantiteConforme: '6',
            prixUnitaireHt: '650000',
          },
        ],
      },
    });
    expect(trop.status).toBe(422);
    expect(((await trop.json()) as Probleme).code).toBe('RECEPTION_SUPERIEURE_A_COMMANDE');

    const cree = await appeler('/api/v1/pieces-entree', {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        typePiece: 'PV_RECEPTION',
        commandeId: commande.id,
        dateReception: '2026-11-10',
        localisationReceptionId: MAG,
        devise: 'XOF',
        lignes: [
          {
            ligneCommandeId: ligneId,
            categorieId: PORT,
            libelle: 'Ordinateur portable',
            quantiteRecue: '2',
            quantiteConforme: '2',
            prixUnitaireHt: '650000',
            numerosSerie: [`SN-PV-${s}-1`, `SN-PV-${s}-2`],
          },
        ],
      },
    });
    expect(cree.status, await cree.clone().text()).toBe(201);
    let piece = (await cree.json()) as PieceEntree;
    expect(piece.statut).toBe('BROUILLON');
    expect(piece.lignes[0]?.natureCalculee).toBe('IMMOBILISATION');

    const soumise = await appeler(`/api/v1/pieces-entree/${piece.id}/soumission`, {
      method: 'POST',
      ifMatch: `"${piece.version}"`,
    });
    expect(soumise.status).toBe(200);
    piece = (await soumise.json()) as PieceEntree;
    expect(piece.statut).toBe('SOUMISE');

    const sod = await appeler(`/api/v1/pieces-entree/${piece.id}/validation`, {
      method: 'POST',
      ifMatch: `"${piece.version}"`,
    });
    expect(sod.status).toBe(403);
    expect(((await sod.json()) as Probleme).code).toBe('SEPARATION_DES_TACHES');

    const validee = await appeler(`/api/v1/pieces-entree/${piece.id}/validation`, {
      method: 'POST',
      ifMatch: `"${piece.version}"`,
      jeton: jetonDpat,
    });
    expect(validee.status, await validee.clone().text()).toBe(200);
    piece = (await validee.json()) as PieceEntree;
    expect(piece.statut).toBe('VALIDEE');
    expect(piece.numero).toMatch(/^PVR-/);
    expect(piece.ordreEntreeNumero).toMatch(/^OEN-/);
    expect(piece.lignes[0]?.biensCreesIds?.length).toBe(2);

    const cmd = (await (await appeler(`/api/v1/commandes/${commande.id}`)).json()) as Commande;
    expect(cmd.statut).toBe('PARTIELLEMENT_RECEPTIONNEE');
    expect(Number(cmd.lignes[0]?.quantiteAcceptee)).toBe(2);
  });
});
