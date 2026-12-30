import { createHash, randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import type {
  AccuseSynchronisation,
  ActiviteInventaire,
  AvancementCampagne,
  CampagneInventaire,
  CreationCampagneInventaire,
  CreationZoneInventaire,
  Document,
  ElementInstantane,
  GenerationZones,
  Localisation,
  LotSynchronisation,
  PageCampagneInventaire,
  PageResultatRapprochementBien,
  PageZoneInventaire,
  PaquetSynchronisation,
  PerimetreCampagne,
  PropositionZone,
  ResultatRapprochementBien,
  TacheAsynchrone,
  ZoneInventaire,
} from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { type ContexteTrace, JournalService } from '../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';
import { DocumentsService } from '../socle/documents/documents.service.js';
import { NumerotationService } from '../socle/numerotation/numerotation.service.js';
import { estEnValidationSimple } from '../socle/validation-simple.js';
import { jour } from '../socle/jour.js';
import { codeDepuisScan } from '../maintenance/lien-signalement.js';

/** Au-delà, une position GPS ne situe plus le bien (intérieur d'un bâtiment, réseau seul). */
export const PRECISION_MAX_POSITION_M = 100;

/** Terminal des comptages faits depuis SIGP sur un ordinateur (clavier ou douchette). */
const TERMINAL_WEB = 'SIGP-WEB';

/** Campagnes d'inventaire (US-070 T1). */
@Injectable()
export class CampagnesService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
    @Inject(NumerotationService) private readonly numeros: NumerotationService,
    @Inject(DocumentsService) private readonly documents: DocumentsService,
  ) {}

  async lister(
    entiteId: string,
    page: number,
    taille: number,
    filtres: { statut?: string[]; typeCampagne?: string; q?: string } = {},
  ): Promise<PageCampagneInventaire> {
    return this.base.avecEntites([entiteId], async (client) => {
      const vals: unknown[] = [entiteId];
      const parts = ['entite_id = $1'];
      if (filtres.statut?.length) {
        vals.push(filtres.statut);
        parts.push(`statut = ANY($${vals.length}::text[])`);
      }
      if (filtres.typeCampagne) {
        vals.push(filtres.typeCampagne);
        parts.push(`type_campagne = $${vals.length}`);
      }
      if (filtres.q?.trim()) {
        vals.push(`%${filtres.q.trim()}%`);
        parts.push(`(code ILIKE $${vals.length} OR libelle ILIKE $${vals.length})`);
      }
      const where = parts.join(' AND ');
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM inventaire.campagne WHERE ${where}`,
        vals,
      );
      vals.push(taille, (page - 1) * taille);
      const rows = await client.query(
        `SELECT * FROM inventaire.campagne WHERE ${where}
         ORDER BY cree_le DESC
         LIMIT $${vals.length - 1} OFFSET $${vals.length}`,
        vals,
      );
      const donnees: CampagneInventaire[] = [];
      for (const r of rows.rows) {
        donnees.push(await this.mapCampagne(client, r));
      }
      return { donnees, page, taille, total: Number(total.rows[0]!.n) };
    });
  }

  async lire(entiteId: string, id: string): Promise<CampagneInventaire> {
    return this.base.avecEntites([entiteId], async (client) => this.vue(client, entiteId, id));
  }

  async creer(
    entiteId: string,
    utilisateurId: string,
    demande: CreationCampagneInventaire,
    cleIdempotence: string,
    contexte: ContexteTrace,
  ): Promise<{ campagne: CampagneInventaire; rejouee: boolean }> {
    const empreinte = createHash('sha256').update(JSON.stringify(demande)).digest('hex');
    return this.base.avecEntites([entiteId], async (client) => {
      const existante = await client.query<{
        empreinte_requete: string;
        statut: string;
        reponse: unknown;
      }>(
        `SELECT empreinte_requete, statut, reponse FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`,
        [utilisateurId, cleIdempotence],
      );
      if (existante.rows[0]) {
        const ligne = existante.rows[0]!;
        if (ligne.empreinte_requete !== empreinte) {
          throw new ErreurMetier('CLE_IDEMPOTENCE_REUTILISEE', 'Clé d’idempotence déjà utilisée.');
        }
        if (ligne.statut === 'EN_COURS') {
          throw new ErreurMetier('REQUETE_IDEMPOTENTE_EN_COURS', 'Requête idempotente en cours.');
        }
        return { campagne: ligne.reponse as CampagneInventaire, rejouee: true };
      }
      await client.query(
        `INSERT INTO socle.cle_idempotence (cle, utilisateur_id, entite_id, methode, route, empreinte_requete)
         VALUES ($1,$2,$3,'POST','POST /api/v1/campagnes-inventaire',$4)`,
        [cleIdempotence, utilisateurId, entiteId, empreinte],
      );
      try {
        if (demande.dateFinPrevue < demande.dateDebutPrevue) {
          throw new ErreurMetier('REQUETE_INVALIDE', 'dateFinPrevue < dateDebutPrevue.');
        }
        const doublon = await client.query(
          `SELECT 1 FROM inventaire.campagne WHERE entite_id = $1 AND code = $2`,
          [entiteId, demande.code],
        );
        if (doublon.rows[0])
          throw new ErreurMetier('DOUBLON', `Code campagne « ${demande.code} » déjà utilisé.`);

        // OpenAPI AVERTIR ↔ DB SIGNALER (V019 mode_mouvements)
        const politique = demande.politiqueMouvements === 'AVERTIR' ? 'SIGNALER' : 'BLOQUER';

        const id = randomUUID();
        await client.query(
          `INSERT INTO inventaire.campagne
             (id, entite_id, code, libelle, type_campagne, date_reference, date_debut, date_fin,
              mode_comptage, mode_mouvements, statut, responsable_id, initie_par, cree_par, version)
           VALUES ($1,$2,$3,$4,$5,$6::date,$6::date,$7::date,$8,$9,'PREPARATION',$10,$10,$10,1)`,
          [
            id,
            entiteId,
            demande.code,
            demande.libelle,
            demande.typeCampagne,
            demande.dateDebutPrevue,
            demande.dateFinPrevue,
            demande.modeComptage,
            politique,
            utilisateurId,
          ],
        );

        await this.insererPerimetre(client, entiteId, id, demande.perimetre, utilisateurId);

        for (const m of demande.membresCommission ?? []) {
          const roleDb =
            m.role === 'SECRETAIRE'
              ? 'RAPPORTEUR'
              : m.role === 'PRESIDENT' || m.role === 'MEMBRE'
                ? m.role
                : 'MEMBRE';
          await client.query(
            `INSERT INTO inventaire.membre_commission
               (id, entite_id, campagne_id, agent_id, role, cree_par, version)
             VALUES ($1,$2,$3,$4,$5,$6,1)
             ON CONFLICT (campagne_id, agent_id) DO NOTHING`,
            [randomUUID(), entiteId, id, m.agentId, roleDb, utilisateurId],
          );
        }

        const vue = await this.vue(client, entiteId, id);
        await client.query(
          `UPDATE socle.cle_idempotence SET statut = 'TERMINE', code_http = 201, reponse = $3::jsonb
           WHERE utilisateur_id = $1 AND cle = $2`,
          [utilisateurId, cleIdempotence, JSON.stringify(vue)],
        );
        await this.journal.insererCreation(
          client,
          entiteId,
          utilisateurId,
          'campagne_inventaire',
          id,
          { code: demande.code, type: demande.typeCampagne },
          contexte,
        );
        return { campagne: vue, rejouee: false };
      } catch (erreur) {
        await client.query(`DELETE FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`, [
          utilisateurId,
          cleIdempotence,
        ]);
        throw erreur;
      }
    });
  }

  async listerZones(entiteId: string, campagneId: string): Promise<PageZoneInventaire> {
    return this.base.avecEntites([entiteId], async (client) => {
      await this.assurerCampagne(client, entiteId, campagneId);
      const rows = await client.query(`SELECT * FROM inventaire.zone WHERE campagne_id = $1 ORDER BY code`, [
        campagneId,
      ]);
      const donnees: ZoneInventaire[] = [];
      for (const r of rows.rows) {
        donnees.push(await this.mapZone(client, r));
      }
      return { donnees, page: 1, taille: donnees.length || 50, total: donnees.length };
    });
  }

  /** US-070 : proposer un découpage de zones (sans écriture). */
  async proposerZones(
    entiteId: string,
    campagneId: string,
    demande: GenerationZones,
  ): Promise<PropositionZone[]> {
    return this.base.avecEntites([entiteId], async (client) => {
      const campagne = await this.mapCampagne(
        client,
        await this.assurerCampagne(client, entiteId, campagneId),
      );
      const sites = campagne.perimetre.siteIds ?? [];
      if (sites.length === 0) {
        throw new ErreurMetier('REQUETE_INVALIDE', 'La campagne n’a pas de site dans son périmètre.');
      }

      const pivots = await client.query<{ id: string; code: string; libelle: string; niveau: string }>(
        `WITH RECURSIVE arbre AS (
           SELECT l.id, l.code, l.libelle, l.niveau, l.parent_id, l.site_id
           FROM referentiel.localisation l
           WHERE l.entite_id = $1 AND l.statut = 'ACTIF'
             AND (l.id = ANY($2::uuid[]) OR l.site_id = ANY($2::uuid[]))
           UNION
           SELECT e.id, e.code, e.libelle, e.niveau, e.parent_id, e.site_id
           FROM referentiel.localisation e
           JOIN arbre a ON e.parent_id = a.id
           WHERE e.entite_id = $1 AND e.statut = 'ACTIF'
         )
         SELECT id, code, libelle, niveau
         FROM arbre
         WHERE niveau = $3
         ORDER BY code`,
        [entiteId, sites, demande.critere],
      );

      const deja = await client.query<{ localisation_id: string }>(
        `SELECT localisation_id FROM inventaire.zone_localisation WHERE campagne_id = $1`,
        [campagneId],
      );
      const dejaSet = new Set(deja.rows.map((r) => r.localisation_id));

      const propositions: PropositionZone[] = [];
      let index = 1;
      for (const pivot of pivots.rows) {
        const locaux = await client.query<{ id: string }>(
          demande.critere === 'LOCAL'
            ? `SELECT $1::uuid AS id`
            : `WITH RECURSIVE descen AS (
                 SELECT l.id, l.niveau
                 FROM referentiel.localisation l
                 WHERE l.id = $1 AND l.entite_id = $2 AND l.statut = 'ACTIF'
                 UNION
                 SELECT e.id, e.niveau
                 FROM referentiel.localisation e
                 JOIN descen d ON e.parent_id = d.id
                 WHERE e.entite_id = $2 AND e.statut = 'ACTIF'
               )
               SELECT id FROM descen WHERE niveau = 'LOCAL'`,
          demande.critere === 'LOCAL' ? [pivot.id] : [pivot.id, entiteId],
        );
        const localisationIds = locaux.rows.map((r) => r.id).filter((id) => !dejaSet.has(id));
        if (localisationIds.length === 0) continue;

        const biens = await client.query<{ n: string }>(
          `SELECT count(*)::text AS n FROM patrimoine.bien
           WHERE entite_id = $1 AND localisation_id = ANY($2::uuid[])
             AND statut NOT IN ('REFORME', 'SORTI', 'ANNULE')`,
          [entiteId, localisationIds],
        );
        const nombreBiensAttendus = Number(biens.rows[0]?.n ?? 0);
        const tailleMax =
          demande.tailleMaxBiens && demande.tailleMaxBiens > 0 ? demande.tailleMaxBiens : undefined;

        if (tailleMax && localisationIds.length > 1 && nombreBiensAttendus > tailleMax) {
          // Découpe les locaux en paquets approximatifs.
          let lot: string[] = [];
          let compteur = 0;
          let sous = 1;
          for (const locId of localisationIds) {
            const nLoc = await client.query<{ n: string }>(
              `SELECT count(*)::text AS n FROM patrimoine.bien
               WHERE entite_id = $1 AND localisation_id = $2
                 AND statut NOT IN ('REFORME', 'SORTI', 'ANNULE')`,
              [entiteId, locId],
            );
            const n = Number(nLoc.rows[0]?.n ?? 0);
            if (lot.length > 0 && compteur + n > tailleMax) {
              propositions.push({
                code: `Z-${pivot.code}-${sous}`.slice(0, 30),
                libelle: `${pivot.libelle} (lot ${sous})`.slice(0, 150),
                localisationIds: lot,
                nombreBiensAttendus: compteur,
              });
              sous += 1;
              lot = [];
              compteur = 0;
            }
            lot.push(locId);
            compteur += n;
          }
          if (lot.length > 0) {
            propositions.push({
              code: `Z-${pivot.code}-${sous}`.slice(0, 30),
              libelle: `${pivot.libelle} (lot ${sous})`.slice(0, 150),
              localisationIds: lot,
              nombreBiensAttendus: compteur,
            });
          }
        } else {
          propositions.push({
            code: `Z-${pivot.code || index}`.slice(0, 30),
            libelle: pivot.libelle.slice(0, 150),
            localisationIds,
            nombreBiensAttendus,
          });
        }
        index += 1;
      }

      // Biens rangés sur le site lui-même (ou sur un bâtiment, un étage) sans local précis :
      // ils appartiennent au site et doivent être comptés avec lui.
      const couverts = new Set([...dejaSet, ...propositions.flatMap((p) => p.localisationIds)]);
      const sansLocal = await client.query<{ id: string; code: string; libelle: string; n: string }>(
        `WITH RECURSIVE arbre AS (
           SELECT l.id, l.code, l.libelle
           FROM referentiel.localisation l
           WHERE l.entite_id = $1 AND (l.id = ANY($2::uuid[]) OR l.site_id = ANY($2::uuid[]))
           UNION
           SELECT e.id, e.code, e.libelle
           FROM referentiel.localisation e
           JOIN arbre a ON e.parent_id = a.id
           WHERE e.entite_id = $1
         )
         SELECT a.id, a.code, a.libelle, count(b.id)::text AS n
         FROM arbre a
         JOIN patrimoine.bien b ON b.localisation_id = a.id AND b.entite_id = $1
         WHERE b.statut NOT IN ('REFORME', 'SORTI', 'ANNULE')
         GROUP BY a.id, a.code, a.libelle
         ORDER BY a.code`,
        [entiteId, sites],
      );
      for (const lieu of sansLocal.rows) {
        if (couverts.has(lieu.id)) continue;
        couverts.add(lieu.id);
        propositions.push({
          code: `Z-${lieu.code}-SL`.slice(0, 30),
          libelle: `${lieu.libelle} (biens sans local)`.slice(0, 150),
          localisationIds: [lieu.id],
          nombreBiensAttendus: Number(lieu.n),
        });
      }

      void campagne;
      return propositions;
    });
  }

  async creerZone(
    entiteId: string,
    campagneId: string,
    utilisateurId: string,
    demande: CreationZoneInventaire,
    cleIdempotence: string | undefined,
    contexte: ContexteTrace,
  ): Promise<{ zone: ZoneInventaire; rejouee: boolean }> {
    const empreinte = createHash('sha256')
      .update(JSON.stringify({ campagneId, ...demande }))
      .digest('hex');
    return this.base.avecEntites([entiteId], async (client) => {
      if (cleIdempotence) {
        const existante = await client.query<{
          empreinte_requete: string;
          statut: string;
          reponse: unknown;
        }>(
          `SELECT empreinte_requete, statut, reponse FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`,
          [utilisateurId, cleIdempotence],
        );
        if (existante.rows[0]) {
          const ligne = existante.rows[0]!;
          if (ligne.empreinte_requete !== empreinte) {
            throw new ErreurMetier('CLE_IDEMPOTENCE_REUTILISEE', 'Clé d’idempotence déjà utilisée.');
          }
          if (ligne.statut === 'EN_COURS') {
            throw new ErreurMetier('REQUETE_IDEMPOTENTE_EN_COURS', 'Requête idempotente en cours.');
          }
          return { zone: ligne.reponse as ZoneInventaire, rejouee: true };
        }
        await client.query(
          `INSERT INTO socle.cle_idempotence (cle, utilisateur_id, entite_id, methode, route, empreinte_requete)
           VALUES ($1,$2,$3,'POST','POST /api/v1/campagnes-inventaire/{id}/zones',$4)`,
          [cleIdempotence, utilisateurId, entiteId, empreinte],
        );
      }
      try {
        const campagne = await this.assurerCampagne(client, entiteId, campagneId);
        if (campagne.statut !== 'PREPARATION') {
          throw new ErreurMetier(
            'CAMPAGNE_STATUT_INCOMPATIBLE',
            'Zones modifiables seulement en préparation.',
          );
        }
        for (const locId of demande.localisationIds) {
          const pris = await client.query(
            `SELECT 1 FROM inventaire.zone_localisation WHERE campagne_id = $1 AND localisation_id = $2`,
            [campagneId, locId],
          );
          if (pris.rows[0]) {
            throw new ErreurMetier('ZONE_LOCAL_DEJA_AFFECTE', 'Local déjà affecté à une zone.', {
              regle: 'F-INV-01',
            });
          }
        }
        const zoneId = randomUUID();
        await client.query(
          `INSERT INTO inventaire.zone (id, entite_id, campagne_id, code, libelle, statut, cree_par, version)
           VALUES ($1,$2,$3,$4,$5,'A_COMPTER',$6,1)`,
          [zoneId, entiteId, campagneId, demande.code, demande.libelle, utilisateurId],
        );
        for (const locId of demande.localisationIds) {
          await client.query(
            `INSERT INTO inventaire.zone_localisation
               (id, entite_id, campagne_id, zone_id, localisation_id, cree_par)
             VALUES ($1,$2,$3,$4,$5,$6)`,
            [randomUUID(), entiteId, campagneId, zoneId, locId, utilisateurId],
          );
        }
        const equipeId = randomUUID();
        await client.query(
          `INSERT INTO inventaire.equipe (id, entite_id, campagne_id, code, cree_par, version)
           VALUES ($1,$2,$3,$4,$5,1)`,
          [equipeId, entiteId, campagneId, `EQ-${demande.code}`, utilisateurId],
        );
        const agents = [
          demande.equipe.chefEquipeAgentId,
          ...demande.equipe.inventoristeAgentIds,
          ...(demande.equipe.equipeSecondComptageAgentIds ?? []),
        ];
        const vus = new Set<string>();
        for (const agentId of agents) {
          if (vus.has(agentId)) continue;
          vus.add(agentId);
          const user = await client.query<{ id: string }>(
            `SELECT id FROM identite.utilisateur WHERE agent_id = $1 AND entite_rattachement_id = $2`,
            [agentId, entiteId],
          );
          if (!user.rows[0]) {
            throw new ErreurMetier('REQUETE_INVALIDE', `Aucun compte pour l’agent ${agentId}.`);
          }
          await client.query(
            `INSERT INTO inventaire.membre_equipe (id, entite_id, equipe_id, utilisateur_id, chef, cree_par)
             VALUES ($1,$2,$3,$4,$5,$6)
             ON CONFLICT DO NOTHING`,
            [
              randomUUID(),
              entiteId,
              equipeId,
              user.rows[0]!.id,
              agentId === demande.equipe.chefEquipeAgentId,
              utilisateurId,
            ],
          );
        }
        await client.query(
          `INSERT INTO inventaire.comptage_zone
             (id, entite_id, campagne_id, zone_id, equipe_id, numero_passage, statut, cree_par, version)
           VALUES ($1,$2,$3,$4,$5,1,'ASSIGNE',$6,1)`,
          [randomUUID(), entiteId, campagneId, zoneId, equipeId, utilisateurId],
        );
        const zone = await this.mapZone(client, {
          id: zoneId,
          campagne_id: campagneId,
          code: demande.code,
          libelle: demande.libelle,
          statut: 'A_COMPTER',
          motif_retrait: null,
          version: 1,
          cree_le: new Date(),
          cree_par: utilisateurId,
        });
        await this.journal.insererCreation(
          client,
          entiteId,
          utilisateurId,
          'zone_inventaire',
          zoneId,
          { code: demande.code, campagneId },
          contexte,
        );
        if (cleIdempotence) {
          await client.query(
            `UPDATE socle.cle_idempotence SET statut = 'TERMINE', code_http = 201, reponse = $3::jsonb
             WHERE utilisateur_id = $1 AND cle = $2`,
            [utilisateurId, cleIdempotence, JSON.stringify(zone)],
          );
        }
        return { zone, rejouee: false };
      } catch (erreur) {
        if (cleIdempotence) {
          await client.query(`DELETE FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`, [
            utilisateurId,
            cleIdempotence,
          ]);
        }
        throw erreur;
      }
    });
  }

  /** US-071 T1 : ouverture synchrone exposée en 202 + tâche TERMINEE. */
  async ouvrir(
    entiteId: string,
    campagneId: string,
    versionAttendue: number,
    utilisateurId: string,
    cleIdempotence: string,
    contexte: ContexteTrace,
  ): Promise<{ tache: TacheAsynchrone; rejouee: boolean }> {
    const empreinte = createHash('sha256')
      .update(JSON.stringify({ campagneId, versionAttendue }))
      .digest('hex');
    return this.base.avecEntites([entiteId], async (client) => {
      const existante = await client.query<{
        empreinte_requete: string;
        statut: string;
        reponse: unknown;
      }>(
        `SELECT empreinte_requete, statut, reponse FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`,
        [utilisateurId, cleIdempotence],
      );
      if (existante.rows[0]) {
        const ligne = existante.rows[0]!;
        if (ligne.empreinte_requete !== empreinte) {
          throw new ErreurMetier('CLE_IDEMPOTENCE_REUTILISEE', 'Clé d’idempotence déjà utilisée.');
        }
        if (ligne.statut === 'EN_COURS') {
          throw new ErreurMetier('REQUETE_IDEMPOTENTE_EN_COURS', 'Requête idempotente en cours.');
        }
        return { tache: ligne.reponse as TacheAsynchrone, rejouee: true };
      }
      await client.query(
        `INSERT INTO socle.cle_idempotence (cle, utilisateur_id, entite_id, methode, route, empreinte_requete)
         VALUES ($1,$2,$3,'POST','POST /api/v1/campagnes-inventaire/{id}/ouverture',$4)`,
        [cleIdempotence, utilisateurId, entiteId, empreinte],
      );
      try {
        const campagne = await this.assurerCampagne(client, entiteId, campagneId);
        if (Number(campagne.version) !== versionAttendue) {
          throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
        }
        if (campagne.statut !== 'PREPARATION') {
          throw new ErreurMetier(
            'CAMPAGNE_STATUT_INCOMPATIBLE',
            'Seule une campagne en préparation s’ouvre.',
          );
        }
        const sansControle = String(campagne.initie_par) === utilisateurId;
        if (sansControle && !(await estEnValidationSimple(client, entiteId))) {
          throw new ErreurMetier('SEPARATION_DES_TACHES', 'Le créateur ne peut pas ouvrir la campagne.', {
            regle: 'RG-DRT-01',
          });
        }
        const commission = await client.query(
          `SELECT 1 FROM inventaire.membre_commission WHERE campagne_id = $1 LIMIT 1`,
          [campagneId],
        );
        if (!commission.rows[0]) {
          throw new ErreurMetier(
            'REQUETE_INVALIDE',
            'Désignez la commission d’inventaire avant l’ouverture.',
          );
        }
        const zones = await client.query(`SELECT 1 FROM inventaire.zone WHERE campagne_id = $1 LIMIT 1`, [
          campagneId,
        ]);
        if (!zones.rows[0]) {
          throw new ErreurMetier('REQUETE_INVALIDE', 'Créez au moins une zone avant l’ouverture.');
        }
        // Seuls les biens des lieux à compter comptent : un bien d'un autre site, ou sans site,
        // ne bloque pas l'inventaire.
        const nonEtiquetes = await client.query<{ n: string }>(
          `SELECT count(*)::text AS n FROM patrimoine.bien b
            WHERE b.entite_id = $1 AND b.statut NOT IN ('SORTI', 'REFORME')
              AND b.statut_etiquetage NOT IN ('CONFIRMEE', 'SANS_ETIQUETTE')
              AND b.localisation_id IN (
                SELECT zl.localisation_id FROM inventaire.zone_localisation zl WHERE zl.campagne_id = $2
              )`,
          [entiteId, campagneId],
        );
        const n = Number(nonEtiquetes.rows[0]!.n);
        if (n > 0) {
          throw new ErreurMetier(
            'TRANSITION_INTERDITE',
            `${n} bien${n > 1 ? 's de cet inventaire ne sont pas encore étiquetés' : ' de cet inventaire n’est pas encore étiqueté'} : étiquetez-les avant d’ouvrir l’inventaire.`,
            { regle: 'PARCOURS-ETIQUETAGE' },
          );
        }

        const tacheId = randomUUID();
        await client.query(
          `INSERT INTO socle.tache_asynchrone
             (id, entite_id, type_tache, parametres, statut, progression, demande_par, demarre_le)
           VALUES ($1,$2,'RAPPROCHEMENT_INVENTAIRE',$3::jsonb,'EN_COURS',10,$4,now())`,
          [tacheId, entiteId, JSON.stringify({ action: 'OUVERTURE_CAMPAGNE', campagneId }), utilisateurId],
        );

        await client.query(
          `UPDATE inventaire.campagne
           SET statut = 'OUVERTURE_EN_COURS', modifie_par = $2, modifie_le = now(), version = version + 1
           WHERE id = $1`,
          [campagneId, utilisateurId],
        );

        const nb = await client.query(
          `INSERT INTO inventaire.instantane_theorique
             (id, entite_id, campagne_id, bien_id, code_bien, code_etiquette, libelle, statut_bien,
              localisation_id, zone_id, structure_id, detenteur_agent_id, detenteur_structure_id,
              categorie_id, valeur_brute, vnc, cree_par)
           SELECT gen_random_uuid(), b.entite_id, $1, b.id, b.code_bien, b.identifiant_etiquette, b.libelle, b.statut,
                  b.localisation_id, zl.zone_id, b.structure_id, b.detenteur_agent_id, b.detenteur_structure_id,
                  b.categorie_id, b.valeur_origine, b.valeur_origine, $3
           FROM patrimoine.bien b
           JOIN inventaire.zone_localisation zl ON zl.localisation_id = b.localisation_id AND zl.campagne_id = $1
           WHERE b.entite_id = $2 AND b.statut <> 'SORTI'
           ON CONFLICT DO NOTHING`,
          [campagneId, entiteId, utilisateurId],
        );

        const compte = await client.query<{ n: string }>(
          `SELECT count(*)::text AS n FROM inventaire.instantane_theorique WHERE campagne_id = $1`,
          [campagneId],
        );
        const nbBiens = Number(compte.rows[0]?.n ?? nb.rowCount ?? 0);

        await client.query(
          `UPDATE inventaire.campagne
           SET statut = 'OUVERTE', ouvert_par = $2, ouvert_le = now(), instantane_pris_le = now(),
               nb_biens_theoriques = $3, sans_controle = sans_controle OR $4,
               modifie_par = $2, modifie_le = now(), version = version + 1
           WHERE id = $1`,
          [campagneId, utilisateurId, nbBiens, sansControle],
        );

        const resultat = { campagneId, nombreBiens: nbBiens };
        await client.query(
          `UPDATE socle.tache_asynchrone
           SET statut = 'TERMINEE', progression = 100, resultat = $2::jsonb, termine_le = now()
           WHERE id = $1`,
          [tacheId, JSON.stringify(resultat)],
        );

        const tache = await this.mapTache(client, tacheId);
        await this.journal.insererModification(
          client,
          entiteId,
          utilisateurId,
          'campagne_inventaire',
          campagneId,
          { statut: 'PREPARATION' },
          { statut: 'OUVERTE', nombreBiens: nbBiens },
          contexte,
          'Ouverture campagne',
        );
        await client.query(
          `UPDATE socle.cle_idempotence SET statut = 'TERMINE', code_http = 202, reponse = $3::jsonb
           WHERE utilisateur_id = $1 AND cle = $2`,
          [utilisateurId, cleIdempotence, JSON.stringify(tache)],
        );
        return { tache, rejouee: false };
      } catch (erreur) {
        await client.query(`DELETE FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`, [
          utilisateurId,
          cleIdempotence,
        ]);
        throw erreur;
      }
    });
  }

  /** US-077 T1 : rapprochement théorique / physique. */
  async lancerRapprochement(
    entiteId: string,
    campagneId: string,
    versionAttendue: number,
    utilisateurId: string,
    cleIdempotence: string,
    contexte: ContexteTrace,
  ): Promise<{ tache: TacheAsynchrone; rejouee: boolean }> {
    const empreinte = createHash('sha256')
      .update(JSON.stringify({ campagneId, versionAttendue }))
      .digest('hex');
    return this.base.avecEntites([entiteId], async (client) => {
      const existante = await client.query<{
        empreinte_requete: string;
        statut: string;
        reponse: unknown;
      }>(
        `SELECT empreinte_requete, statut, reponse FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`,
        [utilisateurId, cleIdempotence],
      );
      if (existante.rows[0]) {
        const ligne = existante.rows[0]!;
        if (ligne.empreinte_requete !== empreinte) {
          throw new ErreurMetier('CLE_IDEMPOTENCE_REUTILISEE', 'Clé d’idempotence déjà utilisée.');
        }
        if (ligne.statut === 'EN_COURS') {
          throw new ErreurMetier('REQUETE_IDEMPOTENTE_EN_COURS', 'Requête idempotente en cours.');
        }
        return { tache: ligne.reponse as TacheAsynchrone, rejouee: true };
      }
      await client.query(
        `INSERT INTO socle.cle_idempotence (cle, utilisateur_id, entite_id, methode, route, empreinte_requete)
         VALUES ($1,$2,$3,'POST','POST /api/v1/campagnes-inventaire/{id}/rapprochement',$4)`,
        [cleIdempotence, utilisateurId, entiteId, empreinte],
      );
      try {
        await client.query('SAVEPOINT sp_rapprochement_inventaire');
        const campagne = await this.assurerCampagne(client, entiteId, campagneId);
        if (Number(campagne['version']) !== versionAttendue) {
          throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
        }
        // Verrou campagne : évite le double-clic (ux_resultat_bien).
        await client.query(`SELECT id FROM inventaire.campagne WHERE id = $1 FOR UPDATE`, [campagneId]);
        // Rapprochement strictement manuel : interdit tant que le comptage n’est pas terminé.
        const statutCampagne = String(campagne['statut']);
        if (!['COMPTAGE_TERMINE', 'RAPPROCHEMENT'].includes(statutCampagne)) {
          throw new ErreurMetier(
            'CAMPAGNE_STATUT_INCOMPATIBLE',
            'Le rapprochement est manuel et ne peut être lancé qu’après la fin du comptage (toutes les zones validées).',
            { complements: { statut: statutCampagne } },
          );
        }
        const zonesRestantes = await client.query<{ n: string }>(
          `SELECT count(*)::text AS n FROM inventaire.zone
           WHERE campagne_id = $1 AND statut NOT IN ('VALIDEE', 'RETIREE')`,
          [campagneId],
        );
        if (Number(zonesRestantes.rows[0]?.n ?? 0) > 0) {
          throw new ErreurMetier(
            'COMPTAGE_INCOMPLET',
            'Inventaire incomplet : validez toutes les zones avant de lancer le rapprochement.',
          );
        }
        const tacheId = randomUUID();
        await client.query(
          `INSERT INTO socle.tache_asynchrone
             (id, entite_id, type_tache, parametres, statut, progression, demande_par, demarre_le)
           VALUES ($1,$2,'RAPPROCHEMENT_INVENTAIRE',$3::jsonb,'EN_COURS',20,$4,now())`,
          [tacheId, entiteId, JSON.stringify({ action: 'RAPPROCHEMENT', campagneId }), utilisateurId],
        );

        await client.query(`DELETE FROM inventaire.resultat_rapprochement WHERE campagne_id = $1`, [
          campagneId,
        ]);

        await client.query(
          // Sans constat, un ordinateur vu en marche par l'agent SIGP pendant la campagne compte
          // comme trouvé (à son lieu théorique), avec la mention de cette preuve de présence.
          `INSERT INTO inventaire.resultat_rapprochement
             (id, entite_id, campagne_id, bien_id, resultat, localisation_theorique_id,
              localisation_constatee_id, constat_retenu_id, cree_par, mention)
           SELECT gen_random_uuid(), $2, $1, i.bien_id,
                  CASE
                    WHEN c.id IS NULL AND p.bien_id IS NULL THEN 'MANQUANT'
                    WHEN c.id IS NULL THEN 'CONFORME'
                    WHEN c.localisation_id IS DISTINCT FROM i.localisation_id THEN 'DEPLACE'
                    ELSE 'CONFORME'
                  END,
                  i.localisation_id,
                  CASE WHEN c.id IS NULL AND p.bien_id IS NOT NULL THEN i.localisation_id ELSE c.localisation_id END,
                  c.id, $3,
                  CASE WHEN c.id IS NULL AND p.bien_id IS NOT NULL THEN
                    'Vu en marche par l''agent SIGP le '
                      || to_char(p.derniere_fois AT TIME ZONE 'Africa/Abidjan', 'DD/MM/YYYY à HH24:MI')
                  END
           FROM inventaire.instantane_theorique i
           LEFT JOIN LATERAL (
             SELECT id, localisation_id FROM inventaire.constat
             WHERE campagne_id = $1 AND bien_id = i.bien_id AND NOT est_annulation
             ORDER BY horodatage_constat DESC LIMIT 1
           ) c ON true
           LEFT JOIN supervision.presence_campagne p ON p.campagne_id = $1 AND p.bien_id = i.bien_id
           WHERE i.campagne_id = $1
           ON CONFLICT (campagne_id, bien_id) WHERE bien_id IS NOT NULL DO NOTHING`,
          [campagneId, entiteId, utilisateurId],
        );

        await client.query(
          `INSERT INTO inventaire.resultat_rapprochement
             (id, entite_id, campagne_id, fiche_provisoire_id, resultat, localisation_constatee_id, cree_par)
           SELECT gen_random_uuid(), $2, $1, f.id, 'EXCEDENTAIRE', f.localisation_id, $3
           FROM inventaire.fiche_provisoire f
           WHERE f.campagne_id = $1 AND f.statut = 'A_TRAITER'`,
          [campagneId, entiteId, utilisateurId],
        );

        // Écarts encore ouverts (y compris déjà « décidés » mais non clos) à régénérer.
        await client.query(
          `DELETE FROM inventaire.ecart_inventaire
           WHERE campagne_id = $1 AND statut = 'OUVERT' AND lot_decision_id IS NULL`,
          [campagneId],
        );
        await client.query(
          `INSERT INTO inventaire.ecart_inventaire
             (id, entite_id, campagne_id, type_ecart, bien_id, fiche_provisoire_id, valeur_reference,
              statut, cree_par, version)
           SELECT gen_random_uuid(), r.entite_id, r.campagne_id, r.resultat, r.bien_id, r.fiche_provisoire_id,
                  i.vnc, 'OUVERT', $2, 1
           FROM inventaire.resultat_rapprochement r
           LEFT JOIN inventaire.instantane_theorique i
             ON i.campagne_id = r.campagne_id AND i.bien_id = r.bien_id
           WHERE r.campagne_id = $1 AND r.resultat <> 'CONFORME'
             AND r.resultat IN ('DEPLACE', 'MANQUANT', 'EXCEDENTAIRE', 'CHANGEMENT_ETAT', 'DOUBLON_ETIQUETTE')
             AND NOT EXISTS (
               SELECT 1 FROM inventaire.ecart_inventaire e
               WHERE e.campagne_id = r.campagne_id
                 AND e.type_ecart = r.resultat
                 AND e.bien_id IS NOT DISTINCT FROM r.bien_id
                 AND e.fiche_provisoire_id IS NOT DISTINCT FROM r.fiche_provisoire_id
             )`,
          [campagneId, utilisateurId],
        );

        const stats = await client.query<{ resultat: string; n: string }>(
          `SELECT resultat, count(*)::text AS n FROM inventaire.resultat_rapprochement
           WHERE campagne_id = $1 GROUP BY resultat`,
          [campagneId],
        );
        const resume = Object.fromEntries(stats.rows.map((r) => [r.resultat, Number(r.n)]));

        await client.query(
          `UPDATE inventaire.campagne
           SET statut = 'RAPPROCHEMENT', modifie_par = $2, modifie_le = now(), version = version + 1
           WHERE id = $1 AND statut IN ('COMPTAGE_TERMINE', 'RAPPROCHEMENT')`,
          [campagneId, utilisateurId],
        );

        await client.query(
          `UPDATE socle.tache_asynchrone
           SET statut = 'TERMINEE', progression = 100, resultat = $2::jsonb, termine_le = now()
           WHERE id = $1`,
          [tacheId, JSON.stringify({ campagneId, resume })],
        );
        const tache = await this.mapTache(client, tacheId);
        await this.journal.insererModification(
          client,
          entiteId,
          utilisateurId,
          'campagne_inventaire',
          campagneId,
          { action: 'rapprochement' },
          resume,
          contexte,
          'Rapprochement inventaire',
        );
        await client.query(
          `UPDATE socle.cle_idempotence SET statut = 'TERMINE', code_http = 202, reponse = $3::jsonb
           WHERE utilisateur_id = $1 AND cle = $2`,
          [utilisateurId, cleIdempotence, JSON.stringify(tache)],
        );
        await client.query('RELEASE SAVEPOINT sp_rapprochement_inventaire');
        return { tache, rejouee: false };
      } catch (erreur) {
        try {
          await client.query('ROLLBACK TO SAVEPOINT sp_rapprochement_inventaire');
          await client.query(`DELETE FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`, [
            utilisateurId,
            cleIdempotence,
          ]);
        } catch {
          /* transaction déjà invalide : le rollback externe nettoie */
        }
        throw erreur;
      }
    });
  }

  /** US-079 : signature d’un membre de la commission (PV / registre). */
  async signerCommission(
    entiteId: string,
    campagneId: string,
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<CampagneInventaire> {
    return this.base.avecEntites([entiteId], async (client) => {
      const campagne = await this.assurerCampagne(client, entiteId, campagneId);
      const statut = String(campagne['statut']);
      if (statut !== 'VALIDEE' && statut !== 'RAPPROCHEMENT') {
        throw new ErreurMetier(
          'CAMPAGNE_STATUT_INCOMPATIBLE',
          'Signatures possibles après rapprochement / validation.',
        );
      }
      const agent = await client.query<{ agent_id: string | null }>(
        `SELECT agent_id FROM identite.utilisateur WHERE id = $1`,
        [utilisateurId],
      );
      const agentId = agent.rows[0]?.agent_id;
      if (!agentId) {
        throw new ErreurMetier('REQUETE_INVALIDE', 'L’utilisateur n’est pas rattaché à un agent.');
      }
      const membre = await client.query<{ id: string; signe_le: Date | null; role: string }>(
        `SELECT id, signe_le, role FROM inventaire.membre_commission
         WHERE campagne_id = $1 AND agent_id = $2`,
        [campagneId, agentId],
      );
      if (!membre.rows[0]) {
        throw new ErreurMetier('INTERDIT', 'Vous n’êtes pas membre de la commission d’inventaire.');
      }
      if (!membre.rows[0].signe_le) {
        await client.query(
          `UPDATE inventaire.membre_commission
           SET signe_le = now(), modifie_par = $2, modifie_le = now(), version = version + 1
           WHERE id = $1`,
          [membre.rows[0].id, utilisateurId],
        );
        await this.journal.insererModification(
          client,
          entiteId,
          utilisateurId,
          'membre_commission_inventaire',
          membre.rows[0].id,
          { signe: false },
          { signe: true, role: membre.rows[0].role },
          contexte,
          'Signature commission inventaire',
        );
      }

      const restants = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM inventaire.membre_commission
         WHERE campagne_id = $1 AND role IN ('PRESIDENT', 'MEMBRE', 'RAPPORTEUR') AND signe_le IS NULL`,
        [campagneId],
      );
      if (Number(restants.rows[0]!.n) === 0 && statut === 'VALIDEE') {
        await client.query(
          `UPDATE inventaire.campagne
           SET statut = 'CLOTUREE', cloture_par = $2, cloture_le = now(),
               modifie_par = $2, modifie_le = now(), version = version + 1
           WHERE id = $1`,
          [campagneId, utilisateurId],
        );
      }
      return this.vue(client, entiteId, campagneId);
    });
  }

  /** US-079 : validation + génération PV/registre ; clôture à la dernière signature. */
  async validerCampagne(
    entiteId: string,
    campagneId: string,
    versionAttendue: number,
    utilisateurId: string,
    cleIdempotence: string,
    contexte: ContexteTrace,
  ): Promise<{ tache: TacheAsynchrone; rejouee: boolean }> {
    const empreinte = createHash('sha256')
      .update(JSON.stringify({ campagneId, versionAttendue, action: 'VALIDATION' }))
      .digest('hex');
    return this.base.avecEntites([entiteId], async (client) => {
      const existante = await client.query<{
        empreinte_requete: string;
        statut: string;
        reponse: unknown;
      }>(
        `SELECT empreinte_requete, statut, reponse FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`,
        [utilisateurId, cleIdempotence],
      );
      if (existante.rows[0]) {
        const ligne = existante.rows[0]!;
        if (ligne.empreinte_requete !== empreinte) {
          throw new ErreurMetier('CLE_IDEMPOTENCE_REUTILISEE', 'Clé d’idempotence déjà utilisée.');
        }
        if (ligne.statut === 'EN_COURS') {
          throw new ErreurMetier('REQUETE_IDEMPOTENTE_EN_COURS', 'Requête idempotente en cours.');
        }
        return { tache: ligne.reponse as TacheAsynchrone, rejouee: true };
      }
      await client.query(
        `INSERT INTO socle.cle_idempotence (cle, utilisateur_id, entite_id, methode, route, empreinte_requete)
         VALUES ($1,$2,$3,'POST','POST /api/v1/campagnes-inventaire/{id}/validation',$4)`,
        [cleIdempotence, utilisateurId, entiteId, empreinte],
      );
      try {
        const campagne = await this.assurerCampagne(client, entiteId, campagneId);
        if (Number(campagne['version']) !== versionAttendue) {
          throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
        }
        if (String(campagne['statut']) !== 'RAPPROCHEMENT') {
          throw new ErreurMetier('CAMPAGNE_STATUT_INCOMPATIBLE', 'Campagne hors statut Rapprochement.');
        }
        const sansControle = String(campagne['initie_par']) === utilisateurId;
        const simple = await estEnValidationSimple(client, entiteId);
        if (sansControle && !simple) {
          throw new ErreurMetier('SEPARATION_DES_TACHES', 'Le créateur ne peut pas valider la campagne.', {
            regle: 'RG-DRT-01',
          });
        }
        const ouverts = await client.query<{ n: string }>(
          `SELECT count(*)::text AS n FROM inventaire.ecart_inventaire
           WHERE campagne_id = $1 AND statut <> 'CLOS'`,
          [campagneId],
        );
        if (Number(ouverts.rows[0]!.n) > 0) {
          throw new ErreurMetier('ECARTS_SANS_DECISION', 'Tous les écarts doivent être clos (RG-INV-05).', {
            regle: 'RG-INV-05',
          });
        }

        const tacheId = randomUUID();
        await client.query(
          `INSERT INTO socle.tache_asynchrone
             (id, entite_id, type_tache, parametres, statut, progression, demande_par, demarre_le)
           VALUES ($1,$2,'RAPPROCHEMENT_INVENTAIRE',$3::jsonb,'EN_COURS',30,$4,now())`,
          [tacheId, entiteId, JSON.stringify({ action: 'VALIDATION_CAMPAGNE', campagneId }), utilisateurId],
        );

        const annee = new Date().getFullYear().toString();
        const entite = await client.query<{ code: string }>(
          `SELECT code FROM referentiel.entite WHERE id = $1`,
          [entiteId],
        );
        const codeEntite = entite.rows[0]!.code;
        const seqPvi = await this.numeros.prochain(client, entiteId, 'PVI', annee);
        const seqRin = await this.numeros.prochain(client, entiteId, 'RIN', annee);
        const numeroPvi = `PVI-${codeEntite}-${annee}-${seqPvi.padStart(6, '0')}`;
        const numeroRin = `RIN-${codeEntite}-${annee}-${seqRin.padStart(6, '0')}`;

        const typePv = await client.query<{ id: string }>(
          `SELECT id FROM referentiel.valeur_referentiel
           WHERE type_referentiel = 'TYPE_DOCUMENT' AND code = 'PV' AND entite_id IS NULL LIMIT 1`,
        );
        const pvId = randomUUID();
        const rinId = randomUUID();
        await client.query(
          `INSERT INTO document.document
             (id, entite_id, titre, type_document_id, origine, objet_type, objet_id, confidentialite, cree_par, version, verrouille)
           VALUES
             ($1,$2,$3,$4,'GENERE','campagne_inventaire',$5,'INTERNE',$6,1,true),
             ($7,$2,$8,$4,'GENERE','campagne_inventaire',$5,'INTERNE',$6,1,true)`,
          [
            pvId,
            entiteId,
            `PV inventaire ${numeroPvi}`,
            typePv.rows[0]?.id ?? null,
            campagneId,
            utilisateurId,
            rinId,
            `Registre inventaire ${numeroRin}`,
          ],
        );

        await client.query(
          `UPDATE inventaire.campagne
           SET statut = 'VALIDEE', valide_par = $2, valide_le = now(), pv_document_id = $3,
               sans_controle = sans_controle OR $4,
               modifie_par = $2, modifie_le = now(), version = version + 1
           WHERE id = $1`,
          [campagneId, utilisateurId, pvId, sansControle],
        );

        const signatures = await client.query<{ n: string; manquantes: string }>(
          `SELECT count(*)::text AS n,
                  count(*) FILTER (WHERE signe_le IS NULL AND role IN ('PRESIDENT','MEMBRE','RAPPORTEUR'))::text AS manquantes
           FROM inventaire.membre_commission WHERE campagne_id = $1`,
          [campagneId],
        );
        const nbMembres = Number(signatures.rows[0]?.n ?? 0);
        // Validation simple : aucune signature de commission à attendre (V066).
        const manquantes = simple ? 0 : Number(signatures.rows[0]?.manquantes ?? 0);
        // Aucune commission ou déjà entièrement signée → clôture immédiate (compat démo).
        if (nbMembres === 0 || manquantes === 0) {
          await client.query(
            `UPDATE inventaire.campagne
             SET statut = 'CLOTUREE', cloture_par = $2, cloture_le = now(),
                 modifie_par = $2, modifie_le = now(), version = version + 1
             WHERE id = $1`,
            [campagneId, utilisateurId],
          );
        }

        const resultat = {
          campagneId,
          numeroPvi,
          numeroRin,
          pvDocumentId: pvId,
          rinDocumentId: rinId,
          signaturesManquantes: manquantes,
        };
        await client.query(
          `UPDATE socle.tache_asynchrone
           SET statut = 'TERMINEE', progression = 100, resultat = $2::jsonb, termine_le = now()
           WHERE id = $1`,
          [tacheId, JSON.stringify(resultat)],
        );
        const tache = await this.mapTache(client, tacheId);
        await this.journal.insererModification(
          client,
          entiteId,
          utilisateurId,
          'campagne_inventaire',
          campagneId,
          { statut: 'RAPPROCHEMENT' },
          { statut: manquantes === 0 || nbMembres === 0 ? 'CLOTUREE' : 'VALIDEE', ...resultat },
          contexte,
          'Validation campagne inventaire',
        );
        await client.query(
          `UPDATE socle.cle_idempotence SET statut = 'TERMINE', code_http = 202, reponse = $3::jsonb
           WHERE utilisateur_id = $1 AND cle = $2`,
          [utilisateurId, cleIdempotence, JSON.stringify(tache)],
        );
        return { tache, rejouee: false };
      } catch (erreur) {
        await client.query(`DELETE FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`, [
          utilisateurId,
          cleIdempotence,
        ]);
        throw erreur;
      }
    });
  }

  /** US-075 / US-076 : constats reçus du terrain pour une campagne. */
  async listerConstats(
    entiteId: string,
    campagneId: string,
    page: number,
    taille: number,
    filtres: { zoneId?: string } = {},
  ): Promise<{
    donnees: {
      id: string;
      zoneId: string;
      zoneCode?: string;
      localisationId: string;
      numeroComptage: number;
      bienId?: string | null;
      identifiantEtiquetteScanne?: string | null;
      observation?: string;
      horodatage: string;
      recuLe?: string;
      agentId: string;
      photoIds: string[];
      statutTraitement: 'ACCEPTE';
    }[];
    page: number;
    taille: number;
    total: number;
  }> {
    return this.base.avecEntites([entiteId], async (client) => {
      await this.assurerCampagne(client, entiteId, campagneId);
      const vals: unknown[] = [campagneId];
      let where = `c.campagne_id = $1 AND NOT c.est_annulation`;
      if (filtres.zoneId) {
        vals.push(filtres.zoneId);
        where += ` AND c.zone_id = $${vals.length}`;
      }
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM inventaire.constat c WHERE ${where}`,
        vals,
      );
      vals.push(taille, (page - 1) * taille);
      const rows = await client.query<{
        id: string;
        zone_id: string;
        zone_code: string | null;
        localisation_id: string;
        numero_passage: number;
        bien_id: string | null;
        code_scanne: string | null;
        observation: string | null;
        horodatage_constat: Date;
        recu_le: Date | null;
        inventoriste_id: string;
        photo_ids: string[] | null;
        etat_code: string | null;
        terminal_id: string;
      }>(
        `SELECT c.id, c.zone_id, z.code AS zone_code, c.localisation_id, c.numero_passage,
                c.bien_id, c.code_scanne, c.observation, c.horodatage_constat, c.recu_le, c.inventoriste_id,
                ep.code AS etat_code, c.terminal_id,
                -- Seules les photos déjà arrivées (le téléphone les envoie juste après le constat).
                ARRAY(SELECT d.id FROM document.document d
                      WHERE d.id = ANY (c.photos) AND d.supprime_le IS NULL) AS photo_ids
         FROM inventaire.constat c
         LEFT JOIN inventaire.zone z ON z.id = c.zone_id
         LEFT JOIN referentiel.valeur_referentiel ep ON ep.id = c.etat_physique_id
         WHERE ${where}
         ORDER BY c.horodatage_constat DESC
         LIMIT $${vals.length - 1} OFFSET $${vals.length}`,
        vals,
      );
      return {
        donnees: rows.rows.map((r) => ({
          id: r.id,
          zoneId: r.zone_id,
          ...(r.zone_code ? { zoneCode: r.zone_code } : {}),
          localisationId: r.localisation_id,
          numeroComptage: Number(r.numero_passage),
          bienId: r.bien_id,
          identifiantEtiquetteScanne: r.code_scanne,
          ...(r.observation ? { observation: r.observation } : {}),
          horodatage: r.horodatage_constat.toISOString(),
          ...(r.recu_le ? { recuLe: r.recu_le.toISOString() } : {}),
          agentId: r.inventoriste_id,
          photoIds: r.photo_ids ?? [],
          ...(r.etat_code ? { etatPhysique: r.etat_code } : {}),
          moyen: r.terminal_id === TERMINAL_WEB ? ('ORDINATEUR' as const) : ('TELEPHONE' as const),
          statutTraitement: 'ACCEPTE' as const,
        })),
        page,
        taille,
        total: Number(total.rows[0]?.n ?? 0),
      };
    });
  }

  /** US-076 T1 : couverture théorique / constats par zone. */
  async lireAvancement(entiteId: string, campagneId: string): Promise<AvancementCampagne> {
    return this.base.avecEntites([entiteId], async (client) => {
      await this.assurerCampagne(client, entiteId, campagneId);
      const zones = await client.query<{
        id: string;
        code: string | null;
        statut: string;
        attendus: string;
        constates: string;
        dernier_lot: Date | null;
      }>(
        `SELECT z.id, z.code, z.statut,
                (SELECT count(*)::text FROM inventaire.instantane_theorique i
                 WHERE i.campagne_id = z.campagne_id AND (
                   i.zone_id = z.id OR i.localisation_id IN (
                     SELECT localisation_id FROM inventaire.zone_localisation WHERE zone_id = z.id
                   )
                 )) AS attendus,
                -- Comptés : scannés dans la zone (téléphone ou ordinateur), plus les biens attendus
                -- dans la zone vus en marche par l'agent SIGP et jamais scannés dans la campagne.
                (SELECT count(*)::text FROM (
                   SELECT c.bien_id FROM inventaire.constat c
                   WHERE c.campagne_id = z.campagne_id AND c.zone_id = z.id
                     AND c.bien_id IS NOT NULL AND NOT c.est_annulation
                   UNION
                   SELECT p.bien_id FROM supervision.presence_campagne p
                   JOIN inventaire.instantane_theorique i
                     ON i.campagne_id = p.campagne_id AND i.bien_id = p.bien_id
                   WHERE p.campagne_id = z.campagne_id
                     AND (i.zone_id = z.id OR i.localisation_id IN (
                       SELECT localisation_id FROM inventaire.zone_localisation WHERE zone_id = z.id))
                     AND NOT EXISTS (
                       SELECT 1 FROM inventaire.constat c3
                       WHERE c3.campagne_id = p.campagne_id AND c3.bien_id = p.bien_id AND NOT c3.est_annulation)
                 ) x) AS constates,
                (SELECT max(l.recu_le) FROM inventaire.lot_synchronisation l
                 WHERE l.campagne_id = z.campagne_id
                   AND EXISTS (
                     SELECT 1 FROM inventaire.constat c2
                     WHERE c2.lot_synchronisation_id = l.id AND c2.zone_id = z.id
                   )) AS dernier_lot
         FROM inventaire.zone z
         WHERE z.campagne_id = $1
         ORDER BY z.code`,
        [campagneId],
      );
      const parZone = zones.rows.map((z) => {
        const attendus = Number(z.attendus);
        const constates = Number(z.constates);
        return {
          zoneId: z.id,
          ...(z.code ? { code: z.code } : {}),
          attendus,
          constates,
          pourcentage: attendus === 0 ? 0 : Math.round((1000 * constates) / attendus) / 10,
          statut: z.statut,
          dernierLotRecuLe: z.dernier_lot instanceof Date ? z.dernier_lot.toISOString() : null,
        };
      });
      const attendus = parZone.reduce((s, z) => s + (z.attendus ?? 0), 0);
      const constates = parZone.reduce((s, z) => s + (z.constates ?? 0), 0);
      const conflits = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM inventaire.conflit_synchronisation
         WHERE campagne_id = $1 AND statut <> 'ARBITRE'`,
        [campagneId],
      );
      const horsFichier = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM inventaire.constat
         WHERE campagne_id = $1 AND NOT est_annulation AND bien_id IS NULL`,
        [campagneId],
      );
      const totalRecus = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM inventaire.constat
         WHERE campagne_id = $1 AND NOT est_annulation`,
        [campagneId],
      );
      // Façon dont chaque bien a été compté : son dernier scan (téléphone ou ordinateur), sinon
      // l'agent SIGP. Un bien n'est compté qu'une fois.
      const methodes = await client.query<{
        telephone: string;
        ordinateur: string;
        agent: string;
        suivis: string;
      }>(
        `WITH derniers AS (
           SELECT DISTINCT ON (c.bien_id) c.bien_id, c.terminal_id
           FROM inventaire.constat c
           WHERE c.campagne_id = $1 AND c.bien_id IS NOT NULL AND NOT c.est_annulation
           ORDER BY c.bien_id, c.horodatage_constat DESC
         )
         SELECT
           (SELECT count(*) FROM derniers WHERE terminal_id <> $2)::text AS telephone,
           (SELECT count(*) FROM derniers WHERE terminal_id = $2)::text AS ordinateur,
           (SELECT count(*) FROM supervision.presence_campagne p
              JOIN inventaire.instantane_theorique i ON i.campagne_id = p.campagne_id AND i.bien_id = p.bien_id
              WHERE p.campagne_id = $1 AND NOT EXISTS (SELECT 1 FROM derniers d WHERE d.bien_id = p.bien_id))::text AS agent,
           (SELECT count(DISTINCT po.bien_id) FROM supervision.poste po
              JOIN inventaire.instantane_theorique i ON i.campagne_id = $1 AND i.bien_id = po.bien_id
              WHERE po.revoque_le IS NULL)::text AS suivis`,
        [campagneId, TERMINAL_WEB],
      );
      const m = methodes.rows[0];
      return {
        campagneId,
        calculeLe: new Date().toISOString(),
        attendus,
        constates,
        pourcentage: attendus === 0 ? 0 : Math.round((1000 * constates) / attendus) / 10,
        conflitsOuverts: Number(conflits.rows[0]!.n),
        parZone,
        // Champs additionnels consommés par le web (rétrocompat OK)
        ...({
          horsFichier: Number(horsFichier.rows[0]?.n ?? 0),
          totalRecus: Number(totalRecus.rows[0]?.n ?? 0),
        } as object),
        parMethode: {
          telephone: Number(m?.telephone ?? 0),
          ordinateur: Number(m?.ordinateur ?? 0),
          agentSigp: Number(m?.agent ?? 0),
          ordinateursSuivis: Number(m?.suivis ?? 0),
        },
      } as AvancementCampagne;
    });
  }

  /**
   * Ce qui vient de remonter pendant les inventaires en cours : ordinateurs vus par l'Agent SIGP et
   * biens scannés au téléphone (les scans faits sur ordinateur, dans SIGP, sont déjà sous les yeux
   * de qui les fait). Sans « depuis », rend les dernières remontées ; avec, seulement les nouvelles
   * (30 s de recouvrement : la page écarte ce qu'elle a déjà montré). L'avancement des campagnes
   * concernées est joint, pour la jauge.
   */
  async lireActivite(
    entiteId: string,
    filtres: { depuis?: Date; campagneId?: string },
  ): Promise<ActiviteInventaire> {
    const lu = await this.base.avecEntites([entiteId], async (client) => {
      const maintenant = (await client.query<{ t: Date }>(`SELECT now() AS t`)).rows[0]!.t;
      const ouvertes = await client.query<{ id: string }>(
        `SELECT id FROM inventaire.campagne
         WHERE entite_id = $1 AND ($2::uuid IS NULL AND statut IN ('OUVERTE', 'EN_COURS') OR id = $2)`,
        [entiteId, filtres.campagneId ?? null],
      );
      const ids = ouvertes.rows.map((r) => r.id);
      if (ids.length === 0) return { maintenant, lignes: [] };
      const lignes = await client.query<{
        id: string;
        campagne_id: string;
        campagne_code: string;
        campagne_libelle: string;
        code_bien: string | null;
        libelle: string | null;
        nom_machine: string | null;
        moyen: 'AGENT_SIGP' | 'TELEPHONE';
        lie: boolean;
        quand: Date;
      }>(
        `WITH ev AS (
           SELECT 'c-' || c.id AS id, c.campagne_id, coalesce(i.code_bien, c.code_scanne) AS code_bien,
                  i.libelle, NULL::text AS nom_machine, 'TELEPHONE' AS moyen, c.bien_id IS NOT NULL AS lie,
                  c.recu_le AS quand
           FROM inventaire.constat c
           LEFT JOIN inventaire.instantane_theorique i ON i.campagne_id = c.campagne_id AND i.bien_id = c.bien_id
           WHERE c.campagne_id = ANY ($1::uuid[]) AND NOT c.est_annulation AND c.terminal_id <> $2
             AND ($3::timestamptz IS NULL OR c.recu_le > $3::timestamptz - interval '30 seconds')
           UNION ALL
           SELECT 'a-' || p.campagne_id || '-' || p.bien_id, p.campagne_id, i.code_bien, i.libelle,
                  po.nom_machine, 'AGENT_SIGP', true, p.premiere_fois
           FROM supervision.presence_campagne p
           JOIN inventaire.instantane_theorique i ON i.campagne_id = p.campagne_id AND i.bien_id = p.bien_id
           LEFT JOIN supervision.poste po ON po.id = p.poste_id
           WHERE p.campagne_id = ANY ($1::uuid[])
             AND ($3::timestamptz IS NULL OR p.premiere_fois > $3::timestamptz - interval '30 seconds')
         )
         SELECT ev.*, ca.code AS campagne_code, ca.libelle AS campagne_libelle
         FROM ev JOIN inventaire.campagne ca ON ca.id = ev.campagne_id
         ORDER BY ev.quand DESC
         LIMIT 20`,
        [ids, TERMINAL_WEB, filtres.depuis ?? null],
      );
      return { maintenant, lignes: lignes.rows };
    });
    // Jauge des campagnes où quelque chose est remonté (le même calcul que « Où en est le comptage ? »).
    const campagnes: ActiviteInventaire['campagnes'] = [];
    for (const id of [...new Set(lu.lignes.map((l) => l.campagne_id))].slice(0, 5)) {
      const a = await this.lireAvancement(entiteId, id);
      const l = lu.lignes.find((x) => x.campagne_id === id)!;
      campagnes.push({
        campagneId: id,
        code: l.campagne_code,
        libelle: l.campagne_libelle,
        attendus: a.attendus,
        constates: a.constates,
        pourcentage: a.pourcentage ?? 0,
      });
    }
    return {
      maintenant: lu.maintenant.toISOString(),
      evenements: lu.lignes.map((l) => ({
        id: l.id,
        campagneId: l.campagne_id,
        codeBien: l.code_bien,
        libelle: l.libelle,
        nomMachine: l.nom_machine,
        moyen: l.moyen,
        lie: l.lie,
        quand: l.quand.toISOString(),
      })),
      campagnes,
    };
  }

  async listerResultats(
    entiteId: string,
    campagneId: string,
    page: number,
    taille: number,
  ): Promise<PageResultatRapprochementBien> {
    return this.base.avecEntites([entiteId], async (client) => {
      await this.assurerCampagne(client, entiteId, campagneId);
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM inventaire.resultat_rapprochement WHERE campagne_id = $1`,
        [campagneId],
      );
      const rows = await client.query(
        `SELECT r.*, i.code_bien, i.zone_id
         FROM inventaire.resultat_rapprochement r
         LEFT JOIN inventaire.instantane_theorique i ON i.campagne_id = r.campagne_id AND i.bien_id = r.bien_id
         WHERE r.campagne_id = $1
         ORDER BY r.resultat, r.execute_le
         LIMIT $2 OFFSET $3`,
        [campagneId, taille, (page - 1) * taille],
      );
      const donnees: ResultatRapprochementBien[] = rows.rows.map((row) => {
        const r = row as Record<string, unknown>;
        return {
          resultat: r['resultat'] as ResultatRapprochementBien['resultat'],
          bienId: r['bien_id'] != null ? String(r['bien_id']) : null,
          codeBien: r['code_bien'] != null ? String(r['code_bien']) : null,
          ficheProvisoireId: r['fiche_provisoire_id'] != null ? String(r['fiche_provisoire_id']) : null,
          zoneId: r['zone_id'] != null ? String(r['zone_id']) : null,
        };
      });
      return { donnees, page, taille, total: Number(total.rows[0]!.n) };
    });
  }

  /**
   * Photo prise pendant le comptage (US-073, US-074). Le constat l'annonce dans photoIds ; le
   * téléphone envoie ensuite le fichier. Elle est rangée avec le bien (preuve de son état le jour
   * de l'inventaire) ; pour un bien trouvé hors fichier, avec le constat.
   */
  async deposerPhotoConstat(
    entiteId: string,
    utilisateurId: string,
    constatId: string,
    photoId: string,
    photo: { fichier: Buffer; typeMime: string },
    contexte: ContexteTrace,
  ): Promise<{ document: Document; deja: boolean }> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query<{
        bien_id: string | null;
        photos: string[];
        inventoriste_id: string;
        horodatage_constat: Date;
        campagne: string | null;
      }>(
        `SELECT c.bien_id, c.photos, c.inventoriste_id, c.horodatage_constat, ca.libelle AS campagne
         FROM inventaire.constat c
         JOIN inventaire.campagne ca ON ca.id = c.campagne_id
         WHERE c.entite_id = $1 AND c.id = $2 AND NOT c.est_annulation
         LIMIT 1`,
        [entiteId, constatId],
      );
      const constat = r.rows[0];
      if (!constat) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Constat introuvable.');
      if (constat.inventoriste_id !== utilisateurId) {
        throw new ErreurMetier('ACCES_REFUSE', 'Seul l’agent qui a compté ce bien peut joindre sa photo.');
      }
      if (!(constat.photos ?? []).includes(photoId)) {
        throw new ErreurMetier('REQUETE_INVALIDE', 'Cette photo n’est pas annoncée par le constat.');
      }
      const date = constat.horodatage_constat.toLocaleDateString('fr-FR', { timeZone: 'Africa/Abidjan' });
      return this.documents.enregistrerPhotoTerrain(
        client,
        entiteId,
        utilisateurId,
        {
          id: photoId,
          objetType: constat.bien_id ? 'BIEN' : 'CONSTAT',
          objetId: constat.bien_id ?? constatId,
          titre: `Photo d’inventaire du ${date}${constat.campagne ? ` (${constat.campagne})` : ''}`,
          fichier: photo.fichier,
          typeMime: photo.typeMime,
        },
        contexte,
      );
    });
  }

  /**
   * Garde la position du bien relevée au scan (matrice n° 26) si elle est assez précise et plus
   * récente que celle connue. Le lieu du bien ce jour-là est noté : si le bien change de lieu,
   * la carte reprend la position de son nouveau lieu.
   */
  private async retenirPosition(
    client: PoolClient,
    entiteId: string,
    utilisateurId: string,
    bienId: string,
    constatId: string,
    horodatage: string,
    position: { latitude: number; longitude: number; precisionMetres: number | null },
  ): Promise<void> {
    if (position.precisionMetres !== null && position.precisionMetres > PRECISION_MAX_POSITION_M) return;
    await client.query(
      `INSERT INTO patrimoine.position_bien
         (bien_id, entite_id, latitude, longitude, precision_m, localisation_id, source, constat_id,
          releve_le, releve_par)
       SELECT b.id, b.entite_id, round($3::numeric, 6), round($4::numeric, 6), $5::numeric,
              b.localisation_id, 'INVENTAIRE', $6, $7::timestamptz, $8
       FROM patrimoine.bien b
       WHERE b.entite_id = $1 AND b.id = $2
       ON CONFLICT (bien_id) DO UPDATE
         SET latitude = EXCLUDED.latitude, longitude = EXCLUDED.longitude,
             precision_m = EXCLUDED.precision_m, localisation_id = EXCLUDED.localisation_id,
             source = EXCLUDED.source, constat_id = EXCLUDED.constat_id,
             releve_le = EXCLUDED.releve_le, releve_par = EXCLUDED.releve_par, modifie_le = now()
         WHERE patrimoine.position_bien.releve_le <= EXCLUDED.releve_le`,
      [
        entiteId,
        bienId,
        position.latitude,
        position.longitude,
        position.precisionMetres,
        constatId,
        horodatage,
        utilisateurId,
      ],
    );
  }

  /**
   * L'état noté au comptage devient l'état du bien (fiche, liste, page « État des équipements »),
   * sauf si un comptage plus récent a déjà noté un autre état. Un bien sorti reste en lecture seule.
   */
  private async retenirEtat(
    client: PoolClient,
    entiteId: string,
    utilisateurId: string,
    bienId: string,
    etatId: string,
    horodatage: string,
  ): Promise<void> {
    await client.query(
      `UPDATE patrimoine.bien b
       SET etat_physique_id = $3, modifie_le = now(), modifie_par = $4, version = b.version + 1
       WHERE b.entite_id = $1 AND b.id = $2 AND b.statut <> 'SORTI'
         AND b.etat_physique_id IS DISTINCT FROM $3
         AND NOT EXISTS (
           SELECT 1 FROM inventaire.constat c
           WHERE c.bien_id = $2 AND c.etat_physique_id IS NOT NULL AND NOT c.est_annulation
             AND c.horodatage_constat > $5::timestamptz
         )`,
      [entiteId, bienId, etatId, utilisateurId, horodatage],
    );
  }

  /** US-073 T1 : remonter un lot de constats. */
  async synchroniserConstats(
    entiteId: string,
    zoneId: string,
    utilisateurId: string,
    lot: LotSynchronisation,
    cleIdempotence: string,
  ): Promise<AccuseSynchronisation> {
    if (lot.lotId !== cleIdempotence) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'lotId doit égaler Idempotency-Key.');
    }
    return this.base.avecEntites([entiteId], async (client) => {
      const zone = await client.query(
        `SELECT z.*, c.statut AS campagne_statut
         FROM inventaire.zone z
         JOIN inventaire.campagne c ON c.id = z.campagne_id
         WHERE z.entite_id = $1 AND z.id = $2`,
        [entiteId, zoneId],
      );
      if (!zone.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Zone introuvable.');
      const z = zone.rows[0] as Record<string, unknown>;
      if (String(z['statut']) === 'VALIDEE') {
        throw new ErreurMetier('ZONE_VALIDEE', 'Zone déjà validée.');
      }
      if (!['OUVERTE', 'EN_COURS'].includes(String(z['campagne_statut']))) {
        throw new ErreurMetier('CAMPAGNE_STATUT_INCOMPATIBLE', 'Campagne non ouverte.');
      }
      const campagneId = String(z['campagne_id']);
      const existant = await client.query<{ id: string; recu_le: Date; nb_acceptes: number }>(
        `SELECT id, recu_le, nb_acceptes FROM inventaire.lot_synchronisation
         WHERE campagne_id = $1 AND terminal_id = $2 AND cle_idempotence = $3`,
        [campagneId, lot.terminalId, cleIdempotence],
      );
      if (existant.rows[0]) {
        return {
          lotId: lot.lotId,
          recuLe: existant.rows[0]!.recu_le.toISOString(),
          rejoue: true,
          resultats: (lot.constats ?? []).map((c) => ({
            elementId: c.id,
            type: 'CONSTAT' as const,
            statut: 'DEJA_RECU' as const,
          })),
        };
      }

      const comptage = await client.query<{ id: string }>(
        `SELECT id FROM inventaire.comptage_zone WHERE zone_id = $1 AND numero_passage = $2`,
        [zoneId, lot.numeroComptage ?? 1],
      );

      const lotRowId = randomUUID();
      await client.query(
        `INSERT INTO inventaire.lot_synchronisation
           (id, entite_id, campagne_id, terminal_id, utilisateur_id, cle_idempotence,
            nb_constats, nb_acceptes, nb_conflits, cree_par)
         VALUES ($1,$2,$3,$4,$5,$6,$7,0,0,$5)`,
        [
          lotRowId,
          entiteId,
          campagneId,
          lot.terminalId,
          utilisateurId,
          cleIdempotence,
          (lot.constats ?? []).length,
        ],
      );

      let acceptes = 0;
      const resultats: AccuseSynchronisation['resultats'] = [];
      // État physique noté au comptage (code du référentiel ETAT_PHYSIQUE) ; un code inconnu est ignoré.
      const etats = new Map<string, string | null>();
      const etatPhysiqueId = async (code: string | undefined): Promise<string | null> => {
        const cle = code?.trim().toUpperCase();
        if (!cle) return null;
        if (!etats.has(cle)) {
          const v = await client.query<{ id: string }>(
            `SELECT id FROM referentiel.valeur_referentiel
             WHERE type_referentiel = 'ETAT_PHYSIQUE' AND code = $1 AND (entite_id IS NULL OR entite_id = $2)
             ORDER BY entite_id NULLS LAST LIMIT 1`,
            [cle, entiteId],
          );
          etats.set(cle, v.rows[0]?.id ?? null);
        }
        return etats.get(cle) ?? null;
      };
      for (const c of lot.constats ?? []) {
        if (c.zoneId !== zoneId) {
          resultats.push({
            elementId: c.id,
            type: 'CONSTAT',
            statut: 'REJETE',
            code: 'ZONE_NON_ASSIGNEE',
            message: 'Constat hors zone.',
          });
          continue;
        }
        const deja = await client.query(`SELECT 1 FROM inventaire.constat WHERE id = $1 LIMIT 1`, [c.id]);
        if (deja.rows[0]) {
          resultats.push({ elementId: c.id, type: 'CONSTAT', statut: 'DEJA_RECU' });
          continue;
        }
        const horodatage = c.horodatage ?? new Date().toISOString();
        // Nouvelle étiquette : le QR est un lien de signalement qui contient le code (paramètre c).
        const codeScanne = c.identifiantEtiquetteScanne
          ? codeDepuisScan(c.identifiantEtiquetteScanne) || null
          : null;
        let bienId = c.bienId ?? null;
        let ficheProvisoireId: string | null = null;
        let observation = c.observation ?? null;
        let mode: 'SCAN' | 'RECHERCHE' | 'SAISIE_MANUELLE' | 'FICHE_PROVISOIRE' = codeScanne
          ? 'SCAN'
          : bienId
            ? 'RECHERCHE'
            : 'SAISIE_MANUELLE';

        // Rattache un bien connu (code / étiquette / RFID) même s'il n'était pas dans le paquet zone
        if (!bienId && codeScanne) {
          const trouve = await client.query<{ id: string }>(
            `SELECT id FROM patrimoine.bien
             WHERE entite_id = $1
               AND (
                 lower(code_bien) = lower($2)
                 OR lower(coalesce(identifiant_etiquette, '')) = lower($2)
                 OR lower(coalesce(identifiant_rfid, '')) = lower($2)
               )
             LIMIT 1`,
            [entiteId, codeScanne],
          );
          if (trouve.rows[0]) {
            bienId = trouve.rows[0]!.id;
            mode = 'RECHERCHE';
            observation = observation && !/hors fichier|inconnu/i.test(observation) ? observation : 'Présent';
          }
        }

        // Vrai inconnu → fiche provisoire (excédent à traiter après rapprochement)
        if (!bienId && codeScanne) {
          ficheProvisoireId = randomUUID();
          await client.query(
            `INSERT INTO inventaire.fiche_provisoire
               (id, entite_id, campagne_id, code_provisoire, libelle, localisation_id, statut, cree_par, version)
             VALUES ($1,$2,$3,$4,$5,$6,'A_TRAITER',$7,1)
             ON CONFLICT (campagne_id, code_provisoire) DO NOTHING`,
            [
              ficheProvisoireId,
              entiteId,
              campagneId,
              `PROV-${codeScanne.slice(0, 24).toUpperCase()}`,
              `Trouvé hors fichier : ${codeScanne}`,
              c.localisationId,
              utilisateurId,
            ],
          );
          const fiche = await client.query<{ id: string }>(
            `SELECT id FROM inventaire.fiche_provisoire
             WHERE campagne_id = $1 AND code_provisoire = $2`,
            [campagneId, `PROV-${codeScanne.slice(0, 24).toUpperCase()}`],
          );
          ficheProvisoireId = fiche.rows[0]?.id ?? ficheProvisoireId;
          mode = 'FICHE_PROVISOIRE';
          observation = observation ?? 'Inconnu / hors fichier';
          resultats.push({ elementId: ficheProvisoireId, type: 'FICHE_PROVISOIRE', statut: 'ACCEPTE' });
        }

        const etatId = await etatPhysiqueId(c.etatPhysique);
        await client.query(
          `INSERT INTO inventaire.constat
             (id, horodatage_constat, entite_id, campagne_id, zone_id, comptage_zone_id, numero_passage,
              bien_id, code_scanne, mode_identification, localisation_id, observation,
              inventoriste_id, terminal_id, lot_synchronisation_id, fiche_provisoire_id, photos,
              position, precision_m, cree_par, etat_physique_id)
           VALUES ($1,$2::timestamptz,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::uuid[],
                   CASE WHEN $18::float8 IS NOT NULL AND $19::float8 IS NOT NULL
                        THEN ST_SetSRID(ST_MakePoint($19::float8, $18::float8), 4326)::geography END,
                   $20::numeric, $13, $21)`,
          [
            c.id,
            horodatage,
            entiteId,
            campagneId,
            zoneId,
            comptage.rows[0]?.id ?? null,
            c.numeroComptage ?? 1,
            bienId,
            codeScanne,
            mode,
            c.localisationId,
            observation,
            utilisateurId,
            lot.terminalId,
            lotRowId,
            ficheProvisoireId,
            c.photoIds ?? [],
            c.latitude ?? null,
            c.longitude ?? null,
            c.precisionMetres ?? null,
            etatId,
          ],
        );
        if (bienId && etatId) {
          await this.retenirEtat(client, entiteId, utilisateurId, bienId, etatId, horodatage);
        }
        if (bienId && c.latitude != null && c.longitude != null) {
          await this.retenirPosition(client, entiteId, utilisateurId, bienId, c.id, horodatage, {
            latitude: c.latitude,
            longitude: c.longitude,
            precisionMetres: c.precisionMetres ?? null,
          });
        }
        acceptes += 1;
        resultats.push({ elementId: c.id, type: 'CONSTAT', statut: 'ACCEPTE' });
      }

      for (const f of lot.fichesProvisoires ?? []) {
        const deja = await client.query(`SELECT 1 FROM inventaire.fiche_provisoire WHERE id = $1`, [f.id]);
        if (deja.rows[0]) {
          resultats.push({ elementId: f.id, type: 'FICHE_PROVISOIRE', statut: 'DEJA_RECU' });
          continue;
        }
        await client.query(
          `INSERT INTO inventaire.fiche_provisoire
             (id, entite_id, campagne_id, code_provisoire, libelle, categorie_id, localisation_id,
              marque, numero_serie, statut, cree_par, version)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'A_TRAITER',$10,1)`,
          [
            f.id,
            entiteId,
            campagneId,
            `PROV-${String(f.id).replace(/-/g, '').slice(0, 12).toUpperCase()}`,
            f.libelle,
            f.categorieId ?? null,
            f.localisationId,
            f.marque ?? null,
            f.numeroSerie ?? null,
            utilisateurId,
          ],
        );
        acceptes += 1;
        resultats.push({ elementId: f.id, type: 'FICHE_PROVISOIRE', statut: 'ACCEPTE' });
      }

      await client.query(
        `UPDATE inventaire.lot_synchronisation SET nb_acceptes = $2, nb_constats = $3 WHERE id = $1`,
        [lotRowId, acceptes, (lot.constats ?? []).length + (lot.fichesProvisoires ?? []).length],
      );

      await client.query(
        `UPDATE inventaire.zone SET statut = 'EN_COMPTAGE', modifie_le = now(), version = version + 1
         WHERE id = $1 AND statut = 'A_COMPTER'`,
        [zoneId],
      );

      return {
        lotId: lot.lotId,
        recuLe: new Date().toISOString(),
        rejoue: false,
        resultats,
      };
    });
  }

  /** US-075 T1 : valider une zone après comptage. */
  async validerZone(
    entiteId: string,
    zoneId: string,
    versionAttendue: number,
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<ZoneInventaire> {
    return this.base.avecEntites([entiteId], async (client) => {
      const zone = await client.query(
        `SELECT z.*, c.statut AS campagne_statut
         FROM inventaire.zone z
         JOIN inventaire.campagne c ON c.id = z.campagne_id
         WHERE z.entite_id = $1 AND z.id = $2`,
        [entiteId, zoneId],
      );
      if (!zone.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Zone introuvable.');
      const z = zone.rows[0] as Record<string, unknown>;
      if (Number(z['version']) !== versionAttendue) {
        throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
      }
      if (
        !['OUVERTE', 'EN_COURS', 'COMPTAGE_TERMINE', 'RAPPROCHEMENT'].includes(String(z['campagne_statut']))
      ) {
        throw new ErreurMetier('CAMPAGNE_STATUT_INCOMPATIBLE', 'Campagne non ouverte.');
      }
      if (!['EN_COMPTAGE', 'COMPTEE'].includes(String(z['statut']))) {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Zone non prête à la validation.');
      }
      const conflits = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM inventaire.conflit_synchronisation
         WHERE campagne_id = $1 AND statut <> 'ARBITRE'`,
        [z['campagne_id']],
      );
      if (Number(conflits.rows[0]!.n) > 0) {
        throw new ErreurMetier('COMPTAGE_INCOMPLET', 'Des conflits restent à arbitrer.');
      }
      await client.query(
        `UPDATE inventaire.zone
         SET statut = 'VALIDEE', modifie_par = $2, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [zoneId, utilisateurId],
      );
      const apres = await client.query(`SELECT * FROM inventaire.zone WHERE id = $1`, [zoneId]);
      const mapped = await this.mapZone(client, apres.rows[0] as Record<string, unknown>);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'zone_inventaire',
        zoneId,
        { statut: z['statut'] },
        { statut: 'VALIDEE' },
        contexte,
        'Validation zone inventaire',
      );
      const restantes = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM inventaire.zone
         WHERE campagne_id = $1 AND statut NOT IN ('VALIDEE', 'RETIREE')`,
        [z['campagne_id']],
      );
      if (Number(restantes.rows[0]!.n) === 0) {
        await client.query(
          `UPDATE inventaire.campagne
           SET statut = 'COMPTAGE_TERMINE', modifie_par = $2, modifie_le = now(), version = version + 1
           WHERE id = $1 AND statut IN ('OUVERTE', 'EN_COURS')`,
          [z['campagne_id'], utilisateurId],
        );
      }
      return mapped;
    });
  }

  /** US-072 T1 : paquet hors ligne d’une zone (campagne ouverte). */
  async paquetSynchronisation(entiteId: string, zoneId: string): Promise<PaquetSynchronisation> {
    return this.base.avecEntites([entiteId], async (client) => {
      const zone = await client.query(
        `SELECT z.*, c.statut AS campagne_statut
         FROM inventaire.zone z
         JOIN inventaire.campagne c ON c.id = z.campagne_id
         WHERE z.entite_id = $1 AND z.id = $2`,
        [entiteId, zoneId],
      );
      if (!zone.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Zone introuvable.');
      const z = zone.rows[0] as Record<string, unknown>;
      if (!['OUVERTE', 'EN_COURS'].includes(String(z['campagne_statut']))) {
        throw new ErreurMetier('CAMPAGNE_STATUT_INCOMPATIBLE', 'Campagne non ouverte.');
      }
      const biens = await client.query(
        `SELECT bien_id, code_bien, code_etiquette, libelle, statut_bien, localisation_id, zone_id, categorie_id
         FROM inventaire.instantane_theorique
         WHERE campagne_id = $1 AND (zone_id = $2 OR localisation_id IN (
           SELECT localisation_id FROM inventaire.zone_localisation WHERE zone_id = $2
         ))
         LIMIT 50000`,
        [z['campagne_id'], zoneId],
      );
      const biensAttendus: ElementInstantane[] = biens.rows.map((r) => {
        const row = r as Record<string, unknown>;
        return {
          bienId: String(row['bien_id']),
          codeBien: String(row['code_bien']),
          libelle: String(row['libelle']),
          statut: row['statut_bien'] as ElementInstantane['statut'],
          ...(row['code_etiquette'] != null ? { identifiantEtiquette: String(row['code_etiquette']) } : {}),
          ...(row['categorie_id'] != null ? { categorieId: String(row['categorie_id']) } : {}),
          localisationId: row['localisation_id'] != null ? String(row['localisation_id']) : null,
          zoneId: row['zone_id'] != null ? String(row['zone_id']) : zoneId,
        };
      });
      const locs = await client.query(
        `SELECT l.*
         FROM inventaire.zone_localisation zl
         JOIN referentiel.localisation l ON l.id = zl.localisation_id
         WHERE zl.zone_id = $1`,
        [zoneId],
      );
      const locaux: Localisation[] = locs.rows.map((r) => {
        const row = r as Record<string, unknown>;
        return {
          id: String(row['id']),
          code: String(row['code']),
          libelle: String(row['libelle']),
          niveau: (row['niveau'] as Localisation['niveau']) ?? 'LOCAL',
          statut: (row['statut'] as Localisation['statut']) ?? 'ACTIF',
          version: Number(row['version'] ?? 1),
        };
      });
      const maintenant = new Date();
      const expire = new Date(maintenant.getTime() + 5 * 24 * 60 * 60 * 1000);
      const versionPaquet = Number(z['version'] ?? 1);
      return {
        campagneId: String(z['campagne_id']),
        zoneId,
        versionPaquet,
        genereLe: maintenant.toISOString(),
        expireLe: expire.toISOString(),
        numeroComptage: 1,
        biensAttendus,
        locaux,
        empreinte: createHash('sha256')
          .update(JSON.stringify({ zoneId, versionPaquet, n: biensAttendus.length }))
          .digest('hex'),
      };
    });
  }

  private async assurerCampagne(
    client: PoolClient,
    entiteId: string,
    id: string,
  ): Promise<Record<string, unknown>> {
    const r = await client.query(`SELECT * FROM inventaire.campagne WHERE entite_id = $1 AND id = $2`, [
      entiteId,
      id,
    ]);
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Campagne introuvable.');
    return r.rows[0] as Record<string, unknown>;
  }

  private async mapZone(client: PoolClient, r: Record<string, unknown>): Promise<ZoneInventaire> {
    const id = String(r['id']);
    const campagneId = String(r['campagne_id']);
    const locs = await client.query<{ localisation_id: string }>(
      `SELECT localisation_id FROM inventaire.zone_localisation WHERE zone_id = $1`,
      [id],
    );
    const equipe = await client.query<{
      utilisateur_id: string;
      chef: boolean;
      agent_id: string | null;
    }>(
      `SELECT m.utilisateur_id, m.chef, u.agent_id
       FROM inventaire.membre_equipe m
       JOIN inventaire.comptage_zone c ON c.equipe_id = m.equipe_id AND c.zone_id = $1 AND c.numero_passage = 1
       LEFT JOIN identite.utilisateur u ON u.id = m.utilisateur_id`,
      [id],
    );
    const comptes = await client.query<{ nb_biens: string; nb_constats: string }>(
      `SELECT
         (SELECT count(*)::text FROM inventaire.instantane_theorique
          WHERE campagne_id = $1 AND (zone_id = $2 OR localisation_id IN (
            SELECT localisation_id FROM inventaire.zone_localisation WHERE zone_id = $2
          ))) AS nb_biens,
         (SELECT count(*)::text FROM inventaire.constat WHERE zone_id = $2) AS nb_constats`,
      [campagneId, id],
    );
    const chef = equipe.rows.find((m) => m.chef)?.agent_id;
    const inventoristes = equipe.rows
      .filter((m) => !m.chef)
      .map((m) => m.agent_id)
      .filter(Boolean) as string[];
    return {
      id,
      campagneId,
      code: String(r['code']),
      libelle: String(r['libelle']),
      localisationIds: locs.rows.map((l) => l.localisation_id),
      equipe: {
        chefEquipeAgentId: chef ?? inventoristes[0] ?? '00000000-0000-0000-0000-000000000000',
        inventoristeAgentIds: inventoristes.length ? inventoristes : chef ? [chef] : [],
      },
      statut: r['statut'] as ZoneInventaire['statut'],
      motifRetrait: r['motif_retrait'] != null ? String(r['motif_retrait']) : null,
      nombreBiensAttendus: Number(comptes.rows[0]?.nb_biens ?? 0),
      nombreConstats: Number(comptes.rows[0]?.nb_constats ?? 0),
      versionPaquet: Number(r['version'] ?? 1),
      version: Number(r['version'] ?? 1),
      ...(r['cree_le'] instanceof Date ? { creeLe: r['cree_le'].toISOString() } : {}),
      ...(r['cree_par'] ? { creePar: String(r['cree_par']) } : {}),
    };
  }

  private async mapTache(client: PoolClient, id: string): Promise<TacheAsynchrone> {
    const r = await client.query(
      `SELECT id, entite_id, type_tache, parametres, statut, progression, resultat,
              demande_par, demande_le, demarre_le, termine_le
       FROM socle.tache_asynchrone WHERE id = $1`,
      [id],
    );
    const row = r.rows[0]!;
    const statutMap: Record<string, TacheAsynchrone['statut']> = {
      EN_ATTENTE: 'EN_ATTENTE',
      EN_COURS: 'EN_COURS',
      TERMINEE: 'TERMINEE',
      EN_ECHEC: 'ECHOUEE',
      ANNULEE: 'ANNULEE',
    };
    return {
      id: String(row['id']),
      type: 'RAPPROCHEMENT_INVENTAIRE',
      statut: statutMap[String(row['statut'])] ?? 'EN_ATTENTE',
      progression: Number(row['progression'] ?? 0),
      message: 'Ouverture de campagne',
      entiteId: String(row['entite_id']),
      demandeurId: String(row['demande_par']),
      creeLe: row['demande_le'] instanceof Date ? row['demande_le'].toISOString() : String(row['demande_le']),
      debuteLe: row['demarre_le'] instanceof Date ? row['demarre_le'].toISOString() : null,
      termineLe: row['termine_le'] instanceof Date ? row['termine_le'].toISOString() : null,
      ...(row['resultat'] ? { resultat: row['resultat'] as Record<string, unknown> } : {}),
    };
  }

  private async insererPerimetre(
    client: PoolClient,
    entiteId: string,
    campagneId: string,
    perimetre: PerimetreCampagne,
    utilisateurId: string,
  ): Promise<void> {
    const lots: { type: string; ids?: string[] }[] = [
      { type: 'SITE', ids: perimetre.siteIds },
      { type: 'LOCALISATION', ids: perimetre.localisationIds },
      { type: 'STRUCTURE', ids: perimetre.structureIds },
      { type: 'CATEGORIE', ids: perimetre.categorieIds },
    ];
    for (const lot of lots) {
      for (const elementId of lot.ids ?? []) {
        await client.query(
          `INSERT INTO inventaire.perimetre_campagne
             (id, entite_id, campagne_id, type_element, element_id, cree_par)
           VALUES ($1,$2,$3,$4,$5,$6)
           ON CONFLICT DO NOTHING`,
          [randomUUID(), entiteId, campagneId, lot.type, elementId, utilisateurId],
        );
      }
    }
  }

  private async vue(client: PoolClient, entiteId: string, id: string): Promise<CampagneInventaire> {
    const r = await client.query(`SELECT * FROM inventaire.campagne WHERE entite_id = $1 AND id = $2`, [
      entiteId,
      id,
    ]);
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Campagne introuvable.');
    return this.mapCampagne(client, r.rows[0]!);
  }

  private async mapCampagne(client: PoolClient, r: Record<string, unknown>): Promise<CampagneInventaire> {
    const id = String(r['id']);
    const peri = await client.query<{ type_element: string; element_id: string }>(
      `SELECT type_element, element_id FROM inventaire.perimetre_campagne WHERE campagne_id = $1`,
      [id],
    );
    const perimetre: PerimetreCampagne = {};
    for (const p of peri.rows) {
      const cle =
        p.type_element === 'SITE'
          ? 'siteIds'
          : p.type_element === 'LOCALISATION'
            ? 'localisationIds'
            : p.type_element === 'STRUCTURE'
              ? 'structureIds'
              : 'categorieIds';
      const liste = (perimetre[cle] as string[] | undefined) ?? [];
      liste.push(p.element_id);
      perimetre[cle] = liste;
    }
    const membres = await client.query<{ agent_id: string; role: string }>(
      `SELECT agent_id, role FROM inventaire.membre_commission WHERE campagne_id = $1`,
      [id],
    );
    const zones = await client.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM inventaire.zone WHERE campagne_id = $1`,
      [id],
    );
    const statutDb = String(r['statut']);
    const statutApi =
      statutDb === 'OUVERTURE_EN_COURS' ? 'PREPARATION' : (statutDb as CampagneInventaire['statut']);
    return {
      id,
      entiteId: String(r['entite_id']),
      code: String(r['code'] ?? ''),
      libelle: String(r['libelle']),
      typeCampagne: r['type_campagne'] as CampagneInventaire['typeCampagne'],
      perimetre,
      modeComptage: r['mode_comptage'] as 'SIMPLE' | 'DOUBLE',
      politiqueMouvements: String(r['mode_mouvements']) === 'SIGNALER' ? 'AVERTIR' : 'BLOQUER',
      dateDebutPrevue: jour(r['date_debut']),
      dateFinPrevue: jour(r['date_fin']),
      statut: statutApi,
      nombreBiensAttendus: r['nb_biens_theoriques'] != null ? Number(r['nb_biens_theoriques']) : 0,
      nombreZones: Number(zones.rows[0]?.n ?? 0),
      membresCommission: membres.rows.map((m) => ({
        agentId: m.agent_id,
        role: (m.role === 'RAPPORTEUR' ? 'SECRETAIRE' : m.role === 'PRESIDENT' ? 'PRESIDENT' : 'MEMBRE') as
          'PRESIDENT' | 'MEMBRE' | 'SECRETAIRE',
      })),
      version: Number(r['version'] ?? 0),
      ...(r['ouvert_le'] instanceof Date
        ? { dateOuverture: r['ouvert_le'].toISOString() }
        : { dateOuverture: null }),
      ...(r['cloture_le'] instanceof Date
        ? { dateCloture: r['cloture_le'].toISOString() }
        : { dateCloture: null }),
      ...(r['cree_le'] instanceof Date ? { creeLe: r['cree_le'].toISOString() } : {}),
    };
  }
}
