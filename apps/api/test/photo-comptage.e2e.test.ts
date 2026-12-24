import 'reflect-metadata';

import { randomBytes, randomUUID } from 'node:crypto';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type {
  AccuseSynchronisation,
  BienAjoute,
  CampagneInventaire,
  Document,
  PageDocument,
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

/** JPEG minimal (en-tête FF D8 FF) suivi d'octets propres à chaque essai. */
function jpeg(): Buffer {
  return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(64), Buffer.from([0xff, 0xd9])]);
}

/**
 * Photo pendant le comptage : le téléphone annonce la photo dans le constat (photoIds), puis
 * l'envoie. Elle est rangée avec le bien et visible dans la campagne. Un nouvel envoi ne la
 * duplique pas ; une photo non annoncée ou envoyée par un autre agent est refusée.
 */
describe('Photo pendant le comptage', () => {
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
    options: { corps?: unknown; ifMatch?: string; cle?: string; jeton?: string } = {},
  ): Promise<T> {
    const reponse = await fetch(`${base}${chemin}`, {
      method: options.corps !== undefined || options.ifMatch ? 'POST' : 'GET',
      headers: {
        authorization: `Bearer ${options.jeton ?? jetonGest}`,
        'x-entite-id': ENTITE_PILOTE,
        'idempotency-key': options.cle ?? randomUUID(),
        ...(options.corps !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(options.ifMatch ? { 'if-match': options.ifMatch } : {}),
      },
      ...(options.corps !== undefined ? { body: JSON.stringify(options.corps) } : {}),
    });
    const texte = await reponse.text();
    expect(reponse.status, texte).toBe(statutAttendu);
    return (texte ? JSON.parse(texte) : undefined) as T;
  }

  async function deposerPhoto(
    constatId: string,
    photoId: string,
    fichier: Buffer,
    options: { jeton?: string; type?: string } = {},
  ): Promise<Response> {
    const donnees = new FormData();
    donnees.set(
      'fichier',
      new Blob([new Uint8Array(fichier)], { type: options.type ?? 'image/jpeg' }),
      'photo-inventaire.jpg',
    );
    return fetch(`${base}/api/v1/constats/${constatId}/photos/${photoId}`, {
      method: 'PUT',
      headers: { authorization: `Bearer ${options.jeton ?? jetonGest}`, 'x-entite-id': ENTITE_PILOTE },
      body: donnees,
    });
  }

  it('range la photo prise au comptage avec le bien et la montre dans la campagne', async ({ skip }) => {
    if (!base) skip();
    const s = Date.now().toString(36).toUpperCase();
    const bien = await appeler<BienAjoute>('/api/v1/biens/ajout-simple', 201, {
      corps: {
        libelle: `Armoire comptage ${s}`,
        categorieId: ESSAI.categorieMobilier,
        localisationId: ESSAI.lieu,
        date: '2026-03-01',
        valeur: '200000',
      },
    });

    // Une campagne sur le site d'essai, un lieu compté par Bamba.
    const campagne = await appeler<CampagneInventaire>('/api/v1/campagnes-inventaire', 201, {
      corps: {
        code: `INV-PH-${s.slice(-6)}`,
        libelle: `Photos ${s}`,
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
        code: `ZPH-${s.slice(-5)}`,
        libelle: 'Salle des essais',
        localisationIds: [ESSAI.lieu],
        equipe: { chefEquipeAgentId: AGENT_BAMBA, inventoristeAgentIds: [AGENT_BAMBA] },
      },
    });
    // L'ouverture exige que tous les biens de l'organisation soient étiquetés (essayé ailleurs) :
    // la campagne d'essai est ouverte directement.
    // Ouverte par une autre personne que celle qui l'a lancée (séparation des tâches).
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

    // 1. Le téléphone envoie deux constats : l'un annonce une photo, l'autre non.
    const constatAvecPhoto = randomUUID();
    const constatSansPhoto = randomUUID();
    const photoId = randomUUID();
    const lotId = randomUUID();
    const accuse = await appeler<AccuseSynchronisation>(
      `/api/v1/zones-inventaire/${zone.id}/constats:synchroniser`,
      200,
      {
        cle: lotId,
        corps: {
          lotId,
          terminalId: `TERM-PH-${s}`,
          numeroComptage: 1,
          constats: [
            {
              id: constatAvecPhoto,
              zoneId: zone.id,
              localisationId: ESSAI.lieu,
              numeroComptage: 1,
              horodatage: new Date().toISOString(),
              agentId: AGENT_BAMBA,
              bienId: bien.id,
              identifiantEtiquetteScanne: bien.codeBien,
              observation: 'Présent',
              photoIds: [photoId],
            },
            {
              id: constatSansPhoto,
              zoneId: zone.id,
              localisationId: ESSAI.lieu,
              numeroComptage: 1,
              horodatage: new Date().toISOString(),
              agentId: AGENT_BAMBA,
              identifiantEtiquetteScanne: `INCONNU-${s}`,
              observation: 'Inconnu / hors fichier',
            },
          ],
        },
      },
    );
    expect(accuse.resultats.filter((r) => r.type === 'CONSTAT').map((r) => r.statut)).toEqual([
      'ACCEPTE',
      'ACCEPTE',
    ]);

    // Tant que la photo n'est pas arrivée, la campagne n'affiche rien.
    const avant = await appeler<{ donnees: { id: string; photoIds: string[] }[] }>(
      `/api/v1/campagnes-inventaire/${campagne.id}/constats?taille=50`,
      200,
    );
    expect(avant.donnees.find((c) => c.id === constatAvecPhoto)?.photoIds).toEqual([]);

    // 2. Refus : photo non annoncée, fichier qui n'est pas une image, autre agent.
    const nonAnnoncee = await deposerPhoto(constatSansPhoto, randomUUID(), jpeg());
    expect(nonAnnoncee.status).toBe(400);
    expect(await nonAnnoncee.text()).toContain('pas annoncée');
    const pasUneImage = await deposerPhoto(constatAvecPhoto, photoId, Buffer.from('%PDF-1.4 faux'), {
      type: 'application/pdf',
    });
    expect(pasUneImage.status).toBe(422);
    const autreAgent = await deposerPhoto(constatAvecPhoto, photoId, jpeg(), { jeton: jetonDpat });
    expect([403, 404]).toContain(autreAgent.status);
    const inconnu = await deposerPhoto(randomUUID(), photoId, jpeg());
    expect(inconnu.status).toBe(404);

    // 3. La photo arrive ; un nouvel envoi (réseau coupé au mauvais moment) ne la duplique pas.
    const premiere = await deposerPhoto(constatAvecPhoto, photoId, jpeg());
    expect(premiere.status, await premiere.clone().text()).toBe(200);
    const document = (await premiere.json()) as Document;
    expect(document.id).toBe(photoId);
    expect(document.objetType).toBe('BIEN');
    expect(document.objetId).toBe(bien.id);
    expect(document.typeMime).toBe('image/jpeg');
    expect(document.titre).toMatch(/^Photo d’inventaire du \d{2}\/\d{2}\/\d{4} \(Photos /);
    const encore = await deposerPhoto(constatAvecPhoto, photoId, jpeg());
    expect(encore.status).toBe(200);
    expect(encore.headers.get('idempotency-replayed')).toBe('true');

    // 4. Rangée avec le bien, prise sur le terrain.
    const photosBien = await appeler<PageDocument>(`/api/v1/biens/${bien.id}/documents?taille=50`, 200);
    expect((photosBien.donnees as Document[]).filter((d) => d.id === photoId)).toHaveLength(1);
    const origine = await avecAdmin((db) =>
      db.query<{ origine: string; n: string }>(
        `SELECT origine, (SELECT count(*)::text FROM document.document WHERE objet_id = $2) AS n
         FROM document.document WHERE id = $1`,
        [photoId, bien.id],
      ),
    );
    expect(origine.rows[0]).toEqual({ origine: 'PHOTO_TERRAIN', n: '1' });

    // 5. Visible dans la campagne, et le fichier se lit.
    const apres = await appeler<{ donnees: { id: string; photoIds: string[] }[] }>(
      `/api/v1/campagnes-inventaire/${campagne.id}/constats?taille=50`,
      200,
    );
    expect(apres.donnees.find((c) => c.id === constatAvecPhoto)?.photoIds).toEqual([photoId]);
    expect(apres.donnees.find((c) => c.id === constatSansPhoto)?.photoIds).toEqual([]);
    const fichier = await fetch(`${base}/api/v1/documents/${photoId}/fichier`, {
      headers: { authorization: `Bearer ${jetonGest}`, 'x-entite-id': ENTITE_PILOTE },
    });
    expect(fichier.status).toBe(200);
    expect(fichier.headers.get('content-type')).toContain('image/jpeg');
  });

  it('refuse plus de trois photos annoncées pour un constat', async ({ skip }) => {
    if (!base) skip();
    const lotId = randomUUID();
    const reponse = await fetch(`${base}/api/v1/zones-inventaire/${randomUUID()}/constats:synchroniser`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${jetonGest}`,
        'x-entite-id': ENTITE_PILOTE,
        'idempotency-key': lotId,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        lotId,
        terminalId: 'TERM-PH',
        constats: [
          {
            id: randomUUID(),
            zoneId: randomUUID(),
            localisationId: ESSAI.lieu,
            photoIds: [randomUUID(), randomUUID(), randomUUID(), randomUUID()],
          },
        ],
      }),
    });
    expect(reponse.status).toBe(400);
  });
});
