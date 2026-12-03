import 'reflect-metadata';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { DefinitionCircuit, PageDefinitionCircuit } from '@sigp/contracts';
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

describe('US-090 : définitions de circuits', () => {
  let application: NestFastifyApplication;
  let base: string;
  let jetonGest: string;
  let jetonAfo: string;
  let jetonDpat: string;

  beforeAll(async () => {
    if (!(await environnementDisponible())) {
      if (process.env['CI']) throw new Error('Keycloak est absent.');
      return;
    }
    jetonGest = await jeton('a.bamba');
    jetonAfo = await jeton('f.konate');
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

  it('liste et lit les circuits (lecteur)', async ({ skip }) => {
    if (!base) skip();
    const liste = await fetch(`${base}/api/v1/definitions-circuit?taille=20`, {
      headers: { authorization: `Bearer ${jetonDpat}`, 'x-entite-id': ENTITE_PILOTE },
    });
    expect(liste.status, await liste.clone().text()).toBe(200);
    const page = (await liste.json()) as PageDefinitionCircuit;
    const donnees = (page.donnees ?? []) as DefinitionCircuit[];
    if (donnees.length === 0) return;
    const demo = donnees[0]!;
    const detail = await fetch(`${base}/api/v1/definitions-circuit/${demo.id}`, {
      headers: { authorization: `Bearer ${jetonDpat}`, 'x-entite-id': ENTITE_PILOTE },
    });
    expect(detail.status).toBe(200);
    const circuit = (await detail.json()) as DefinitionCircuit;
    expect(circuit.id).toBe(demo.id);
    expect(circuit.etapes.length).toBeGreaterThanOrEqual(0);
  });

  it('crée, modifie, soumet et approuve un circuit (SoD)', async ({ skip }) => {
    if (!base) skip();
    const code = `CIRC_E2E_${Date.now().toString(36).toUpperCase()}`;

    const creation = await fetch(`${base}/api/v1/definitions-circuit`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${jetonAfo}`,
        'x-entite-id': ENTITE_PILOTE,
        'content-type': 'application/json',
        'idempotency-key': crypto.randomUUID(),
      },
      body: JSON.stringify({
        code,
        libelle: 'Circuit e2e sortie',
        typeObjet: 'DOSSIER_SORTIE',
        etapes: [
          {
            ordre: 1,
            libelle: 'Validation directeur',
            mode: 'SEQUENTIEL',
            affectation: { type: 'PROFIL', profilCode: 'DIRECTEUR_PATRIMOINE' },
          },
        ],
      }),
    });
    expect(creation.status, await creation.clone().text()).toBe(201);
    const cree = (await creation.json()) as DefinitionCircuit;
    expect(cree.statut).toBe('BROUILLON');
    expect(cree.etapes).toHaveLength(1);
    expect(cree.version).toBeGreaterThanOrEqual(1);

    const patch = await fetch(`${base}/api/v1/definitions-circuit/${cree.id}`, {
      method: 'PATCH',
      headers: {
        authorization: `Bearer ${jetonAfo}`,
        'x-entite-id': ENTITE_PILOTE,
        'content-type': 'application/merge-patch+json',
        'if-match': `"${cree.version}"`,
      },
      body: JSON.stringify({
        libelle: 'Circuit e2e sortie (rev)',
        etapes: [
          {
            ordre: 1,
            libelle: 'Avis gestionnaire',
            mode: 'SEQUENTIEL',
            affectation: { type: 'PROFIL', profilCode: 'GESTIONNAIRE_PATRIMOINE' },
          },
          {
            ordre: 2,
            libelle: 'Validation directeur',
            mode: 'SEQUENTIEL',
            affectation: { type: 'PROFIL', profilCode: 'DIRECTEUR_PATRIMOINE' },
          },
        ],
      }),
    });
    expect(patch.status, await patch.clone().text()).toBe(200);
    const modifie = (await patch.json()) as DefinitionCircuit;
    expect(modifie.libelle).toContain('rev');
    expect(modifie.etapes).toHaveLength(2);

    const soumission = await fetch(`${base}/api/v1/definitions-circuit/${modifie.id}/soumission`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${jetonAfo}`,
        'x-entite-id': ENTITE_PILOTE,
        'if-match': `"${modifie.version}"`,
      },
    });
    expect(soumission.status, await soumission.clone().text()).toBe(200);
    const soumis = (await soumission.json()) as DefinitionCircuit;
    expect(soumis.statut).toBe('EN_ATTENTE_APPROBATION');

    const sod = await fetch(`${base}/api/v1/definitions-circuit/${soumis.id}/approbation`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${jetonAfo}`,
        'x-entite-id': ENTITE_PILOTE,
        'if-match': `"${soumis.version}"`,
      },
    });
    expect(sod.status).toBeGreaterThanOrEqual(400);

    const approbation = await fetch(`${base}/api/v1/definitions-circuit/${soumis.id}/approbation`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${jetonDpat}`,
        'x-entite-id': ENTITE_PILOTE,
        'if-match': `"${soumis.version}"`,
      },
    });
    expect(approbation.status, await approbation.clone().text()).toBe(200);
    const valide = (await approbation.json()) as DefinitionCircuit;
    expect(valide.statut).toBe('EN_VIGUEUR');
    expect(valide.etapes).toHaveLength(2);

    void jetonGest;
  });
});
