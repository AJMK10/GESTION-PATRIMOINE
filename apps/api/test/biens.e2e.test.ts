import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Bien, BienResume, Commande, PageBienResume, PieceEntree } from '@sigp/contracts';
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

describe('Patrimoine : biens liste / fiche / composants (US-027 / 028 / 025-T1)', () => {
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

  async function bienReceptionne(suffixe: string): Promise<Bien> {
    const s = `${Date.now().toString().slice(-5)}${suffixe}`;
    const cmd = await appeler('/api/v1/commandes', {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        typeEngagement: 'COMMANDE',
        numero: `BC-BIEN-${s}`,
        date: '2026-11-02',
        fournisseurId: FOURNISSEUR,
        devise: 'XOF',
        lignes: [
          {
            designation: `Portable composant ${s}`,
            categorieId: PORT,
            quantiteCommandee: '1',
            prixUnitaireHt: '400000',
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
            libelle: `Portable composant ${s}`,
            quantiteRecue: '1',
            quantiteConforme: '1',
            prixUnitaireHt: '400000',
            numerosSerie: [`SN-BIEN-${s}`],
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

  it('filtre la liste, lit la fiche, rattache puis détache un composant', async ({ skip }) => {
    if (!base) skip();

    const parent = await bienReceptionne('P');
    const enfant = await bienReceptionne('E');

    const liste = await appeler(`/api/v1/biens?q=${encodeURIComponent(parent.codeBien)}&taille=20`);
    expect(liste.status).toBe(200);
    const page = (await liste.json()) as PageBienResume;
    const lignes = (page.donnees ?? []) as BienResume[];
    expect(lignes.some((b) => b.id === parent.id)).toBe(true);

    const fiche = await appeler(`/api/v1/biens/${parent.id}`);
    expect(fiche.status).toBe(200);
    expect(fiche.headers.get('etag')).toBe(`"${parent.version}"`);
    const detail = (await fiche.json()) as Bien;
    expect(detail.codeBien).toBe(parent.codeBien);
    expect(detail.libelle).toBeTruthy();

    const rattache = await appeler(`/api/v1/biens/${parent.id}/composants`, {
      method: 'POST',
      ifMatch: `"${parent.version}"`,
      corps: { bienEnfantId: enfant.id, motif: 'Kit démo e2e' },
    });
    expect(rattache.status, await rattache.clone().text()).toBe(200);
    const parentApres = (await rattache.json()) as Bien;
    expect(parentApres.version).toBeGreaterThan(parent.version);

    const composants = (await (
      await appeler(`/api/v1/biens/${parent.id}/composants`)
    ).json()) as BienResume[];
    expect(composants.some((c) => c.id === enfant.id)).toBe(true);

    const enfantLu = (await (await appeler(`/api/v1/biens/${enfant.id}`)).json()) as Bien;
    expect(enfantLu.bienParentId).toBe(parent.id);

    const detache = await appeler(`/api/v1/biens/${parent.id}/detachement`, {
      method: 'POST',
      ifMatch: `"${parentApres.version}"`,
      corps: { bienEnfantId: enfant.id, motif: 'Fin kit démo e2e' },
    });
    expect(detache.status, await detache.clone().text()).toBe(200);

    const apres = (await (await appeler(`/api/v1/biens/${parent.id}/composants`)).json()) as BienResume[];
    expect(apres.some((c) => c.id === enfant.id)).toBe(false);

    const enfantLibre = (await (await appeler(`/api/v1/biens/${enfant.id}`)).json()) as Bien;
    expect(enfantLibre.bienParentId == null).toBe(true);
  });
});
