import 'reflect-metadata';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { PageReprise, Reprise, TacheAsynchrone } from '@sigp/contracts';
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

describe('US-031 : reprise patrimoniale', () => {
  let application: NestFastifyApplication;
  let base: string;
  let jetonGest: string;
  let jetonDpat: string;

  beforeAll(async () => {
    if (!(await environnementDisponible())) {
      if (process.env['CI']) throw new Error('Keycloak est absent.');
      return;
    }
    jetonGest = await jeton('a.bamba');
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

  it('dépose, contrôle, valide et charge une reprise', async ({ skip }) => {
    if (!base) skip();
    const suffixe = Date.now().toString(36);
    const csv = [
      'libelle;code_categorie;code_localisation;date_acquisition;valeur_origine;ancien_code;statut_cible',
      `Bureau reprise ${suffixe};M10651;B2-104;2024-01-15;250000;ANC-${suffixe};EN_SERVICE`,
      `Bureau doublon ${suffixe};M10651;B2-104;2024-01-15;250000;anc-${suffixe};EN_SERVICE`,
    ].join('\n');
    const corps = new FormData();
    corps.append('fichier', new Blob([csv], { type: 'text/csv' }), `reprise-${suffixe}.csv`);
    corps.append('dateReprise', '2026-01-01');

    const depot = await fetch(`${base}/api/v1/reprises`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${jetonGest}`,
        'x-entite-id': ENTITE_PILOTE,
        'idempotency-key': `rep-depot-${suffixe}`,
      },
      body: corps,
    });
    expect(depot.status, await depot.clone().text()).toBe(202);
    const tacheDepot = (await depot.json()) as TacheAsynchrone;
    const repriseId = tacheDepot.resultat?.ressourceId;
    expect(repriseId).toBeTruthy();

    const lecture = await fetch(`${base}/api/v1/reprises/${repriseId}`, {
      headers: { authorization: `Bearer ${jetonGest}`, 'x-entite-id': ENTITE_PILOTE },
    });
    expect(lecture.status).toBe(200);
    const reprise = (await lecture.json()) as Reprise;
    expect(reprise.statut).toBe('DEPOSEE');
    expect(reprise.nombreLignes).toBe(2);

    const controle = await fetch(`${base}/api/v1/reprises/${repriseId}/controle-a-blanc`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${jetonGest}`,
        'x-entite-id': ENTITE_PILOTE,
        'idempotency-key': `rep-ctrl-${suffixe}`,
        'if-match': `"${reprise.version}"`,
      },
    });
    expect(controle.status, await controle.clone().text()).toBe(202);

    const apresCtrl = (await (
      await fetch(`${base}/api/v1/reprises/${repriseId}`, {
        headers: { authorization: `Bearer ${jetonGest}`, 'x-entite-id': ENTITE_PILOTE },
      })
    ).json()) as Reprise;
    expect(apresCtrl.statut).toBe('CONTROLEE');
    expect(apresCtrl.lignesValides).toBeGreaterThanOrEqual(1);

    const validation = await fetch(`${base}/api/v1/reprises/${repriseId}/validation-totaux`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${jetonDpat}`,
        'x-entite-id': ENTITE_PILOTE,
        'if-match': `"${apresCtrl.version}"`,
      },
    });
    expect(validation.status, await validation.clone().text()).toBe(200);
    const validee = (await validation.json()) as Reprise;
    expect(validee.statut).toBe('TOTAUX_VALIDES');

    const chargement = await fetch(`${base}/api/v1/reprises/${repriseId}/chargement`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${jetonGest}`,
        'x-entite-id': ENTITE_PILOTE,
        'idempotency-key': `rep-load-${suffixe}`,
        'if-match': `"${validee.version}"`,
      },
    });
    expect(chargement.status, await chargement.clone().text()).toBe(202);

    const liste = await fetch(`${base}/api/v1/reprises?taille=20`, {
      headers: { authorization: `Bearer ${jetonGest}`, 'x-entite-id': ENTITE_PILOTE },
    });
    expect(liste.status).toBe(200);
    const page = (await liste.json()) as PageReprise;
    const donnees = (page.donnees ?? []) as Reprise[];
    expect(donnees.some((r) => r.id === repriseId)).toBe(true);

    const finale = (await (
      await fetch(`${base}/api/v1/reprises/${repriseId}`, {
        headers: { authorization: `Bearer ${jetonGest}`, 'x-entite-id': ENTITE_PILOTE },
      })
    ).json()) as Reprise;
    expect(finale.statut).toBe('CHARGEE');

    // Le code du client devient le code du bien ; le doublon reçoit un code SIGP et garde le sien en ancien code.
    const biens = (await (
      await fetch(`${base}/api/v1/biens?q=${encodeURIComponent(`ANC-${suffixe}`)}&taille=10`, {
        headers: { authorization: `Bearer ${jetonGest}`, 'x-entite-id': ENTITE_PILOTE },
      })
    ).json()) as { donnees: { codeBien: string; libelle: string }[] };
    const repris = biens.donnees.find((b) => b.libelle === `Bureau reprise ${suffixe}`);
    const doublon = biens.donnees.find((b) => b.libelle === `Bureau doublon ${suffixe}`);
    expect(repris?.codeBien).toBe(`ANC-${suffixe}`);
    expect(doublon?.codeBien).toBeTruthy();
    expect(doublon?.codeBien.toUpperCase()).not.toBe(`ANC-${suffixe}`.toUpperCase());
    // Trouvé par la recherche sur ANC-… : son code d’origine reste cherchable.
  });
});
