import 'reflect-metadata';

import { createHash, randomUUID } from 'node:crypto';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Bien, Commande, PieceEntree, PieceMouvement } from '@sigp/contracts';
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

describe('US-046 : annulation / contre-pièce', () => {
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
        numero: `BC-ANN-${s}`,
        date: '2026-11-02',
        fournisseurId: FOURNISSEUR,
        devise: 'XOF',
        lignes: [
          {
            designation: `Bien annulation ${s}`,
            categorieId: PORT,
            quantiteCommandee: '1',
            prixUnitaireHt: '180000',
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
            ligneCommandeId: commande.lignes![0]!.id,
            categorieId: PORT,
            libelle: `Bien annulation ${s}`,
            quantiteRecue: '1',
            quantiteConforme: '1',
            prixUnitaireHt: '180000',
            numerosSerie: [`SN-ANN-${s}`],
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
    const bienId = piece.lignes![0]?.biensCreesIds?.[0];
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

  it('retire une pièce non validée sans numéro', async ({ skip }) => {
    if (!base) skip();
    const bien = await bienReceptionne();
    const cree = await appeler(`/api/v1/biens/${bien.id}/affectations`, {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        typeAffectation: 'INDIVIDUELLE',
        detenteur: { type: 'AGENT', id: AGENT_KONE },
        localisationId: BUREAU,
        dateEffet: '2026-11-20',
        etatConstate: 'BON',
        modeSignature: 'PORTAIL',
        motif: 'Affectation à retirer',
      },
    });
    expect(cree.status, await cree.clone().text()).toBe(201);
    const piece = (await cree.json()) as PieceMouvement;

    const retrait = await appeler(`/api/v1/pieces-mouvement/${piece.id}/annulation`, {
      method: 'POST',
      cle: randomUUID(),
      ifMatch: `"${piece.version}"`,
      corps: { motif: 'Erreur de saisie' },
    });
    expect(retrait.status, await retrait.clone().text()).toBe(200);
    const annulee = (await retrait.json()) as PieceMouvement;
    expect(annulee.statut).toBe('ANNULEE');
    expect(annulee.numero).toBeNull();

    const bienLu = (await (await appeler(`/api/v1/biens/${bien.id}`)).json()) as Bien;
    expect(bienLu.engagementPieceId ?? null).toBeNull();
  });

  it('crée et valide une contre-pièce ANN- pour un PV clôturé', async ({ skip }) => {
    if (!base) skip();
    const bien = await bienReceptionne();
    const cree = await appeler(`/api/v1/biens/${bien.id}/affectations`, {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        typeAffectation: 'INDIVIDUELLE',
        detenteur: { type: 'AGENT', id: AGENT_KONE },
        localisationId: BUREAU,
        dateEffet: '2026-11-21',
        etatConstate: 'BON',
        modeSignature: 'PAPIER_SCANNE',
        motif: 'Affectation à annuler',
      },
    });
    expect(cree.status, await cree.clone().text()).toBe(201);
    let piece = (await cree.json()) as PieceMouvement;
    piece = (await (
      await appeler(`/api/v1/pieces-mouvement/${piece.id}/soumission`, {
        method: 'POST',
        ifMatch: `"${piece.version}"`,
      })
    ).json()) as PieceMouvement;
    piece = (await (
      await appeler(`/api/v1/pieces-mouvement/${piece.id}/validation`, {
        method: 'POST',
        ifMatch: `"${piece.version}"`,
        jeton: jetonDpat,
      })
    ).json()) as PieceMouvement;
    const empreinte = createHash('sha256').update(piece.id).digest('hex');
    const sig = await appeler(`/api/v1/pieces-mouvement/${piece.id}/signatures`, {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        decision: 'SIGNER',
        empreinteDocument: empreinte,
        mode: 'PAPIER_SCANNE',
        attestationVerification: true,
      },
    });
    expect(sig.status, await sig.clone().text()).toBe(200);
    piece = (await sig.json()) as PieceMouvement;
    expect(piece.statut).toBe('CLOTUREE');

    const contre = await appeler(`/api/v1/pieces-mouvement/${piece.id}/annulation`, {
      method: 'POST',
      cle: randomUUID(),
      ifMatch: `"${piece.version}"`,
      corps: { motif: 'Erreur de destination' },
    });
    expect(contre.status, await contre.clone().text()).toBe(201);
    let ann = (await contre.json()) as PieceMouvement;
    expect(ann.typePiece).toBe('CONTRE_PIECE_ANNULATION');
    expect(ann.pieceAnnuleeId).toBe(piece.id);
    expect(ann.statut).toBe('BROUILLON');

    ann = (await (
      await appeler(`/api/v1/pieces-mouvement/${ann.id}/soumission`, {
        method: 'POST',
        ifMatch: `"${ann.version}"`,
      })
    ).json()) as PieceMouvement;
    const validee = await appeler(`/api/v1/pieces-mouvement/${ann.id}/validation`, {
      method: 'POST',
      ifMatch: `"${ann.version}"`,
      jeton: jetonDpat,
    });
    expect(validee.status, await validee.clone().text()).toBe(200);
    ann = (await validee.json()) as PieceMouvement;
    expect(ann.numero).toMatch(/^ANN-/);
    expect(ann.statut).toBe('CLOTUREE');

    const bienLu = (await (await appeler(`/api/v1/biens/${bien.id}`)).json()) as Bien;
    expect(bienLu.statut).toBe('EN_STOCK');
    expect(bienLu.dateMiseEnService ?? null).toBeNull();
  });
});
