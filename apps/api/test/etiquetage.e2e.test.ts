import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type {
  Bien,
  Categorie,
  Commande,
  Fournisseur,
  Localisation,
  ModeleEtiquette,
  PieceEntree,
  Probleme,
  ResultatLot,
} from '@sigp/contracts';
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

describe('Patrimoine : étiquetage (US-023)', () => {
  let application: NestFastifyApplication;
  let base: string;
  let jetonGest: string;
  let jetonDpat: string;
  let fournisseurId = '';
  let categorieId = '';
  let localisationId = '';
  let modeleId = '';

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

    const four = await appeler('/api/v1/referentiels/fournisseurs?taille=20');
    expect(four.status, await four.clone().text()).toBe(200);
    const fours = ((await four.json()) as { donnees?: Fournisseur[] }).donnees ?? [];
    fournisseurId = fours[0]?.id ?? '';
    expect(fournisseurId).toBeTruthy();

    const cats = await appeler('/api/v1/referentiels/categories?taille=50&niveau=CATEGORIE');
    expect(cats.status, await cats.clone().text()).toBe(200);
    const categories = ((await cats.json()) as { donnees?: Categorie[] }).donnees ?? [];
    const laptop = categories.find((c) => c.code === 'LAPTOP' || c.code === 'PORT');
    categorieId = laptop?.id ?? categories[0]?.id ?? '';
    expect(categorieId).toBeTruthy();

    const locs = await appeler('/api/v1/referentiels/localisations?taille=50');
    expect(locs.status, await locs.clone().text()).toBe(200);
    const localisations = ((await locs.json()) as { donnees?: Localisation[] }).donnees ?? [];
    const local =
      localisations.find((l) => l.niveau === 'LOCAL') ??
      localisations.find((l) => l.code === 'MAG' || l.code === 'LC') ??
      localisations[0];
    localisationId = local?.id ?? '';
    expect(localisationId).toBeTruthy();

    const modeles = await appeler('/api/v1/parametres/modeles-etiquettes');
    expect(modeles.status).toBe(200);
    const liste = (await modeles.json()) as ModeleEtiquette[];
    modeleId = liste.find((m) => m.statut === 'ACTIF' || !m.statut)?.id ?? liste[0]?.id ?? '';
    if (!modeleId) {
      const cree = await appeler('/api/v1/parametres/modeles-etiquettes', {
        method: 'POST',
        jeton: await jeton('f.konate'),
        corps: {
          libelle: `Demo QR ${Date.now().toString().slice(-5)}`,
          symbologie: 'QR',
          largeurMm: 50,
          hauteurMm: 25,
          champs: ['codeBien', 'libelle'],
        },
      });
      expect(cree.status).toBe(201);
      modeleId = ((await cree.json()) as ModeleEtiquette).id;
    }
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

  /** Image PNG minimale (1 × 1 pixel) : la photo est obligatoire avant l'étiquetage. */
  const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  );

  async function ajouterPhoto(bienId: string): Promise<string> {
    const form = new FormData();
    form.append('fichier', new Blob([PNG], { type: 'image/png' }), 'photo.png');
    form.append('objetType', 'BIEN');
    form.append('objetId', bienId);
    form.append('typeDocument', 'PHOTO');
    const r = await fetch(`${base}/api/v1/documents`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${jetonGest}`,
        'x-entite-id': ENTITE_PILOTE,
        'idempotency-key': randomUUID(),
      },
      body: form,
    });
    expect(r.status, await r.clone().text()).toBe(201);
    return ((await r.json()) as { id: string }).id;
  }

  async function bienReceptionne(avecPhoto = true): Promise<Bien> {
    const s = Date.now().toString().slice(-6);
    const cmd = await appeler('/api/v1/commandes', {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        typeEngagement: 'COMMANDE',
        numero: `BC-ETQ-${s}`,
        date: '2026-11-02',
        fournisseurId,
        devise: 'XOF',
        lignes: [
          {
            designation: 'Portable étiquette',
            categorieId,
            quantiteCommandee: '1',
            prixUnitaireHt: '650000',
          },
        ],
      },
    });
    expect(cmd.status, await cmd.clone().text()).toBe(201);
    const commande = (await cmd.json()) as Commande;
    const sn = `SN-ETQ-${s}`;
    const cree = await appeler('/api/v1/pieces-entree', {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        typePiece: 'PV_RECEPTION',
        commandeId: commande.id,
        dateReception: '2026-11-18',
        localisationReceptionId: localisationId,
        devise: 'XOF',
        lignes: [
          {
            ligneCommandeId: commande.lignes[0]!.id,
            categorieId,
            libelle: 'Portable étiquette',
            quantiteRecue: '1',
            quantiteConforme: '1',
            prixUnitaireHt: '650000',
            numerosSerie: [sn],
          },
        ],
      },
    });
    expect(cree.status, await cree.clone().text()).toBe(201);
    let piece = (await cree.json()) as PieceEntree;
    piece = (await (
      await appeler(`/api/v1/pieces-entree/${piece.id}/soumission`, {
        method: 'POST',
        ifMatch: `"${piece.version}"`,
      })
    ).json()) as PieceEntree;
    const validee = await appeler(`/api/v1/pieces-entree/${piece.id}/validation`, {
      method: 'POST',
      ifMatch: `"${piece.version}"`,
      jeton: jetonDpat,
    });
    expect(validee.status, await validee.clone().text()).toBe(200);
    piece = (await validee.json()) as PieceEntree;
    const bienId = piece.lignes[0]?.biensCreesIds?.[0];
    expect(bienId).toBeTruthy();
    if (avecPhoto) await ajouterPhoto(bienId!);
    return (await (await appeler(`/api/v1/biens/${bienId}`)).json()) as Bien;
  }

  it('refuse l’étiquetage d’un bien sans photo (parcours obligatoire)', async ({ skip }) => {
    if (!base) skip();
    const bien = await bienReceptionne(false);
    await appeler('/api/v1/biens/etiquettes', {
      method: 'POST',
      cle: randomUUID(),
      corps: { bienIds: [bien.id], motif: 'PREMIERE_IMPRESSION' },
    });
    const refus = await appeler(`/api/v1/biens/${bien.id}/confirmation-etiquetage`, {
      method: 'POST',
      cle: randomUUID(),
      corps: { identifiantEtiquetteScanne: bien.codeBien },
    });
    expect(refus.status).toBe(422);
    const probleme = (await refus.json()) as { detail?: string };
    expect(probleme.detail).toContain('photo');

    // Une photo supprimée ne compte plus : l'étiquetage reste refusé.
    const photoId = await ajouterPhoto(bien.id);
    const suppression = await appeler(`/api/v1/documents/${photoId}`, { method: 'DELETE' });
    expect(suppression.status, await suppression.clone().text()).toBe(204);
    const liste = (await (await appeler(`/api/v1/biens/${bien.id}/documents`)).json()) as {
      donnees: { id: string }[];
    };
    expect(liste.donnees.some((d) => d.id === photoId)).toBe(false);
    const encoreRefuse = await appeler(`/api/v1/biens/${bien.id}/confirmation-etiquetage`, {
      method: 'POST',
      cle: randomUUID(),
      corps: { identifiantEtiquetteScanne: bien.codeBien },
    });
    expect(encoreRefuse.status).toBe(422);

    await ajouterPhoto(bien.id);
    const ok = await appeler(`/api/v1/biens/${bien.id}/confirmation-etiquetage`, {
      method: 'POST',
      cle: randomUUID(),
      corps: { identifiantEtiquetteScanne: bien.codeBien },
    });
    expect(ok.status, await ok.clone().text()).toBe(200);
  });

  it('imprime, refuse un mauvais scan, confirme et passe en stock', async ({ skip }) => {
    if (!base) skip();
    let bien = await bienReceptionne();
    expect(bien.statut).toBe('RECEPTIONNE');
    expect(bien.statutEtiquetage).toBe('NON_IMPRIMEE');

    const pdf = await appeler('/api/v1/biens/etiquettes', {
      method: 'POST',
      cle: randomUUID(),
      corps: { bienIds: [bien.id], motif: 'PREMIERE_IMPRESSION' },
    });
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get('content-type')).toMatch(/pdf/);
    const octets = Buffer.from(await pdf.arrayBuffer());
    expect(octets.subarray(0, 4).toString('utf8')).toBe('%PDF');

    bien = (await (await appeler(`/api/v1/biens/${bien.id}`)).json()) as Bien;
    expect(bien.statutEtiquetage).toBe('IMPRIMEE');
    expect(bien.identifiantEtiquette).toBe(bien.codeBien);

    const mauvais = await appeler(`/api/v1/biens/${bien.id}/confirmation-etiquetage`, {
      method: 'POST',
      cle: randomUUID(),
      corps: { identifiantEtiquetteScanne: 'ENT01-PORT-2099-999999' },
    });
    expect(mauvais.status).toBe(422);
    expect(((await mauvais.json()) as Probleme).code).toBe('ETIQUETTE_NE_CORRESPOND_PAS');

    const ok = await appeler(`/api/v1/biens/${bien.id}/confirmation-etiquetage`, {
      method: 'POST',
      cle: randomUUID(),
      corps: { identifiantEtiquetteScanne: bien.codeBien },
    });
    expect(ok.status, await ok.clone().text()).toBe(200);
    bien = (await ok.json()) as Bien;
    expect(bien.statutEtiquetage).toBe('CONFIRMEE');
    expect(bien.statut).toBe('EN_STOCK');

    const lot = await appeler('/api/v1/biens/confirmations-etiquetage', {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        confirmations: [
          {
            idLocal: randomUUID(),
            bienId: bien.id,
            identifiantEtiquetteScanne: 'AUTRE-CODE',
          },
        ],
      },
    });
    expect(lot.status).toBe(200);
    const resultat = (await lot.json()) as ResultatLot;
    expect(resultat.resultats[0]?.statut).toBe('DEJA_TRAITE');
  });

  it('imprime avec modèle, réimprime (étiquette remplacée) et confirme incorporel', async ({ skip }) => {
    if (!base) skip();
    expect(modeleId).toBeTruthy();

    let bien = await bienReceptionne();
    const pdfModele = await appeler('/api/v1/biens/etiquettes', {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        bienIds: [bien.id],
        motif: 'PREMIERE_IMPRESSION',
        modeleEtiquetteId: modeleId,
      },
    });
    expect(pdfModele.status, await pdfModele.clone().text()).toBe(200);
    expect(
      Buffer.from(await pdfModele.arrayBuffer())
        .subarray(0, 4)
        .toString('utf8'),
    ).toBe('%PDF');
    bien = (await (await appeler(`/api/v1/biens/${bien.id}`)).json()) as Bien;
    expect(bien.statutEtiquetage).toBe('IMPRIMEE');

    const confirm = await appeler(`/api/v1/biens/${bien.id}/confirmation-etiquetage`, {
      method: 'POST',
      cle: randomUUID(),
      corps: { identifiantEtiquetteScanne: bien.codeBien },
    });
    expect(confirm.status).toBe(200);
    bien = (await confirm.json()) as Bien;
    expect(bien.statutEtiquetage).toBe('CONFIRMEE');

    const reimp = await appeler('/api/v1/biens/etiquettes', {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        bienIds: [bien.id],
        motif: 'REIMPRESSION',
        commentaire: 'Étiquette arrachée',
        etiquetteRemplacee: true,
        modeleEtiquetteId: modeleId,
      },
    });
    expect(reimp.status, await reimp.clone().text()).toBe(200);
    bien = (await (await appeler(`/api/v1/biens/${bien.id}`)).json()) as Bien;
    expect(bien.statutEtiquetage).toBe('IMPRIMEE');

    let incorporel = await bienReceptionne();
    const pdf2 = await appeler('/api/v1/biens/etiquettes', {
      method: 'POST',
      cle: randomUUID(),
      corps: { bienIds: [incorporel.id], motif: 'PREMIERE_IMPRESSION' },
    });
    expect(pdf2.status).toBe(200);
    const sansScan = await appeler(`/api/v1/biens/${incorporel.id}/confirmation-etiquetage`, {
      method: 'POST',
      cle: randomUUID(),
      corps: { sansEtiquettePhysique: true, identifiantEtiquetteScanne: '' },
    });
    expect(sansScan.status, await sansScan.clone().text()).toBe(200);
    incorporel = (await sansScan.json()) as Bien;
    expect(incorporel.statutEtiquetage).toBe('SANS_ETIQUETTE');
    expect(incorporel.statut).toBe('EN_STOCK');
  });
});
