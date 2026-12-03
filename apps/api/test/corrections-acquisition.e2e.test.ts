import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Bien, Commande, CorrectionAcquisition, PieceEntree, Probleme } from '@sigp/contracts';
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

describe('Patrimoine : modification + correction acquisition (US-029)', () => {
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
      contentType?: string;
    } = {},
  ): Promise<Response> {
    return fetch(`${base}${chemin}`, {
      method: options.method ?? 'GET',
      headers: {
        authorization: `Bearer ${options.jeton ?? jetonGest}`,
        'x-entite-id': ENTITE_PILOTE,
        ...(options.corps !== undefined ? { 'content-type': options.contentType ?? 'application/json' } : {}),
        ...(options.ifMatch ? { 'if-match': options.ifMatch } : {}),
        ...(options.cle ? { 'idempotency-key': options.cle } : {}),
      },
      ...(options.corps !== undefined ? { body: JSON.stringify(options.corps) } : {}),
    });
  }

  async function bienReceptionne(valeur = '650000'): Promise<Bien> {
    const s = Date.now().toString().slice(-6);
    const cmd = await appeler('/api/v1/commandes', {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        typeEngagement: 'COMMANDE',
        numero: `BC-COR-${s}`,
        date: '2026-11-02',
        fournisseurId: FOURNISSEUR,
        devise: 'XOF',
        lignes: [
          {
            designation: `Bien correction ${s}`,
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
            libelle: `Bien correction ${s}`,
            quantiteRecue: '1',
            quantiteConforme: '1',
            prixUnitaireHt: valeur,
            numerosSerie: [`SN-COR-${s}`],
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

  it('modifie les champs libres et refuse un champ comptable', async ({ skip }) => {
    if (!base) skip();
    const bien = await bienReceptionne('400000');
    const patch = await appeler(`/api/v1/biens/${bien.id}`, {
      method: 'PATCH',
      ifMatch: `"${bien.version}"`,
      contentType: 'application/merge-patch+json',
      corps: { libelle: 'Portable corrigé e2e', description: 'Mise à jour descriptive' },
    });
    expect(patch.status, await patch.clone().text()).toBe(200);
    const apres = (await patch.json()) as Bien;
    expect(apres.libelle).toBe('Portable corrigé e2e');
    expect(apres.description).toBe('Mise à jour descriptive');

    const refuse = await appeler(`/api/v1/biens/${bien.id}`, {
      method: 'PATCH',
      ifMatch: `"${apres.version}"`,
      contentType: 'application/merge-patch+json',
      corps: { valeurOrigine: '1' },
    });
    expect(refuse.status).toBe(422);
    expect(((await refuse.json()) as Probleme).code).toBe('STATUT_NON_MODIFIABLE');
  });

  it('crée et valide une correction de valeur HT (SoD DAF)', async ({ skip }) => {
    if (!base) skip();
    const bien = await bienReceptionne('650000');

    const cree = await appeler(`/api/v1/biens/${bien.id}/corrections-acquisition`, {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        corrections: { valeurAcquisitionHt: '620000' },
        motif: 'Avoir fournisseur e2e',
      },
    });
    expect(cree.status, await cree.clone().text()).toBe(201);
    let piece = (await cree.json()) as CorrectionAcquisition;
    expect(piece.statut).toBe('SOUMISE');
    expect(piece.apres?.['valeurAcquisitionHt']).toBe('620000');

    const auto = await appeler(`/api/v1/corrections-acquisition/${piece.id}/validation`, {
      method: 'POST',
      ifMatch: `"${piece.version}"`,
    });
    expect(auto.status).toBe(403);

    const validee = await appeler(`/api/v1/corrections-acquisition/${piece.id}/validation`, {
      method: 'POST',
      ifMatch: `"${piece.version}"`,
      jeton: jetonDaf,
    });
    expect(validee.status, await validee.clone().text()).toBe(200);
    piece = (await validee.json()) as CorrectionAcquisition;
    expect(piece.statut).toBe('VALIDEE');
    expect(piece.numero).toMatch(/^COR-PILOTE-2026-/);

    const apres = (await (await appeler(`/api/v1/biens/${bien.id}`)).json()) as Bien;
    expect(apres.valeurAcquisitionHt).toBe('620000.00');
    expect(Number(apres.valeurOrigine)).toBe(620000);
  });
});
