import { Inject, Injectable } from '@nestjs/common';
import type { CreationModele, DemandeFusion, Modele, PageModele } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { type ContexteTrace, JournalService } from '../../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../../socle/base-de-donnees.service.js';

interface LigneModele {
  id: string;
  groupe_id: string;
  marque_id: string;
  libelle: string;
  caracteristiques: unknown;
  statut: 'ACTIF' | 'INACTIF';
  version: number;
  cree_le: Date;
  cree_par: string;
  modifie_le: Date | null;
  modifie_par: string | null;
}

const SELECT = `SELECT id, groupe_id, marque_id, libelle, caracteristiques, statut, version,
       cree_le, cree_par, modifie_le, modifie_par
FROM referentiel.modele`;

/** Modèles rattachés à une marque (US-014). */
@Injectable()
export class ModelesService {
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
      marqueId?: string;
      categorieId?: string;
    },
  ): Promise<PageModele> {
    return this.base.avecEntites([entiteId], async (client) => {
      const groupeId = await this.groupeDe(client, entiteId);
      const clauses = ['m.groupe_id = $1'];
      const valeurs: unknown[] = [groupeId];
      if (filtres.statut) {
        valeurs.push(filtres.statut);
        clauses.push(`m.statut = $${valeurs.length}`);
      }
      if (filtres.marqueId) {
        valeurs.push(filtres.marqueId);
        clauses.push(`m.marque_id = $${valeurs.length}`);
      }
      if (filtres.q) {
        valeurs.push(`%${filtres.q}%`);
        clauses.push(`m.libelle ILIKE $${valeurs.length}`);
      }
      if (filtres.categorieId) {
        valeurs.push(filtres.categorieId);
        valeurs.push(entiteId);
        // Sans restriction = proposé pour toutes les catégories ; sinon filtre sur le lien.
        clauses.push(`(
          NOT EXISTS (SELECT 1 FROM referentiel.modele_categorie mc0 WHERE mc0.modele_id = m.id)
          OR EXISTS (
            SELECT 1 FROM referentiel.modele_categorie mc
            WHERE mc.modele_id = m.id AND mc.categorie_id = $${valeurs.length - 1} AND mc.entite_id = $${valeurs.length}
          )
        )`);
      }
      const where = clauses.join(' AND ');
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM referentiel.modele m WHERE ${where}`,
        valeurs,
      );
      valeurs.push(filtres.taille, (filtres.page - 1) * filtres.taille);
      const lignes = await client.query<LigneModele>(
        `SELECT m.id, m.groupe_id, m.marque_id, m.libelle, m.caracteristiques, m.statut, m.version,
                m.cree_le, m.cree_par, m.modifie_le, m.modifie_par
         FROM referentiel.modele m
         WHERE ${where} ORDER BY m.libelle LIMIT $${valeurs.length - 1} OFFSET $${valeurs.length}`,
        valeurs,
      );
      const donnees: Modele[] = [];
      for (const ligne of lignes.rows) {
        donnees.push(await this.versModele(client, ligne));
      }
      return { donnees, page: filtres.page, taille: filtres.taille, total: Number(total.rows[0]?.n ?? 0) };
    });
  }

  async lire(entiteId: string, id: string): Promise<Modele> {
    return this.base.avecEntites([entiteId], async (client) =>
      this.versModele(client, await this.charger(client, entiteId, id)),
    );
  }

  async creer(
    entiteId: string,
    utilisateurId: string,
    corps: CreationModele,
    contexte: ContexteTrace,
  ): Promise<Modele> {
    return this.base.avecEntites([entiteId], async (client) => {
      const groupeId = await this.groupeDe(client, entiteId);
      await this.assurerMarque(client, groupeId, corps.marqueId);
      let creee: LigneModele;
      try {
        const r = await client.query<LigneModele>(
          `INSERT INTO referentiel.modele (groupe_id, marque_id, libelle, caracteristiques, cree_par)
           VALUES ($1, $2, $3, $4::jsonb, $5) RETURNING *`,
          [
            groupeId,
            corps.marqueId,
            corps.libelle.trim().slice(0, 100),
            JSON.stringify(corps.caracteristiques ? { texte: corps.caracteristiques.slice(0, 2000) } : {}),
            utilisateurId,
          ],
        );
        creee = r.rows[0]!;
      } catch (erreur) {
        if (erreur instanceof Error && 'code' in erreur && erreur.code === '23505') {
          throw new ErreurMetier('DOUBLON', 'Ce modèle existe déjà pour cette marque.');
        }
        throw erreur;
      }
      if (corps.categorieIds?.length) {
        await this.remplacerCategories(client, entiteId, creee.id, corps.categorieIds, utilisateurId);
      }
      const dto = await this.versModele(client, creee);
      await this.journal.insererCreation(client, entiteId, utilisateurId, 'modele', creee.id, dto, contexte);
      return dto;
    });
  }

  async modifier(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    patch: CreationModele,
    contexte: ContexteTrace,
  ): Promise<Modele> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouiller(client, entiteId, id, versionAttendue);
      if (avant.statut !== 'ACTIF') {
        throw new ErreurMetier('STATUT_NON_MODIFIABLE', 'Un modèle inactif ne peut pas être modifié.');
      }
      if (patch.marqueId) await this.assurerMarque(client, avant.groupe_id, patch.marqueId);
      try {
        await client.query(
          `UPDATE referentiel.modele SET
             marque_id = coalesce($2::uuid, marque_id),
             libelle = coalesce($3, libelle),
             caracteristiques = CASE WHEN $4::boolean THEN $5::jsonb ELSE caracteristiques END,
             modifie_le = clock_timestamp(), modifie_par = $6, version = version + 1
           WHERE id = $1`,
          [
            id,
            patch.marqueId ?? null,
            patch.libelle?.trim().slice(0, 100) ?? null,
            patch.caracteristiques !== undefined,
            JSON.stringify(patch.caracteristiques ? { texte: patch.caracteristiques.slice(0, 2000) } : {}),
            utilisateurId,
          ],
        );
      } catch (erreur) {
        if (erreur instanceof Error && 'code' in erreur && erreur.code === '23505') {
          throw new ErreurMetier('DOUBLON', 'Ce modèle existe déjà pour cette marque.');
        }
        throw erreur;
      }
      if (patch.categorieIds) {
        await this.remplacerCategories(client, entiteId, id, patch.categorieIds, utilisateurId);
      }
      const apres = await this.charger(client, entiteId, id);
      const dtoAvant = await this.versModele(client, avant);
      const dtoApres = await this.versModele(client, apres);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'modele',
        id,
        dtoAvant,
        dtoApres,
        contexte,
      );
      return dtoApres;
    });
  }

  async desactiver(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    motif: string,
    contexte: ContexteTrace,
  ): Promise<Modele> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouiller(client, entiteId, id, versionAttendue);
      if (avant.statut !== 'ACTIF') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Ce modèle est déjà inactif.');
      }
      await client.query(
        `UPDATE referentiel.modele
         SET statut = 'INACTIF', modifie_le = clock_timestamp(), modifie_par = $2, version = version + 1
         WHERE id = $1`,
        [id, utilisateurId],
      );
      const apres = await this.charger(client, entiteId, id);
      const dtoAvant = await this.versModele(client, avant);
      const dtoApres = await this.versModele(client, apres);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'modele',
        id,
        dtoAvant,
        dtoApres,
        contexte,
        motif,
      );
      return dtoApres;
    });
  }

  async fusionner(
    entiteId: string,
    cibleId: string,
    versionAttendue: number,
    utilisateurId: string,
    demande: DemandeFusion,
    contexte: ContexteTrace,
  ): Promise<Modele> {
    return this.base.avecEntites([entiteId], async (client) => {
      const cible = await this.verrouiller(client, entiteId, cibleId, versionAttendue);
      if (cible.statut !== 'ACTIF') {
        throw new ErreurMetier('STATUT_NON_MODIFIABLE', 'La cible de fusion doit être active.');
      }
      const references: string[] = [];
      for (const doublonId of demande.doublonIds) {
        if (doublonId === cibleId) {
          throw new ErreurMetier('REQUETE_INVALIDE', 'Un doublon ne peut pas être la cible elle-même.');
        }
        const doublon = await this.charger(client, entiteId, doublonId, true);
        if (doublon.groupe_id !== cible.groupe_id) {
          throw new ErreurMetier(
            'REQUETE_INVALIDE',
            'Les modèles à fusionner doivent appartenir au même groupe.',
          );
        }
        const biens = await client.query(`UPDATE patrimoine.bien SET modele_id = $2 WHERE modele_id = $1`, [
          doublonId,
          cibleId,
        ]);
        if (biens.rowCount) references.push(`bien:${biens.rowCount}`);
        await client.query(`DELETE FROM referentiel.modele_categorie WHERE modele_id = $1`, [doublonId]);
        await client.query(
          `UPDATE referentiel.modele SET
             statut = 'INACTIF',
             libelle = left(libelle || ' [fusionné]', 100),
             modifie_le = clock_timestamp(), modifie_par = $2, version = version + 1
           WHERE id = $1`,
          [doublonId, utilisateurId],
        );
      }
      await client.query(
        `UPDATE referentiel.modele SET modifie_le = clock_timestamp(), modifie_par = $2, version = version + 1 WHERE id = $1`,
        [cibleId, utilisateurId],
      );
      const apres = await this.charger(client, entiteId, cibleId);
      const dto = await this.versModele(client, apres);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'modele',
        cibleId,
        await this.versModele(client, cible),
        { ...dto, referencesFusion: references },
        contexte,
        demande.motif,
      );
      return dto;
    });
  }

  private async remplacerCategories(
    client: PoolClient,
    entiteId: string,
    modeleId: string,
    categorieIds: string[],
    utilisateurId: string,
  ): Promise<void> {
    for (const categorieId of categorieIds) {
      const ok = await client.query(`SELECT 1 FROM referentiel.categorie WHERE id = $1 AND entite_id = $2`, [
        categorieId,
        entiteId,
      ]);
      if (!ok.rowCount)
        throw new ErreurMetier('RESSOURCE_INTROUVABLE', `Catégorie ${categorieId} introuvable.`);
    }
    await client.query(`DELETE FROM referentiel.modele_categorie WHERE modele_id = $1 AND entite_id = $2`, [
      modeleId,
      entiteId,
    ]);
    for (const categorieId of categorieIds) {
      await client.query(
        `INSERT INTO referentiel.modele_categorie (entite_id, modele_id, categorie_id, cree_par)
         VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
        [entiteId, modeleId, categorieId, utilisateurId],
      );
    }
  }

  private async assurerMarque(client: PoolClient, groupeId: string, marqueId: string): Promise<void> {
    const r = await client.query(
      `SELECT 1 FROM referentiel.marque WHERE id = $1 AND groupe_id = $2 AND statut = 'ACTIF'`,
      [marqueId, groupeId],
    );
    if (!r.rowCount) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Marque introuvable.');
  }

  private async versModele(client: PoolClient, ligne: LigneModele): Promise<Modele> {
    const cats = await client.query<{ categorie_id: string }>(
      `SELECT categorie_id FROM referentiel.modele_categorie WHERE modele_id = $1`,
      [ligne.id],
    );
    const caracteristiques =
      ligne.caracteristiques &&
      typeof ligne.caracteristiques === 'object' &&
      !Array.isArray(ligne.caracteristiques)
        ? typeof (ligne.caracteristiques as { texte?: unknown }).texte === 'string'
          ? (ligne.caracteristiques as { texte: string }).texte
          : Object.keys(ligne.caracteristiques as object).length
            ? JSON.stringify(ligne.caracteristiques)
            : undefined
        : undefined;
    return {
      id: ligne.id,
      marqueId: ligne.marque_id,
      libelle: ligne.libelle,
      ...(cats.rows.length ? { categorieIds: cats.rows.map((c) => c.categorie_id) } : {}),
      ...(caracteristiques ? { caracteristiques } : {}),
      statut: ligne.statut,
      version: ligne.version,
      creeLe: ligne.cree_le.toISOString(),
      creePar: ligne.cree_par,
      ...(ligne.modifie_le ? { modifieLe: ligne.modifie_le.toISOString() } : {}),
      ...(ligne.modifie_par ? { modifiePar: ligne.modifie_par } : {}),
    };
  }

  private async groupeDe(client: PoolClient, entiteId: string): Promise<string> {
    const r = await client.query<{ groupe_id: string }>(
      `SELECT groupe_id FROM referentiel.entite WHERE id = $1`,
      [entiteId],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Entité introuvable.');
    return r.rows[0].groupe_id;
  }

  private async verrouiller(
    client: PoolClient,
    entiteId: string,
    id: string,
    version: number,
  ): Promise<LigneModele> {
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
  ): Promise<LigneModele> {
    const groupeId = await this.groupeDe(client, entiteId);
    const r = await client.query<LigneModele>(
      `${SELECT} WHERE id = $1 AND groupe_id = $2${pourMiseAJour ? ' FOR UPDATE' : ''}`,
      [id, groupeId],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Modèle introuvable.');
    return r.rows[0];
  }
}
