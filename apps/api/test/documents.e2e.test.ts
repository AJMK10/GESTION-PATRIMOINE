import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type {
  Bien,
  Commande,
  Document,
  LienTelechargement,
  PageDocument,
  PieceEntree,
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

describe('Patrimoine : documents GED + export CSV (US-026 / US-027)', () => {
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
      multipart?: FormData;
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
      ...(options.multipart ? { body: options.multipart } : {}),
    });
  }

  async function bienReceptionne(): Promise<Bien> {
    const s = Date.now().toString().slice(-6);
    const cmd = await appeler('/api/v1/commandes', {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        typeEngagement: 'COMMANDE',
        numero: `BC-DOC-${s}`,
        date: '2026-11-02',
        fournisseurId: FOURNISSEUR,
        devise: 'XOF',
        lignes: [
          {
            designation: `Bien documents ${s}`,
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
            libelle: `Bien documents ${s}`,
            quantiteRecue: '1',
            quantiteConforme: '1',
            prixUnitaireHt: '250000',
            numerosSerie: [`SN-DOC-${s}`],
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

  it('dépose un PDF sur un bien, le liste et le télécharge ; exporte CSV', async ({ skip }) => {
    if (!base) skip();
    const bien = await bienReceptionne();

    const form = new FormData();
    form.append(
      'fichier',
      new Blob(['%PDF-1.4 facture demo'], { type: 'application/pdf' }),
      'facture-demo.pdf',
    );
    form.append('objetType', 'BIEN');
    form.append('objetId', bien.id);
    form.append('typeDocument', 'FACTURE');
    form.append('titre', 'Facture e2e');

    const depot = await appeler('/api/v1/documents', {
      method: 'POST',
      cle: randomUUID(),
      multipart: form,
    });
    expect(depot.status, await depot.clone().text()).toBe(201);
    const document = (await depot.json()) as Document;
    expect(document.typeDocument).toBe('FACTURE');
    expect(document.objetId).toBe(bien.id);
    expect(document.empreinteSha256).toHaveLength(64);

    const liste = await appeler(`/api/v1/biens/${bien.id}/documents`);
    expect(liste.status).toBe(200);
    const page = (await liste.json()) as PageDocument;
    const docs = (page.donnees ?? []) as Document[];
    expect(docs.some((d) => d.id === document.id)).toBe(true);

    const lien = await appeler(`/api/v1/documents/${document.id}/contenu`);
    expect(lien.status).toBe(200);
    const telechargement = (await lien.json()) as LienTelechargement;
    expect(telechargement.url).toContain(`/api/v1/documents/${document.id}/fichier`);
    expect(telechargement.url).toMatch(/[?&]exp=\d+/);
    expect(telechargement.url).toMatch(/[?&]sig=[A-Za-z0-9_-]+/);

    const viaLienSigne = await appeler(telechargement.url);
    expect(viaLienSigne.status).toBe(200);
    expect(viaLienSigne.headers.get('content-type')).toContain('application/pdf');

    const fichier = await appeler(`/api/v1/documents/${document.id}/fichier`);
    expect(fichier.status).toBe(200);
    expect(fichier.headers.get('content-type')).toContain('application/pdf');
    const octets = Buffer.from(await fichier.arrayBuffer());
    expect(octets.toString('utf8')).toContain('%PDF');

    const exportCsv = await appeler('/api/v1/biens/exports', {
      method: 'POST',
      cle: randomUUID(),
      corps: { format: 'CSV', filtres: { q: bien.codeBien } },
    });
    expect(exportCsv.status, await exportCsv.clone().text()).toBe(200);
    expect(exportCsv.headers.get('content-type')).toContain('text/csv');
    const csv = await exportCsv.text();
    expect(csv).toContain('codeBien');
    expect(csv).toContain(bien.codeBien);
  });
});
