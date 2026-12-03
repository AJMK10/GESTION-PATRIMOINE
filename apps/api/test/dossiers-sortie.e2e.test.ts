import 'reflect-metadata';

import { createHash, randomUUID } from 'node:crypto';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type {
  Bien,
  Commande,
  CommissionReforme,
  DossierSortie,
  PageCommissionReforme,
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
const COMMISSION = 'd1000000-0000-0000-0000-000000000001';

describe('US-080 : dossiers de sortie / réforme', () => {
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

  async function bienEnService(): Promise<Bien> {
    const s = Date.now().toString().slice(-6);
    const cmd = await appeler('/api/v1/commandes', {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        typeEngagement: 'COMMANDE',
        numero: `BC-DSO-${s}`,
        date: '2026-11-02',
        fournisseurId: FOURNISSEUR,
        devise: 'XOF',
        lignes: [
          {
            designation: `Bien réforme ${s}`,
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
            ligneCommandeId: commande.lignes![0]!.id,
            categorieId: PORT,
            libelle: `Bien réforme ${s}`,
            quantiteRecue: '1',
            quantiteConforme: '1',
            prixUnitaireHt: '120000',
            numerosSerie: [`SN-DSO-${s}`],
          },
        ],
      },
    });
    expect(cree.status).toBe(201);
    let pe = (await cree.json()) as PieceEntree;
    pe = (await (
      await appeler(`/api/v1/pieces-entree/${pe.id}/soumission`, {
        method: 'POST',
        ifMatch: `"${pe.version}"`,
      })
    ).json()) as PieceEntree;
    pe = (await (
      await appeler(`/api/v1/pieces-entree/${pe.id}/validation`, {
        method: 'POST',
        ifMatch: `"${pe.version}"`,
        jeton: jetonDpat,
      })
    ).json()) as PieceEntree;
    const bienId = pe.lignes![0]?.biensCreesIds?.[0];
    expect(bienId).toBeTruthy();
    let bien = (await (await appeler(`/api/v1/biens/${bienId}`)).json()) as Bien;
    await appeler('/api/v1/biens/etiquettes', {
      method: 'POST',
      cle: randomUUID(),
      corps: { bienIds: [bien.id], motif: 'PREMIERE_IMPRESSION' },
    });
    bien = (await (await appeler(`/api/v1/biens/${bien.id}`)).json()) as Bien;
    bien = (await (
      await appeler(`/api/v1/biens/${bien.id}/confirmation-etiquetage`, {
        method: 'POST',
        cle: randomUUID(),
        corps: { identifiantEtiquetteScanne: bien.codeBien },
      })
    ).json()) as Bien;
    const aff = await appeler(`/api/v1/biens/${bien.id}/affectations`, {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        typeAffectation: 'INDIVIDUELLE',
        detenteur: { type: 'AGENT', id: AGENT_KONE },
        localisationId: BUREAU,
        dateEffet: '2026-12-05',
        etatConstate: 'BON',
        modeSignature: 'PAPIER_SCANNE',
        motif: 'MES réforme',
      },
    });
    expect(aff.status, await aff.clone().text()).toBe(201);
    let piece = (await aff.json()) as PieceMouvement;
    const soum = await appeler(`/api/v1/pieces-mouvement/${piece.id}/soumission`, {
      method: 'POST',
      ifMatch: `"${piece.version}"`,
    });
    expect(soum.status, await soum.clone().text()).toBe(200);
    piece = (await soum.json()) as PieceMouvement;
    const val = await appeler(`/api/v1/pieces-mouvement/${piece.id}/validation`, {
      method: 'POST',
      ifMatch: `"${piece.version}"`,
      jeton: jetonDpat,
    });
    expect(val.status, await val.clone().text()).toBe(200);
    piece = (await val.json()) as PieceMouvement;
    const sig = await appeler(`/api/v1/pieces-mouvement/${piece.id}/signatures`, {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        decision: 'SIGNER',
        empreinteDocument: createHash('sha256').update(piece.id).digest('hex'),
        mode: 'PAPIER_SCANNE',
        attestationVerification: true,
      },
    });
    expect(sig.status, await sig.clone().text()).toBe(200);
    return (await (await appeler(`/api/v1/biens/${bien.id}`)).json()) as Bien;
  }

  it('liste la commission démo et crée / soumet un dossier réforme', async ({ skip }) => {
    if (!base) skip();

    const comRep = await appeler('/api/v1/commissions-reforme?taille=10');
    expect(comRep.status, await comRep.clone().text()).toBe(200);
    const pageCom = (await comRep.json()) as PageCommissionReforme;
    expect((pageCom.donnees ?? []).some((c: CommissionReforme) => c.id === COMMISSION)).toBe(true);

    const bien = await bienEnService();
    expect(bien.statut).toBe('EN_SERVICE');

    const cree = await appeler('/api/v1/dossiers-sortie', {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        type: 'REFORME',
        origine: 'FICHE',
        commissionId: COMMISSION,
        lignes: [
          {
            bienId: bien.id,
            motif: 'OBSOLESCENCE',
            etatConstate: 'MAUVAIS',
            modeSouhaite: 'CESSION',
          },
        ],
      },
    });
    expect(cree.status, await cree.clone().text()).toBe(201);
    let dossier = (await cree.json()) as DossierSortie;
    expect(dossier.statut).toBe('BROUILLON');
    expect(dossier.type).toBe('REFORME');
    expect(dossier.lignes.length).toBe(1);
    expect(dossier.numero).toBeNull();

    const soumise = await appeler(`/api/v1/dossiers-sortie/${dossier.id}/soumission`, {
      method: 'POST',
      ifMatch: `"${dossier.version}"`,
    });
    expect(soumise.status, await soumise.clone().text()).toBe(200);
    dossier = (await soumise.json()) as DossierSortie;
    expect(dossier.statut).toBe('PROPOSE');
    expect(dossier.numero).toMatch(/^DSO-PILOTE-20\d{2}-\d{6}$/);

    const apres = (await (await appeler(`/api/v1/biens/${bien.id}`)).json()) as Bien;
    expect(apres.statut).toBe('PROPOSE_REFORME');
  });
});
