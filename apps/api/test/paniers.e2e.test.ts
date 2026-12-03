import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type {
  ApercuPanier,
  Bien,
  Commande,
  Panier,
  PieceEntree,
  PieceMouvement,
  ResultatConversionPanier,
} from '@sigp/contracts';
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
const BUREAU = '80000000-0000-0000-0000-000000000006';
const AGENT_KONE = '40000000-0000-0000-0000-000000000004';

describe('Mouvement : panier (US-045 T1)', () => {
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

  async function bienEnStock(): Promise<Bien> {
    const s = Date.now().toString().slice(-6) + Math.floor(Math.random() * 90 + 10);
    const cmd = await appeler('/api/v1/commandes', {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        typeEngagement: 'COMMANDE',
        numero: `BC-PAN-${s}`,
        date: '2026-11-02',
        fournisseurId: FOURNISSEUR,
        devise: 'XOF',
        lignes: [
          {
            designation: `Bien panier ${s}`,
            categorieId: PORT,
            quantiteCommandee: '1',
            prixUnitaireHt: '120000',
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
            libelle: `Bien panier ${s}`,
            quantiteRecue: '1',
            quantiteConforme: '1',
            prixUnitaireHt: '120000',
            numerosSerie: [`SN-PAN-${s}`],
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
    let bien = (await (await appeler(`/api/v1/biens/${bienId}`)).json()) as Bien;
    const pdf = await appeler('/api/v1/biens/etiquettes', {
      method: 'POST',
      cle: randomUUID(),
      corps: { bienIds: [bien.id], motif: 'PREMIERE_IMPRESSION' },
    });
    expect(pdf.status).toBe(200);
    bien = (await (await appeler(`/api/v1/biens/${bien.id}`)).json()) as Bien;
    const conf = await appeler(`/api/v1/biens/${bien.id}/confirmation-etiquetage`, {
      method: 'POST',
      cle: randomUUID(),
      corps: { identifiantEtiquetteScanne: bien.codeBien },
    });
    expect(conf.status, await conf.clone().text()).toBe(200);
    return (await conf.json()) as Bien;
  }

  it('ajoute, aperçoit et convertit en PV multi-lignes', async ({ skip }) => {
    if (!base) skip();
    await appeler('/api/v1/paniers/courant/vidage', { method: 'POST', corps: {} });

    const b1 = await bienEnStock();
    const b2 = await bienEnStock();
    expect(b1.statut).toBe('EN_STOCK');
    expect(b2.statut).toBe('EN_STOCK');

    const a1 = await appeler('/api/v1/paniers/courant/lignes', {
      method: 'POST',
      corps: { codeBien: b1.codeBien },
    });
    expect(a1.status, await a1.clone().text()).toBe(200);
    let panier = (await a1.json()) as Panier;
    expect(panier.nombre).toBe(1);

    const a2 = await appeler('/api/v1/paniers/courant/lignes', {
      method: 'POST',
      corps: { codeBien: b2.codeBien },
    });
    expect(a2.status).toBe(200);
    panier = (await a2.json()) as Panier;
    expect(panier.nombre).toBe(2);

    const apercu = await appeler('/api/v1/paniers/courant/apercu', {
      method: 'POST',
      corps: { operation: 'AFFECTATION' },
    });
    expect(apercu.status, await apercu.clone().text()).toBe(200);
    const vueApercu = (await apercu.json()) as ApercuPanier;
    expect(vueApercu.eligibles).toBe(2);

    const conv = await appeler('/api/v1/paniers/courant/conversion', {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        operation: 'AFFECTATION',
        exclureNonEligibles: true,
        entete: {
          typeAffectation: 'INDIVIDUELLE',
          detenteur: { type: 'AGENT', id: AGENT_KONE },
          localisationId: BUREAU,
          dateEffet: '2026-11-28',
          etatConstate: 'BON',
          modeSignature: 'PAPIER_SCANNE',
          motif: 'Conversion panier e2e',
        },
      },
    });
    expect(conv.status, await conv.clone().text()).toBe(201);
    const resultat = (await conv.json()) as ResultatConversionPanier;
    expect(resultat.ressourceType).toBe('PIECE_MOUVEMENT');

    const piece = (await (
      await appeler(`/api/v1/pieces-mouvement/${resultat.ressourceId}`)
    ).json()) as PieceMouvement;
    expect(piece.typePiece).toBe('PV_PRISE_EN_CHARGE');
    expect(piece.statut).toBe('BROUILLON');
    expect(piece.lignes.length).toBe(2);

    const apres = (await (await appeler('/api/v1/paniers/courant')).json()) as Panier;
    expect(apres.nombre).toBe(0);
  });
});
