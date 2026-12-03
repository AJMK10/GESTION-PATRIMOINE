import { Inject, Injectable } from '@nestjs/common';
import type { CreationMarque, DemandeFusion, Marque, PageMarque } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { type ContexteTrace, JournalService } from '../../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../../socle/base-de-donnees.service.js';

interface LigneMarque {
  id: string;
  groupe_id: string;
  libelle: string;
  pays: string | null;
  statut: 'ACTIF' | 'INACTIF';
  version: number;
  cree_le: Date;
  cree_par: string;
  modifie_le: Date | null;
  modifie_par: string | null;
}

const SELECT = `SELECT id, groupe_id, libelle, pays, statut, version, cree_le, cree_par, modifie_le, modifie_par
FROM referentiel.marque`;

/** Marques / fabricants du groupe (US-014). */
@Injectable()
export class MarquesService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
  ) {}

  async lister(
    entiteId: string,
    filtres: { page: number; taille: number; q?: string; statut?: string },
  ): Promise<PageMarque> {
    return this.base.avecEntites([entiteId], async (client) => {
      const groupeId = await this.groupeDe(client, entiteId);
      const clauses = ['groupe_id = $1'];
      const valeurs: unknown[] = [groupeId];
      if (filtres.statut) {
        valeurs.push(filtres.statut);
        clauses.push(`statut = $${valeurs.length}`);
      }
      if (filtres.q) {
        valeurs.push(`%${filtres.q}%`);
        clauses.push(`libelle ILIKE $${valeurs.length}`);
      }
      const where = clauses.join(' AND ');
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM referentiel.marque WHERE ${where}`,
        valeurs,
      );
      valeurs.push(filtres.taille, (filtres.page - 1) * filtres.taille);
      const lignes = await client.query<LigneMarque>(
        `${SELECT} WHERE ${where} ORDER BY libelle LIMIT $${valeurs.length - 1} OFFSET $${valeurs.length}`,
        valeurs,
      );
      return {
        donnees: lignes.rows.map(versMarque),
        page: filtres.page,
        taille: filtres.taille,
        total: Number(total.rows[0]?.n ?? 0),
      };
    });
  }

  async lire(entiteId: string, id: string): Promise<Marque> {
    return this.base.avecEntites([entiteId], async (client) =>
      versMarque(await this.charger(client, entiteId, id)),
    );
  }

  async creer(
    entiteId: string,
    utilisateurId: string,
    corps: CreationMarque,
    contexte: ContexteTrace,
  ): Promise<Marque> {
    return this.base.avecEntites([entiteId], async (client) => {
      const groupeId = await this.groupeDe(client, entiteId);
      let creee: LigneMarque;
      try {
        const r = await client.query<LigneMarque>(
          `INSERT INTO referentiel.marque (groupe_id, libelle, pays, cree_par)
           VALUES ($1, $2, $3, $4) RETURNING *`,
          [
            groupeId,
            corps.libelle.trim().slice(0, 100),
            corps.pays?.trim().toUpperCase().slice(0, 2) || null,
            utilisateurId,
          ],
        );
        creee = r.rows[0]!;
      } catch (erreur) {
        if (erreur instanceof Error && 'code' in erreur && erreur.code === '23505') {
          throw new ErreurMetier('DOUBLON', 'Cette marque existe déjà dans le groupe.');
        }
        throw erreur;
      }
      const dto = versMarque(creee);
      await this.journal.insererCreation(client, entiteId, utilisateurId, 'marque', creee.id, dto, contexte);
      return dto;
    });
  }

  async modifier(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    patch: CreationMarque,
    contexte: ContexteTrace,
  ): Promise<Marque> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouiller(client, entiteId, id, versionAttendue);
      if (avant.statut !== 'ACTIF') {
        throw new ErreurMetier('STATUT_NON_MODIFIABLE', 'Une marque inactive ne peut pas être modifiée.');
      }
      try {
        await client.query(
          `UPDATE referentiel.marque SET
             libelle = coalesce($2, libelle),
             pays = CASE WHEN $3::boolean THEN $4 ELSE pays END,
             modifie_le = clock_timestamp(), modifie_par = $5, version = version + 1
           WHERE id = $1`,
          [
            id,
            patch.libelle?.trim().slice(0, 100) ?? null,
            patch.pays !== undefined,
            patch.pays?.trim().toUpperCase().slice(0, 2) || null,
            utilisateurId,
          ],
        );
      } catch (erreur) {
        if (erreur instanceof Error && 'code' in erreur && erreur.code === '23505') {
          throw new ErreurMetier('DOUBLON', 'Cette marque existe déjà dans le groupe.');
        }
        throw erreur;
      }
      const apres = await this.charger(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'marque',
        id,
        versMarque(avant),
        versMarque(apres),
        contexte,
      );
      return versMarque(apres);
    });
  }

  async desactiver(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    motif: string,
    contexte: ContexteTrace,
  ): Promise<Marque> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouiller(client, entiteId, id, versionAttendue);
      if (avant.statut !== 'ACTIF') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Cette marque est déjà inactive.');
      }
      const modeles = await client.query<{ libelle: string }>(
        `SELECT libelle FROM referentiel.modele WHERE marque_id = $1 AND statut = 'ACTIF' ORDER BY libelle LIMIT 10`,
        [id],
      );
      if (modeles.rowCount) {
        throw new ErreurMetier(
          'TRANSITION_INTERDITE',
          `Désactivez d’abord les modèles actifs : ${modeles.rows.map((m) => m.libelle).join(', ')}`,
          { regle: 'RG-T02' },
        );
      }
      await client.query(
        `UPDATE referentiel.marque
         SET statut = 'INACTIF', modifie_le = clock_timestamp(), modifie_par = $2, version = version + 1
         WHERE id = $1`,
        [id, utilisateurId],
      );
      const apres = await this.charger(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'marque',
        id,
        versMarque(avant),
        versMarque(apres),
        contexte,
        motif,
      );
      return versMarque(apres);
    });
  }

  async fusionner(
    entiteId: string,
    cibleId: string,
    versionAttendue: number,
    utilisateurId: string,
    demande: DemandeFusion,
    contexte: ContexteTrace,
  ): Promise<Marque> {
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
            'Les marques à fusionner doivent appartenir au même groupe.',
          );
        }
        const modeles = await client.query(
          `UPDATE referentiel.modele SET marque_id = $2, modifie_le = clock_timestamp(), modifie_par = $3, version = version + 1
           WHERE marque_id = $1 AND NOT EXISTS (
             SELECT 1 FROM referentiel.modele m2
             WHERE m2.marque_id = $2 AND socle.f_sans_accent(m2.libelle) = socle.f_sans_accent(referentiel.modele.libelle)
           )`,
          [doublonId, cibleId, utilisateurId],
        );
        if (modeles.rowCount) references.push(`modele:${modeles.rowCount}`);
        // Modèles en conflit de libellé : renommés puis déplacés.
        const conflits = await client.query(
          `UPDATE referentiel.modele SET
             libelle = left(libelle || ' (fusion)', 100),
             marque_id = $2,
             modifie_le = clock_timestamp(), modifie_par = $3,
             version = version + 1
           WHERE marque_id = $1`,
          [doublonId, cibleId, utilisateurId],
        );
        if (conflits.rowCount) references.push(`modele-renomme:${conflits.rowCount}`);
        const biens = await client.query(`UPDATE patrimoine.bien SET marque_id = $2 WHERE marque_id = $1`, [
          doublonId,
          cibleId,
        ]);
        if (biens.rowCount) references.push(`bien:${biens.rowCount}`);
        await client.query(
          `UPDATE referentiel.marque SET
             statut = 'INACTIF',
             libelle = left(libelle || ' [fusionnée]', 100),
             modifie_le = clock_timestamp(), modifie_par = $2, version = version + 1
           WHERE id = $1`,
          [doublonId, utilisateurId],
        );
      }
      await client.query(
        `UPDATE referentiel.marque SET modifie_le = clock_timestamp(), modifie_par = $2, version = version + 1 WHERE id = $1`,
        [cibleId, utilisateurId],
      );
      const apres = await this.charger(client, entiteId, cibleId);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'marque',
        cibleId,
        versMarque(cible),
        { ...versMarque(apres), referencesFusion: references },
        contexte,
        demande.motif,
      );
      return versMarque(apres);
    });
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
  ): Promise<LigneMarque> {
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
  ): Promise<LigneMarque> {
    const groupeId = await this.groupeDe(client, entiteId);
    const r = await client.query<LigneMarque>(
      `${SELECT} WHERE id = $1 AND groupe_id = $2${pourMiseAJour ? ' FOR UPDATE' : ''}`,
      [id, groupeId],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Marque introuvable.');
    return r.rows[0];
  }
}

function versMarque(ligne: LigneMarque): Marque {
  return {
    id: ligne.id,
    libelle: ligne.libelle,
    ...(ligne.pays ? { pays: ligne.pays } : {}),
    statut: ligne.statut,
    version: ligne.version,
    creeLe: ligne.cree_le.toISOString(),
    creePar: ligne.cree_par,
    ...(ligne.modifie_le ? { modifieLe: ligne.modifie_le.toISOString() } : {}),
    ...(ligne.modifie_par ? { modifiePar: ligne.modifie_par } : {}),
  };
}
