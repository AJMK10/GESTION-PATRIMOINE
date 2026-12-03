import 'reflect-metadata';

import { createHash, randomUUID } from 'node:crypto';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Bien, Commande, DossierSortie, PieceEntree, PieceMouvement, PvReforme } from '@sigp/contracts';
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
const MEMBRE_1 = 'd1000000-0000-0000-0000-000000000011';
const MEMBRE_2 = 'd1000000-0000-0000-0000-000000000012';

describe('US-081 : commission / PV réforme', () => {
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
        numero: `BC-PRF-${s}`,
        date: '2026-11-02',
        fournisseurId: FOURNISSEUR,
        devise: 'XOF',
        lignes: [
          {
            designation: `Bien PV ${s}`,
            categorieId: PORT,
            quantiteCommandee: '1',
            prixUnitaireHt: '180000',
          },
        ],
      },
    });
    expect(cmd.status).toBe(201);
    const commande = (await cmd.json()) as Commande;
    let pe = (await (
      await appeler('/api/v1/pieces-entree', {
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
              libelle: `Bien PV ${s}`,
              quantiteRecue: '1',
              quantiteConforme: '1',
              prixUnitaireHt: '180000',
              numerosSerie: [`SN-PRF-${s}`],
            },
          ],
        },
      })
    ).json()) as PieceEntree;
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
    let bien = (await (await appeler(`/api/v1/biens/${pe.lignes![0]?.biensCreesIds?.[0]}`)).json()) as Bien;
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
        motif: 'MES PV',
      },
    });
    expect(aff.status, await aff.clone().text()).toBe(201);
    let piece = (await aff.json()) as PieceMouvement;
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
    await appeler(`/api/v1/pieces-mouvement/${piece.id}/signatures`, {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        decision: 'SIGNER',
        empreinteDocument: createHash('sha256').update(piece.id).digest('hex'),
        mode: 'PAPIER_SCANNE',
        attestationVerification: true,
      },
    });
    return (await (await appeler(`/api/v1/biens/${bien.id}`)).json()) as Bien;
  }

  it('examen → avis → PV → approbation (T17)', async ({ skip }) => {
    if (!base) skip();
    const bien = await bienEnService();
    let dossier = (await (
      await appeler('/api/v1/dossiers-sortie', {
        method: 'POST',
        cle: randomUUID(),
        corps: {
          type: 'REFORME',
          commissionId: COMMISSION,
          lignes: [
            {
              bienId: bien.id,
              motif: 'IRREPARABLE',
              etatConstate: 'MAUVAIS',
              modeSouhaite: 'DESTRUCTION',
            },
          ],
        },
      })
    ).json()) as DossierSortie;
    dossier = (await (
      await appeler(`/api/v1/dossiers-sortie/${dossier.id}/soumission`, {
        method: 'POST',
        ifMatch: `"${dossier.version}"`,
      })
    ).json()) as DossierSortie;

    const examen = await appeler(`/api/v1/dossiers-sortie/${dossier.id}/examen`, {
      method: 'POST',
      ifMatch: `"${dossier.version}"`,
    });
    expect(examen.status, await examen.clone().text()).toBe(200);
    dossier = (await examen.json()) as DossierSortie;
    expect(dossier.statut).toBe('EN_EXAMEN');

    const avis = await appeler(`/api/v1/dossiers-sortie/${dossier.id}/lignes/${dossier.lignes[0]!.id}/avis`, {
      method: 'PUT',
      ifMatch: `"${dossier.version}"`,
      corps: {
        avis: 'REFORMER',
        modeRecommande: 'DESTRUCTION',
        justification: 'Hors réparation économique',
      },
    });
    expect(avis.status, await avis.clone().text()).toBe(200);
    dossier = (await avis.json()) as DossierSortie;
    expect(dossier.lignes[0]!.avis).toBe('REFORMER');

    const pvRep = await appeler(`/api/v1/dossiers-sortie/${dossier.id}/pv-reforme`, {
      method: 'POST',
      cle: randomUUID(),
      corps: { seanceId: randomUUID(), presentIds: [MEMBRE_1, MEMBRE_2] },
    });
    expect(pvRep.status, await pvRep.clone().text()).toBe(201);
    const pv = (await pvRep.json()) as PvReforme;
    expect(pv.numero).toMatch(/^PRF-PILOTE-20\d{2}-\d{6}$/);

    dossier = (await (await appeler(`/api/v1/dossiers-sortie/${dossier.id}`)).json()) as DossierSortie;
    const sod = await appeler(`/api/v1/dossiers-sortie/${dossier.id}/approbation`, {
      method: 'POST',
      ifMatch: `"${dossier.version}"`,
    });
    expect(sod.status).toBe(403);

    const ok = await appeler(`/api/v1/dossiers-sortie/${dossier.id}/approbation`, {
      method: 'POST',
      ifMatch: `"${dossier.version}"`,
      jeton: jetonDpat,
    });
    expect(ok.status, await ok.clone().text()).toBe(200);
    dossier = (await ok.json()) as DossierSortie;
    expect(dossier.statut).toBe('APPROUVE');
    expect(dossier.lignes[0]!.statutLigne).toBe('REFORMEE');

    const apres = (await (await appeler(`/api/v1/biens/${bien.id}`)).json()) as Bien;
    expect(apres.statut).toBe('REFORME');
  });
});
