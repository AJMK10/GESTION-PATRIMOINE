import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { CampagneInventaire, PropositionZone, TacheAsynchrone, ZoneInventaire } from '@sigp/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module.js';
import { preparer } from '../src/preparer.js';
import { avecAdmin, ESSAI, preparerDonneesEssai } from './donnees-essai.js';
import { environnementDisponible, jeton } from './jeton-test.js';

process.env['DATABASE_URL'] ??= 'postgres://sigp_api:sigp_api_dev@localhost:5432/sigp';
process.env['VALKEY_URL'] ??= 'redis://localhost:6379';
process.env['OIDC_EMETTEUR'] ??= 'http://localhost:8080/realms/sigp';
process.env['OIDC_CLIENT_ID'] ??= 'sigp-web';
process.env['OIDC_CLIENT_SECRET'] ??= 'sigp-web-dev-secret';
process.env['OIDC_URI_RAPPEL'] ??= 'http://localhost:5173/auth/rappel';

const ENTITE_PILOTE = '20000000-0000-0000-0000-000000000001';
const AGENT = '40000000-0000-0000-0000-000000000001';
const AGENT_BAMBA = '40000000-0000-0000-0000-000000000002';

describe('US-071 : ouverture campagne inventaire', () => {
  let application: NestFastifyApplication;
  let base: string;
  let jetonGest: string;
  let jetonDpat: string;

  beforeAll(async () => {
    if (!(await environnementDisponible())) {
      if (process.env['CI']) throw new Error('Keycloak est absent.');
      return;
    }
    await preparerDonneesEssai();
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

  async function appeler(
    chemin: string,
    options: {
      method?: string;
      corps?: unknown;
      ifMatch?: string;
      cle?: string;
      jeton?: string;
    } = {},
  ): Promise<Response> {
    return fetch(`${base}${chemin}`, {
      method: options.method ?? 'GET',
      headers: {
        authorization: `Bearer ${options.jeton ?? jetonGest}`,
        'x-entite-id': ENTITE_PILOTE,
        ...(options.corps !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(options.ifMatch ? { 'if-match': options.ifMatch } : {}),
        ...(options.cle ? { 'idempotency-key': options.cle } : {}),
      },
      ...(options.corps !== undefined ? { body: JSON.stringify(options.corps) } : {}),
    });
  }

  it('crée une zone puis ouvre la campagne (SoD DPAT)', async ({ skip }) => {
    if (!base) skip();
    const code = `INV-OUV-${Date.now().toString().slice(-5)}`;
    const cree = await appeler('/api/v1/campagnes-inventaire', {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        code,
        libelle: `Ouverture ${code}`,
        typeCampagne: 'PARTIEL',
        perimetre: { siteIds: [ESSAI.site] },
        modeComptage: 'SIMPLE',
        politiqueMouvements: 'AVERTIR',
        dateDebutPrevue: '2026-12-01',
        dateFinPrevue: '2026-12-20',
        membresCommission: [{ agentId: AGENT, role: 'PRESIDENT' }],
      },
    });
    expect(cree.status, await cree.clone().text()).toBe(201);
    let campagne = (await cree.json()) as CampagneInventaire;

    const zone = await appeler(`/api/v1/campagnes-inventaire/${campagne.id}/zones`, {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        code: `Z-${code.slice(-5)}`,
        libelle: 'Zone bureau',
        localisationIds: [ESSAI.lieu],
        equipe: {
          chefEquipeAgentId: AGENT_BAMBA,
          inventoristeAgentIds: [AGENT_BAMBA],
        },
      },
    });
    expect(zone.status, await zone.clone().text()).toBe(201);
    const z = (await zone.json()) as ZoneInventaire;
    expect(z.statut).toBe('A_COMPTER');

    // Les biens de la salle des essais sont tenus pour étiquetés : seule l'ouverture est essayée ici.
    await avecAdmin((db) =>
      db.query(
        `UPDATE patrimoine.bien SET statut_etiquetage = 'SANS_ETIQUETTE'
         WHERE entite_id = $1 AND localisation_id = $2 AND statut_etiquetage NOT IN ('CONFIRMEE', 'SANS_ETIQUETTE')`,
        [ENTITE_PILOTE, ESSAI.lieu],
      ),
    );
    const sod = await appeler(`/api/v1/campagnes-inventaire/${campagne.id}/ouverture`, {
      method: 'POST',
      cle: randomUUID(),
      ifMatch: `"${campagne.version}"`,
    });
    expect(sod.status).toBe(403);

    const ouv = await appeler(`/api/v1/campagnes-inventaire/${campagne.id}/ouverture`, {
      method: 'POST',
      cle: randomUUID(),
      ifMatch: `"${campagne.version}"`,
      jeton: jetonDpat,
    });
    expect(ouv.status, await ouv.clone().text()).toBe(202);
    const tache = (await ouv.json()) as TacheAsynchrone;
    expect(tache.statut).toBe('TERMINEE');
    expect(ouv.headers.get('location')).toContain('/api/v1/taches-asynchrones/');

    const lire = await appeler(`/api/v1/campagnes-inventaire/${campagne.id}`);
    campagne = (await lire.json()) as CampagneInventaire;
    expect(campagne.statut).toBe('OUVERTE');
    await avecAdmin((db) =>
      db.query(
        `UPDATE inventaire.campagne SET statut = 'ANNULEE', motif_annulation = 'Essai automatique terminé'
         WHERE id = $1`,
        [campagne.id],
      ),
    );
  });

  it('ne tient compte que des biens des sites de l’inventaire, y compris ceux posés sur le site', async ({
    skip,
  }) => {
    if (!base) skip();
    // Un bien rangé sur le site même (sans local), non étiqueté, et un bien sans site. Identifiants
    // fixes : chaque essai les remet dans le même état au lieu d'ajouter des biens.
    const surSite = 'e2e00000-0000-0000-0000-000000000401';
    const sansSite = 'e2e00000-0000-0000-0000-000000000402';
    const s = Date.now().toString().slice(-6);
    await avecAdmin(async (db) => {
      for (const [id, lieu, code] of [
        [surSite, ESSAI.site, 'ESS-PERIMETRE-SITE'],
        [sansSite, null, 'ESS-PERIMETRE-SANS-SITE'],
      ] as const) {
        await db.query(
          `INSERT INTO patrimoine.bien
             (id, entite_id, code_bien, libelle, categorie_id, nature, localisation_id, statut, statut_etiquetage,
              valeur_origine, date_acquisition, date_mise_en_service, mode_entree, origine_creation, cree_par)
           VALUES ($1, $2, $3, 'Bien d’essai (périmètre)', $4, 'IMMOBILISATION', $5, 'EN_SERVICE',
                   'NON_IMPRIMEE', 0, current_date, current_date, 'REPRISE_INITIALE', 'REPRISE_INITIALE',
                   '00000000-0000-0000-0000-000000000000')
           ON CONFLICT (id) DO UPDATE SET localisation_id = EXCLUDED.localisation_id,
             statut_etiquetage = 'NON_IMPRIMEE'`,
          [id, ENTITE_PILOTE, code, ESSAI.categorieMobilier, lieu],
        );
      }
    });
    const code = `INV-PER-${s.slice(-5)}`;
    const cree = await appeler('/api/v1/campagnes-inventaire', {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        code,
        libelle: `Périmètre ${code}`,
        typeCampagne: 'PARTIEL',
        perimetre: { siteIds: [ESSAI.site] },
        modeComptage: 'SIMPLE',
        politiqueMouvements: 'AVERTIR',
        dateDebutPrevue: '2026-12-01',
        dateFinPrevue: '2026-12-20',
        membresCommission: [{ agentId: AGENT, role: 'PRESIDENT' }],
      },
    });
    expect(cree.status, await cree.clone().text()).toBe(201);
    const campagne = (await cree.json()) as CampagneInventaire;

    // Le découpage propose aussi les biens posés sur le site sans local.
    const gen = await appeler(`/api/v1/campagnes-inventaire/${campagne.id}/zones:generer`, {
      method: 'POST',
      corps: { critere: 'SITE' },
    });
    expect(gen.status, await gen.clone().text()).toBe(201);
    const propositions = (await gen.json()) as PropositionZone[];
    const surLeSite = propositions.find((p) => p.localisationIds.includes(ESSAI.site));
    expect(surLeSite?.libelle).toContain('biens sans local');
    expect(propositions.flatMap((p) => p.localisationIds)).not.toContain(null);

    // Ce bien non étiqueté fait partie de l'inventaire : il bloque l'ouverture…
    const zone = await appeler(`/api/v1/campagnes-inventaire/${campagne.id}/zones`, {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        code: surLeSite!.code,
        libelle: surLeSite!.libelle,
        localisationIds: surLeSite!.localisationIds,
        equipe: { chefEquipeAgentId: AGENT_BAMBA, inventoristeAgentIds: [AGENT_BAMBA] },
      },
    });
    expect(zone.status, await zone.clone().text()).toBe(201);
    const bloque = await appeler(`/api/v1/campagnes-inventaire/${campagne.id}/ouverture`, {
      method: 'POST',
      cle: randomUUID(),
      ifMatch: `"${campagne.version}"`,
      jeton: jetonDpat,
    });
    expect(bloque.status).toBe(422);
    expect(await bloque.text()).toContain('de cet inventaire');

    // … une fois étiqueté, l'inventaire s'ouvre, sans le bien qui n'a pas de site.
    await avecAdmin((db) =>
      db.query(
        `UPDATE patrimoine.bien SET statut_etiquetage = 'SANS_ETIQUETTE'
         WHERE entite_id = $1 AND localisation_id = $2 AND statut_etiquetage NOT IN ('CONFIRMEE', 'SANS_ETIQUETTE')`,
        [ENTITE_PILOTE, ESSAI.site],
      ),
    );
    const ouv = await appeler(`/api/v1/campagnes-inventaire/${campagne.id}/ouverture`, {
      method: 'POST',
      cle: randomUUID(),
      ifMatch: `"${campagne.version}"`,
      jeton: jetonDpat,
    });
    expect(ouv.status, await ouv.clone().text()).toBe(202);
    const pris = await avecAdmin((db) =>
      db.query<{ bien_id: string }>(
        `SELECT bien_id FROM inventaire.instantane_theorique WHERE campagne_id = $1`,
        [campagne.id],
      ),
    );
    const biens = pris.rows.map((r) => r.bien_id);
    expect(biens).toContain(surSite);
    expect(biens).not.toContain(sansSite);

    // La campagne d'essai est close pour ne pas gêner les autres essais.
    await avecAdmin((db) =>
      db.query(
        `UPDATE inventaire.campagne SET statut = 'ANNULEE', motif_annulation = 'Essai automatique terminé'
         WHERE id = $1`,
        [campagne.id],
      ),
    );
  });
});
