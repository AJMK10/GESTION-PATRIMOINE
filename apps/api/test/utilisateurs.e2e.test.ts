import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Agent, PageStructure, PageUtilisateur, Utilisateur } from '@sigp/contracts';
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
const CIBLE = '50000000-0000-0000-0000-000000000005'; // f.konate

describe('Utilisateurs (US-002)', () => {
  let application: NestFastifyApplication;
  let base: string;
  let jetonAdmin: string;

  beforeAll(async () => {
    if (!(await environnementDisponible())) {
      if (process.env['CI']) throw new Error('Keycloak est absent.');
      return;
    }
    jetonAdmin = await jeton('admin.kone');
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
    options: { method?: string; corps?: unknown; ifMatch?: string; formData?: FormData } = {},
  ): Promise<Response> {
    return fetch(`${base}${chemin}`, {
      method: options.method ?? 'GET',
      headers: {
        authorization: `Bearer ${jetonAdmin}`,
        'x-entite-id': ENTITE_PILOTE,
        ...(options.corps !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(options.ifMatch ? { 'if-match': options.ifMatch } : {}),
        ...(options.formData ? { 'idempotency-key': randomUUID() } : {}),
      },
      ...(options.corps !== undefined ? { body: JSON.stringify(options.corps) } : {}),
      ...(options.formData ? { body: options.formData } : {}),
    });
  }

  it('liste, suspend et réactive un utilisateur', async ({ skip }) => {
    if (!base) skip();

    const liste = await appeler('/api/v1/utilisateurs?page=1&taille=50');
    expect(liste.status).toBe(200);
    const page = (await liste.json()) as PageUtilisateur;
    expect(page.total).toBeGreaterThan(0);
    expect((page.donnees as Utilisateur[]).some((u) => u.id === CIBLE)).toBe(true);
    expect((page.donnees as Utilisateur[])[0]?.matricule).toBeTruthy();

    const fiche = await appeler(`/api/v1/utilisateurs/${CIBLE}`);
    expect(fiche.status).toBe(200);
    let user = (await fiche.json()) as Utilisateur;

    if (user.statut === 'SUSPENDU') {
      const react = await appeler(`/api/v1/utilisateurs/${CIBLE}/reactivation`, {
        method: 'POST',
        ifMatch: `"${user.version}"`,
        corps: { motif: 'Remise à l’état actif avant test e2e' },
      });
      expect(react.status).toBe(200);
      user = (await react.json()) as Utilisateur;
    }
    expect(user.statut).toBe('ACTIF');

    const suspens = await appeler(`/api/v1/utilisateurs/${CIBLE}/suspension`, {
      method: 'POST',
      ifMatch: `"${user.version}"`,
      corps: { motif: 'Suspension e2e utilisateurs' },
    });
    expect(suspens.status).toBe(200);
    const suspendu = (await suspens.json()) as Utilisateur;
    expect(suspendu.statut).toBe('SUSPENDU');

    const react2 = await appeler(`/api/v1/utilisateurs/${CIBLE}/reactivation`, {
      method: 'POST',
      ifMatch: `"${suspendu.version}"`,
      corps: { motif: 'Réactivation e2e utilisateurs' },
    });
    expect(react2.status).toBe(200);
    const actif = (await react2.json()) as Utilisateur;
    expect(actif.statut).toBe('ACTIF');

    const profils = await appeler('/api/v1/profils');
    expect(profils.status).toBe(200);
    const listeProfils = (await profils.json()) as { id: string; code: string }[];
    expect(listeProfils.length).toBeGreaterThan(0);
  });

  it('crée un agent, un compte et dépose une photo de profil', async ({ skip }) => {
    if (!base) skip();
    const s = Date.now().toString().slice(-6);

    const structures = await appeler('/api/v1/referentiels/structures?page=1&taille=5&statut=ACTIF');
    expect(structures.status).toBe(200);
    const pageStruct = (await structures.json()) as PageStructure;
    const structureId = pageStruct.donnees?.[0]?.id;
    expect(structureId).toBeTruthy();

    const agentRes = await appeler('/api/v1/referentiels/agents', {
      method: 'POST',
      corps: {
        matricule: `E2E${s}`,
        nom: 'E2E',
        prenoms: 'Photo',
        structureId,
        emailProfessionnel: `photo.e2e.${s}@pilote.example`,
      },
    });
    expect(agentRes.status).toBe(201);
    const agent = (await agentRes.json()) as Agent;

    const userRes = await appeler('/api/v1/utilisateurs', {
      method: 'POST',
      corps: {
        agentId: agent.id,
        identifiant: `photo.e2e.${s}`,
        email: `photo.e2e.${s}@pilote.example`,
        source: 'LOCAL',
      },
    });
    expect(userRes.status).toBe(201);
    const user = (await userRes.json()) as Utilisateur;
    expect(user.matricule).toBe(`E2E${s}`);
    expect(user.nomComplet).toContain('Photo');

    // PNG 1x1
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    );
    const form = new FormData();
    form.append('fichier', new Blob([png], { type: 'image/png' }), 'avatar.png');
    const photoRes = await appeler(`/api/v1/utilisateurs/${user.id}/photo-profil`, {
      method: 'PUT',
      formData: form,
    });
    expect(photoRes.status).toBe(200);
    const avecPhoto = (await photoRes.json()) as Utilisateur;
    expect(avecPhoto.photoProfilDocumentId).toBeTruthy();
    expect(avecPhoto.photoProfilUrl).toContain('/photo-profil');

    const getPhoto = await appeler(`/api/v1/utilisateurs/${user.id}/photo-profil`);
    expect(getPhoto.status).toBe(200);
    expect(getPhoto.headers.get('content-type')).toMatch(/image\//);
  });
});
