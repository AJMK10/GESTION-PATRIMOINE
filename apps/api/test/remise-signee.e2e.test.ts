import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Bien, BienAjoute, EtatDemarrage, PieceMouvement } from '@sigp/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module.js';
import { preparer } from '../src/preparer.js';
import {
  AGENT_KONE,
  avecAdmin,
  ENTITE_PILOTE,
  ESSAI,
  PNG_1PX,
  preparerDonneesEssai,
} from './donnees-essai.js';
import { environnementDisponible, jeton } from './jeton-test.js';

process.env['DATABASE_URL'] ??= 'postgres://sigp_api:sigp_api_dev@localhost:5432/sigp';
process.env['VALKEY_URL'] ??= 'redis://localhost:6379';
process.env['OIDC_EMETTEUR'] ??= 'http://localhost:8080/realms/sigp';
process.env['OIDC_CLIENT_ID'] ??= 'sigp-web';
process.env['OIDC_CLIENT_SECRET'] ??= 'sigp-web-dev-secret';
process.env['OIDC_URI_RAPPEL'] ??= 'http://localhost:5173/auth/rappel';

/**
 * Remise d'un bien en main propre : la personne relit le PV et signe du doigt, une photo montre le
 * bien. Le PV est clos aussitôt, avec la signature et la photo dedans.
 */
describe('Remise signée à l’écran', () => {
  let application: NestFastifyApplication;
  let base: string;
  let jetonGest: string;
  let jetonAdmin: string;
  let validationSimpleAvant: boolean | undefined;

  beforeAll(async () => {
    if (!(await environnementDisponible())) {
      if (process.env['CI']) throw new Error('Keycloak est absent.');
      return;
    }
    await preparerDonneesEssai();
    jetonGest = await jeton('a.bamba');
    jetonAdmin = await jeton('f.konate');
    application = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter(), {
      logger: false,
    });
    await preparer(application);
    await application.listen(0, '127.0.0.1');
    const adresse = application.getHttpServer().address() as { port: number };
    base = `http://127.0.0.1:${adresse.port}`;
    // Validation simple : l'affectation est validée aussitôt, la remise peut être signée sur place.
    validationSimpleAvant = (await appeler<EtatDemarrage>('/api/v1/demarrage', 200)).validationSimple;
    await reglerValidation(true);
  }, 60_000);

  afterAll(async () => {
    if (base && validationSimpleAvant !== undefined) await reglerValidation(validationSimpleAvant);
    await application?.close();
  });

  async function appeler<T>(
    chemin: string,
    statutAttendu: number,
    options: { method?: string; corps?: unknown; jeton?: string } = {},
  ): Promise<T> {
    const formulaire = options.corps instanceof FormData;
    const reponse = await fetch(`${base}${chemin}`, {
      method: options.method ?? (options.corps !== undefined ? 'POST' : 'GET'),
      headers: {
        authorization: `Bearer ${options.jeton ?? jetonGest}`,
        'x-entite-id': ENTITE_PILOTE,
        'idempotency-key': randomUUID(),
        ...(options.corps !== undefined && !formulaire ? { 'content-type': 'application/json' } : {}),
      },
      ...(options.corps !== undefined
        ? { body: formulaire ? (options.corps as FormData) : JSON.stringify(options.corps) }
        : {}),
    });
    const texte = await reponse.text();
    expect(reponse.status, texte).toBe(statutAttendu);
    return (texte ? JSON.parse(texte) : undefined) as T;
  }

  const reglerValidation = (simple: boolean) =>
    appeler<EtatDemarrage>('/api/v1/demarrage/validation', 200, {
      method: 'PUT',
      corps: { simple },
      jeton: jetonAdmin,
    });

  /** Parcours obligatoire avant toute affectation : photo du bien, étiquette imprimée puis scannée. */
  async function etiqueter(bienId: string, codeBien: string): Promise<void> {
    const photo = new FormData();
    photo.append('fichier', new Blob([PNG_1PX], { type: 'image/png' }), 'photo.png');
    photo.append('objetType', 'BIEN');
    photo.append('objetId', bienId);
    photo.append('typeDocument', 'PHOTO');
    await appeler('/api/v1/documents', 201, { corps: photo });
    const modeles = await appeler<{ id: string }[]>('/api/v1/parametres/modeles-etiquettes', 200);
    if (modeles.length === 0) {
      await appeler('/api/v1/parametres/modeles-etiquettes', 201, {
        jeton: jetonAdmin,
        corps: {
          libelle: 'Étiquette des essais',
          symbologie: 'QR',
          largeurMm: 50,
          hauteurMm: 25,
          champs: ['codeBien'],
        },
      });
    }
    const impression = await fetch(`${base}/api/v1/biens/etiquettes`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${jetonGest}`,
        'x-entite-id': ENTITE_PILOTE,
        'idempotency-key': randomUUID(),
        'content-type': 'application/json',
      },
      body: JSON.stringify({ bienIds: [bienId], motif: 'PREMIERE_IMPRESSION' }),
    });
    expect(impression.status, await impression.clone().text()).toBeLessThan(300);
    await appeler(`/api/v1/biens/${bienId}/confirmation-etiquetage`, 200, {
      corps: { identifiantEtiquetteScanne: codeBien },
    });
  }

  /** Formulaire envoyé par l'écran de remise : empreinte du PV lu, signature, photos. */
  function remise(empreinte: string, avec: { signature?: Buffer; photos?: number } = {}): FormData {
    const f = new FormData();
    f.append('empreinteDocument', empreinte);
    f.append('attestationVerification', 'true');
    if (avec.signature !== undefined) {
      f.append(
        'signature',
        new Blob([new Uint8Array(avec.signature)], { type: 'image/png' }),
        'signature.png',
      );
    }
    for (let i = 0; i < (avec.photos ?? 0); i++) {
      // Deux vraies photos ne sont jamais identiques au bit près (un doublon exact est refusé).
      const photo = Buffer.concat([PNG_1PX, Buffer.from(`photo ${i} ${randomUUID()}`)]);
      f.append('photos', new Blob([new Uint8Array(photo)], { type: 'image/png' }), `remise-${i + 1}.png`);
    }
    return f;
  }

  it('affecte un bien à une personne présente, qui signe à l’écran : PV clos avec signature et photo', async ({
    skip,
  }) => {
    if (!base) skip();
    const s = Date.now().toString(36).toUpperCase();

    // 1. Un bien neuf, rangé dans la salle des essais.
    const bien = await appeler<BienAjoute>('/api/v1/biens/ajout-simple', 201, {
      corps: {
        libelle: `Ordinateur remis ${s}`,
        categorieId: ESSAI.categorieMobilier,
        localisationId: ESSAI.lieu,
        date: '2026-01-15',
        valeur: '300000',
      },
    });

    await etiqueter(bien.id, bien.codeBien);

    // 2. Affectation à une personne présente, signature sur l'écran.
    const piece = await appeler<PieceMouvement>(`/api/v1/biens/${bien.id}/affectations`, 201, {
      corps: {
        typeAffectation: 'INDIVIDUELLE',
        detenteur: { type: 'AGENT', id: AGENT_KONE },
        localisationId: ESSAI.lieu,
        dateEffet: new Date().toISOString().slice(0, 10),
        etatConstate: 'BON',
        modeSignature: 'TABLETTE',
        motif: 'Affectation',
        soumettreDirectement: true,
      },
    });
    expect(piece.statut).toBe('VALIDEE');
    expect(piece.modeSignature).toBe('TABLETTE');

    // 3. Le PV à relire, et son empreinte (ce qui est signé).
    const pv = await appeler<{ empreinte: string; html: string }>(
      `/api/v1/pieces-mouvement/${piece.id}/document`,
      200,
    );
    expect(pv.empreinte).toMatch(/^[0-9a-f]{64}$/);

    // 4. Refus clairs : sans photo, sans signature, signature qui n'est pas une image.
    const sansPhoto = await appeler<{ detail: string }>(
      `/api/v1/pieces-mouvement/${piece.id}/remise-signee`,
      400,
      {
        corps: remise(pv.empreinte, { signature: PNG_1PX }),
      },
    );
    expect(sansPhoto.detail).toContain('photo');
    await appeler(`/api/v1/pieces-mouvement/${piece.id}/remise-signee`, 400, {
      corps: remise(pv.empreinte, { photos: 1 }),
    });
    await appeler(`/api/v1/pieces-mouvement/${piece.id}/remise-signee`, 400, {
      corps: remise(pv.empreinte, { signature: Buffer.from('pas une image'), photos: 1 }),
    });

    // 5. Remise signée : PV clos aussitôt.
    const signee = await appeler<PieceMouvement>(`/api/v1/pieces-mouvement/${piece.id}/remise-signee`, 200, {
      corps: remise(pv.empreinte, { signature: PNG_1PX, photos: 2 }),
    });
    expect(signee.statut).toBe('CLOTUREE');

    // 6. Le PV signé contient la signature dessinée ; les photos sont rangées avec lui.
    const pvSigne = await appeler<{ html: string }>(`/api/v1/pieces-mouvement/${piece.id}/document`, 200);
    expect(pvSigne.html).toContain('data:image/png;base64,');
    const photos = await avecAdmin((db) =>
      db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM document.document
         WHERE objet_type = 'PIECE_MOUVEMENT' AND objet_id = $1 AND titre LIKE 'Photo à la remise%'
           AND supprime_le IS NULL`,
        [piece.id],
      ),
    );
    expect(Number(photos.rows[0]!.n)).toBe(2);

    // 7. Le bien est désormais confié à la personne.
    const fiche = await appeler<Bien>(`/api/v1/biens/${bien.id}`, 200);
    expect(fiche.detenteur?.id).toBe(AGENT_KONE);
    const affectations = await appeler<{ donnees: { active: boolean; pieceMouvementId: string }[] }>(
      `/api/v1/biens/${bien.id}/affectations`,
      200,
    );
    expect(affectations.donnees.filter((a) => a.active).map((a) => a.pieceMouvementId)).toEqual([piece.id]);

    // 8. Un PV déjà clos par la remise ne se signe pas une seconde fois autrement.
    await appeler(`/api/v1/pieces-mouvement/${piece.id}/remise-signee`, 422, {
      corps: remise('0'.repeat(64), { signature: PNG_1PX, photos: 1 }),
    });
  });
});
