import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module.js';
import { preparer } from '../src/preparer.js';
import type {
  DetailPoste,
  JetonInscription,
  PosteSupervise,
  SuiviInventaire,
} from '../src/supervision/supervision.service.js';
import { avecAdmin, ENTITE_PILOTE, ESSAI, preparerDonneesEssai } from './donnees-essai.js';
import { environnementDisponible, jeton } from './jeton-test.js';

process.env['DATABASE_URL'] ??= 'postgres://sigp_api:sigp_api_dev@localhost:5432/sigp';
process.env['VALKEY_URL'] ??= 'redis://localhost:6379';
process.env['OIDC_EMETTEUR'] ??= 'http://localhost:8080/realms/sigp';
process.env['OIDC_CLIENT_ID'] ??= 'sigp-web';
process.env['OIDC_CLIENT_SECRET'] ??= 'sigp-web-dev-secret';
process.env['OIDC_URI_RAPPEL'] ??= 'http://localhost:5173/auth/rappel';

/** Administrateur fonctionnel : gère l'agent SIGP. */
const ADMIN = 'f.konate';
/** Gestionnaire : lance le rapprochement de l'inventaire. */
const GESTIONNAIRE = 'a.bamba';
const SERIE = `ESSAI-AGENT-${randomUUID().slice(0, 8).toUpperCase()}`;
const UUID_MATERIEL = randomUUID().toUpperCase();
/** Seconde machine, inconnue de SIGP : on décide de l'ajouter aux biens ou non. */
const UUID_MATERIEL_2 = randomUUID().toUpperCase();
const SERIE_2 = `ESSAI-AGENT-${randomUUID().slice(0, 8).toUpperCase()}`;
const SERIE_ECRAN = `ECRAN-${randomUUID().slice(0, 8).toUpperCase()}`;
const GO = 1024 ** 3;

/** Inventaire complet tel que l'envoie l'agent une fois par jour. */
const inventaire = (barrettes = 2) => ({
  materiel: {
    typeBoitier: 10,
    processeurs: [{ nom: 'Intel(R) Core(TM) i5-1345U', coeurs: 10, threads: 12, frequenceMhz: 1600 }],
    memoire: {
      totaleOctets: barrettes * 8 * GO,
      emplacements: 2,
      barrettes: [
        { capaciteOctets: 8 * GO, emplacement: 'DIMM A', numeroSerie: 'RAM-A-0001' },
        { capaciteOctets: 8 * GO, emplacement: 'DIMM B', numeroSerie: 'RAM-B-0002' },
      ].slice(0, barrettes),
    },
    disques: [{ nom: 'SSD 512', type: 'SSD', tailleOctets: 512 * GO, numeroSerie: 'DSK-0001', bus: 'NVMe' }],
    ecrans: [{ fabricant: 'DEL', modele: 'P2422H', numeroSerie: SERIE_ECRAN, annee: 2023 }],
    imprimantes: [{ nom: 'HP LaserJet Compta', pilote: 'HP Universal', port: '10.0.0.20', reseau: true }],
  },
  systeme: { nom: 'Microsoft Windows 11 Professionnel', version: '10.0.26100', build: 26100, active: true },
  securite: {
    antivirus: [{ nom: 'Windows Defender', actif: false, aJour: true }],
    pareFeuActif: true,
    derniereMiseAJourLe: new Date().toISOString().slice(0, 10),
  },
  logiciels: [
    { nom: 'Microsoft Office Professionnel Plus 2021', version: '16.0', editeur: 'Microsoft Corporation' },
    { nom: 'Sage 100 Comptabilité', version: '9.0', editeur: 'Sage' },
  ],
});

const identite = (autre: Partial<Record<string, unknown>> = {}) => ({
  numeroSerie: SERIE,
  uuidMateriel: UUID_MATERIEL,
  nomMachine: 'PC-ESSAI-AGENT',
  fabricant: 'Dell Inc.',
  modele: 'Latitude 5440',
  systeme: 'Microsoft Windows 11 Professionnel 10.0.26100',
  adressesMac: ['10-E1-8E-8E-BA-28'],
  ...autre,
});
const santeBonne = {
  disques: [{ nom: 'SSD 512', type: 'SSD', tailleGo: 476.9, sante: 'Healthy', predictionPanne: false }],
  volumes: [{ lettre: 'C:', tailleGo: 475, libreGo: 210 }],
  batterie: { capaciteConcueMwh: 54000, capacitePleineMwh: 50000 },
  plantages7j: 0,
  arretsBrutaux7j: 0,
  erreursMemoire7j: 0,
};

/**
 * Agent SIGP (matrice comparative n° 31) : la machine s'inscrit avec un jeton d'installation, est
 * reconnue par son numéro de série, fait remonter ses pannes à la maintenance et se compte d'elle-
 * même pendant un inventaire. Chaque essai tente aussi le contournement : jeton faux, clé copiée…
 */
describe('Agent SIGP sur les ordinateurs', () => {
  let application: NestFastifyApplication;
  let base: string;
  let jetonAdmin: string;
  let jetonGestionnaire: string;
  let bienId: string;
  let serieAvant: string | null;
  let ecranId: string;
  let serieEcranAvant: string | null;
  let jetonInscription: string;
  let jetonId: string;
  let cleMachine: string;
  let campagneId: string;

  beforeAll(async () => {
    if (!(await environnementDisponible())) {
      if (process.env['CI']) throw new Error('Keycloak est absent.');
      return;
    }
    jetonAdmin = await jeton(ADMIN);
    jetonGestionnaire = await jeton(GESTIONNAIRE);
    await preparerDonneesEssai();
    await avecAdmin(async (db) => {
      const b = await db.query<{ id: string; numero_serie: string | null }>(
        `SELECT id, numero_serie FROM patrimoine.bien b WHERE entite_id = $1 AND statut = 'EN_SERVICE'
           AND NOT EXISTS (SELECT 1 FROM supervision.poste p WHERE p.bien_id = b.id)
         ORDER BY code_bien LIMIT 2`,
        [ENTITE_PILOTE],
      );
      bienId = b.rows[0]!.id;
      serieAvant = b.rows[0]!.numero_serie;
      ecranId = b.rows[1]!.id;
      serieEcranAvant = b.rows[1]!.numero_serie;
      await db.query(`UPDATE patrimoine.bien SET numero_serie = $2 WHERE id = $1`, [ecranId, SERIE_ECRAN]);
      await db.query(`UPDATE patrimoine.bien SET numero_serie = $2 WHERE id = $1`, [
        bienId,
        SERIE.toLowerCase(),
      ]);
    });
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
    if (!bienId) return;
    await avecAdmin(async (db) => {
      await db.query('BEGIN');
      await db.query(`SET LOCAL session_replication_role = replica`);
      const postes = await db.query<{ id: string }>(
        `SELECT id FROM supervision.poste WHERE uuid_materiel = ANY ($1::text[])`,
        [[UUID_MATERIEL, UUID_MATERIEL_2]],
      );
      const ids = postes.rows.map((p) => p.id);
      const di = await db.query<{ demande_intervention_id: string }>(
        `SELECT demande_intervention_id FROM supervision.alerte WHERE poste_id = ANY ($1::uuid[])
           AND demande_intervention_id IS NOT NULL`,
        [ids],
      );
      await db.query(`DELETE FROM supervision.presence_campagne WHERE poste_id = ANY ($1::uuid[])`, [ids]);
      await db.query(`DELETE FROM supervision.alerte WHERE poste_id = ANY ($1::uuid[])`, [ids]);
      await db.query(`DELETE FROM supervision.releve WHERE poste_id = ANY ($1::uuid[])`, [ids]);
      await db.query(`DELETE FROM supervision.inventaire_poste WHERE poste_id = ANY ($1::uuid[])`, [ids]);
      await db.query(`DELETE FROM supervision.changement_poste WHERE poste_id = ANY ($1::uuid[])`, [ids]);
      await db.query(`DELETE FROM supervision.poste WHERE id = ANY ($1::uuid[])`, [ids]);
      if (jetonId) await db.query(`DELETE FROM supervision.jeton_inscription WHERE id = $1`, [jetonId]);
      await db.query(`DELETE FROM maintenance.demande_intervention WHERE id = ANY ($1::uuid[])`, [
        di.rows.map((d) => d.demande_intervention_id),
      ]);
      await db.query(
        `DELETE FROM notification.notification WHERE message LIKE '%PC-ESSAI-AGENT%' OR message LIKE $1`,
        [`%${SERIE}%`],
      );
      if (campagneId) {
        for (const t of ['resultat_rapprochement', 'ecart_inventaire', 'instantane_theorique']) {
          await db.query(`DELETE FROM inventaire.${t} WHERE campagne_id = $1`, [campagneId]);
        }
        await db.query(`DELETE FROM socle.tache_asynchrone WHERE parametres->>'campagneId' = $1`, [
          campagneId,
        ]);
        await db.query(`DELETE FROM inventaire.campagne WHERE id = $1`, [campagneId]);
      }
      await db.query(`UPDATE patrimoine.bien SET numero_serie = $2 WHERE id = $1`, [bienId, serieAvant]);
      await db.query(`UPDATE patrimoine.bien SET numero_serie = $2 WHERE id = $1`, [
        ecranId,
        serieEcranAvant,
      ]);
      await db.query('COMMIT');
    });
  });

  async function appeler<T = Record<string, unknown>>(
    chemin: string,
    options: { corps?: unknown; autorisation?: string | null; entete?: Record<string, string> } = {},
  ): Promise<{ statut: number; corps: T; texte: string }> {
    const reponse = await fetch(`${base}${chemin}`, {
      method: options.corps !== undefined ? 'POST' : 'GET',
      headers: {
        ...(options.autorisation === null
          ? {}
          : { authorization: options.autorisation ?? `Bearer ${jetonAdmin}`, 'x-entite-id': ENTITE_PILOTE }),
        'idempotency-key': randomUUID(),
        ...(options.corps !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(options.entete ?? {}),
      },
      ...(options.corps !== undefined ? { body: JSON.stringify(options.corps) } : {}),
    });
    const texte = await reponse.text();
    return { statut: reponse.status, corps: (texte ? JSON.parse(texte) : undefined) as T, texte };
  }

  /** Relevé envoyé par la machine ; l'intervalle minimal de 5 minutes est remis à zéro entre deux essais. */
  async function releve(sante: unknown, cle = cleMachine, autreIdentite = {}, inv?: unknown) {
    await avecAdmin(async (db) => {
      await db.query(
        `UPDATE supervision.poste SET dernier_releve_le = now() - interval '1 hour' WHERE uuid_materiel = $1`,
        [UUID_MATERIEL],
      );
    });
    return appeler<{ etat: string; intervalleMinutes: number; inventaireAttendu: boolean }>(
      '/api/v1/agent-sigp/releves',
      {
        autorisation: `Bearer ${cle}`,
        corps: {
          identite: identite(autreIdentite),
          sante,
          versionAgent: 'essai',
          ...(inv ? { inventaire: inv } : {}),
        },
      },
    );
  }

  it('crée un jeton d’installation montré une seule fois', async ({ skip }) => {
    if (!base) skip();
    const anonyme = await appeler('/api/v1/agent-sigp/gestion/jetons', {
      autorisation: null,
      corps: { libelle: 'Essai', dureeJours: 7 },
    });
    expect(anonyme.statut).toBe(401);
    const parGestionnaire = await appeler<{ jetonInscription: JetonInscription }>(
      '/api/v1/agent-sigp/gestion/jetons',
      {
        autorisation: `Bearer ${jetonGestionnaire}`,
        corps: { libelle: 'Essai', dureeJours: 7 },
      },
    );
    expect(parGestionnaire.statut).toBe(201); // le gestionnaire du patrimoine gère aussi l'agent
    await avecAdmin((db) =>
      db.query(`DELETE FROM supervision.jeton_inscription WHERE id = $1`, [
        parGestionnaire.corps.jetonInscription.id,
      ]),
    );
    expect(
      (await appeler('/api/v1/agent-sigp/gestion/jetons', { corps: { libelle: 'Essai', dureeJours: 365 } }))
        .statut,
    ).toBe(400);

    const cree = await appeler<{ jeton: string; jetonInscription: JetonInscription }>(
      '/api/v1/agent-sigp/gestion/jetons',
      { corps: { libelle: 'Parc du siège (essai)', dureeJours: 7 } },
    );
    expect(cree.statut, cree.texte).toBe(201);
    expect(cree.corps.jeton).toMatch(/^sigpi_[a-z0-9]{12}_[0-9A-Za-z]{46}$/);
    jetonInscription = cree.corps.jeton;
    jetonId = cree.corps.jetonInscription.id;
    const liste = await appeler<JetonInscription[]>('/api/v1/agent-sigp/gestion/jetons');
    expect(JSON.stringify(liste.corps)).not.toContain(jetonInscription);
    const enBase = await avecAdmin((db) =>
      db.query(`SELECT 1 FROM supervision.jeton_inscription WHERE empreinte::text LIKE $1`, [
        `%${jetonInscription}%`,
      ]),
    );
    expect(enBase.rows).toHaveLength(0);
  });

  it('inscrit la machine et la reconnaît par son numéro de série', async ({ skip }) => {
    if (!base) skip();
    const faux = await appeler('/api/v1/agent-sigp/inscription', {
      autorisation: null,
      corps: { jeton: jetonInscription.slice(0, -1) + 'X', identite: identite() },
    });
    expect(faux.statut).toBe(401);

    const r = await appeler<{ cle: string; bienReconnu: boolean }>('/api/v1/agent-sigp/inscription', {
      autorisation: null,
      corps: { jeton: jetonInscription, identite: identite(), versionAgent: 'essai' },
    });
    expect(r.statut, r.texte).toBe(201);
    expect(r.corps.cle).toMatch(/^sigpa_/);
    expect(r.corps.bienReconnu).toBe(true);
    cleMachine = r.corps.cle;
    // La clé de machine n'ouvre pas l'API des personnes.
    expect((await appeler('/api/v1/biens?taille=1', { autorisation: `Bearer ${cleMachine}` })).statut).toBe(
      401,
    );
  });

  it('relève l’état, ouvre une demande d’intervention à la panne, puis la résout', async ({ skip }) => {
    if (!base) skip();
    const bon = await releve(santeBonne);
    expect(bon.statut, bon.texte).toBe(200);
    expect(bon.corps).toMatchObject({ etat: 'BON', intervalleMinutes: 60 });

    const panne = await releve({
      ...santeBonne,
      disques: [{ ...santeBonne.disques[0], sante: 'Unhealthy' }],
      batterie: { capaciteConcueMwh: 54000, capacitePleineMwh: 20000 },
      plantages7j: 3,
    });
    expect(panne.corps.etat).toBe('PANNE');
    const postes = await appeler<PosteSupervise[]>('/api/v1/agent-sigp/gestion/postes');
    const poste = postes.corps.find((p) => p.numeroSerie === SERIE)!;
    expect(poste).toMatchObject({ etat: 'PANNE', rattachement: 'AUTOMATIQUE', alertesOuvertes: 3 });
    expect(poste.bien?.id).toBe(bienId);
    const detail = await appeler<DetailPoste>(`/api/v1/agent-sigp/gestion/postes/${poste.id}`);
    const disque = detail.corps.alertes.find((a) => a.code === 'DISQUE_DEFAILLANT')!;
    expect(disque.niveau).toBe('PANNE');
    expect(disque.demandeInterventionNumero).toMatch(/^DI-/);
    const demandes = await avecAdmin((db) =>
      db.query<{ urgence: string; statut: string }>(
        `SELECT d.urgence, d.statut FROM maintenance.demande_intervention d
         JOIN supervision.alerte a ON a.demande_intervention_id = d.id WHERE a.poste_id = $1`,
        [poste.id],
      ),
    );
    expect(demandes.rows).toHaveLength(3);
    expect(demandes.rows.filter((d) => d.urgence === 'HAUTE')).toHaveLength(2);

    // La même panne au relevé suivant n'ouvre pas de nouvelle demande.
    await releve({ ...santeBonne, disques: [{ ...santeBonne.disques[0], sante: 'Unhealthy' }] });
    const apres = await appeler<DetailPoste>(`/api/v1/agent-sigp/gestion/postes/${poste.id}`);
    expect(apres.corps.alertes.filter((a) => !a.resolueLe).map((a) => a.code)).toEqual(['DISQUE_DEFAILLANT']);
    const total = await avecAdmin((db) =>
      db.query(
        `SELECT 1 FROM supervision.alerte WHERE poste_id = $1 AND demande_intervention_id IS NOT NULL`,
        [poste.id],
      ),
    );
    expect(total.rows).toHaveLength(3);
  });

  it('reçoit l’inventaire complet, note les changements et signale la sécurité', async ({ skip }) => {
    if (!base) skip();
    const postes = await appeler<PosteSupervise[]>(`/api/v1/agent-sigp/gestion/postes?bienId=${bienId}`);
    expect(postes.corps).toHaveLength(1);
    const posteId = postes.corps[0]!.id;
    const sansInventaire = await releve(santeBonne);
    expect(sansInventaire.corps.inventaireAttendu).toBe(true);

    const premier = await releve(santeBonne, cleMachine, {}, inventaire(2));
    expect(premier.statut, premier.texte).toBe(200);
    expect(premier.corps).toMatchObject({ inventaireAttendu: false, etat: 'ATTENTION' });
    let detail = (await appeler<DetailPoste>(`/api/v1/agent-sigp/gestion/postes/${posteId}`)).corps;
    expect(detail.typeMateriel).toBe('PORTABLE');
    expect(detail.inventaire?.materiel.memoire.totaleGo).toBe(16);
    expect(detail.inventaire?.logiciels.map((l) => l.nom)).toContain('Sage 100 Comptabilité');
    expect(detail.changements).toEqual([]);
    expect(detail.alertes.filter((a) => !a.resolueLe).map((a) => a.code)).toEqual(['ANTIVIRUS_ABSENT']);

    // Le relevé horaire (santé seule) ne résout pas une alerte venue de l'inventaire, et ne
    // redemande pas d'inventaire : il n'est fait que sur demande.
    const horaire = await releve(santeBonne);
    expect(horaire.corps).toMatchObject({ etat: 'ATTENTION', inventaireAttendu: false });

    // Plus tard : une barrette de mémoire a disparu, un logiciel a été installé.
    const modifie = inventaire(1);
    modifie.logiciels.push({ nom: 'AnyDesk', version: '9.0', editeur: 'AnyDesk Software' });
    // Un inventaire que personne n'a demandé est ignoré.
    await releve(santeBonne, cleMachine, {}, modifie);
    detail = (await appeler<DetailPoste>(`/api/v1/agent-sigp/gestion/postes/${posteId}`)).corps;
    expect(detail.changements).toEqual([]);

    // Quelqu'un clique « Relever l'inventaire » : la machine l'envoie à son passage suivant.
    const lecteur = await appeler('/api/v1/agent-sigp/gestion/demandes-inventaire', {
      autorisation: null,
      corps: { posteId },
    });
    expect(lecteur.statut).toBe(401);
    const demande = await appeler<{ machines: number }>('/api/v1/agent-sigp/gestion/demandes-inventaire', {
      corps: { posteId },
    });
    expect(demande.statut, demande.texte).toBe(200);
    expect(demande.corps.machines).toBe(1);
    expect(
      (await appeler<PosteSupervise[]>(`/api/v1/agent-sigp/gestion/postes?bienId=${bienId}`)).corps[0]!
        .inventaireDemande,
    ).toBe(true);
    expect((await releve(santeBonne)).corps.inventaireAttendu).toBe(true);
    const envoye = await releve(santeBonne, cleMachine, {}, modifie);
    expect(envoye.corps.inventaireAttendu).toBe(false);
    detail = (await appeler<DetailPoste>(`/api/v1/agent-sigp/gestion/postes/${posteId}`)).corps;
    expect(detail.inventaireDemande).toBe(false);
    expect(detail.changements.map((c) => c.description).sort()).toEqual([
      'Barrette mémoire de 8 Go (DIMM B) retirée',
      '« AnyDesk 9.0 » installé',
    ]);
    const materiel = detail.alertes.find((a) => a.code === 'MATERIEL_MODIFIE' && !a.resolueLe)!;
    expect(materiel.message).toContain('barrette mémoire de 8 Go (DIMM B) retirée');
    expect(materiel.demandeInterventionNumero).toMatch(/^DI-/);
  });

  it('refuse une clé copiée sur une autre machine ou une clé fausse', async ({ skip }) => {
    if (!base) skip();
    const copiee = await releve(santeBonne, cleMachine, { uuidMateriel: randomUUID().toUpperCase() });
    expect(copiee.statut).toBe(403);
    const fausse = await releve(santeBonne, `${cleMachine.slice(0, -3)}abc`);
    expect(fausse.statut).toBe(401);
    const sansCle = await appeler('/api/v1/agent-sigp/releves', {
      autorisation: null,
      corps: { identite: identite(), sante: santeBonne },
    });
    expect(sansCle.statut).toBe(401);
  });

  it('compte le bien pendant un inventaire ouvert', async ({ skip }) => {
    if (!base) skip();
    campagneId = randomUUID();
    await avecAdmin(async (db) => {
      const b = await db.query<{
        code_bien: string;
        libelle: string;
        categorie_id: string;
        localisation_id: string | null;
      }>(`SELECT code_bien, libelle, categorie_id, localisation_id FROM patrimoine.bien WHERE id = $1`, [
        bienId,
      ]);
      const x = b.rows[0]!;
      await db.query(
        `INSERT INTO inventaire.campagne (id, entite_id, code, libelle, type_campagne, date_reference, date_debut,
           date_fin, mode_comptage, mode_mouvements, statut, responsable_id, initie_par, ouvert_par, ouvert_le,
           instantane_pris_le, cree_par, version)
         VALUES ($1, $2, $3, 'Essai agent SIGP', 'GENERAL_ANNUEL', current_date, current_date, current_date + 7, 'SIMPLE',
                 'SIGNALER', 'EN_COURS', '50000000-0000-0000-0000-000000000002', '50000000-0000-0000-0000-000000000002',
                 '50000000-0000-0000-0000-000000000001', now(), now(), '50000000-0000-0000-0000-000000000002', 1)`,
        [campagneId, ENTITE_PILOTE, `AGT-${campagneId.slice(0, 8)}`],
      );
      for (const id of [bienId, ecranId]) {
        await db.query(
          `INSERT INTO inventaire.instantane_theorique (entite_id, campagne_id, bien_id, code_bien, libelle, statut_bien,
             categorie_id, localisation_id, valeur_brute, cree_par)
           SELECT $1, $2, b.id, b.code_bien, b.libelle, 'EN_SERVICE', b.categorie_id, b.localisation_id, 500000,
                  '50000000-0000-0000-0000-000000000002'
           FROM patrimoine.bien b WHERE b.id = $3`,
          [ENTITE_PILOTE, campagneId, id],
        );
      }
      void x;
    });
    // L'inventaire lancé demande aussi l'inventaire complet des ordinateurs qu'il compte.
    const pendant = await releve(santeBonne);
    expect(pendant.statut).toBe(200);
    expect(pendant.corps.inventaireAttendu).toBe(true);
    const suivi = await appeler<SuiviInventaire[]>('/api/v1/agent-sigp/gestion/inventaires');
    expect(suivi.corps.find((c) => c.campagneId === campagneId)).toMatchObject({
      ordinateursSuivis: 1,
      ordinateursVus: 1,
      autresBiensVus: 1, // l'écran branché, reconnu par son numéro de série
      nonVus: [],
    });
    const version = await avecAdmin(async (db) => {
      const v = await db.query<{ version: number }>(
        `UPDATE inventaire.campagne SET statut = 'COMPTAGE_TERMINE' WHERE id = $1 RETURNING version`,
        [campagneId],
      );
      return v.rows[0]!.version;
    });

    const r = await appeler(`/api/v1/campagnes-inventaire/${campagneId}/rapprochement`, {
      autorisation: `Bearer ${jetonGestionnaire}`,
      corps: {},
      entete: { 'if-match': `"${version}"` },
    });
    expect(r.statut, r.texte).toBe(202);
    const resultat = await avecAdmin((db) =>
      db.query<{ resultat: string; mention: string | null }>(
        `SELECT resultat, mention FROM inventaire.resultat_rapprochement WHERE campagne_id = $1 AND bien_id = $2`,
        [campagneId, bienId],
      ),
    );
    expect(resultat.rows[0]?.resultat).toBe('CONFORME');
    expect(resultat.rows[0]?.mention).toMatch(/^Vu en marche par l'agent SIGP le \d{2}\/\d{2}\/\d{4}/);
    const ecran = await avecAdmin((db) =>
      db.query<{ resultat: string }>(
        `SELECT resultat FROM inventaire.resultat_rapprochement WHERE campagne_id = $1 AND bien_id = $2`,
        [campagneId, ecranId],
      ),
    );
    expect(ecran.rows[0]?.resultat).toBe('CONFORME');
  });

  it('laisse décider d’ajouter aux biens, ou non, une machine reliée à aucun bien', async ({ skip }) => {
    if (!base) skip();
    const autre = { numeroSerie: SERIE_2, uuidMateriel: UUID_MATERIEL_2, nomMachine: 'PC-ESSAI-AGENT-2' };
    const r = await appeler<{ cle: string; bienReconnu: boolean }>('/api/v1/agent-sigp/inscription', {
      autorisation: null,
      corps: { jeton: jetonInscription, identite: identite(autre), versionAgent: 'essai' },
    });
    expect(r.statut, r.texte).toBe(201);
    expect(r.corps.bienReconnu).toBe(false);
    const premier = await appeler('/api/v1/agent-sigp/releves', {
      autorisation: `Bearer ${r.corps.cle}`,
      corps: {
        identite: identite(autre),
        sante: santeBonne,
        versionAgent: 'essai',
        inventaire: inventaire(2),
      },
    });
    expect(premier.statut, premier.texte).toBe(200);
    const poste = (await appeler<PosteSupervise[]>('/api/v1/agent-sigp/gestion/postes')).corps.find(
      (p) => p.numeroSerie === SERIE_2,
    )!;
    expect(poste).toMatchObject({ bien: null, horsPatrimoine: null });

    // « Ne pas ajouter » : motif obligatoire, puis on revient sur ce choix.
    const sansMotif = await appeler(`/api/v1/agent-sigp/gestion/postes/${poste.id}/hors-patrimoine`, {
      corps: { motif: 'x' },
    });
    expect(sansMotif.statut).toBe(400);
    const ecarte = await appeler<DetailPoste>(
      `/api/v1/agent-sigp/gestion/postes/${poste.id}/hors-patrimoine`,
      {
        corps: { motif: 'Ordinateur personnel du stagiaire' },
      },
    );
    expect(ecarte.statut, ecarte.texte).toBe(200);
    expect(ecarte.corps.horsPatrimoine?.motif).toBe('Ordinateur personnel du stagiaire');
    const repris = await appeler<DetailPoste>(
      `/api/v1/agent-sigp/gestion/postes/${poste.id}/hors-patrimoine`,
      {
        corps: { motif: null },
      },
    );
    expect(repris.corps.horsPatrimoine).toBeNull();

    // « Ajouter aux biens » : fiche pré-remplie complétée par la personne.
    const fiche = {
      libelle: 'Ordinateur portable Dell Latitude 5440',
      categorieId: ESSAI.categorieMobilier,
      localisationId: ESSAI.lieu,
      date: '2025-03-01',
    };
    const parLecteur = await appeler(`/api/v1/agent-sigp/gestion/postes/${poste.id}/ajout-patrimoine`, {
      autorisation: null,
      corps: fiche,
    });
    expect(parLecteur.statut).toBe(401);
    // L'administrateur de l'agent sans droit de créer des entrées ne crée pas de bien.
    const sansDroit = await appeler(`/api/v1/agent-sigp/gestion/postes/${poste.id}/ajout-patrimoine`, {
      corps: fiche,
    });
    expect(sansDroit.statut).toBe(403);
    const ajout = await appeler<{ bien: { id: string; codeBien: string }; poste: DetailPoste }>(
      `/api/v1/agent-sigp/gestion/postes/${poste.id}/ajout-patrimoine`,
      { autorisation: `Bearer ${jetonGestionnaire}`, corps: fiche },
    );
    expect(ajout.statut, ajout.texte).toBe(200);
    expect(ajout.corps.poste.bien?.id).toBe(ajout.corps.bien.id);
    const enBase = await avecAdmin((db) =>
      db.query<{ numero_serie: string; description: string; statut: string }>(
        `SELECT numero_serie, description, statut FROM patrimoine.bien WHERE id = $1`,
        [ajout.corps.bien.id],
      ),
    );
    expect(enBase.rows[0]).toMatchObject({ numero_serie: SERIE_2, statut: 'EN_SERVICE' });
    // La fiche technique complète devient la description du bien.
    expect(enBase.rows[0]?.description).toMatch(
      /^Relevé par l’agent SIGP le \d{2}\/\d{2}\/\d{4} :\n- Ordinateur portable Dell Inc\./,
    );
    expect(enBase.rows[0]?.description).toContain('\n- Mémoire : ');
    expect(enBase.rows[0]?.description).toContain('\n- Lecteur C: : ');

    // Reprendre le relevé dans la description : droit de modifier les biens exigé, texte écrit gardé,
    // ancien relevé remplacé (jamais en double).
    const descriptionRefusee = await appeler(
      `/api/v1/agent-sigp/gestion/postes/${poste.id}/description-bien`,
      {
        corps: {},
      },
    );
    expect(descriptionRefusee.statut).toBe(403);
    await avecAdmin((db) =>
      db.query(`UPDATE patrimoine.bien SET description = 'Bureau du DAF.\n\n' || description WHERE id = $1`, [
        ajout.corps.bien.id,
      ]),
    );
    const completee = await appeler<{ bienId: string; description: string }>(
      `/api/v1/agent-sigp/gestion/postes/${poste.id}/description-bien`,
      { autorisation: `Bearer ${jetonGestionnaire}`, corps: {} },
    );
    expect(completee.statut, completee.texte).toBe(200);
    expect(completee.corps.bienId).toBe(ajout.corps.bien.id);
    expect(completee.corps.description.startsWith('Bureau du DAF.\n\nRelevé par l’agent SIGP le ')).toBe(
      true,
    );
    expect(completee.corps.description.split('Relevé par l’agent SIGP').length).toBe(2);
    // Une seconde fois : refusé, la machine est déjà reliée.
    const encore = await appeler(`/api/v1/agent-sigp/gestion/postes/${poste.id}/ajout-patrimoine`, {
      autorisation: `Bearer ${jetonGestionnaire}`,
      corps: fiche,
    });
    expect(encore.statut).toBe(422);
    await avecAdmin((db) =>
      db.query(`UPDATE patrimoine.bien SET numero_serie = NULL WHERE id = $1`, [ajout.corps.bien.id]),
    );
  });

  it('retire une machine : sa clé cesse de fonctionner', async ({ skip }) => {
    if (!base) skip();
    const postes = await appeler<PosteSupervise[]>('/api/v1/agent-sigp/gestion/postes');
    const poste = postes.corps.find((p) => p.numeroSerie === SERIE)!;
    const retrait = await appeler<DetailPoste>(`/api/v1/agent-sigp/gestion/postes/${poste.id}/retrait`, {
      corps: { motif: 'Machine volée (essai)' },
    });
    expect(retrait.statut, retrait.texte).toBe(200);
    expect(retrait.corps.retire).toBe(true);
    expect((await releve(santeBonne)).statut).toBe(401);
  });
});
