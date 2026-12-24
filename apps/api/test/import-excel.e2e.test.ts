import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Bien, Reprise, TacheAsynchrone } from '@sigp/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module.js';
import { preparer } from '../src/preparer.js';
import { avecAdmin, classeurXlsx, ENTITE_PILOTE, ESSAI, preparerDonneesEssai } from './donnees-essai.js';
import { environnementDisponible, jeton } from './jeton-test.js';

process.env['DATABASE_URL'] ??= 'postgres://sigp_api:sigp_api_dev@localhost:5432/sigp';
process.env['VALKEY_URL'] ??= 'redis://localhost:6379';
process.env['OIDC_EMETTEUR'] ??= 'http://localhost:8080/realms/sigp';
process.env['OIDC_CLIENT_ID'] ??= 'sigp-web';
process.env['OIDC_CLIENT_SECRET'] ??= 'sigp-web-dev-secret';
process.env['OIDC_URI_RAPPEL'] ??= 'http://localhost:5173/auth/rappel';

/**
 * Import d'un fichier Excel tel que le client le tient : noms de colonnes libres, catégorie et lieu
 * inconnus créés au chargement, ligne incomplète écartée, code du client repris comme code du bien.
 */
describe('Import Excel des biens du client', () => {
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

  async function appeler<T>(
    chemin: string,
    statutAttendu: number,
    options: { method?: string; ifMatch?: string; jeton?: string; corps?: FormData } = {},
  ): Promise<T> {
    const reponse = await fetch(`${base}${chemin}`, {
      method: options.method ?? 'GET',
      headers: {
        authorization: `Bearer ${options.jeton ?? jetonGest}`,
        'x-entite-id': ENTITE_PILOTE,
        'idempotency-key': randomUUID(),
        ...(options.ifMatch ? { 'if-match': options.ifMatch } : {}),
      },
      ...(options.corps ? { body: options.corps } : {}),
    });
    const texte = await reponse.text();
    expect(reponse.status, texte).toBe(statutAttendu);
    return (texte ? JSON.parse(texte) : undefined) as T;
  }

  const lire = (id: string) => appeler<Reprise>(`/api/v1/reprises/${id}`, 200);

  it('reconnaît les colonnes, crée catégorie et lieu manquants, écarte la ligne incomplète', async ({
    skip,
  }) => {
    if (!base) skip();
    const s = Date.now().toString(36).toUpperCase();
    // Noms d'un seul mot, propres à cette exécution : rien à rapprocher d'une exécution précédente.
    const nouvelleFamille = `Froid${s}`;
    const nouveauLieu = `Bureau${s}`;
    const fichier = classeurXlsx([
      [`INVENTAIRE DU MATÉRIEL ${s}`],
      [],
      ['N° inventaire', 'Désignation', 'Famille', 'Emplacement', "Date d'achat", "Prix d'achat (FCFA)"],
      [
        `IMP-${s}-1`,
        `Table de réunion ${s}`,
        ESSAI.libelleMobilier,
        ESSAI.libelleLieu,
        '15/06/2025',
        '450 000 FCFA',
      ],
      [`IMP-${s}-2`, `Climatiseur split ${s}`, nouvelleFamille, ESSAI.libelleLieu, 45823, 350000],
      [`IMP-${s}-3`, `Fauteuil ${s}`, ESSAI.libelleMobilier, nouveauLieu, '01/02/2025', '95.000'],
      [`IMP-${s}-4`, '', ESSAI.libelleMobilier, ESSAI.libelleLieu, '01/02/2025', '10000'],
    ]);

    // 1. Dépôt du fichier tel quel.
    const depot = new FormData();
    depot.append(
      'fichier',
      new Blob([new Uint8Array(fichier)], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
      `inventaire-${s}.xlsx`,
    );
    depot.append('dateReprise', '2026-01-01');
    const tache = await appeler<TacheAsynchrone>('/api/v1/reprises', 202, { method: 'POST', corps: depot });
    const id = tache.resultat?.ressourceId;
    expect(id).toBeTruthy();
    const deposee = await lire(id!);
    expect(deposee.nombreLignes).toBe(4);

    // 2. Contrôle : trois lignes valides, la ligne sans nom est rejetée avec un message clair.
    await appeler(`/api/v1/reprises/${id}/controle-a-blanc`, 202, {
      method: 'POST',
      ifMatch: `"${deposee.version}"`,
    });
    const controlee = await lire(id!);
    expect(controlee.statut).toBe('CONTROLEE');
    expect(controlee.lignesValides).toBe(3);
    const rapport = await fetch(`${base}/api/v1/reprises/${id}/rapport`, {
      headers: { authorization: `Bearer ${jetonGest}`, 'x-entite-id': ENTITE_PILOTE },
    });
    expect(rapport.status).toBe(200);
    expect(await rapport.text()).toContain('Nom du bien manquant');

    // 3. Validation des totaux par une autre personne, puis chargement.
    const validee = await appeler<Reprise>(`/api/v1/reprises/${id}/validation-totaux`, 200, {
      method: 'POST',
      ifMatch: `"${controlee.version}"`,
      jeton: jetonDpat,
    });
    await appeler(`/api/v1/reprises/${id}/chargement`, 202, {
      method: 'POST',
      ifMatch: `"${validee.version}"`,
    });
    expect((await lire(id!)).statut).toBe('CHARGEE');

    // 4. Les biens portent le code du client, la bonne catégorie, le bon lieu et la bonne valeur.
    const page = await appeler<{ donnees: Bien[] }>(
      `/api/v1/biens?q=${encodeURIComponent(`IMP-${s}`)}&taille=20`,
      200,
    );
    expect(page.donnees.map((b) => b.codeBien).sort()).toEqual([`IMP-${s}-1`, `IMP-${s}-2`, `IMP-${s}-3`]);
    // La fiche complète de chaque bien (la liste ne donne pas le lieu).
    const fiches = await Promise.all(page.donnees.map((b) => appeler<Bien>(`/api/v1/biens/${b.id}`, 200)));
    const parCode = new Map(fiches.map((b) => [b.codeBien, b]));

    const table = parCode.get(`IMP-${s}-1`)!;
    expect(table.categorieId).toBe(ESSAI.categorieMobilier);
    expect(table.localisationId).toBe(ESSAI.lieu);
    expect(Number(table.valeurOrigine)).toBe(450_000);
    expect(table.dateAcquisition).toBe('2025-06-15');

    // Date Excel (nombre de jours) et montant en nombre.
    const clim = parCode.get(`IMP-${s}-2`)!;
    expect(clim.dateAcquisition).toBe('2025-06-15');
    expect(Number(clim.valeurOrigine)).toBe(350_000);
    expect(Number(parCode.get(`IMP-${s}-3`)!.valeurOrigine)).toBe(95_000);

    // Famille inconnue : catégorie créée sur le modèle comptable des climatiseurs.
    const categorie = await avecAdmin((db) =>
      db.query<{ libelle: string; compte: string }>(
        `SELECT c.libelle, p.compte_immobilisation AS compte
         FROM referentiel.categorie c
         JOIN referentiel.parametre_comptable_categorie p ON p.categorie_id = c.id
         WHERE c.id = $1`,
        [clim.categorieId],
      ),
    );
    expect(categorie.rows[0]?.libelle).toBe(nouvelleFamille);
    expect(categorie.rows[0]?.compte).toBe('234');

    // Emplacement inconnu : lieu créé à son nom.
    const fauteuil = parCode.get(`IMP-${s}-3`)!;
    const lieu = await avecAdmin((db) =>
      db.query<{ libelle: string }>(`SELECT libelle FROM referentiel.localisation WHERE id = $1`, [
        fauteuil.localisationId,
      ]),
    );
    expect(lieu.rows[0]?.libelle).toBe(nouveauLieu);
  });
});
