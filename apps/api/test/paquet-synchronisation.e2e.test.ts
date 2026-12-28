import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type {
  AccuseSynchronisation,
  AvancementCampagne,
  CampagneInventaire,
  EcartInventaire,
  LotRegularisation,
  PageEcartInventaire,
  PageResultatRapprochementBien,
  PaquetSynchronisation,
  TacheAsynchrone,
  ZoneInventaire,
} from '@sigp/contracts';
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
// Un local vide, propre à cet essai, dans le site des essais.
const BUREAU = 'e2e00000-0000-0000-0000-000000000303';
const AGENT = '40000000-0000-0000-0000-000000000001';
const AGENT_BAMBA = '40000000-0000-0000-0000-000000000002';

describe('US-072 : paquet de synchronisation', () => {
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
    await avecAdmin((db) =>
      db.query(
        `INSERT INTO referentiel.localisation
           (id, entite_id, parent_id, site_id, code, libelle, niveau, identifiant_qr, cree_par)
         VALUES ($1, $2, $3, $3, 'XPAQUET', 'Bureau du paquet (essais)', 'LOCAL', 'LOC-ESSAIS0000000002',
                 '00000000-0000-0000-0000-000000000000')
         ON CONFLICT (id) DO NOTHING`,
        [BUREAU, ENTITE_PILOTE, ESSAI.site],
      ),
    );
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
    options: { method?: string; corps?: unknown; ifMatch?: string; cle?: string; jeton?: string } = {},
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

  it('ouvre une campagne puis télécharge le paquet zone', async ({ skip }) => {
    if (!base) skip();
    const code = `INV-PKG-${Date.now().toString().slice(-5)}`;
    const cree = await appeler('/api/v1/campagnes-inventaire', {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        code,
        libelle: `Paquet ${code}`,
        typeCampagne: 'PARTIEL',
        perimetre: { siteIds: [ESSAI.site] },
        modeComptage: 'SIMPLE',
        politiqueMouvements: 'AVERTIR',
        dateDebutPrevue: '2026-12-01',
        dateFinPrevue: '2026-12-20',
        membresCommission: [{ agentId: AGENT, role: 'PRESIDENT' }],
      },
    });
    expect(cree.status).toBe(201);
    let campagne = (await cree.json()) as CampagneInventaire;

    const zoneResp = await appeler(`/api/v1/campagnes-inventaire/${campagne.id}/zones`, {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        code: `ZP-${code.slice(-5)}`,
        libelle: 'Zone paquet',
        localisationIds: [BUREAU],
        equipe: {
          chefEquipeAgentId: AGENT_BAMBA,
          inventoristeAgentIds: [AGENT_BAMBA],
        },
      },
    });
    expect(zoneResp.status).toBe(201);
    const zone = (await zoneResp.json()) as ZoneInventaire;

    const ouv = await appeler(`/api/v1/campagnes-inventaire/${campagne.id}/ouverture`, {
      method: 'POST',
      cle: randomUUID(),
      ifMatch: `"${campagne.version}"`,
      jeton: jetonDpat,
    });
    expect(ouv.status).toBe(202);
    expect(((await ouv.json()) as TacheAsynchrone).statut).toBe('TERMINEE');

    const paquetResp = await appeler(`/api/v1/zones-inventaire/${zone.id}/paquet-synchronisation`);
    expect(paquetResp.status, await paquetResp.clone().text()).toBe(200);
    const paquet = (await paquetResp.json()) as PaquetSynchronisation;
    expect(paquet.zoneId).toBe(zone.id);
    expect(paquet.campagneId).toBe(campagne.id);
    expect(paquet.locaux.length).toBeGreaterThanOrEqual(1);
    expect(Array.isArray(paquet.biensAttendus)).toBe(true);
    expect(paquet.empreinte).toMatch(/^[a-f0-9]{64}$/);

    const lotId = randomUUID();
    const ficheId = randomUUID();
    const sync = await appeler(`/api/v1/zones-inventaire/${zone.id}/constats:synchroniser`, {
      method: 'POST',
      cle: lotId,
      corps: {
        lotId,
        terminalId: `TERM-E2E-${code.slice(-5)}`,
        numeroComptage: 1,
        constats: [
          {
            id: randomUUID(),
            zoneId: zone.id,
            localisationId: BUREAU,
            numeroComptage: 1,
            horodatage: '2026-12-10T10:00:00.000Z',
            agentId: AGENT_BAMBA,
            identifiantEtiquetteScanne: 'ETIQ-DEMO',
            observation: 'Présent',
          },
        ],
        fichesProvisoires: [
          {
            id: ficheId,
            libelle: 'Chaise trouvée sans étiquette',
            localisationId: BUREAU,
            marque: 'Inconnue',
          },
        ],
      },
    });
    expect(sync.status, await sync.clone().text()).toBe(200);
    const accuse = (await sync.json()) as AccuseSynchronisation;
    expect(accuse.rejoue).toBe(false);
    expect(accuse.resultats.some((r) => r.statut === 'ACCEPTE' && r.type === 'CONSTAT')).toBe(true);
    expect(accuse.resultats.some((r) => r.elementId === ficheId && r.type === 'FICHE_PROVISOIRE')).toBe(true);

    const rejoue = await appeler(`/api/v1/zones-inventaire/${zone.id}/constats:synchroniser`, {
      method: 'POST',
      cle: lotId,
      corps: {
        lotId,
        terminalId: `TERM-E2E-${code.slice(-5)}`,
        constats: accuse.resultats.map((r) => ({
          id: r.elementId,
          zoneId: zone.id,
          localisationId: BUREAU,
          numeroComptage: 1,
          horodatage: '2026-12-10T10:00:00.000Z',
          agentId: AGENT_BAMBA,
        })),
      },
    });
    expect(rejoue.status).toBe(200);
    expect(((await rejoue.json()) as AccuseSynchronisation).rejoue).toBe(true);

    const zoneMaj = (await (
      await appeler(`/api/v1/campagnes-inventaire/${campagne.id}`)
    ).json()) as CampagneInventaire;
    void zoneMaj;
    const zoneLue = await appeler(`/api/v1/zones-inventaire/${zone.id}/paquet-synchronisation`);
    expect(zoneLue.status).toBe(200);
    const zoneVersion = ((await zoneLue.json()) as PaquetSynchronisation).versionPaquet;
    const zoneVal = await appeler(`/api/v1/zones-inventaire/${zone.id}/validation`, {
      method: 'POST',
      ifMatch: `"${zoneVersion}"`,
      corps: {},
    });
    expect(zoneVal.status, await zoneVal.clone().text()).toBe(200);
    expect(((await zoneVal.json()) as ZoneInventaire).statut).toBe('VALIDEE');

    const av = await appeler(`/api/v1/campagnes-inventaire/${campagne.id}/avancement`);
    expect(av.status, await av.clone().text()).toBe(200);
    const avancement = (await av.json()) as AvancementCampagne;
    expect(avancement.campagneId).toBe(campagne.id);
    expect(avancement.parZone.length).toBeGreaterThanOrEqual(1);

    campagne = (await (
      await appeler(`/api/v1/campagnes-inventaire/${campagne.id}`)
    ).json()) as CampagneInventaire;
    const rap = await appeler(`/api/v1/campagnes-inventaire/${campagne.id}/rapprochement`, {
      method: 'POST',
      cle: randomUUID(),
      ifMatch: `"${campagne.version}"`,
    });
    expect(rap.status, await rap.clone().text()).toBe(202);
    expect(((await rap.json()) as TacheAsynchrone).statut).toBe('TERMINEE');

    const res = await appeler(`/api/v1/campagnes-inventaire/${campagne.id}/resultats?taille=100`);
    expect(res.status).toBe(200);
    const page = (await res.json()) as PageResultatRapprochementBien;
    expect((page.total ?? 0) + ((page.donnees as unknown[])?.length ?? 0)).toBeGreaterThanOrEqual(1);
    expect(((page.donnees as { resultat: string }[]) ?? []).some((r) => r.resultat === 'EXCEDENTAIRE')).toBe(
      true,
    );

    const ecartsResp = await appeler(`/api/v1/campagnes-inventaire/${campagne.id}/ecarts?taille=200`);
    expect(ecartsResp.status, await ecartsResp.clone().text()).toBe(200);
    const ecartsPage = (await ecartsResp.json()) as PageEcartInventaire;
    const ecarts = (ecartsPage.donnees as EcartInventaire[] | undefined) ?? [];
    expect(ecarts.length).toBeGreaterThanOrEqual(1);
    expect(ecarts.some((e) => e.resultatRapprochement === 'EXCEDENTAIRE')).toBe(true);

    const decides: string[] = [];
    for (const e of ecarts) {
      const decide = await appeler(`/api/v1/ecarts-inventaire/${e.id}/decision`, {
        method: 'POST',
        ifMatch: `"${e.version}"`,
        // L'excédent passe par un lot de régularisation ; une justification clôt l'écart sans lot.
        corps:
          e.resultatRapprochement === 'EXCEDENTAIRE'
            ? { type: 'INTEGRER_EXCEDENT', motif: 'Chaise à intégrer (essai)' }
            : { type: 'JUSTIFIER_SANS_REGULARISATION', motif: 'Justifié e2e inventaire' },
      });
      expect(decide.status, await decide.clone().text()).toBe(200);
      if (e.resultatRapprochement === 'EXCEDENTAIRE')
        decides.push(((await decide.json()) as EcartInventaire).id);
    }

    const lotResp = await appeler(`/api/v1/campagnes-inventaire/${campagne.id}/lots-regularisation`, {
      method: 'POST',
      cle: randomUUID(),
      corps: { ecartIds: decides },
    });
    expect(lotResp.status, await lotResp.clone().text()).toBe(201);
    let lot = (await lotResp.json()) as LotRegularisation;

    const soum = await appeler(`/api/v1/lots-regularisation/${lot.id}/soumission`, {
      method: 'POST',
      ifMatch: `"${lot.version}"`,
      corps: {},
    });
    expect(soum.status, await soum.clone().text()).toBe(200);
    lot = (await soum.json()) as LotRegularisation;
    expect(lot.statut).toBe('SOUMISE');

    const app = await appeler(`/api/v1/lots-regularisation/${lot.id}/approbation`, {
      method: 'POST',
      ifMatch: `"${lot.version}"`,
      jeton: jetonDpat,
      corps: {},
    });
    expect(app.status, await app.clone().text()).toBe(200);
    const lotValide = (await app.json()) as LotRegularisation;
    expect(lotValide.statut).toBe('VALIDEE');
    expect(lotValide.numero).toMatch(/^LRI-/);

    campagne = (await (
      await appeler(`/api/v1/campagnes-inventaire/${campagne.id}`)
    ).json()) as CampagneInventaire;
    const val = await appeler(`/api/v1/campagnes-inventaire/${campagne.id}/validation`, {
      method: 'POST',
      cle: randomUUID(),
      ifMatch: `"${campagne.version}"`,
      jeton: jetonDpat,
    });
    expect(val.status, await val.clone().text()).toBe(202);
    expect(((await val.json()) as TacheAsynchrone).statut).toBe('TERMINEE');
    campagne = (await (
      await appeler(`/api/v1/campagnes-inventaire/${campagne.id}`)
    ).json()) as CampagneInventaire;
    // La clôture attend la signature du procès-verbal par la commission.
    expect(campagne.statut).toBe('VALIDEE');
  });
});
