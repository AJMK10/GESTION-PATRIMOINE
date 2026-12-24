import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type {
  AccuseSynchronisation,
  Bien,
  BienAjoute,
  CampagneInventaire,
  CarteBiens,
  ZoneInventaire,
} from '@sigp/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module.js';
import { preparer } from '../src/preparer.js';
import { AGENT_KONE, avecAdmin, ENTITE_PILOTE, ESSAI, preparerDonneesEssai } from './donnees-essai.js';
import { environnementDisponible, jeton } from './jeton-test.js';

process.env['DATABASE_URL'] ??= 'postgres://sigp_api:sigp_api_dev@localhost:5432/sigp';
process.env['VALKEY_URL'] ??= 'redis://localhost:6379';
process.env['OIDC_EMETTEUR'] ??= 'http://localhost:8080/realms/sigp';
process.env['OIDC_CLIENT_ID'] ??= 'sigp-web';
process.env['OIDC_CLIENT_SECRET'] ??= 'sigp-web-dev-secret';
process.env['OIDC_URI_RAPPEL'] ??= 'http://localhost:5173/auth/rappel';

const AGENT_BAMBA = '40000000-0000-0000-0000-000000000002';

/**
 * Position GPS de chaque bien (matrice n° 26) : le téléphone relève la position à chaque scan.
 * Le bien garde la dernière position assez précise ; la carte et sa fiche la montrent tant qu'il
 * n'a pas changé de lieu.
 */
describe('Position GPS relevée au comptage', () => {
  let application: NestFastifyApplication;
  let base: string;
  let jetonGest: string;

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
  }, 60_000);

  /** Campagnes d'essai annulées à la fin : elles n'encombrent pas les missions du téléphone. */
  const campagnesEssai: string[] = [];

  afterAll(async () => {
    if (campagnesEssai.length > 0) {
      await avecAdmin((db) =>
        db.query(
          `UPDATE inventaire.campagne SET statut = 'ANNULEE', motif_annulation = 'Essai automatique terminé'
           WHERE id = ANY ($1::uuid[])`,
          [campagnesEssai],
        ),
      );
    }
    await application?.close();
  });

  async function appeler<T>(
    chemin: string,
    statutAttendu: number,
    options: { corps?: unknown; cle?: string } = {},
  ): Promise<T> {
    const reponse = await fetch(`${base}${chemin}`, {
      method: options.corps !== undefined ? 'POST' : 'GET',
      headers: {
        authorization: `Bearer ${jetonGest}`,
        'x-entite-id': ENTITE_PILOTE,
        'idempotency-key': options.cle ?? randomUUID(),
        ...(options.corps !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      ...(options.corps !== undefined ? { body: JSON.stringify(options.corps) } : {}),
    });
    const texte = await reponse.text();
    expect(reponse.status, texte).toBe(statutAttendu);
    return (texte ? JSON.parse(texte) : undefined) as T;
  }

  it('garde la position du bien relevée au scan et la montre sur la carte', async ({ skip }) => {
    if (!base) skip();
    const s = Date.now().toString(36).toUpperCase();
    const bien = await appeler<BienAjoute>('/api/v1/biens/ajout-simple', 201, {
      corps: {
        libelle: `Photocopieur ${s}`,
        categorieId: ESSAI.categorieMobilier,
        localisationId: ESSAI.lieu,
        date: '2026-03-01',
        valeur: '900000',
      },
    });
    const campagne = await appeler<CampagneInventaire>('/api/v1/campagnes-inventaire', 201, {
      corps: {
        code: `INV-GPS-${s.slice(-6)}`,
        libelle: `GPS ${s}`,
        typeCampagne: 'PARTIEL',
        perimetre: { siteIds: [ESSAI.site] },
        modeComptage: 'SIMPLE',
        politiqueMouvements: 'AVERTIR',
        dateDebutPrevue: '2026-12-01',
        dateFinPrevue: '2026-12-31',
        membresCommission: [{ agentId: AGENT_KONE, role: 'PRESIDENT' }],
      },
    });
    const zone = await appeler<ZoneInventaire>(`/api/v1/campagnes-inventaire/${campagne.id}/zones`, 201, {
      corps: {
        code: `ZG-${s.slice(-5)}`,
        libelle: 'Salle des essais',
        localisationIds: [ESSAI.lieu],
        equipe: { chefEquipeAgentId: AGENT_BAMBA, inventoristeAgentIds: [AGENT_BAMBA] },
      },
    });
    // L'ouverture exige que tous les biens soient étiquetés (essayé ailleurs) : ouverte directement,
    // par une autre personne que celle qui l'a lancée.
    campagnesEssai.push(campagne.id);
    await avecAdmin((db) =>
      db.query(
        `UPDATE inventaire.campagne c
         SET statut = 'OUVERTE', instantane_pris_le = now(),
             ouvert_par = (SELECT u.id FROM identite.utilisateur u WHERE u.id <> c.initie_par LIMIT 1)
         WHERE c.id = $1`,
        [campagne.id],
      ),
    );

    async function scanner(
      position: { latitude?: unknown; longitude?: unknown; precisionMetres?: unknown },
      horodatage: string,
    ): Promise<string> {
      const lotId = randomUUID();
      const constatId = randomUUID();
      const accuse = await appeler<AccuseSynchronisation>(
        `/api/v1/zones-inventaire/${zone.id}/constats:synchroniser`,
        200,
        {
          cle: lotId,
          corps: {
            lotId,
            terminalId: `TERM-GPS-${s}`,
            numeroComptage: 1,
            constats: [
              {
                id: constatId,
                zoneId: zone.id,
                localisationId: ESSAI.lieu,
                numeroComptage: 1,
                horodatage,
                agentId: AGENT_BAMBA,
                bienId: bien.id,
                identifiantEtiquetteScanne: bien.codeBien,
                observation: 'Présent',
                ...position,
              },
            ],
          },
        },
      );
      expect(accuse.resultats[0]?.statut).toBe('ACCEPTE');
      return constatId;
    }
    const lirePosition = async () => (await appeler<Bien>(`/api/v1/biens/${bien.id}`, 200)).position;

    // 1. Avant tout scan, le bien n'a pas de position propre.
    expect(await lirePosition()).toBeNull();

    // 2. Scan à Abidjan-Plateau, précision 12 m : gardé sur le constat et sur le bien.
    const premier = await scanner(
      { latitude: 5.322141, longitude: -4.020812, precisionMetres: 12 },
      '2026-12-10T09:00:00.000Z',
    );
    const surConstat = await avecAdmin((db) =>
      db.query<{ lat: number; lon: number; precision_m: string }>(
        `SELECT ST_Y(position::geometry) AS lat, ST_X(position::geometry) AS lon, precision_m::text
         FROM inventaire.constat WHERE id = $1`,
        [premier],
      ),
    );
    expect(surConstat.rows[0]!.lat).toBeCloseTo(5.322141, 6);
    expect(surConstat.rows[0]!.lon).toBeCloseTo(-4.020812, 6);
    expect(Number(surConstat.rows[0]!.precision_m)).toBe(12);
    expect(await lirePosition()).toEqual({
      latitude: 5.322141,
      longitude: -4.020812,
      precisionMetres: 12,
      releveLe: '2026-12-10T09:00:00.000Z',
      source: 'INVENTAIRE',
    });

    // 3. Position trop imprécise (450 m), plus ancienne, ou absurde : le bien garde la sienne,
    //    et le constat est accepté quand même.
    await scanner({ latitude: 5.4, longitude: -4.1, precisionMetres: 450 }, '2026-12-11T09:00:00.000Z');
    await scanner({ latitude: 5.5, longitude: -4.2, precisionMetres: 5 }, '2026-12-01T09:00:00.000Z');
    const absurde = await scanner({ latitude: 200, longitude: 'ici' }, '2026-12-12T09:00:00.000Z');
    expect((await lirePosition())?.latitude).toBe(5.322141);
    const sansPosition = await avecAdmin((db) =>
      db.query(`SELECT position FROM inventaire.constat WHERE id = $1`, [absurde]),
    );
    expect(sansPosition.rows[0]).toEqual({ position: null });

    // 4. Un scan plus récent et précis la remplace.
    await scanner(
      { latitude: 5.322301, longitude: -4.020911, precisionMetres: 8 },
      '2026-12-13T09:00:00.000Z',
    );
    expect(await lirePosition()).toMatchObject({ latitude: 5.322301, precisionMetres: 8 });

    // 5. La carte montre le bien à sa position.
    const carte = await appeler<CarteBiens>('/api/v1/biens/carte', 200);
    expect(carte.biensPositionnes?.find((b) => b.id === bien.id)).toMatchObject({
      codeBien: bien.codeBien,
      latitude: 5.322301,
      longitude: -4.020911,
      localisationId: ESSAI.lieu,
    });

    // 6. Le bien change de lieu : sa position relevée ailleurs ne vaut plus.
    await avecAdmin((db) =>
      db.query(`UPDATE patrimoine.bien SET localisation_id = $2 WHERE id = $1`, [bien.id, ESSAI.site]),
    );
    expect(await lirePosition()).toBeNull();
    const apres = await appeler<CarteBiens>('/api/v1/biens/carte', 200);
    expect(apres.biensPositionnes?.some((b) => b.id === bien.id)).toBe(false);
  });
});
