import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import { NestFactory } from '@nestjs/core';
import pg from 'pg';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { EtatDemarrage } from '@sigp/contracts';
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

type Ot = {
  id: string;
  statut: string;
  version: number;
  valideurDesigneId?: string | null;
  valideurDesigneNom?: string | null;
};

describe('Interventions : valideur désigné et validation simple (V074)', () => {
  let application: NestFastifyApplication;
  let base: string;
  let jetonGest: string;
  let jetonDpat: string;
  let jetonAdmin: string;
  let bienId: string | undefined;

  beforeAll(async () => {
    if (!(await environnementDisponible())) {
      if (process.env['CI']) throw new Error('Keycloak est absent.');
      return;
    }
    jetonGest = await jeton('a.bamba');
    jetonDpat = await jeton('k.traore');
    jetonAdmin = await jeton('f.konate');
    application = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter(), {
      logger: false,
    });
    await preparer(application);
    await application.listen(0, '127.0.0.1');
    const adresse = application.getHttpServer().address() as { port: number };
    base = `http://127.0.0.1:${adresse.port}`;
    const biens = await appeler<{ donnees: { id: string }[] }>(
      '/api/v1/biens?taille=1&statut=EN_SERVICE',
      200,
    );
    bienId = biens.donnees[0]?.id;
    // Les comptes de test n'ont le profil maintenance que si on le leur a donné : sinon on saute.
    const acces = await fetch(`${base}/api/v1/ordres-travail/valideurs`, {
      headers: { authorization: `Bearer ${jetonGest}`, 'x-entite-id': ENTITE_PILOTE },
    });
    if (!acces.ok) bienId = undefined;
  }, 60_000);

  afterAll(async () => {
    if (base) await regler(false);
    await application?.close();
  });

  async function appeler<T>(
    chemin: string,
    statutAttendu: number,
    options: { method?: string; corps?: unknown; ifMatch?: string; jeton?: string } = {},
  ): Promise<T> {
    const reponse = await fetch(`${base}${chemin}`, {
      method: options.method ?? (options.corps !== undefined ? 'POST' : 'GET'),
      headers: {
        authorization: `Bearer ${options.jeton ?? jetonGest}`,
        'x-entite-id': ENTITE_PILOTE,
        'idempotency-key': randomUUID(),
        ...(options.corps !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(options.ifMatch ? { 'if-match': options.ifMatch } : {}),
      },
      ...(options.corps !== undefined ? { body: JSON.stringify(options.corps) } : {}),
    });
    const texte = await reponse.text();
    expect(reponse.status, texte).toBe(statutAttendu);
    return (texte ? JSON.parse(texte) : undefined) as T;
  }

  const regler = (simple: boolean) =>
    appeler<EtatDemarrage>('/api/v1/demarrage/validation', 200, {
      method: 'PUT',
      corps: { simple },
      jeton: jetonAdmin,
    });

  const creerOt = () =>
    appeler<Ot>('/api/v1/ordres-travail', 201, {
      corps: { bienId, libelle: `Panne ${Date.now()}`, typeOt: 'CORRECTIF', priorite: 'NORMALE' },
    });

  it('contrôlée : on choisit le valideur par son nom, il est prévenu, lui seul peut valider', async () => {
    if (!base || !bienId) return;
    await regler(false);
    const ot = await creerOt();
    const valideurs = await appeler<{ id: string; nom: string }[]>('/api/v1/ordres-travail/valideurs', 200);
    const moi = await appeler<{ utilisateurId: string }>('/api/v1/moi', 200, { jeton: jetonDpat });
    const dpat = valideurs.find((v) => v.id === moi.utilisateurId);
    expect(dpat?.nom).toBeTruthy();

    // Sans valideur : refusé.
    const sansValideur = await fetch(`${base}/api/v1/ordres-travail/${ot.id}/soumission`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${jetonGest}`,
        'x-entite-id': ENTITE_PILOTE,
        'content-type': 'application/json',
        'if-match': `"${ot.version}"`,
      },
      body: '{}',
    });
    expect(sansValideur.ok).toBe(false);

    const soumis = await appeler<Ot>(`/api/v1/ordres-travail/${ot.id}/soumission`, 201, {
      corps: { valideurId: dpat!.id },
      ifMatch: `"${ot.version}"`,
    });
    expect(soumis.statut).toBe('SOUMIS');
    expect(soumis.valideurDesigneNom).toBe(dpat!.nom);

    const notifs = await appeler<{ donnees: { objetId?: string | null; titre: string }[] }>(
      '/api/v1/notifications?taille=50',
      200,
      { jeton: jetonDpat },
    );
    expect(notifs.donnees.some((n) => n.objetId === ot.id && n.titre === 'Intervention à valider')).toBe(
      true,
    );

    const refus = await fetch(`${base}/api/v1/ordres-travail/${ot.id}/validation`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${jetonGest}`,
        'x-entite-id': ENTITE_PILOTE,
        'if-match': `"${soumis.version}"`,
      },
    });
    const corpsRefus = (await refus.json()) as { detail?: string };
    expect(refus.ok).toBe(false);
    expect(corpsRefus.detail).toContain(dpat!.nom);

    const valide = await appeler<Ot>(`/api/v1/ordres-travail/${ot.id}/validation`, 201, {
      method: 'POST',
      ifMatch: `"${soumis.version}"`,
      jeton: jetonDpat,
    });
    expect(valide.statut).toBe('VALIDE');
  });

  it('simple : l’auteur valide lui-même son intervention', async () => {
    if (!base || !bienId) return;
    await regler(true);
    const ot = await creerOt();
    const valide = await appeler<Ot>(`/api/v1/ordres-travail/${ot.id}/validation`, 201, {
      method: 'POST',
      ifMatch: `"${ot.version}"`,
    });
    expect(valide.statut).toBe('VALIDE');
  });

  it('bien proposé à la sortie entre-temps : message clair au lieu de « T09 »', async () => {
    if (!base || !bienId) return;
    await regler(true);
    const libre = await appeler<{ donnees: { id: string }[] }>(
      '/api/v1/biens?taille=1&statut=EN_SERVICE',
      200,
    );
    const cible = libre.donnees[0]?.id;
    if (!cible) return;
    const ot = await appeler<Ot>('/api/v1/ordres-travail', 201, {
      corps: { bienId: cible, libelle: `Panne ${Date.now()}`, typeOt: 'CORRECTIF', priorite: 'NORMALE' },
    });
    const db = new pg.Client({ connectionString: 'postgres://postgres:postgres_dev@localhost:5432/sigp' });
    await db.connect();
    try {
      await db.query(`UPDATE patrimoine.bien SET statut = 'PROPOSE_REFORME' WHERE id = $1`, [cible]);
      const refus = await fetch(`${base}/api/v1/ordres-travail/${ot.id}/validation`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${jetonGest}`,
          'x-entite-id': ENTITE_PILOTE,
          'idempotency-key': randomUUID(),
          'if-match': `"${ot.version}"`,
        },
      });
      const corps = (await refus.json()) as { detail: string };
      expect(refus.ok).toBe(false);
      expect(corps.detail).toContain('proposé à la sortie');
      expect(corps.detail).toContain('Réparer plutôt');
    } finally {
      await db.query(`UPDATE patrimoine.bien SET statut = 'EN_SERVICE' WHERE id = $1`, [cible]);
      await db.end();
    }
  });

  it('bien en stock : la réparation se valide et le bien reste en stock', async () => {
    if (!base || !bienId) return;
    await regler(true);
    const stock = await appeler<{ donnees: { id: string }[] }>('/api/v1/biens?taille=1&statut=EN_STOCK', 200);
    const cible = stock.donnees[0]?.id;
    if (!cible) return;
    const ot = await appeler<Ot>('/api/v1/ordres-travail', 201, {
      corps: {
        bienId: cible,
        libelle: `Panne stock ${Date.now()}`,
        typeOt: 'CORRECTIF',
        priorite: 'NORMALE',
      },
    });
    const valide = await appeler<Ot>(`/api/v1/ordres-travail/${ot.id}/validation`, 201, {
      method: 'POST',
      ifMatch: `"${ot.version}"`,
    });
    expect(valide.statut).toBe('VALIDE');
    const bien = await appeler<{ statut: string }>(`/api/v1/biens/${cible}`, 200);
    expect(bien.statut).toBe('EN_STOCK');
  });
});
