import 'reflect-metadata';

import { createHash, randomUUID } from 'node:crypto';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type {
  Affectation,
  Bien,
  Commande,
  PageAffectation,
  PieceEntree,
  PieceMouvement,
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

describe('Mouvement : PV prise en charge (US-040 T1)', () => {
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

  async function bienReceptionne(): Promise<Bien> {
    const s = Date.now().toString().slice(-6);
    const cmd = await appeler('/api/v1/commandes', {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        typeEngagement: 'COMMANDE',
        numero: `BC-AFF-${s}`,
        date: '2026-11-02',
        fournisseurId: FOURNISSEUR,
        devise: 'XOF',
        lignes: [
          {
            designation: `Bien affectation ${s}`,
            categorieId: PORT,
            quantiteCommandee: '1',
            prixUnitaireHt: '250000',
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
            libelle: `Bien affectation ${s}`,
            quantiteRecue: '1',
            quantiteConforme: '1',
            prixUnitaireHt: '250000',
            numerosSerie: [`SN-AFF-${s}`],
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

  it('crée, soumet, valide, signe et met le bien EN_SERVICE', async ({ skip }) => {
    if (!base) skip();
    const bien = await bienReceptionne();
    expect(bien.statut).toBe('EN_STOCK');
    expect(bien.statutEtiquetage).toBe('CONFIRMEE');

    const cree = await appeler(`/api/v1/biens/${bien.id}/affectations`, {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        typeAffectation: 'INDIVIDUELLE',
        detenteur: { type: 'AGENT', id: AGENT_KONE },
        localisationId: BUREAU,
        dateEffet: '2026-11-25',
        etatConstate: 'BON',
        modeSignature: 'PAPIER_SCANNE',
        motif: 'Affectation e2e US-040',
      },
    });
    expect(cree.status, await cree.clone().text()).toBe(201);
    let piece = (await cree.json()) as PieceMouvement;
    expect(piece.statut).toBe('BROUILLON');
    expect(piece.typePiece).toBe('PV_PRISE_EN_CHARGE');
    expect(piece.lignes.length).toBe(1);

    const soumise = await appeler(`/api/v1/pieces-mouvement/${piece.id}/soumission`, {
      method: 'POST',
      ifMatch: `"${piece.version}"`,
    });
    expect(soumise.status, await soumise.clone().text()).toBe(200);
    piece = (await soumise.json()) as PieceMouvement;
    expect(piece.statut).toBe('SOUMISE');

    const auto = await appeler(`/api/v1/pieces-mouvement/${piece.id}/validation`, {
      method: 'POST',
      ifMatch: `"${piece.version}"`,
    });
    expect(auto.status).toBe(403);

    const validee = await appeler(`/api/v1/pieces-mouvement/${piece.id}/validation`, {
      method: 'POST',
      ifMatch: `"${piece.version}"`,
      jeton: jetonDpat,
    });
    expect(validee.status, await validee.clone().text()).toBe(200);
    piece = (await validee.json()) as PieceMouvement;
    expect(piece.statut).toBe('VALIDEE');
    expect(piece.numero).toMatch(/^PPC-PILOTE-2026-/);

    const empreinte = createHash('sha256').update(piece.id).digest('hex');
    const signee = await appeler(`/api/v1/pieces-mouvement/${piece.id}/signatures`, {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        decision: 'SIGNER',
        empreinteDocument: empreinte,
        mode: 'PAPIER_SCANNE',
        attestationVerification: true,
      },
    });
    expect(signee.status, await signee.clone().text()).toBe(200);
    piece = (await signee.json()) as PieceMouvement;
    expect(piece.statut).toBe('CLOTUREE');

    const apres = (await (await appeler(`/api/v1/biens/${bien.id}`)).json()) as Bien;
    expect(apres.statut).toBe('EN_SERVICE');
    expect(apres.localisationId).toBe(BUREAU);

    const hist = (await (await appeler(`/api/v1/biens/${bien.id}/affectations`)).json()) as PageAffectation;
    const actives = ((hist.donnees ?? []) as Affectation[]).filter((a) => a.active);
    expect(actives.length).toBe(1);
    expect(actives[0]!.detenteur?.id).toBe(AGENT_KONE);
    expect(actives[0]!.localisationId).toBe(BUREAU);
  });
});
