import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Bien, BienAjoute, EtatDemarrage, PieceMouvement } from '@sigp/contracts';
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
const AGENT_KONE = '40000000-0000-0000-0000-000000000004';
const DATE = '2026-11-20';

describe('Validation simple ou contrôlée (V066)', () => {
  let application: NestFastifyApplication;
  let base: string;
  let jetonGest: string;
  let jetonDpat: string;
  let jetonAdmin: string;
  let categorieId: string | undefined;
  let bureau: string;
  let reserve: string;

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
    const categories = await appeler<{ donnees: { id: string; libelle: string }[] }>(
      '/api/v1/referentiels/categories?taille=200&niveau=CATEGORIE&actif=true',
      200,
    );
    categorieId = categories.donnees.find((c) => c.libelle === 'Matériel informatique')?.id;
    if (!categorieId) return;
    bureau = await lieu('Bureau');
    reserve = await lieu('Réserve');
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

  const lireBien = (id: string) => appeler<Bien>(`/api/v1/biens/${id}`, 200);

  async function bienPret(): Promise<string> {
    const bien = await appeler<BienAjoute>('/api/v1/biens/ajout-simple', 201, {
      corps: {
        libelle: `Validation ${Date.now()}`,
        categorieId,
        localisationId: bureau,
        valeur: '180000',
        date: '2026-11-02',
      },
    });
    await appeler(`/api/v1/biens/${bien.id}/confirmation-etiquetage`, 200, {
      corps: { identifiantEtiquetteScanne: '', sansEtiquettePhysique: true },
    });
    return bien.id;
  }

  const affecter = (bienId: string) =>
    appeler<PieceMouvement>(`/api/v1/biens/${bienId}/affectations`, 201, {
      corps: {
        typeAffectation: 'INDIVIDUELLE',
        detenteur: { type: 'AGENT', id: AGENT_KONE },
        localisationId: bureau,
        dateEffet: DATE,
        etatConstate: 'BON',
        modeSignature: 'PAPIER_SCANNE',
        soumettreDirectement: true,
      },
    });

  const deplacer = (bienId: string, localisationId: string) =>
    appeler<PieceMouvement>(`/api/v1/biens/${bienId}/transferts`, 201, {
      corps: {
        destination: { localisationId },
        dateEffet: DATE,
        motif: 'Changement de lieu',
        soumettreDirectement: true,
      },
    });

  const lieu = async (libelle: string) =>
    (
      await appeler<{ id: string }>('/api/v1/demarrage/lieux', 201, {
        corps: { libelle: `${libelle} ${Date.now()}` },
        jeton: jetonAdmin,
      })
    ).id;

  async function localAutreSite(): Promise<string> {
    const s = Date.now().toString().slice(-6);
    const creer = (corps: unknown) =>
      appeler<{ id: string }>('/api/v1/referentiels/localisations', 201, { corps, jeton: jetonAdmin });
    const pays = await appeler<{ donnees: { id: string }[] }>(
      '/api/v1/referentiels/localisations?niveau=PAYS&statut=ACTIF',
      200,
    );
    const site = await creer({
      code: `S${s}`,
      libelle: `Site ${s}`,
      niveau: 'SITE',
      typeSite: 'SIEGE',
      parentId: pays.donnees[0]!.id,
    });
    return (await creer({ code: `L${s}`, libelle: `Local ${s}`, niveau: 'LOCAL', parentId: site.id })).id;
  }

  it('contrôlée : l’auteur ne valide pas, la pièce attend un valideur', async ({ skip }) => {
    if (!categorieId) skip();
    expect((await regler(false)).validationSimple).toBe(false);
    const bienId = await bienPret();
    const pv = await affecter(bienId);
    expect(pv.statut).toBe('SOUMISE');
    expect((await lireBien(bienId)).detenteur ?? null).toBeNull();
  });

  it('simple : affecter, déplacer et reprendre sont enregistrés en une fois', async ({ skip }) => {
    if (!categorieId) skip();
    expect((await regler(true)).validationSimple).toBe(true);
    const bienId = await bienPret();

    const pv = await affecter(bienId);
    expect(pv.statut).toBe('CLOTUREE');
    expect(pv.numero).toMatch(/^PPC-/);
    expect((await lireBien(bienId)).detenteur?.id).toBe(AGENT_KONE);

    expect((await deplacer(bienId, reserve)).statut).toBe('CLOTUREE');
    let bien = await lireBien(bienId);
    expect(bien.localisationId).toBe(reserve);
    expect(bien.detenteur?.id).toBe(AGENT_KONE);

    // Vers un autre site : pas d'acheminement à réceptionner, le responsable est gardé.
    const ailleurs = await localAutreSite();
    expect((await deplacer(bienId, ailleurs)).statut).toBe('CLOTUREE');
    bien = await lireBien(bienId);
    expect(bien.statut).toBe('EN_SERVICE');
    expect(bien.localisationId).toBe(ailleurs);
    expect(bien.detenteur?.id).toBe(AGENT_KONE);

    const retour = await appeler<PieceMouvement>(`/api/v1/biens/${bienId}/restitutions`, 201, {
      corps: {
        dateEffet: DATE,
        localisationRetourId: bureau,
        etatConstate: 'BON',
        constat: 'RESTITUE',
        soumettreDirectement: true,
      },
    });
    expect(retour.statut).toBe('CLOTUREE');
    bien = await lireBien(bienId);
    expect(bien.statut).toBe('EN_STOCK');
    expect(bien.detenteur ?? null).toBeNull();
  });

  it('contrôlée : un envoi vers un autre site attend sa réception', async ({ skip }) => {
    if (!categorieId) skip();
    await regler(true);
    const bienId = await bienPret();
    await affecter(bienId);
    await regler(false);

    const bordereau = await deplacer(bienId, await localAutreSite());
    const valide = await appeler<PieceMouvement>(`/api/v1/pieces-mouvement/${bordereau.id}/validation`, 200, {
      method: 'POST',
      ifMatch: `"${bordereau.version}"`,
      jeton: jetonDpat,
    });
    expect(valide.statut).toBe('EXPEDIEE');
    expect((await lireBien(bienId)).statut).toBe('EN_TRANSIT');

    await appeler(`/api/v1/biens/${bienId}/reception-transfert`, 200, {
      corps: { dateReception: DATE },
      jeton: jetonDpat,
    });
    expect((await lireBien(bienId)).statut).toBe('EN_SERVICE');
  });

  it('réserve le choix aux administrateurs', async ({ skip }) => {
    if (!categorieId) skip();
    await appeler('/api/v1/demarrage/validation', 403, { method: 'PUT', corps: { simple: true } });
  });
});
