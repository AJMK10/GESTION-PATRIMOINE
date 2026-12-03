import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Ecriture, LotExport, PageEcriture, PageLotExport, TacheAsynchrone } from '@sigp/contracts';
import pg from 'pg';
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
const PG_ADMIN = process.env['DATABASE_ADMIN_URL'] ?? 'postgres://postgres:postgres_dev@localhost:5432/sigp';

describe('US-057 : écritures et lots d’export', () => {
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

  it('liste et lit une écriture', async ({ skip }) => {
    if (!base) skip();
    const liste = await fetch(`${base}/api/v1/ecritures?taille=10`, {
      headers: { authorization: `Bearer ${jetonGest}`, 'x-entite-id': ENTITE_PILOTE },
    });
    expect(liste.status, await liste.clone().text()).toBe(200);
    const page = (await liste.json()) as PageEcriture;
    expect(page.total).toBeGreaterThanOrEqual(1);
    expect(page.donnees.length).toBeGreaterThanOrEqual(1);
    const id = page.donnees[0]!.id;
    const detail = await fetch(`${base}/api/v1/ecritures/${id}`, {
      headers: { authorization: `Bearer ${jetonGest}`, 'x-entite-id': ENTITE_PILOTE },
    });
    expect(detail.status).toBe(200);
    const ecriture = (await detail.json()) as Ecriture;
    expect(ecriture.id).toBe(id);
    expect(ecriture.lignes.length).toBeGreaterThanOrEqual(2);
    expect(ecriture.statut).toBe('GENEREE');
  });

  it('génère un lot d’export CSV et le contrôle', async ({ skip }) => {
    if (!base) skip();
    const admin = new pg.Client({ connectionString: PG_ADMIN });
    await admin.connect();
    await admin.query(
      `UPDATE comptabilite.ecriture
       SET lot_export_id = NULL, statut_integration = 'GENERE'
       WHERE entite_id = $1 AND date_comptable BETWEEN '2026-11-01' AND '2026-12-31'`,
      [ENTITE_PILOTE],
    );
    await admin.end();

    const creation = await fetch(`${base}/api/v1/lots-export`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${jetonGest}`,
        'x-entite-id': ENTITE_PILOTE,
        'content-type': 'application/json',
        'idempotency-key': randomUUID(),
      },
      body: JSON.stringify({ dateDebut: '2026-11-01', dateFin: '2026-12-31', format: 'CSV_NORME' }),
    });
    expect(creation.status, await creation.clone().text()).toBe(202);
    const tache = (await creation.json()) as TacheAsynchrone;
    expect(tache.statut).toBe('TERMINEE');
    const lotId = (tache.resultat as { ressourceId?: string } | undefined)?.ressourceId;
    expect(lotId).toBeTruthy();

    const detail = await fetch(`${base}/api/v1/lots-export/${lotId}`, {
      headers: { authorization: `Bearer ${jetonGest}`, 'x-entite-id': ENTITE_PILOTE },
    });
    expect(detail.status).toBe(200);
    const lot = (await detail.json()) as LotExport;
    expect(lot.nombreEcritures).toBeGreaterThanOrEqual(1);
    expect(lot.format).toBe('CSV_NORME');

    const controle = await fetch(`${base}/api/v1/lots-export/${lotId}/controle`, {
      headers: { authorization: `Bearer ${jetonGest}`, 'x-entite-id': ENTITE_PILOTE },
    });
    expect(controle.status).toBe(200);
    const ctr = (await controle.json()) as { equilibre: boolean };
    expect(ctr.equilibre).toBe(true);

    const fichier = await fetch(`${base}/api/v1/lots-export/${lotId}/fichier`, {
      headers: { authorization: `Bearer ${jetonGest}`, 'x-entite-id': ENTITE_PILOTE },
    });
    expect(fichier.status).toBe(200);
    const csv = await fichier.text();
    expect(csv).toContain('numero;date_comptable;journal');

    const lots = await fetch(`${base}/api/v1/lots-export`, {
      headers: { authorization: `Bearer ${jetonGest}`, 'x-entite-id': ENTITE_PILOTE },
    });
    expect(lots.status).toBe(200);
    const page = (await lots.json()) as PageLotExport;
    expect(page.donnees.some((l: LotExport) => l.id === lotId)).toBe(true);
  });
});
