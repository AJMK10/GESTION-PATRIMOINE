import 'reflect-metadata';

import { randomBytes, randomUUID } from 'node:crypto';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { BienAjoute } from '@sigp/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module.js';
import { preparer } from '../src/preparer.js';
import { avecAdmin, ENTITE_PILOTE, ESSAI, PNG_1PX, preparerDonneesEssai } from './donnees-essai.js';
import { environnementDisponible, jeton } from './jeton-test.js';

process.env['DATABASE_URL'] ??= 'postgres://sigp_api:sigp_api_dev@localhost:5432/sigp';
process.env['VALKEY_URL'] ??= 'redis://localhost:6379';
process.env['OIDC_EMETTEUR'] ??= 'http://localhost:8080/realms/sigp';
process.env['OIDC_CLIENT_ID'] ??= 'sigp-web';
process.env['OIDC_CLIENT_SECRET'] ??= 'sigp-web-dev-secret';
process.env['OIDC_URI_RAPPEL'] ??= 'http://localhost:5173/auth/rappel';

type Signalement = {
  id: string;
  numero: string;
  nature: string;
  urgence: string;
  statut: string;
  etat: string;
  version: number;
  bien: { id: string } | null;
  demandeIntervention: { numero: string | null } | null;
  photoDocumentId: string | null;
};

/**
 * Signalement sans compte : n'importe quel agent scanne l'étiquette d'un bien et décrit le problème,
 * avec une photo ; une demande d'intervention est ouverte pour la maintenance. Les suggestions
 * arrivent dans leur boîte. Le déclarant suit sa demande avec son code de suivi.
 */
describe('Signalement sans compte', () => {
  let application: NestFastifyApplication;
  let base: string;
  let jetonGest: string;
  let actifAvant: boolean | undefined;

  beforeAll(async () => {
    if (!(await environnementDisponible())) {
      if (process.env['CI']) throw new Error('Keycloak est absent.');
      return;
    }
    await preparerDonneesEssai();
    jetonGest = await jeton('a.bamba');
    application = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter(), {
      logger: false,
    });
    await preparer(application);
    await application.listen(0, '127.0.0.1');
    const adresse = application.getHttpServer().address() as { port: number };
    base = `http://127.0.0.1:${adresse.port}`;
    actifAvant = (await appeler<{ actif: boolean }>('/api/v1/signalements-agents/reglage', 200)).actif;
  }, 60_000);

  afterAll(async () => {
    if (base && actifAvant !== undefined) await regler(actifAvant);
    await application?.close();
  });

  /** Appel de l'organisation (personne connectée). */
  async function appeler<T>(
    chemin: string,
    statutAttendu: number,
    options: { method?: string; corps?: unknown; ifMatch?: string } = {},
  ): Promise<T> {
    const reponse = await fetch(`${base}${chemin}`, {
      method: options.method ?? (options.corps !== undefined ? 'POST' : 'GET'),
      headers: {
        authorization: `Bearer ${jetonGest}`,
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

  const regler = (actif: boolean) =>
    appeler('/api/v1/signalements-agents/reglage', 200, { method: 'PUT', corps: { actif } });

  /** Envoi depuis le téléphone d'un agent, sans compte ni jeton d'accès. */
  async function signaler<T>(
    champs: Record<string, string>,
    statutAttendu: number,
    photo = false,
  ): Promise<T> {
    const f = new FormData();
    for (const [cle, valeur] of Object.entries(champs)) f.append(cle, valeur);
    if (photo) f.append('photo', new Blob([PNG_1PX], { type: 'image/png' }), 'panne.png');
    const reponse = await fetch(`${base}/api/v1/public/signalements`, { method: 'POST', body: f });
    const texte = await reponse.text();
    expect(reponse.status, texte).toBe(statutAttendu);
    return JSON.parse(texte) as T;
  }

  async function suivre(code: string): Promise<{ numero: string; etat: string; bien: string | null }> {
    const reponse = await fetch(`${base}/api/v1/public/signalements/suivi`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ codes: [code] }),
    });
    expect(reponse.status).toBe(200);
    const liste = (await reponse.json()) as { numero: string; etat: string; bien: string | null }[];
    expect(liste).toHaveLength(1);
    return liste[0]!;
  }

  it('signale une panne en scannant l’étiquette, puis une suggestion ; le déclarant suit sa demande', async ({
    skip,
  }) => {
    if (!base) skip();
    await regler(true);
    const s = Date.now().toString(36).toUpperCase();
    const bien = await appeler<BienAjoute>('/api/v1/biens/ajout-simple', 201, {
      corps: {
        libelle: `Climatiseur salle ${s}`,
        categorieId: ESSAI.categorieClim,
        localisationId: ESSAI.lieu,
        date: '2026-02-01',
        valeur: '400000',
      },
    });
    // La clé que porte le QR de l'étiquette.
    const jetonBien = (
      await avecAdmin((db) =>
        db.query<{ jeton_public: string }>(`SELECT jeton_public FROM patrimoine.bien WHERE id = $1`, [
          bien.id,
        ]),
      )
    ).rows[0]!.jeton_public;

    // 1. Le scan ouvre la page du bien, sans compte.
    const cible = await fetch(`${base}/api/v1/public/signalements/cibles/${jetonBien}`);
    expect(cible.status).toBe(200);
    const page = (await cible.json()) as {
      actif: boolean;
      organisationJeton: string;
      bien: { code: string; libelle: string } | null;
    };
    expect(page.actif).toBe(true);
    expect(page.bien?.libelle).toBe(`Climatiseur salle ${s}`);
    const inconnue = await fetch(
      `${base}/api/v1/public/signalements/cibles/${randomBytes(16).toString('hex')}`,
    );
    expect(inconnue.status).toBe(404);

    // 2. Refus : une panne sans bien précis, une étiquette inconnue.
    await signaler({ jeton: page.organisationJeton, nature: 'PANNE', description: 'Ne marche plus' }, 400);
    await signaler({ jeton: randomBytes(16).toString('hex'), nature: 'PANNE', description: 'Panne' }, 404);

    // 3. Un robot remplit le champ caché : réponse habituelle, rien n'est enregistré.
    const robot = await signaler<{ numero: string }>(
      { jeton: jetonBien, nature: 'PANNE', description: 'Publicité', site: 'http://pub.example' },
      201,
    );
    expect(robot.numero).toBe('SIG-ENREGISTRE');

    // 4. La panne, avec une photo : une demande d'intervention est ouverte.
    const panne = await signaler<{ numero: string; suivi: string; photoEnregistree: boolean }>(
      {
        jeton: jetonBien,
        nature: 'PANNE',
        description: `Le climatiseur coule ${s}`,
        urgence: 'HAUTE',
        nom: 'Awa, accueil',
      },
      201,
      true,
    );
    expect(panne.numero).toMatch(/^SIG-/);
    expect(panne.suivi).toMatch(/^[0-9a-f]{32}$/);
    expect(panne.photoEnregistree).toBe(true);

    const problemes = await appeler<{ donnees: Signalement[] }>(
      '/api/v1/signalements-agents?type=PROBLEMES&taille=200',
      200,
    );
    const recue = problemes.donnees.filter((x) => x.bien?.id === bien.id);
    expect(recue.map((x) => x.numero)).toEqual([panne.numero]);
    expect(recue[0]!.urgence).toBe('HAUTE');
    expect(recue[0]!.demandeIntervention?.numero).toMatch(/^DI-/);
    expect(recue[0]!.photoDocumentId).toBeTruthy();

    // 5. Le déclarant suit sa demande avec son code.
    const suiviPanne = await suivre(panne.suivi);
    expect(suiviPanne.numero).toBe(panne.numero);
    expect(suiviPanne.etat).toBe('RECU');

    // 6. Une suggestion depuis l'affiche du service : pas de demande d'intervention.
    const idee = await signaler<{ numero: string; suivi: string }>(
      { jeton: page.organisationJeton, nature: 'SUGGESTION', description: `Une fontaine à eau ${s}` },
      201,
    );
    const suggestions = await appeler<{ donnees: Signalement[] }>(
      '/api/v1/signalements-agents?type=SUGGESTIONS&taille=200',
      200,
    );
    const suggestion = suggestions.donnees.find((x) => x.numero === idee.numero);
    expect(suggestion?.demandeIntervention).toBeNull();
    await appeler(`/api/v1/signalements-agents/${suggestion!.id}/statut`, 200, {
      corps: { statut: 'RETENU' },
      ifMatch: `"${suggestion!.version}"`,
    });
    expect((await suivre(idee.suivi)).etat).toBe('RETENU');

    // 7. Signalement sans compte coupé par l'organisation : refusé avec un message clair.
    await regler(false);
    const refus = await signaler<{ detail: string }>(
      { jeton: jetonBien, nature: 'PANNE', description: 'Encore en panne' },
      403,
    );
    expect(refus.detail).toContain('signalements sans compte');
  });
});
