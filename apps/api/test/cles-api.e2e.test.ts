import 'reflect-metadata';

import { createHash, randomUUID } from 'node:crypto';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { CleApi, CleApiCreee, DroitCleApi, Localisation } from '@sigp/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module.js';
import { preparer } from '../src/preparer.js';
import { avecAdmin, ENTITE_PILOTE, ESSAI, preparerDonneesEssai } from './donnees-essai.js';
import { environnementDisponible, jeton } from './jeton-test.js';

process.env['DATABASE_URL'] ??= 'postgres://sigp_api:sigp_api_dev@localhost:5432/sigp';
process.env['VALKEY_URL'] ??= 'redis://localhost:6379';
process.env['OIDC_EMETTEUR'] ??= 'http://localhost:8080/realms/sigp';
process.env['OIDC_CLIENT_ID'] ??= 'sigp-web';
process.env['OIDC_CLIENT_SECRET'] ??= 'sigp-web-dev-secret';
process.env['OIDC_URI_RAPPEL'] ??= 'http://localhost:5173/auth/rappel';

/** L'administrateur fonctionnel du pilote : seul à pouvoir gérer les clés dans les données d'essai. */
const ADMIN = 'f.konate';

/**
 * Clés d'accès à l'API (matrice n° 48) : un logiciel tiers se connecte avec une clé créée par
 * l'administrateur. Chaque essai tente un contournement : clé fausse, révoquée, expirée, d'une
 * autre adresse, sur une autre organisation, sur une fonction réservée aux personnes…
 */
describe('Clés d’accès à l’API', () => {
  let application: NestFastifyApplication;
  let base: string;
  let jetonAdmin: string;
  const clesEssai: string[] = [];

  beforeAll(async () => {
    if (!(await environnementDisponible())) {
      if (process.env['CI']) throw new Error('Keycloak est absent.');
      return;
    }
    await preparerDonneesEssai();
    jetonAdmin = await jeton(ADMIN);
    application = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter(), {
      logger: false,
    });
    await preparer(application);
    await application.listen(0, '127.0.0.1');
    const adresse = application.getHttpServer().address() as { port: number };
    base = `http://127.0.0.1:${adresse.port}`;
  }, 60_000);

  /** Les clés d'essai sont révoquées à la fin : elles n'encombrent pas la liste de l'administrateur. */
  afterAll(async () => {
    if (clesEssai.length > 0) {
      await avecAdmin((db) =>
        db.query(
          `UPDATE identite.cle_api SET revoquee_le = now(), revoquee_par = cree_par,
                  motif_revocation = 'Essai automatique terminé'
           WHERE id = ANY ($1::uuid[]) AND revoquee_le IS NULL`,
          [clesEssai],
        ),
      );
    }
    await application?.close();
  });

  async function appeler(
    chemin: string,
    options: { methode?: string; corps?: unknown; autorisation?: string; entite?: string | null } = {},
  ): Promise<{ statut: number; corps: Record<string, unknown>; entetes: Headers }> {
    const methode = options.methode ?? (options.corps !== undefined ? 'POST' : 'GET');
    const reponse = await fetch(`${base}${chemin}`, {
      method: methode,
      headers: {
        authorization: options.autorisation ?? `Bearer ${jetonAdmin}`,
        ...(options.entite === null ? {} : { 'x-entite-id': options.entite ?? ENTITE_PILOTE }),
        'idempotency-key': randomUUID(),
        ...(options.corps !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      ...(options.corps !== undefined ? { body: JSON.stringify(options.corps) } : {}),
    });
    const texte = await reponse.text();
    return { statut: reponse.status, corps: texte ? JSON.parse(texte) : undefined, entetes: reponse.headers };
  }

  async function creerCle(corps: Record<string, unknown>): Promise<CleApiCreee> {
    const r = await appeler('/api/v1/cles-api', { corps: { dureeJours: 30, ...corps } });
    expect(r.statut, JSON.stringify(r.corps)).toBe(201);
    clesEssai.push((r.corps as CleApiCreee).cleApi.id);
    return r.corps as CleApiCreee;
  }

  it('crée une clé montrée une seule fois, dont SIGP ne garde que l’empreinte', async ({ skip }) => {
    if (!base) skip();
    const droits = (await appeler('/api/v1/cles-api/droits-possibles')).corps as unknown as DroitCleApi[];
    const codes = droits.map((d) => d.code);
    expect(codes).toContain('bien:lire');
    // Ce que l'administrateur détient mais qui reste humain n'est jamais proposé.
    expect(codes).not.toContain('utilisateur:creer');
    expect(codes).not.toContain('cle-api:gerer');
    expect(droits.find((d) => d.code === 'bien:lire')?.lecture).toBe(true);

    const r = await appeler('/api/v1/cles-api', {
      corps: { libelle: 'ERP essai', permissions: ['bien:lire'], dureeJours: 90 },
    });
    expect(r.statut, JSON.stringify(r.corps)).toBe(201);
    expect(r.entetes.get('cache-control')).toBe('no-store');
    const creee = r.corps as CleApiCreee;
    clesEssai.push(creee.cleApi.id);
    expect(creee.cle).toMatch(/^sigp_[a-z0-9]{12}_[0-9A-Za-z]{46}$/);
    expect(creee.cleApi).toMatchObject({
      statut: 'ACTIVE',
      permissions: ['bien:lire'],
      nombreUtilisations: 0,
    });
    expect(creee.cleApi.apercu).toBe(`sigp_${creee.cleApi.prefixe}_…`);

    // La liste ne rend jamais la clé complète.
    const liste = await appeler('/api/v1/cles-api');
    expect(JSON.stringify(liste.corps)).not.toContain(creee.cle);
    expect((liste.corps as unknown as CleApi[]).some((c) => c.id === creee.cleApi.id)).toBe(true);

    // En base : l'empreinte SHA-256, rien d'autre ne contient le secret.
    const enBase = await avecAdmin((db) =>
      db.query<{ ligne: string; empreinte_ok: boolean }>(
        `SELECT row_to_json(c)::text AS ligne, c.empreinte = $2 AS empreinte_ok
         FROM identite.cle_api c WHERE c.id = $1`,
        [creee.cleApi.id, createHash('sha256').update(creee.cle).digest()],
      ),
    );
    expect(enBase.rows[0]?.empreinte_ok).toBe(true);
    expect(enBase.rows[0]?.ligne).not.toContain(creee.cle.slice(18));
  });

  it('lit les données avec la clé, sans en-tête d’entité, et trace l’accès sans la clé', async ({ skip }) => {
    if (!base) skip();
    const { cle, cleApi } = await creerCle({ libelle: 'Lecture des biens', permissions: ['bien:lire'] });
    const biens = await appeler('/api/v1/biens?taille=5', { autorisation: `Bearer ${cle}`, entite: null });
    expect(biens.statut, JSON.stringify(biens.corps)).toBe(200);

    const traces = await avecAdmin((db) =>
      db.query<{ evenement: string; identifiant_saisi: string; texte: string }>(
        `SELECT evenement, identifiant_saisi, row_to_json(j)::text AS texte
         FROM audit.journal_connexion j WHERE identifiant_saisi = $1`,
        [`sigp_${cleApi.prefixe}`],
      ),
    );
    expect(traces.rows.map((t) => t.evenement)).toContain('CONNEXION');
    for (const t of traces.rows) expect(t.texte).not.toContain(cle.slice(18));

    const apres = ((await appeler('/api/v1/cles-api')).corps as unknown as CleApi[]).find(
      (c) => c.id === cleApi.id,
    )!;
    expect(apres.derniereUtilisationLe).not.toBeNull();
    expect(apres.derniereAdresseIp).toBe('127.0.0.1');
  });

  it('refuse les clés fausses, sans dire si la clé existe', async ({ skip }) => {
    if (!base) skip();
    const { cle } = await creerCle({ libelle: 'Clé à falsifier', permissions: ['bien:lire'] });
    const inventee = `sigp_${'a'.repeat(12)}_${'B'.repeat(40)}`;
    // Même identifiant, autre secret : le contrôle (6 derniers caractères) est recalculé à la main
    // par l'attaquant ; la comparaison d'empreinte doit tout de même échouer.
    const { completerCle } = await import('../src/socle/cles-api/format-cle.js');
    const memePrefixe = completerCle(`sigp_${cle.slice(5, 17)}_${'C'.repeat(40)}`);
    for (const essai of [inventee, `${cle}x`, cle.slice(0, -1), memePrefixe]) {
      const r = await appeler('/api/v1/biens', { autorisation: `Bearer ${essai}`, entite: null });
      expect(r.statut, essai).toBe(401);
      expect(r.corps.detail).toBe('Clé d’accès refusée.');
    }
  });

  it('cantonne la clé à ses droits, à son entité, et aux fonctions ouvertes aux logiciels', async ({
    skip,
  }) => {
    if (!base) skip();
    const { cle } = await creerCle({ libelle: 'Droits limités', permissions: ['bien:lire'] });
    const avecCle = { autorisation: `Bearer ${cle}` };

    // Droit non accordé à la clé, bien que l'administrateur l'ait.
    const lieux = await appeler('/api/v1/referentiels/localisations', avecCle);
    expect(lieux.statut).toBe(403);
    expect(lieux.corps.detail).toContain('localisation:lire');
    // Une autre entité que celle de la clé.
    expect((await appeler('/api/v1/biens', { ...avecCle, entite: randomUUID() })).statut).toBe(403);
    // Fonctions réservées aux personnes : gérer les clés, notifications, profil.
    for (const chemin of ['/api/v1/cles-api', '/api/v1/notifications', '/api/v1/moi']) {
      const r = await appeler(chemin, avecCle);
      expect(r.statut, chemin).toBe(403);
    }
    // Une clé ne crée pas d'autre clé.
    const nouvelle = await appeler('/api/v1/cles-api', {
      ...avecCle,
      corps: { libelle: 'Escalade', permissions: ['bien:lire'], dureeJours: 30 },
    });
    expect(nouvelle.statut).toBe(403);
  });

  it('refuse à la création les droits humains ou que l’administrateur n’a pas', async ({ skip }) => {
    if (!base) skip();
    for (const permissions of [['utilisateur:creer'], ['cle-api:gerer'], ['bien:modifier'], []]) {
      const r = await appeler('/api/v1/cles-api', {
        corps: { libelle: 'Trop de droits', permissions, dureeJours: 30 },
      });
      expect([400, 403], JSON.stringify(permissions)).toContain(r.statut);
    }
    const sansDuree = await appeler('/api/v1/cles-api', {
      corps: { libelle: 'Éternelle', permissions: ['bien:lire'], dureeJours: 3650 },
    });
    expect(sansDuree.statut).toBe(400);
    const adresseFausse = await appeler('/api/v1/cles-api', {
      corps: {
        libelle: 'Adresse',
        permissions: ['bien:lire'],
        dureeJours: 30,
        adressesAutorisees: ['bureau'],
      },
    });
    expect(adresseFausse.statut).toBe(400);
  });

  it('écrit avec la clé, et la piste d’audit dit quelle clé a agi', async ({ skip }) => {
    if (!base) skip();
    const { cle, cleApi } = await creerCle({
      libelle: 'Synchronisation des lieux',
      permissions: ['localisation:gerer'],
    });
    const code = `CLE-${Date.now().toString(36).toUpperCase()}`;
    const r = await appeler('/api/v1/referentiels/localisations', {
      autorisation: `Bearer ${cle}`,
      corps: { code, libelle: 'Bâtiment créé par une clé', niveau: 'BATIMENT', parentId: ESSAI.site },
    });
    expect(r.statut, JSON.stringify(r.corps)).toBe(201);
    const audit = await avecAdmin((db) =>
      db.query<{ poste: string }>(
        `SELECT poste FROM audit.journal_audit WHERE objet_id = $1 AND action = 'CREATION'`,
        [(r.corps as Localisation).id],
      ),
    );
    expect(audit.rows[0]?.poste).toContain(
      `Clé d’accès « Synchronisation des lieux » (sigp_${cleApi.prefixe})`,
    );
  });

  it('n’accepte la clé que depuis les adresses autorisées', async ({ skip }) => {
    if (!base) skip();
    const ailleurs = await creerCle({
      libelle: 'Serveur distant',
      permissions: ['bien:lire'],
      adressesAutorisees: ['203.0.113.0/24'],
    });
    expect(ailleurs.cleApi.adressesAutorisees).toEqual(['203.0.113.0/24']);
    const refuse = await appeler('/api/v1/biens', { autorisation: `Bearer ${ailleurs.cle}` });
    expect(refuse.statut).toBe(401);
    expect(refuse.corps.motifCle).toBe('ADRESSE');

    const ici = await creerCle({
      libelle: 'Serveur local',
      permissions: ['bien:lire'],
      adressesAutorisees: ['127.0.0.1'],
    });
    expect(ici.cleApi.adressesAutorisees).toEqual(['127.0.0.1/32']);
    expect((await appeler('/api/v1/biens', { autorisation: `Bearer ${ici.cle}` })).statut).toBe(200);
  });

  it('coupe la clé dès sa révocation, à son expiration, ou si son créateur part', async ({ skip }) => {
    if (!base) skip();
    // Révocation : effet immédiat, définitive, tracée.
    const revoquee = await creerCle({ libelle: 'À révoquer', permissions: ['bien:lire'] });
    expect((await appeler('/api/v1/biens', { autorisation: `Bearer ${revoquee.cle}` })).statut).toBe(200);
    const r = await appeler(`/api/v1/cles-api/${revoquee.cleApi.id}/revocation`, {
      corps: { motif: 'Prestataire changé' },
    });
    expect(r.statut, JSON.stringify(r.corps)).toBe(200);
    expect(r.corps).toMatchObject({ statut: 'REVOQUEE', motifRevocation: 'Prestataire changé' });
    const apres = await appeler('/api/v1/biens', { autorisation: `Bearer ${revoquee.cle}` });
    expect(apres.statut).toBe(401);
    expect(apres.corps.motifCle).toBe('REVOQUEE');
    expect((await appeler(`/api/v1/cles-api/${revoquee.cleApi.id}/revocation`, { corps: {} })).statut).toBe(
      422,
    );

    // Expiration.
    const expiree = await creerCle({ libelle: 'À expirer', permissions: ['bien:lire'] });
    await avecAdmin((db) =>
      db.query(
        `UPDATE identite.cle_api SET cree_le = now() - interval '40 days', expire_le = now() - interval '1 minute'
         WHERE id = $1`,
        [expiree.cleApi.id],
      ),
    );
    const refus = await appeler('/api/v1/biens', { autorisation: `Bearer ${expiree.cle}` });
    expect(refus.statut).toBe(401);
    expect(refus.corps.motifCle).toBe('EXPIREE');

    // Créateur suspendu : ses clés ne fonctionnent plus.
    const orpheline = await creerCle({ libelle: 'Créateur suspendu', permissions: ['bien:lire'] });
    await avecAdmin((db) =>
      db.query(`UPDATE identite.utilisateur SET statut = 'SUSPENDU' WHERE identifiant_externe = $1`, [ADMIN]),
    );
    try {
      const coupee = await appeler('/api/v1/biens', { autorisation: `Bearer ${orpheline.cle}` });
      expect(coupee.statut).toBe(401);
      expect(coupee.corps.motifCle).toBe('CREATEUR_INACTIF');
    } finally {
      await avecAdmin((db) =>
        db.query(`UPDATE identite.utilisateur SET statut = 'ACTIF' WHERE identifiant_externe = $1`, [ADMIN]),
      );
    }
    expect((await appeler('/api/v1/biens', { autorisation: `Bearer ${orpheline.cle}` })).statut).toBe(200);

    // Chaque refus est journalisé avec son motif.
    const echecs = await avecAdmin((db) =>
      db.query<{ motif: string }>(
        `SELECT details->>'motif' AS motif FROM audit.journal_connexion
         WHERE evenement = 'ECHEC_CONNEXION' AND identifiant_saisi = ANY ($1::text[])`,
        [
          [
            `sigp_${revoquee.cleApi.prefixe}`,
            `sigp_${expiree.cleApi.prefixe}`,
            `sigp_${orpheline.cleApi.prefixe}`,
          ],
        ],
      ),
    );
    expect(echecs.rows.map((e) => e.motif).sort()).toEqual(['CREATEUR_INACTIF', 'EXPIREE', 'REVOQUEE']);
  });
});
