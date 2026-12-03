import 'reflect-metadata';

import { createHash, randomUUID } from 'node:crypto';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type {
  Bien,
  Commande,
  OperationValorisation,
  PieceEntree,
  PieceMouvement,
  PlanAmortissement,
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

describe('US-054 : opérations de valorisation (révision durée)', () => {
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

  it('crée / soumet / valide (SoD) → nouvelle version de plan', async ({ skip }) => {
    if (!base) skip();
    const s = Date.now().toString().slice(-6);
    const cmd = await appeler('/api/v1/commandes', {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        typeEngagement: 'COMMANDE',
        numero: `BC-OVA-${s}`,
        date: '2026-11-02',
        fournisseurId: FOURNISSEUR,
        devise: 'XOF',
        lignes: [
          {
            designation: `Bien OVA ${s}`,
            categorieId: PORT,
            quantiteCommandee: '1',
            prixUnitaireHt: '500000',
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
              libelle: `Bien OVA ${s}`,
              quantiteRecue: '1',
              quantiteConforme: '1',
              prixUnitaireHt: '500000',
              numerosSerie: [`SN-OVA-${s}`],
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
        motif: 'MES OVA',
      },
    });
    expect(aff.status).toBe(201);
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
    bien = (await (await appeler(`/api/v1/biens/${bien.id}`)).json()) as Bien;
    expect(bien.statut).toBe('EN_SERVICE');
    expect(bien.nature).toBe('IMMOBILISATION');

    const plansResp = await appeler(`/api/v1/biens/${bien.id}/plans-amortissement`);
    expect(plansResp.status, await plansResp.clone().text()).toBe(200);
    const plansAvant = (await plansResp.json()) as PlanAmortissement[];
    expect(plansAvant.length).toBeGreaterThanOrEqual(1);
    const planCompta = plansAvant.find((p) => p.typePlan === 'COMPTABLE');
    expect(planCompta).toBeTruthy();

    const cree = await appeler('/api/v1/operations-valorisation', {
      method: 'POST',
      cle: randomUUID(),
      jeton: jetonDpat,
      corps: {
        bienId: bien.id,
        type: 'REVISION_DUREE',
        dateEffet: '2026-12-15',
        nouvelleDureeMois: 48,
        justification: 'Durée restante revue après expertise',
        typePlans: ['COMPTABLE'],
      },
    });
    expect(cree.status, await cree.clone().text()).toBe(201);
    let op = (await cree.json()) as OperationValorisation;
    expect(op.statut).toBe('BROUILLON');

    op = (await (
      await appeler(`/api/v1/operations-valorisation/${op.id}/soumission`, {
        method: 'POST',
        ifMatch: `"${op.version}"`,
        jeton: jetonDpat,
      })
    ).json()) as OperationValorisation;
    expect(op.statut).toBe('SOUMISE');

    const sod = await appeler(`/api/v1/operations-valorisation/${op.id}/validation`, {
      method: 'POST',
      ifMatch: `"${op.version}"`,
      jeton: jetonDpat,
    });
    expect(sod.status).toBe(403);

    const ok = await appeler(`/api/v1/operations-valorisation/${op.id}/validation`, {
      method: 'POST',
      ifMatch: `"${op.version}"`,
      jeton: jetonDaf,
    });
    expect(ok.status, await ok.clone().text()).toBe(200);
    op = (await ok.json()) as OperationValorisation;
    expect(op.statut).toBe('VALIDEE');
    expect(op.numero).toMatch(/^OVA-/);

    const plansApres = (await (
      await appeler(`/api/v1/biens/${bien.id}/plans-amortissement`)
    ).json()) as PlanAmortissement[];
    const nouveau = plansApres.find((p) => p.typePlan === 'COMPTABLE');
    expect(nouveau?.dureeMois).toBe(48);
    expect(nouveau?.versionPlan).toBe((planCompta?.versionPlan ?? 1) + 1);
  }, 120_000);
});
