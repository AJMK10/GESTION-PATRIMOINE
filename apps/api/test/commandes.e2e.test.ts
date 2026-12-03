import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Commande, Probleme } from '@sigp/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module.js';
import { preparer } from '../src/preparer.js';
import { BaseDeDonnees } from '../src/socle/base-de-donnees.service.js';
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

describe('Acquisition : commandes (US-020)', () => {
  let application: NestFastifyApplication;
  let base: string;
  let jetonGest: string;

  beforeAll(async () => {
    if (!(await environnementDisponible())) {
      if (process.env['CI']) throw new Error('Keycloak est absent.');
      return;
    }
    jetonGest = await jeton('a.bamba');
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
    options: { method?: string; corps?: unknown; ifMatch?: string; cle?: string } = {},
  ): Promise<Response> {
    return fetch(`${base}${chemin}`, {
      method: options.method ?? 'GET',
      headers: {
        authorization: `Bearer ${jetonGest}`,
        'x-entite-id': ENTITE_PILOTE,
        ...(options.corps !== undefined
          ? {
              'content-type':
                options.method === 'PATCH' ? 'application/merge-patch+json' : 'application/json',
            }
          : {}),
        ...(options.ifMatch ? { 'if-match': options.ifMatch } : {}),
        ...(options.cle ? { 'idempotency-key': options.cle } : {}),
      },
      ...(options.corps !== undefined ? { body: JSON.stringify(options.corps) } : {}),
    });
  }

  it('crée une commande, refuse le doublon, solde le reliquat et refuse une catégorie non utilisable', async ({
    skip,
  }) => {
    if (!base) skip();
    const s = Date.now().toString().slice(-6);
    const numero = `BC-2026-${s}`;

    const cree = await appeler('/api/v1/commandes', {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        typeEngagement: 'COMMANDE',
        numero,
        date: '2026-11-02',
        fournisseurId: FOURNISSEUR,
        devise: 'XOF',
        lignes: [
          {
            designation: 'Ordinateur portable',
            categorieId: PORT,
            quantiteCommandee: '10',
            prixUnitaireHt: '650000',
          },
        ],
      },
    });
    expect(cree.status).toBe(201);
    const commande = (await cree.json()) as Commande;
    expect(commande.statut).toBe('OUVERTE');
    expect(commande.lignes[0]?.reliquat).toBe('10');
    expect(commande.montantTotalHt).toBe('6500000');

    const doublon = await appeler('/api/v1/commandes', {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        typeEngagement: 'COMMANDE',
        numero,
        date: '2026-11-03',
        fournisseurId: FOURNISSEUR,
        devise: 'XOF',
        lignes: [
          {
            designation: 'Doublon',
            categorieId: PORT,
            quantiteCommandee: '1',
            prixUnitaireHt: '1',
          },
        ],
      },
    });
    const corpsDoublon = (await doublon.json()) as Probleme;
    expect(doublon.status, JSON.stringify(corpsDoublon)).toBe(409);
    expect(corpsDoublon.detail).toMatch(/existe déjà/i);

    await application.get(BaseDeDonnees).avecEntites([ENTITE_PILOTE], async (client) => {
      await client.query(`UPDATE acquisition.ligne_commande SET quantite_acceptee = 8 WHERE id = $1`, [
        commande.lignes[0]!.id,
      ]);
    });

    const reduction = await appeler(`/api/v1/commandes/${commande.id}`, {
      method: 'PATCH',
      ifMatch: `"${commande.version}"`,
      corps: { lignes: [{ id: commande.lignes[0]!.id, quantiteCommandee: '6' }] },
    });
    expect(reduction.status).toBe(422);
    expect(((await reduction.json()) as Probleme).code).toBe('QUANTITE_INFERIEURE_A_RECUE');

    const relue = (await (await appeler(`/api/v1/commandes/${commande.id}`)).json()) as Commande;
    const solde = await appeler(`/api/v1/commandes/${commande.id}/lignes/${relue.lignes[0]!.id}/solde`, {
      method: 'POST',
      ifMatch: `"${relue.version}"`,
      corps: { motif: 'Fin de marché' },
    });
    expect(solde.status).toBe(200);
    const soldee = (await solde.json()) as Commande;
    expect(soldee.statut).toBe('SOLDEE');
    expect(soldee.lignes[0]?.soldee).toBe(true);
    expect(soldee.lignes[0]?.reliquat).toBe('0');

    const sansParam = await application.get(BaseDeDonnees).avecEntites([ENTITE_PILOTE], async (client) => {
      const r = await client.query<{ id: string }>(
        `INSERT INTO referentiel.categorie
           (entite_id, code, libelle, niveau, type_bien, nature_defaut, cree_par)
         VALUES ($1, $2, 'Sans params', 'FAMILLE', 'MOBILIER', 'IMMOBILISATION',
                 '00000000-0000-0000-0000-000000000000')
         RETURNING id`,
        [ENTITE_PILOTE, `X${s}`.slice(0, 10)],
      );
      return r.rows[0]!.id;
    });
    const refusee = await appeler('/api/v1/commandes', {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        typeEngagement: 'COMMANDE',
        numero: `BC-BAD-${s}`,
        date: '2026-11-02',
        fournisseurId: FOURNISSEUR,
        devise: 'XOF',
        lignes: [
          {
            designation: 'Invalide',
            categorieId: sansParam,
            quantiteCommandee: '1',
            prixUnitaireHt: '1000',
          },
        ],
      },
    });
    expect(refusee.status).toBe(422);
    expect(((await refusee.json()) as Probleme).code).toBe('CATEGORIE_NON_UTILISABLE');
  });
});
