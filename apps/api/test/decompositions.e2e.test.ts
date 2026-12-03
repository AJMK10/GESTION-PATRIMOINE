import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Bien, Commande, PieceDecomposition, PieceEntree, Probleme } from '@sigp/contracts';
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

describe('Patrimoine : décomposition DCP- (US-025 T2)', () => {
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

  async function bienReceptionne(valeur = '800000'): Promise<Bien> {
    const s = Date.now().toString().slice(-6);
    const cmd = await appeler('/api/v1/commandes', {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        typeEngagement: 'COMMANDE',
        numero: `BC-DCP-${s}`,
        date: '2026-11-02',
        fournisseurId: FOURNISSEUR,
        devise: 'XOF',
        lignes: [
          {
            designation: `Bien à décomposer ${s}`,
            categorieId: PORT,
            quantiteCommandee: '1',
            prixUnitaireHt: valeur,
          },
        ],
      },
    });
    expect(cmd.status).toBe(201);
    const commande = (await cmd.json()) as Commande;
    const cree = await appeler('/api/v1/pieces-entree', {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        typePiece: 'PV_RECEPTION',
        commandeId: commande.id,
        dateReception: '2026-11-18',
        localisationReceptionId: MAG,
        devise: 'XOF',
        lignes: [
          {
            ligneCommandeId: commande.lignes[0]!.id,
            categorieId: PORT,
            libelle: `Bien à décomposer ${s}`,
            quantiteRecue: '1',
            quantiteConforme: '1',
            prixUnitaireHt: valeur,
            numerosSerie: [`SN-DCP-${s}`],
          },
        ],
      },
    });
    expect(cree.status).toBe(201);
    let piece = (await cree.json()) as PieceEntree;
    piece = (await (
      await appeler(`/api/v1/pieces-entree/${piece.id}/soumission`, {
        method: 'POST',
        ifMatch: `"${piece.version}"`,
      })
    ).json()) as PieceEntree;
    const validee = await appeler(`/api/v1/pieces-entree/${piece.id}/validation`, {
      method: 'POST',
      ifMatch: `"${piece.version}"`,
      jeton: jetonDpat,
    });
    expect(validee.status, await validee.clone().text()).toBe(200);
    piece = (await validee.json()) as PieceEntree;
    const bienId = piece.lignes[0]?.biensCreesIds?.[0];
    expect(bienId).toBeTruthy();
    return (await (await appeler(`/api/v1/biens/${bienId}`)).json()) as Bien;
  }

  it('refuse une somme supérieure à la valeur du parent', async ({ skip }) => {
    if (!base) skip();
    const parent = await bienReceptionne('500000');
    const refuse = await appeler(`/api/v1/biens/${parent.id}/decompositions`, {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        dateEffet: '2026-11-20',
        motif: 'Somme trop élevée pour test',
        composants: [
          { libelle: 'A', categorieId: PORT, valeurOrigine: '300000' },
          { libelle: 'B', categorieId: PORT, valeurOrigine: '300000' },
        ],
      },
    });
    expect(refuse.status).toBe(400);
    const probleme = (await refuse.json()) as Probleme;
    expect(probleme.code).toBe('REQUETE_INVALIDE');
  });

  it('crée, soumet, valide et produit les composants avec valeur résiduelle', async ({ skip }) => {
    if (!base) skip();
    const parent = await bienReceptionne('800000');
    const valeurAvant = parent.valeurOrigine;

    const cree = await appeler(`/api/v1/biens/${parent.id}/decompositions`, {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        dateEffet: '2026-11-20',
        motif: 'Décomposition e2e US-025',
        composants: [
          { libelle: 'Unité centrale', categorieId: PORT, valeurOrigine: '500000' },
          { libelle: 'Écran', categorieId: PORT, valeurOrigine: '200000' },
        ],
      },
    });
    expect(cree.status, await cree.clone().text()).toBe(201);
    let piece = (await cree.json()) as PieceDecomposition;
    expect(piece.statut).toBe('BROUILLON');
    expect(piece.composants?.length).toBe(2);

    const soumise = await appeler(`/api/v1/decompositions/${piece.id}/soumission`, {
      method: 'POST',
      ifMatch: `"${piece.version}"`,
    });
    expect(soumise.status, await soumise.clone().text()).toBe(200);
    piece = (await soumise.json()) as PieceDecomposition;
    expect(piece.statut).toBe('SOUMISE');

    const auto = await appeler(`/api/v1/decompositions/${piece.id}/validation`, {
      method: 'POST',
      ifMatch: `"${piece.version}"`,
    });
    expect(auto.status).toBe(403);

    const validee = await appeler(`/api/v1/decompositions/${piece.id}/validation`, {
      method: 'POST',
      ifMatch: `"${piece.version}"`,
      jeton: jetonDaf,
    });
    expect(validee.status, await validee.clone().text()).toBe(200);
    piece = (await validee.json()) as PieceDecomposition;
    expect(piece.statut).toBe('VALIDEE');
    expect(piece.numero).toMatch(/^DCP-PILOTE-2026-/);
    expect(piece.composants?.every((c) => c.bienCreeId)).toBe(true);

    const parentApres = (await (await appeler(`/api/v1/biens/${parent.id}`)).json()) as Bien;
    expect(Number(parentApres.valeurOrigine)).toBe(Number(valeurAvant) - 700000);

    const composants = (await (await appeler(`/api/v1/biens/${parent.id}/composants`)).json()) as {
      id: string;
      libelle: string;
    }[];
    expect(composants.length).toBeGreaterThanOrEqual(2);
    expect(composants.some((c) => c.libelle === 'Unité centrale')).toBe(true);
  });
});
