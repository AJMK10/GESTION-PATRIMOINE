import 'reflect-metadata';

import { createHash, randomUUID } from 'node:crypto';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type {
  Bien,
  Commande,
  FicheDetenteur,
  PageBienResume,
  PageEvenementHistorique,
  PieceEntree,
  PieceMouvement,
  SituationBien,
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

describe('US-043 / US-044 : détenteur et historique', () => {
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
    const s = Date.now().toString().slice(-6) + Math.floor(Math.random() * 90 + 10);
    const cmd = await appeler('/api/v1/commandes', {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        typeEngagement: 'COMMANDE',
        numero: `BC-DH-${s}`,
        date: '2026-11-02',
        fournisseurId: FOURNISSEUR,
        devise: 'XOF',
        lignes: [
          {
            designation: `Bien hist ${s}`,
            categorieId: PORT,
            quantiteCommandee: '1',
            prixUnitaireHt: '90000',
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
            libelle: `Bien hist ${s}`,
            quantiteRecue: '1',
            quantiteConforme: '1',
            prixUnitaireHt: '90000',
            numerosSerie: [`SN-DH-${s}`],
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
    expect(validee.status).toBe(200);
    piece = (await validee.json()) as PieceEntree;
    const bienId = piece.lignes[0]?.biensCreesIds?.[0];
    expect(bienId).toBeTruthy();
    if (!bienId) throw new Error('bienId manquant');
    let bien = (await (await appeler(`/api/v1/biens/${bienId}`)).json()) as Bien;
    await appeler('/api/v1/biens/etiquettes', {
      method: 'POST',
      cle: randomUUID(),
      corps: { bienIds: [bien.id], motif: 'PREMIERE_IMPRESSION' },
    });
    bien = (await (await appeler(`/api/v1/biens/${bien.id}`)).json()) as Bien;
    const conf = await appeler(`/api/v1/biens/${bien.id}/confirmation-etiquetage`, {
      method: 'POST',
      cle: randomUUID(),
      corps: { identifiantEtiquetteScanne: bien.codeBien },
    });
    expect(conf.status).toBe(200);
    bien = (await conf.json()) as Bien;

    const aff = await appeler(`/api/v1/biens/${bien.id}/affectations`, {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        typeAffectation: 'INDIVIDUELLE',
        detenteur: { type: 'AGENT', id: AGENT_KONE },
        localisationId: BUREAU,
        dateEffet: '2026-11-26',
        etatConstate: 'BON',
        modeSignature: 'PAPIER_SCANNE',
        motif: 'Pour fiche détenteur',
      },
    });
    expect(aff.status).toBe(201);
    let pv = (await aff.json()) as PieceMouvement;
    pv = (await (
      await appeler(`/api/v1/pieces-mouvement/${pv.id}/soumission`, {
        method: 'POST',
        ifMatch: `"${pv.version}"`,
      })
    ).json()) as PieceMouvement;
    pv = (await (
      await appeler(`/api/v1/pieces-mouvement/${pv.id}/validation`, {
        method: 'POST',
        ifMatch: `"${pv.version}"`,
        jeton: jetonDpat,
      })
    ).json()) as PieceMouvement;
    const empreinte = createHash('sha256').update(pv.id).digest('hex');
    const sig = await appeler(`/api/v1/pieces-mouvement/${pv.id}/signatures`, {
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
    return (await (await appeler(`/api/v1/biens/${bien.id}`)).json()) as Bien;
  }

  it('lit la fiche détenteur et l’historique du bien', async ({ skip }) => {
    if (!base) skip();
    const bien = await bienEnService();
    expect(bien.statut).toBe('EN_SERVICE');

    const fiche = await appeler(`/api/v1/detenteurs/agent/${AGENT_KONE}`);
    expect(fiche.status, await fiche.clone().text()).toBe(200);
    const vue = (await fiche.json()) as FicheDetenteur;
    expect(vue.detenteur.type).toBe('AGENT');
    expect(vue.nombreBiensActuels).toBeGreaterThanOrEqual(1);

    const biens = await appeler(`/api/v1/detenteurs/agent/${AGENT_KONE}/biens?actuels=true`);
    expect(biens.status, await biens.clone().text()).toBe(200);
    const page = (await biens.json()) as PageBienResume;
    expect(
      (page.donnees ?? []).some((b) => (b as Bien).id === bien.id || (b as { id: string }).id === bien.id),
    ).toBe(true);

    const hist = await appeler(`/api/v1/biens/${bien.id}/historique?taille=50`);
    expect(hist.status, await hist.clone().text()).toBe(200);
    const evenements = (await hist.json()) as PageEvenementHistorique;
    expect((evenements.donnees ?? []).length).toBeGreaterThan(0);
    expect((evenements.donnees as { type: string }[]).some((e) => e.type === 'AFFECTATION')).toBe(true);

    const sit = await appeler(`/api/v1/biens/${bien.id}/situation?date=2026-11-26`);
    expect(sit.status).toBe(200);
    const situation = (await sit.json()) as SituationBien;
    expect(situation.detenteur?.id).toBe(AGENT_KONE);
  });
});
