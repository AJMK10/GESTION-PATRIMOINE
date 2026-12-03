import 'reflect-metadata';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Probleme, TauxChange, ValeurReferentiel } from '@sigp/contracts';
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

describe('Référentiel : listes et taux (US-016)', () => {
  let application: NestFastifyApplication;
  let base: string;
  let jetonAfo: string;

  beforeAll(async () => {
    if (!(await environnementDisponible())) {
      if (process.env['CI']) throw new Error('Keycloak est absent.');
      return;
    }
    jetonAfo = await jeton('f.konate');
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
    options: { method?: string; corps?: unknown; ifMatch?: string } = {},
  ): Promise<Response> {
    return fetch(`${base}${chemin}`, {
      method: options.method ?? 'GET',
      headers: {
        authorization: `Bearer ${jetonAfo}`,
        'x-entite-id': ENTITE_PILOTE,
        ...(options.corps !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(options.ifMatch ? { 'if-match': options.ifMatch } : {}),
      },
      ...(options.corps !== undefined ? { body: JSON.stringify(options.corps) } : {}),
    });
  }

  it('ajoute un motif, protège ACHAT et saisit un taux EUR→XOF', async ({ skip }) => {
    if (!base) skip();
    const s = Date.now().toString().slice(-5);

    const motif = await appeler('/api/v1/referentiels/listes/MOTIF_TRANSFERT', {
      method: 'POST',
      corps: { code: `REORG_${s}`, libelle: 'Réorganisation', ordre: 99 },
    });
    expect(motif.status).toBe(201);
    expect(((await motif.json()) as ValeurReferentiel).code).toBe(`REORG_${s}`);

    const modes = await appeler('/api/v1/referentiels/listes/MODE_ENTREE?statut=ACTIF&taille=50');
    expect(modes.status).toBe(200);
    const achat = ((await modes.json()) as { donnees: ValeurReferentiel[] }).donnees.find(
      (v) => v.code === 'ACHAT',
    );
    expect(achat?.systeme).toBe(true);

    const desactiver = await appeler(`/api/v1/referentiels/valeurs/${achat!.id}/desactivation`, {
      method: 'POST',
      ifMatch: `"${achat!.version}"`,
      corps: { typeReferentiel: 'MODE_ENTREE' },
    });
    expect(desactiver.status).toBe(422);
    expect(((await desactiver.json()) as Probleme).detail).toMatch(/système/i);

    const offset = Date.now() % 360;
    const dateTaux = new Date(Date.UTC(2025, 0, 1 + offset)).toISOString().slice(0, 10);
    const taux = await appeler('/api/v1/referentiels/devises/EUR/taux', {
      method: 'POST',
      corps: { deviseCible: 'XOF', date: dateTaux, taux: '655.957' },
    });
    expect(taux.status).toBe(201);
    const enregistre = (await taux.json()) as TauxChange;
    expect(enregistre.source).toBe('PARITE_FIXE');
    expect(Number(enregistre.taux)).toBeCloseTo(655.957, 3);

    const aLaDate = await appeler(`/api/v1/referentiels/devises/EUR/taux?aLaDate=${dateTaux}`);
    expect(aLaDate.status).toBe(200);
    const page = (await aLaDate.json()) as { donnees: TauxChange[]; total: number };
    expect(page.total).toBe(1);
    expect(page.donnees[0]?.id).toBe(enregistre.id);

    const motifs = await appeler('/api/v1/referentiels/listes/MOTIF_TRANSFERT?statut=ACTIF&taille=50');
    expect(motifs.status).toBe(200);
    const cree = ((await motifs.json()) as { donnees: ValeurReferentiel[] }).donnees.find(
      (v) => v.code === `REORG_${s}`,
    );
    expect(cree).toBeTruthy();

    const nouveauLibelle = `Réorganisation ${s}`;
    const modif = await appeler(`/api/v1/referentiels/valeurs/${cree!.id}`, {
      method: 'PUT',
      ifMatch: `"${cree!.version}"`,
      corps: { typeReferentiel: 'MOTIF_TRANSFERT', libelle: nouveauLibelle },
    });
    expect(modif.status).toBe(200);
    const apres = (await modif.json()) as ValeurReferentiel;
    expect(apres.libelle).toBe(nouveauLibelle);
    expect(apres.code).toBe(`REORG_${s}`);
    expect(apres.version).toBe((cree!.version ?? 1) + 1);

    const relireAchat = await appeler('/api/v1/referentiels/listes/MODE_ENTREE?statut=ACTIF&taille=50');
    const achatFresh = ((await relireAchat.json()) as { donnees: ValeurReferentiel[] }).donnees.find(
      (v) => v.code === 'ACHAT',
    );
    expect(achatFresh).toBeTruthy();
    const modifSysteme = await appeler(`/api/v1/referentiels/valeurs/${achatFresh!.id}`, {
      method: 'PUT',
      ifMatch: `"${achatFresh!.version}"`,
      corps: { typeReferentiel: 'MODE_ENTREE', libelle: `Achat (${s})` },
    });
    expect(modifSysteme.status).toBe(200);
    const achatModifie = (await modifSysteme.json()) as ValeurReferentiel;
    expect(achatModifie.code).toBe('ACHAT');
    expect(achatModifie.libelle).toBe(`Achat (${s})`);
    expect(achatModifie.systeme).toBe(true);
  });
});
