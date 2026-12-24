import 'reflect-metadata';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { SimulationAmortissement } from '@sigp/contracts';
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

describe('US-052 : simulation de plan', () => {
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

  it('simule un plan linéaire sans persistance', async ({ skip }) => {
    if (!base) skip();
    const reponse = await fetch(`${base}/api/v1/simulations-plan`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${jetonGest}`,
        'x-entite-id': ENTITE_PILOTE,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        parametres: {
          typePlan: 'COMPTABLE',
          methode: 'LINEAIRE',
          dureeMois: 12,
          baseAmortissable: '120000.00',
          valeurResiduelle: '0.00',
          dateDebut: '2026-01-01',
        },
      }),
    });
    expect(reponse.status, await reponse.clone().text()).toBe(200);
    const sim = (await reponse.json()) as SimulationAmortissement;
    expect(sim.lignes.length).toBe(12);
    expect(sim.totalDotations).toBe('120000.00');
    expect(sim.lignes[0]!.statut).toBe('PREVISIONNELLE');
  });

  it('simule un dégressif : annuité fixe par exercice, passage au linéaire, bien soldé', async ({ skip }) => {
    if (!base) skip();
    const reponse = await fetch(`${base}/api/v1/simulations-plan`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${jetonGest}`,
        'x-entite-id': ENTITE_PILOTE,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        parametres: {
          typePlan: 'COMPTABLE',
          methode: 'DEGRESSIF',
          dureeMois: 60,
          baseAmortissable: '10000000.00',
          valeurResiduelle: '0.00',
          dateDebut: '2026-04-15',
        },
      }),
    });
    expect(reponse.status, await reponse.clone().text()).toBe(200);
    const sim = (await reponse.json()) as SimulationAmortissement;
    // Coefficient de la table de l'entité pour 5 ans : 1,75 (taux 35 %).
    expect(sim.parametres.coefficientDegressif).toBe('1.75');
    const parAnnee: Record<string, number> = {};
    for (const l of sim.lignes) parAnnee[l.exercice!] = (parAnnee[l.exercice!] ?? 0) + Number(l.dotation);
    // 2026 : 35 % × 9/12 ; 2027-2028 : 35 % de la valeur restante ; 2029 : passage au linéaire.
    // Francs CFA entiers (0 décimale) : la dernière année absorbe l'arrondi, total = 10 000 000.
    const attendu = {
      '2026': 2_625_000,
      '2027': 2_581_250,
      '2028': 1_677_813,
      '2029': 1_557_969,
      '2030': 1_557_968,
    };
    expect(Object.keys(parAnnee)).toEqual(Object.keys(attendu));
    for (const [annee, montant] of Object.entries(attendu)) expect(parAnnee[annee]).toBeCloseTo(montant, 2);
    expect(sim.lignes.at(-1)).toMatchObject({ dateFin: '2030-12-31', vnc: '0.00' });
  });

  it('applique le coefficient choisi pour la simulation', async ({ skip }) => {
    if (!base) skip();
    const reponse = await fetch(`${base}/api/v1/simulations-plan`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${jetonGest}`,
        'x-entite-id': ENTITE_PILOTE,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        parametres: {
          typePlan: 'COMPTABLE',
          methode: 'DEGRESSIF',
          dureeMois: 60,
          coefficientDegressif: '2',
          baseAmortissable: '10000000.00',
          valeurResiduelle: '0.00',
          dateDebut: '2026-01-01',
        },
      }),
    });
    expect(reponse.status, await reponse.clone().text()).toBe(200);
    const sim = (await reponse.json()) as SimulationAmortissement;
    expect(sim.parametres.coefficientDegressif).toBe('2');
    const an2026 = sim.lignes
      .filter((l) => l.exercice === '2026')
      .reduce((t, l) => t + Number(l.dotation), 0);
    expect(an2026).toBeCloseTo(4_000_000, 2);
  });
});
