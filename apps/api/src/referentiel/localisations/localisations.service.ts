import { randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import type {
  CreationLocalisation,
  Localisation,
  ModificationLocalisation,
  PageLocalisation,
} from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { type ContexteTrace, JournalService } from '../../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../../socle/base-de-donnees.service.js';
import { pdfEtiquettesLocaux } from './etiquettes-pdf.js';

type Niveau = 'PAYS' | 'REGION' | 'VILLE' | 'SITE' | 'BATIMENT' | 'ETAGE' | 'LOCAL';

const PARENTS_AUTORISES: Record<Exclude<Niveau, 'PAYS'>, readonly Niveau[]> = {
  REGION: ['PAYS'],
  VILLE: ['REGION', 'PAYS'],
  SITE: ['VILLE', 'REGION', 'PAYS'],
  BATIMENT: ['SITE'],
  ETAGE: ['BATIMENT', 'SITE'],
  LOCAL: ['ETAGE', 'BATIMENT', 'SITE'],
};

interface LigneLocalisation {
  id: string;
  entite_id: string;
  parent_id: string | null;
  site_id: string | null;
  code: string;
  libelle: string;
  niveau: Niveau;
  type_site: string | null;
  adresse: string | null;
  latitude: string | null;
  longitude: string | null;
  superficie_m2: string | null;
  responsable_agent_id: string | null;
  identifiant_qr: string | null;
  statut: 'ACTIF' | 'INACTIF';
  version: number;
  cree_le: Date;
  cree_par: string;
  modifie_le: Date | null;
  modifie_par: string | null;
}

const SELECT = `SELECT l.id, l.entite_id, l.parent_id, l.site_id, l.code, l.libelle, l.niveau,
       t.code AS type_site, l.adresse, l.latitude::text, l.longitude::text, l.superficie_m2::text,
       l.responsable_agent_id, l.identifiant_qr, l.statut, l.version,
       l.cree_le, l.cree_par, l.modifie_le, l.modifie_par
FROM referentiel.localisation l
LEFT JOIN referentiel.valeur_referentiel t ON t.id = l.type_localisation_id`;

/** Localisations géographiques et QR de local (US-011). */
@Injectable()
export class LocalisationsService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
  ) {}

  async lister(
    entiteId: string,
    filtres: {
      page: number;
      taille: number;
      q?: string;
      statut?: string;
      parentId?: string;
      niveau?: string;
    },
  ): Promise<PageLocalisation> {
    return this.base.avecEntites([entiteId], async (client) => {
      const clauses = ['l.entite_id = $1'];
      const valeurs: unknown[] = [entiteId];
      if (filtres.statut) {
        valeurs.push(filtres.statut);
        clauses.push(`l.statut = $${valeurs.length}`);
      }
      if (filtres.parentId) {
        valeurs.push(filtres.parentId);
        clauses.push(`l.parent_id = $${valeurs.length}`);
      }
      if (filtres.niveau) {
        valeurs.push(filtres.niveau);
        clauses.push(`l.niveau = $${valeurs.length}`);
      }
      if (filtres.q) {
        valeurs.push(`%${filtres.q}%`);
        clauses.push(`(l.code ILIKE $${valeurs.length} OR l.libelle ILIKE $${valeurs.length})`);
      }
      const ou = clauses.join(' AND ');
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM referentiel.localisation l WHERE ${ou}`,
        valeurs,
      );
      valeurs.push(filtres.taille, (filtres.page - 1) * filtres.taille);
      const lignes = await client.query<LigneLocalisation>(
        `${SELECT} WHERE ${ou} ORDER BY l.code LIMIT $${valeurs.length - 1} OFFSET $${valeurs.length}`,
        valeurs,
      );
      return {
        donnees: await Promise.all(lignes.rows.map((l) => this.versLocalisation(client, l))),
        page: filtres.page,
        taille: filtres.taille,
        total: Number(total.rows[0]?.n ?? 0),
      };
    });
  }

  async lire(entiteId: string, id: string): Promise<Localisation> {
    return this.base.avecEntites([entiteId], async (client) =>
      this.versLocalisation(client, await this.charger(client, entiteId, id)),
    );
  }

  async creer(
    entiteId: string,
    utilisateurId: string,
    corps: CreationLocalisation,
    contexte: ContexteTrace,
  ): Promise<Localisation> {
    return this.base.avecEntites([entiteId], async (client) => {
      this.controlerCoordonnees(corps.latitude, corps.longitude);
      const parent = corps.parentId ? await this.charger(client, entiteId, corps.parentId) : null;
      this.controlerParente(corps.niveau, parent);
      if (corps.niveau === 'SITE' && !corps.typeSite) {
        throw new ErreurMetier('REQUETE_INVALIDE', 'Le type de site est obligatoire.');
      }
      const typeId = corps.typeSite ? await this.typeSiteId(client, corps.typeSite) : null;
      const siteId = await this.resoudreSiteId(client, corps.niveau, parent);
      const qr =
        corps.niveau === 'LOCAL'
          ? `LOC-${randomUUID().replaceAll('-', '').slice(0, 16).toUpperCase()}`
          : null;
      let creee: LigneLocalisation;
      try {
        const resultat = await client.query<{ id: string }>(
          `INSERT INTO referentiel.localisation
             (entite_id, parent_id, site_id, code, libelle, niveau, type_localisation_id, adresse,
              latitude, longitude, superficie_m2, responsable_agent_id, identifiant_qr, cree_par)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
           RETURNING id`,
          [
            entiteId,
            parent?.id ?? null,
            siteId,
            corps.code.trim(),
            corps.libelle.trim(),
            corps.niveau,
            typeId,
            corps.adresse ?? null,
            corps.latitude ?? null,
            corps.longitude ?? null,
            corps.superficieM2 ?? null,
            corps.responsableSiteAgentId ?? null,
            qr,
            utilisateurId,
          ],
        );
        const id = resultat.rows[0]!.id;
        if (corps.niveau === 'SITE') {
          await client.query(`UPDATE referentiel.localisation SET site_id = id WHERE id = $1`, [id]);
        }
        creee = await this.charger(client, entiteId, id);
      } catch (erreur) {
        if (erreur instanceof Error && 'code' in erreur && erreur.code === '23505') {
          throw new ErreurMetier('DOUBLON', 'Ce code est déjà utilisé dans l’entité.');
        }
        throw erreur;
      }
      const localisation = await this.versLocalisation(client, creee);
      await this.journal.insererCreation(
        client,
        entiteId,
        utilisateurId,
        'localisation',
        creee.id,
        localisation,
        contexte,
      );
      return localisation;
    });
  }

  async modifier(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    patch: ModificationLocalisation,
    contexte: ContexteTrace,
  ): Promise<Localisation> {
    return this.base.avecEntites([entiteId], async (client) => {
      this.controlerCoordonnees(patch.latitude, patch.longitude);
      const avant = await this.verrouiller(client, entiteId, id, versionAttendue);
      const typeId =
        patch.typeSite === undefined
          ? undefined
          : patch.typeSite
            ? await this.typeSiteId(client, patch.typeSite)
            : null;
      if (avant.niveau === 'SITE' && typeId === null) {
        throw new ErreurMetier('REQUETE_INVALIDE', 'Le type de site est obligatoire.');
      }
      await client.query(
        `UPDATE referentiel.localisation SET
           libelle = coalesce($2, libelle),
           type_localisation_id = CASE WHEN $3::boolean THEN $4::uuid ELSE type_localisation_id END,
           adresse = coalesce($5, adresse),
           latitude = CASE WHEN $6::boolean THEN $7::numeric ELSE latitude END,
           longitude = CASE WHEN $8::boolean THEN $9::numeric ELSE longitude END,
           superficie_m2 = CASE WHEN $10::boolean THEN $11::numeric ELSE superficie_m2 END,
           responsable_agent_id = CASE WHEN $12::boolean THEN $13::uuid ELSE responsable_agent_id END,
           modifie_le = clock_timestamp(), modifie_par = $14, version = version + 1
         WHERE id = $1`,
        [
          id,
          patch.libelle?.trim() ?? null,
          typeId !== undefined,
          typeId ?? null,
          patch.adresse ?? null,
          patch.latitude !== undefined,
          patch.latitude ?? null,
          patch.longitude !== undefined,
          patch.longitude ?? null,
          patch.superficieM2 !== undefined,
          patch.superficieM2 ?? null,
          patch.responsableSiteAgentId !== undefined,
          patch.responsableSiteAgentId ?? null,
          utilisateurId,
        ],
      );
      const apres = await this.charger(client, entiteId, id);
      const avantDto = await this.versLocalisation(client, avant);
      const apresDto = await this.versLocalisation(client, apres);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'localisation',
        id,
        avantDto,
        apresDto,
        contexte,
      );
      return apresDto;
    });
  }

  async desactiver(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    dateEffet: string,
    motif: string,
    contexte: ContexteTrace,
  ): Promise<Localisation> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouiller(client, entiteId, id, versionAttendue);
      if (avant.statut === 'INACTIF') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Cette localisation est déjà inactive.');
      }
      const enfants = await client.query<{ code: string }>(
        `SELECT code FROM referentiel.localisation WHERE parent_id = $1 AND statut = 'ACTIF' ORDER BY code`,
        [id],
      );
      if (enfants.rowCount) {
        throw new ErreurMetier(
          'TRANSITION_INTERDITE',
          `Désactivez d’abord les localisations filles : ${enfants.rows.map((e) => e.code).join(', ')}`,
          { regle: 'RG-T02' },
        );
      }
      await client.query(
        `UPDATE referentiel.localisation
         SET statut = 'INACTIF', modifie_le = clock_timestamp(), modifie_par = $2, version = version + 1
         WHERE id = $1`,
        [id, utilisateurId],
      );
      const apres = await this.charger(client, entiteId, id);
      const avantDto = await this.versLocalisation(client, avant);
      const apresDto = await this.versLocalisation(client, apres);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'localisation',
        id,
        avantDto,
        apresDto,
        contexte,
        motif,
      );
      void dateEffet;
      return apresDto;
    });
  }

  async etiquettes(
    entiteId: string,
    localisationIds: string[],
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<Buffer> {
    return this.base.avecEntites([entiteId], async (client) => {
      const locaux = await client.query<{
        id: string;
        code: string;
        libelle: string;
        identifiant_qr: string;
      }>(
        `WITH RECURSIVE arbre AS (
           SELECT id, code, libelle, niveau, identifiant_qr, parent_id
           FROM referentiel.localisation
           WHERE entite_id = $1 AND id = ANY($2::uuid[]) AND statut = 'ACTIF'
           UNION
           SELECT l.id, l.code, l.libelle, l.niveau, l.identifiant_qr, l.parent_id
           FROM referentiel.localisation l
           JOIN arbre a ON l.parent_id = a.id
           WHERE l.entite_id = $1 AND l.statut = 'ACTIF'
         )
         SELECT id, code, libelle, identifiant_qr
         FROM arbre
         WHERE niveau = 'LOCAL' AND identifiant_qr IS NOT NULL
         ORDER BY code`,
        [entiteId, localisationIds],
      );
      if (!locaux.rowCount) {
        throw new ErreurMetier('REQUETE_INVALIDE', 'Aucun local actif à étiqueter dans la sélection.');
      }
      await this.journal.insererCreation(
        client,
        entiteId,
        utilisateurId,
        'etiquettes_locaux',
        randomUUID(),
        { localisationIds, locaux: locaux.rows.map((l) => l.id) },
        contexte,
      );
      return pdfEtiquettesLocaux(
        locaux.rows.map((l) => ({ code: l.code, libelle: l.libelle, identifiantQr: l.identifiant_qr })),
      );
    });
  }

  private controlerCoordonnees(latitude?: number, longitude?: number): void {
    if (latitude !== undefined && (latitude < -90 || latitude > 90)) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'La latitude doit être comprise entre −90 et 90.');
    }
    if (longitude !== undefined && (longitude < -180 || longitude > 180)) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'La longitude doit être comprise entre −180 et 180.');
    }
  }

  private controlerParente(niveau: Niveau, parent: LigneLocalisation | null): void {
    if (niveau === 'PAYS') {
      if (parent) throw new ErreurMetier('REQUETE_INVALIDE', 'Un pays n’a pas de parent.');
      return;
    }
    if (!parent) throw new ErreurMetier('REQUETE_INVALIDE', 'Le parent est obligatoire pour ce niveau.');
    if (parent.statut !== 'ACTIF') throw new ErreurMetier('REQUETE_INVALIDE', 'Le parent doit être actif.');
    if (!PARENTS_AUTORISES[niveau].includes(parent.niveau)) {
      throw new ErreurMetier('REQUETE_INVALIDE', `Niveau parent incompatible avec ${niveau}.`);
    }
  }

  private async resoudreSiteId(
    client: PoolClient,
    niveau: Niveau,
    parent: LigneLocalisation | null,
  ): Promise<string | null> {
    if (niveau === 'SITE') return null;
    if (!parent) return null;
    if (parent.niveau === 'SITE') return parent.id;
    return parent.site_id;
  }

  private async typeSiteId(client: PoolClient, code: string): Promise<string> {
    const lignes = await client.query<{ id: string }>(
      `SELECT id FROM referentiel.valeur_referentiel
       WHERE type_referentiel = 'TYPE_LOCALISATION' AND code = $1 AND actif
         AND (entite_id IS NULL OR entite_id = ANY(string_to_array(current_setting('sigp.entites', true), ',')::uuid[]))
       ORDER BY entite_id NULLS FIRST
       LIMIT 1`,
      [code],
    );
    const id = lignes.rows[0]?.id;
    if (!id) throw new ErreurMetier('REQUETE_INVALIDE', `Type de site « ${code} » inconnu.`);
    return id;
  }

  private async verrouiller(
    client: PoolClient,
    entiteId: string,
    id: string,
    versionAttendue: number,
  ): Promise<LigneLocalisation> {
    const ligne = await this.charger(client, entiteId, id, true);
    if (ligne.version !== versionAttendue) {
      throw new ErreurMetier('VERSION_PERIMEE', 'Cet élément a été modifié entre-temps. Rechargez-le.');
    }
    return ligne;
  }

  private async charger(
    client: PoolClient,
    entiteId: string,
    id: string,
    pourMiseAJour = false,
  ): Promise<LigneLocalisation> {
    const resultat = await client.query<LigneLocalisation>(
      `${SELECT} WHERE l.id = $1 AND l.entite_id = $2${pourMiseAJour ? ' FOR UPDATE OF l' : ''}`,
      [id, entiteId],
    );
    const ligne = resultat.rows[0];
    if (!ligne) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Localisation introuvable.');
    return ligne;
  }

  private async versLocalisation(client: PoolClient, ligne: LigneLocalisation): Promise<Localisation> {
    const cheminRows =
      ligne.parent_id === null
        ? []
        : (
            await client.query<{ id: string; code: string; libelle: string }>(
              `WITH RECURSIVE ascendants AS (
                 SELECT id, parent_id, code, libelle, 1 AS rang FROM referentiel.localisation WHERE id = $1
                 UNION ALL
                 SELECT l.id, l.parent_id, l.code, l.libelle, a.rang + 1
                 FROM referentiel.localisation l JOIN ascendants a ON l.id = a.parent_id
               )
               SELECT id, code, libelle FROM ascendants ORDER BY rang DESC`,
              [ligne.parent_id],
            )
          ).rows;
    return {
      id: ligne.id,
      entiteId: ligne.entite_id,
      code: ligne.code,
      libelle: ligne.libelle,
      niveau: ligne.niveau,
      ...(ligne.type_site ? { typeSite: ligne.type_site } : {}),
      parentId: ligne.parent_id,
      ...(ligne.adresse ? { adresse: ligne.adresse } : {}),
      ...(ligne.latitude !== null ? { latitude: Number(ligne.latitude) } : {}),
      ...(ligne.longitude !== null ? { longitude: Number(ligne.longitude) } : {}),
      ...(ligne.superficie_m2 !== null ? { superficieM2: Number(ligne.superficie_m2) } : {}),
      responsableSiteAgentId: ligne.responsable_agent_id,
      ...(ligne.identifiant_qr ? { identifiantQrLocal: ligne.identifiant_qr } : {}),
      chemin: cheminRows,
      statut: ligne.statut,
      version: ligne.version,
      creeLe: ligne.cree_le.toISOString(),
      creePar: ligne.cree_par,
      ...(ligne.modifie_le ? { modifieLe: ligne.modifie_le.toISOString() } : {}),
      ...(ligne.modifie_par ? { modifiePar: ligne.modifie_par } : {}),
    };
  }
}
