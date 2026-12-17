import { Inject, Injectable } from '@nestjs/common';
import type { Agent, CreationAgent, DepartAgent, PageAgent } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { type ContexteTrace, JournalService } from '../../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../../socle/base-de-donnees.service.js';
import { prochainMatricule } from './matricule.js';

interface LigneAgent {
  id: string;
  entite_id: string;
  matricule: string;
  nom: string;
  prenoms: string;
  structure_id: string;
  fonction: string | null;
  email_professionnel: string | null;
  telephone_professionnel: string | null;
  statut: 'ACTIF' | 'EN_MISSION' | 'PARTI';
  date_depart: string | null;
  anonymise_le: Date | null;
  version: number;
  cree_le: Date;
  cree_par: string;
  modifie_le: Date | null;
  modifie_par: string | null;
  utilisateur_id: string | null;
}

const SELECT = `SELECT a.id, a.entite_id, a.matricule, a.nom, a.prenoms, a.structure_id, a.fonction,
       a.email_professionnel, a.telephone_professionnel, a.statut, a.date_depart::text,
       a.anonymise_le, a.version, a.cree_le, a.cree_par, a.modifie_le, a.modifie_par,
       u.id AS utilisateur_id
FROM referentiel.agent a
LEFT JOIN identite.utilisateur u ON u.agent_id = a.id AND u.statut = 'ACTIF'`;

/** Agents du personnel (US-017, RG-ADM-01). */
@Injectable()
export class AgentsService {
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
      structureId?: string;
      avecCompte?: boolean;
    },
  ): Promise<PageAgent> {
    return this.base.avecEntites([entiteId], async (client) => {
      const clauses = ['a.entite_id = $1'];
      const valeurs: unknown[] = [entiteId];
      if (filtres.statut) {
        valeurs.push(filtres.statut);
        clauses.push(`a.statut = $${valeurs.length}`);
      }
      if (filtres.structureId) {
        valeurs.push(filtres.structureId);
        clauses.push(`a.structure_id = $${valeurs.length}`);
      }
      if (filtres.avecCompte === true) clauses.push('u.id IS NOT NULL');
      if (filtres.avecCompte === false) clauses.push('u.id IS NULL');
      if (filtres.q) {
        valeurs.push(`%${filtres.q}%`);
        clauses.push(
          `(a.matricule ILIKE $${valeurs.length} OR a.nom ILIKE $${valeurs.length} OR a.prenoms ILIKE $${valeurs.length})`,
        );
      }
      const where = clauses.join(' AND ');
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM referentiel.agent a
         LEFT JOIN identite.utilisateur u ON u.agent_id = a.id AND u.statut = 'ACTIF'
         WHERE ${where}`,
        valeurs,
      );
      valeurs.push(filtres.taille, (filtres.page - 1) * filtres.taille);
      const lignes = await client.query<LigneAgent>(
        `${SELECT} WHERE ${where} ORDER BY a.nom, a.prenoms
         LIMIT $${valeurs.length - 1} OFFSET $${valeurs.length}`,
        valeurs,
      );
      return {
        donnees: lignes.rows.map(versAgent),
        page: filtres.page,
        taille: filtres.taille,
        total: Number(total.rows[0]?.n ?? 0),
      };
    });
  }

  async lire(entiteId: string, id: string): Promise<Agent> {
    return this.base.avecEntites([entiteId], async (client) =>
      versAgent(await this.charger(client, entiteId, id)),
    );
  }

  async creer(
    entiteId: string,
    utilisateurId: string,
    corps: CreationAgent,
    contexte: ContexteTrace,
  ): Promise<Agent> {
    return this.base.avecEntites([entiteId], async (client) => {
      await this.assurerStructure(client, entiteId, corps.structureId);
      let creee: LigneAgent;
      try {
        const r = await client.query<LigneAgent>(
          `WITH ins AS (
             INSERT INTO referentiel.agent
               (entite_id, matricule, nom, prenoms, structure_id, fonction, email_professionnel, telephone_professionnel, cree_par)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *
           )
           SELECT i.id, i.entite_id, i.matricule, i.nom, i.prenoms, i.structure_id, i.fonction,
                  i.email_professionnel, i.telephone_professionnel, i.statut, i.date_depart::text,
                  i.anonymise_le, i.version, i.cree_le, i.cree_par, i.modifie_le, i.modifie_par,
                  NULL::uuid AS utilisateur_id
           FROM ins i`,
          [
            entiteId,
            corps.matricule?.trim().slice(0, 30) || (await prochainMatricule(client, entiteId)),
            corps.nom.trim().slice(0, 100),
            corps.prenoms.trim().slice(0, 150),
            corps.structureId,
            corps.fonction?.trim().slice(0, 150) || null,
            corps.emailProfessionnel?.trim() || null,
            corps.telephoneProfessionnel?.trim().slice(0, 30) || null,
            utilisateurId,
          ],
        );
        creee = r.rows[0]!;
      } catch (erreur) {
        if (erreur instanceof Error && 'code' in erreur && erreur.code === '23505') {
          throw new ErreurMetier('DOUBLON', 'Ce matricule existe déjà.');
        }
        throw erreur;
      }
      const dto = versAgent(creee);
      await this.journal.insererCreation(client, entiteId, utilisateurId, 'agent', creee.id, dto, contexte);
      return dto;
    });
  }

  async modifier(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    patch: CreationAgent,
    contexte: ContexteTrace,
  ): Promise<Agent> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouiller(client, entiteId, id, versionAttendue);
      if (avant.statut === 'PARTI') {
        throw new ErreurMetier('STATUT_NON_MODIFIABLE', 'Un agent parti ne peut plus être modifié.');
      }
      if (patch.structureId) await this.assurerStructure(client, entiteId, patch.structureId);
      try {
        await client.query(
          `UPDATE referentiel.agent SET
             nom = coalesce($2, nom),
             prenoms = coalesce($3, prenoms),
             structure_id = coalesce($4::uuid, structure_id),
             fonction = CASE WHEN $5::boolean THEN $6 ELSE fonction END,
             email_professionnel = CASE WHEN $7::boolean THEN $8 ELSE email_professionnel END,
             telephone_professionnel = CASE WHEN $9::boolean THEN $10 ELSE telephone_professionnel END,
             modifie_le = clock_timestamp(), modifie_par = $11, version = version + 1
           WHERE id = $1`,
          [
            id,
            patch.nom?.trim().slice(0, 100) ?? null,
            patch.prenoms?.trim().slice(0, 150) ?? null,
            patch.structureId ?? null,
            patch.fonction !== undefined,
            patch.fonction?.trim().slice(0, 150) || null,
            patch.emailProfessionnel !== undefined,
            patch.emailProfessionnel?.trim() || null,
            patch.telephoneProfessionnel !== undefined,
            patch.telephoneProfessionnel?.trim().slice(0, 30) || null,
            utilisateurId,
          ],
        );
      } catch (erreur) {
        if (erreur instanceof Error && 'code' in erreur && erreur.code === '23505') {
          throw new ErreurMetier('DOUBLON', 'Ce matricule existe déjà.');
        }
        throw erreur;
      }
      const apres = await this.charger(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'agent',
        id,
        versAgent(avant),
        versAgent(apres),
        contexte,
      );
      return versAgent(apres);
    });
  }

  async depart(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    corps: DepartAgent,
    contexte: ContexteTrace,
  ): Promise<Agent> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouiller(client, entiteId, id, versionAttendue);
      if (avant.statut === 'PARTI') {
        throw new ErreurMetier('STATUT_NON_MODIFIABLE', 'Le départ de cet agent est déjà enregistré.');
      }
      const biens = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM patrimoine.bien
         WHERE entite_id = $1 AND detenteur_agent_id = $2 AND statut NOT IN ('SORTI', 'REFORME')`,
        [entiteId, id],
      );
      const nombre = Number(biens.rows[0]?.n ?? 0);
      if (nombre > 0) {
        // Ouverture automatique de restitution : US-042 (mouvements) — refus explicite en attendant.
        throw new ErreurMetier(
          'STATUT_NON_MODIFIABLE',
          `L’agent détient encore ${nombre} bien(s) : une restitution doit être ouverte (US-042).`,
          { complements: { nombreBiens: nombre }, regle: 'RG-MVT-04' },
        );
      }
      await client.query(
        `UPDATE referentiel.agent SET
           statut = 'PARTI', date_depart = $2::date,
           modifie_le = clock_timestamp(), modifie_par = $3, version = version + 1
         WHERE id = $1`,
        [id, corps.dateDepart, utilisateurId],
      );
      const apres = await this.charger(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'agent',
        id,
        versAgent(avant),
        versAgent(apres),
        contexte,
        corps.motif,
      );
      return versAgent(apres);
    });
  }

  private async assurerStructure(client: PoolClient, entiteId: string, structureId: string): Promise<void> {
    const r = await client.query(
      `SELECT 1 FROM referentiel.structure WHERE id = $1 AND entite_id = $2 AND statut = 'ACTIF'`,
      [structureId, entiteId],
    );
    if (!r.rowCount) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Structure introuvable ou inactive.');
  }

  private async verrouiller(
    client: PoolClient,
    entiteId: string,
    id: string,
    version: number,
  ): Promise<LigneAgent> {
    const ligne = await this.charger(client, entiteId, id, true);
    if (ligne.version !== version) {
      throw new ErreurMetier('VERSION_PERIMEE', 'Cet élément a été modifié entre-temps. Rechargez-le.');
    }
    return ligne;
  }

  private async charger(
    client: PoolClient,
    entiteId: string,
    id: string,
    pourMiseAJour = false,
  ): Promise<LigneAgent> {
    const r = await client.query<LigneAgent>(
      `${SELECT} WHERE a.id = $1 AND a.entite_id = $2${pourMiseAJour ? ' FOR UPDATE OF a' : ''}`,
      [id, entiteId],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Agent introuvable.');
    return r.rows[0];
  }
}

function versAgent(ligne: LigneAgent): Agent {
  return {
    id: ligne.id,
    entiteId: ligne.entite_id,
    matricule: ligne.matricule,
    nom: ligne.nom,
    prenoms: ligne.prenoms,
    structureId: ligne.structure_id,
    ...(ligne.fonction ? { fonction: ligne.fonction } : {}),
    ...(ligne.email_professionnel ? { emailProfessionnel: ligne.email_professionnel } : {}),
    ...(ligne.telephone_professionnel ? { telephoneProfessionnel: ligne.telephone_professionnel } : {}),
    statut: ligne.statut,
    dateDepart: ligne.date_depart,
    utilisateurId: ligne.utilisateur_id,
    anonymise: Boolean(ligne.anonymise_le),
    version: ligne.version,
    creeLe: ligne.cree_le.toISOString(),
    creePar: ligne.cree_par,
    ...(ligne.modifie_le ? { modifieLe: ligne.modifie_le.toISOString() } : {}),
    ...(ligne.modifie_par ? { modifiePar: ligne.modifie_par } : {}),
  };
}
