import 'reflect-metadata';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { ApercuMasqueCode, MasqueCode, ModeleEtiquette, Probleme } from '@sigp/contracts';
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
const GABARIT_DEFAUT = '{ENTITE}-{CATEGORIE}-{ANNEE}-{SEQ:6}';

describe('Référentiel : masque de code et étiquettes (US-018)', () => {
  let application: NestFastifyApplication;
  let base: string;
  let jetonAfo: string;
  let jetonDpat: string;

  beforeAll(async () => {
    if (!(await environnementDisponible())) {
      if (process.env['CI']) throw new Error('Keycloak est absent.');
      return;
    }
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

  async function appeler(
    chemin: string,
    options: { method?: string; corps?: unknown; ifMatch?: string; jeton?: string } = {},
  ): Promise<Response> {
    return fetch(`${base}${chemin}`, {
      method: options.method ?? 'GET',
      headers: {
        authorization: `Bearer ${options.jeton ?? jetonAfo}`,
        'x-entite-id': ENTITE_PILOTE,
        ...(options.corps !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(options.ifMatch ? { 'if-match': options.ifMatch } : {}),
      },
      ...(options.corps !== undefined ? { body: JSON.stringify(options.corps) } : {}),
    });
  }

  it('refuse un masque sans SEQ, propose, refuse l’auto-validation puis valide par le DPAT', async ({
    skip,
  }) => {
    if (!base) skip();
    const lu = await appeler('/api/v1/parametres/masque-code');
    expect(lu.status).toBe(200);
    const courant = (await lu.json()) as MasqueCode;
    expect(courant.gabarit).toContain('{SEQ:');

    const sansSeq = await appeler('/api/v1/parametres/masque-code', {
      method: 'PUT',
      ifMatch: `"${courant.version}"`,
      corps: {
        gabarit: '{ENTITE}-{CATEGORIE}-{ANNEE}',
        dateEffet: '2027-01-01',
        motif: 'Essai sans séquence',
      },
    });
    expect(sansSeq.status).toBe(400);
    expect(((await sansSeq.json()) as Probleme).detail).toMatch(/SEQ/i);

    const gabarit = `{ENTITE}-{SITE}-{CATEGORIE}-{SEQ:6}`;
    const dateEffet = new Date().toISOString().slice(0, 10);
    const propose = await appeler('/api/v1/parametres/masque-code', {
      method: 'PUT',
      ifMatch: `"${courant.version}"`,
      corps: { gabarit, dateEffet, motif: 'Nouveau découpage par site' },
    });
    expect(propose.status).toBe(200);
    const enAttente = (await propose.json()) as MasqueCode;
    expect(enAttente.statutValidation).toBe('EN_ATTENTE_VALIDATION');
    expect(enAttente.gabaritPropose).toBe(gabarit);

    // AFO n'a pas masque-code:valider (matrice) — la SoD est aussi portée par le RBAC.
    const auto = await appeler('/api/v1/parametres/masque-code/validation', {
      method: 'POST',
      ifMatch: `"${enAttente.version}"`,
      corps: { commentaire: 'Auto' },
    });
    expect(auto.status).toBe(403);
    expect(((await auto.json()) as Probleme).code).toBe('ACCES_REFUSE');

    const valide = await appeler('/api/v1/parametres/masque-code/validation', {
      method: 'POST',
      ifMatch: `"${enAttente.version}"`,
      jeton: jetonDpat,
      corps: { commentaire: 'Validé par le directeur' },
    });
    expect(valide.status).toBe(200);
    const valideDto = (await valide.json()) as MasqueCode;
    expect(valideDto.statutValidation).toBe('EN_VIGUEUR');
    expect(valideDto.gabarit).toBe(gabarit);
    expect(valideDto.dateEffet).toBe(dateEffet);

    const apercuSite = await appeler(
      `/api/v1/parametres/masque-code/apercu?gabarit=${encodeURIComponent(gabarit)}`,
    );
    expect(apercuSite.status).toBe(200);
    const exempleSite = (await apercuSite.json()) as ApercuMasqueCode;
    expect(exempleSite.exemple).toMatch(/^PILOTE-SIEGE-CAT-\d{6}$/);

    const apercu = await appeler(
      `/api/v1/parametres/masque-code/apercu?gabarit=${encodeURIComponent(GABARIT_DEFAUT)}`,
    );
    expect(apercu.status).toBe(200);
    const exemple = (await apercu.json()) as ApercuMasqueCode;
    expect(exemple.exemple).toMatch(/^PILOTE-CAT-\d{4}-\d{6}$/);

    // L’aperçu ne consomme pas la séquence : deux appels consécutifs donnent le même exemple.
    const apercuBis = await appeler(
      `/api/v1/parametres/masque-code/apercu?gabarit=${encodeURIComponent(GABARIT_DEFAUT)}`,
    );
    expect(apercuBis.status).toBe(200);
    expect(((await apercuBis.json()) as ApercuMasqueCode).exemple).toBe(exemple.exemple);

    const histo = await appeler('/api/v1/parametres/masque-code/historique');
    expect(histo.status).toBe(200);
    const versions = (await histo.json()) as Array<{ gabarit: string; statut: string; dateEffet: string }>;
    expect(versions.length).toBeGreaterThan(0);
    expect(versions.some((v) => v.statut === 'VALIDE' && v.gabarit === gabarit)).toBe(true);

    const etiquette = await appeler('/api/v1/parametres/modeles-etiquettes', {
      method: 'POST',
      corps: {
        libelle: `Test ${Date.now().toString().slice(-5)}`,
        symbologie: 'QR',
        largeurMm: 50,
        hauteurMm: 25,
        champs: ['codeBien', 'libelle'],
      },
    });
    expect(etiquette.status).toBe(201);
    expect(((await etiquette.json()) as ModeleEtiquette).symbologie).toBe('QR');

    // Restaure le gabarit standard pour ne pas perturber les autres suites e2e.
    const apres = await appeler('/api/v1/parametres/masque-code');
    const courantApres = (await apres.json()) as MasqueCode;
    const restore = await appeler('/api/v1/parametres/masque-code', {
      method: 'PUT',
      ifMatch: `"${courantApres.version}"`,
      corps: {
        gabarit: GABARIT_DEFAUT,
        dateEffet,
        motif: 'Restauration gabarit standard après test',
      },
    });
    expect(restore.status).toBe(200);
    const restoreDto = (await restore.json()) as MasqueCode;
    const valideRestore = await appeler('/api/v1/parametres/masque-code/validation', {
      method: 'POST',
      ifMatch: `"${restoreDto.version}"`,
      jeton: jetonDpat,
      corps: { commentaire: 'Restauration' },
    });
    expect(valideRestore.status).toBe(200);
    expect(((await valideRestore.json()) as MasqueCode).gabarit).toBe(GABARIT_DEFAUT);
  });
});
