import { Inject, Injectable } from '@nestjs/common';
import type { CreationStructure, ModificationStructure, PageStructure, Structure } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { type ContexteTrace, JournalService } from '../../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../../socle/base-de-donnees.service.js';

type Niveau = 'ENTITE' | 'DIRECTION' | 'SERVICE' | 'SOUS_SERVICE';

interface LigneStructure {
  id: string;
  entite_id: string;
  parent_id: string | null;
  code: string;
  libelle: string;
  niveau: Niveau;
  responsable_agent_id: string | null;
  centre_cout: string | null;
  programme_budgetaire: string | null;
  adresse: string | null;
  date_debut_validite: string;
  date_fin_validite: string | null;
  statut: 'ACTIF' | 'INACTIF';
  version: number;
  cree_le: Date;
  cree_par: string;
  modifie_le: Date | null;
  modifie_par: string | null;
}

const PARENT_ATTENDU: Record<Exclude<Niveau, 'ENTITE'>, Niveau> = {
  DIRECTION: 'ENTITE',
  SERVICE: 'DIRECTION',
  SOUS_SERVICE: 'SERVICE',
};

const SELECT = `SELECT s.id, s.entite_id, s.parent_id, s.code, s.libelle, s.niveau, s.responsable_agent_id,
       c.code AS centre_cout, s.programme_budgetaire, s.adresse,
       s.date_debut_validite::text, s.date_fin_validite::text, s.statut, s.version,
       s.cree_le, s.cree_par, s.modifie_le, s.modifie_par
FROM referentiel.structure s
LEFT JOIN referentiel.centre_cout c ON c.id = s.centre_cout_id`;

/** Arborescence organisationnelle (US-010, RG-ADM-03, RG-T02). */
@Injectable()
export class StructuresService {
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
      dateValidite?: string;
    },
  ): Promise<PageStructure> {
    return this.base.avecEntites([entiteId], async (client) => {
      const clauses = ['s.entite_id = $1'];
      const valeurs: unknown[] = [entiteId];
      if (filtres.statut) {
        valeurs.push(filtres.statut);
        clauses.push(`s.statut = $${valeurs.length}`);
      }
      if (filtres.parentId) {
        valeurs.push(filtres.parentId);
        clauses.push(`s.parent_id = $${valeurs.length}`);
      }
      if (filtres.niveau) {
        valeurs.push(filtres.niveau);
        clauses.push(`s.niveau = $${valeurs.length}`);
      }
      if (filtres.q) {
        valeurs.push(`%${filtres.q}%`);
        clauses.push(`(s.code ILIKE $${valeurs.length} OR s.libelle ILIKE $${valeurs.length})`);
      }
      if (filtres.dateValidite) {
        valeurs.push(filtres.dateValidite);
        clauses.push(
          `s.date_debut_validite <= $${valeurs.length}::date AND (s.date_fin_validite IS NULL OR s.date_fin_validite >= $${valeurs.length}::date)`,
        );
      }
      const ou = clauses.join(' AND ');
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM referentiel.structure s WHERE ${ou}`,
        valeurs,
      );
      valeurs.push(filtres.taille, (filtres.page - 1) * filtres.taille);
      const lignes = await client.query<LigneStructure>(
        `${SELECT} WHERE ${ou} ORDER BY s.code LIMIT $${valeurs.length - 1} OFFSET $${valeurs.length}`,
        valeurs,
      );
      return {
        donnees: lignes.rows.map(versStructure),
        page: filtres.page,
        taille: filtres.taille,
        total: Number(total.rows[0]?.n ?? 0),
      };
    });
  }

  async lire(entiteId: string, id: string): Promise<Structure> {
    return this.base.avecEntites([entiteId], async (client) =>
      versStructure(await this.charger(client, entiteId, id)),
    );
  }

  async creer(
    entiteId: string,
    utilisateurId: string,
    corps: CreationStructure,
    contexte: ContexteTrace,
  ): Promise<Structure> {
    return this.base.avecEntites([entiteId], async (client) => {
      const parent = await this.charger(client, entiteId, corps.parentId);
      this.controlerParente(corps.niveau, parent);
      const centreCoutId = corps.centreCout
        ? await this.assurerCentreCout(client, entiteId, corps.centreCout, utilisateurId)
        : null;
      let creee: LigneStructure;
      try {
        const resultat = await client.query<{ id: string }>(
          `INSERT INTO referentiel.structure
             (entite_id, parent_id, code, libelle, niveau, responsable_agent_id, centre_cout_id, programme_budgetaire, adresse, date_debut_validite, cree_par)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, coalesce($10::date, current_date), $11)
           RETURNING id`,
          [
            entiteId,
            corps.parentId,
            corps.code.trim(),
            corps.libelle.trim(),
            corps.niveau,
            corps.responsableAgentId ?? null,
            centreCoutId,
            corps.programmeBudgetaire ?? null,
            corps.adresse ?? null,
            corps.dateDebutValidite ?? null,
            utilisateurId,
          ],
        );
        creee = await this.charger(client, entiteId, resultat.rows[0]!.id);
      } catch (erreur) {
        if (erreur instanceof Error && 'code' in erreur && erreur.code === '23505') {
          throw new ErreurMetier('DOUBLON', 'Ce code est déjà utilisé dans l’entité.');
        }
        throw erreur;
      }
      const structure = versStructure(creee);
      await this.journal.insererCreation(
        client,
        entiteId,
        utilisateurId,
        'structure',
        creee.id,
        structure,
        contexte,
      );
      return structure;
    });
  }

  async modifier(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    patch: ModificationStructure,
    contexte: ContexteTrace,
  ): Promise<Structure> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouiller(client, entiteId, id, versionAttendue);
      const centreCoutId =
        patch.centreCout === undefined
          ? undefined
          : patch.centreCout
            ? await this.assurerCentreCout(client, entiteId, patch.centreCout, utilisateurId)
            : null;
      await client.query(
        `UPDATE referentiel.structure SET
           libelle = coalesce($2, libelle),
           responsable_agent_id = CASE WHEN $3::boolean THEN $4::uuid ELSE responsable_agent_id END,
           centre_cout_id = CASE WHEN $5::boolean THEN $6::uuid ELSE centre_cout_id END,
           programme_budgetaire = coalesce($7, programme_budgetaire),
           adresse = coalesce($8, adresse),
           modifie_le = clock_timestamp(), modifie_par = $9, version = version + 1
         WHERE id = $1`,
        [
          id,
          patch.libelle?.trim() ?? null,
          patch.responsableAgentId !== undefined,
          patch.responsableAgentId ?? null,
          centreCoutId !== undefined,
          centreCoutId ?? null,
          patch.programmeBudgetaire ?? null,
          patch.adresse ?? null,
          utilisateurId,
        ],
      );
      const apres = await this.charger(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'structure',
        id,
        versStructure(avant),
        versStructure(apres),
        contexte,
      );
      return versStructure(apres);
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
  ): Promise<Structure> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouiller(client, entiteId, id, versionAttendue);
      if (avant.statut === 'INACTIF') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Cette structure est déjà inactive.');
      }
      const enfants = await client.query<{ code: string }>(
        `SELECT code FROM referentiel.structure WHERE parent_id = $1 AND statut = 'ACTIF' ORDER BY code`,
        [id],
      );
      if (enfants.rowCount) {
        throw new ErreurMetier(
          'TRANSITION_INTERDITE',
          `Désactivez ou déplacez d’abord les sous-structures : ${enfants.rows.map((e) => e.code).join(', ')}`,
          { regle: 'RG-T02' },
        );
      }
      await client.query(
        `UPDATE referentiel.structure
         SET statut = 'INACTIF', date_fin_validite = $2::date,
             modifie_le = clock_timestamp(), modifie_par = $3, version = version + 1
         WHERE id = $1`,
        [id, dateEffet, utilisateurId],
      );
      const apres = await this.charger(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'structure',
        id,
        versStructure(avant),
        versStructure(apres),
        contexte,
        motif,
      );
      return versStructure(apres);
    });
  }

  async deplacer(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    nouveauParentId: string,
    dateEffet: string,
    motif: string,
    contexte: ContexteTrace,
  ): Promise<Structure> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouiller(client, entiteId, id, versionAttendue);
      if (avant.niveau === 'ENTITE') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'La structure racine de l’entité ne se déplace pas.');
      }
      if (nouveauParentId === id) {
        throw new ErreurMetier('REQUETE_INVALIDE', 'Une structure ne peut pas être son propre parent.');
      }
      const parent = await this.charger(client, entiteId, nouveauParentId);
      this.controlerParente(avant.niveau as Exclude<Niveau, 'ENTITE'>, parent);
      const cycle = await client.query(
        `WITH RECURSIVE ascendants AS (
           SELECT id, parent_id FROM referentiel.structure WHERE id = $1
           UNION ALL
           SELECT s.id, s.parent_id FROM referentiel.structure s JOIN ascendants a ON s.id = a.parent_id
         )
         SELECT 1 FROM ascendants WHERE id = $2`,
        [nouveauParentId, id],
      );
      if (cycle.rowCount) {
        throw new ErreurMetier('REQUETE_INVALIDE', 'Ce déplacement créerait un cycle dans l’arborescence.');
      }
      await client.query(
        `UPDATE referentiel.structure
         SET parent_id = $2, date_debut_validite = greatest(date_debut_validite, $3::date),
             modifie_le = clock_timestamp(), modifie_par = $4, version = version + 1
         WHERE id = $1`,
        [id, nouveauParentId, dateEffet, utilisateurId],
      );
      const apres = await this.charger(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'structure',
        id,
        versStructure(avant),
        versStructure(apres),
        contexte,
        motif,
      );
      return versStructure(apres);
    });
  }

  private controlerParente(niveau: Exclude<Niveau, 'ENTITE'>, parent: LigneStructure): void {
    if (parent.statut !== 'ACTIF') {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Le parent doit être une structure active.');
    }
    if (parent.niveau !== PARENT_ATTENDU[niveau]) {
      throw new ErreurMetier(
        'REQUETE_INVALIDE',
        `Une structure de niveau ${niveau} doit être rattachée à un parent de niveau ${PARENT_ATTENDU[niveau]}.`,
      );
    }
  }

  private async assurerCentreCout(
    client: PoolClient,
    entiteId: string,
    code: string,
    utilisateurId: string,
  ): Promise<string> {
    const existant = await client.query<{ id: string }>(
      `SELECT id FROM referentiel.centre_cout WHERE entite_id = $1 AND code = $2`,
      [entiteId, code],
    );
    if (existant.rows[0]) return existant.rows[0].id;
    const cree = await client.query<{ id: string }>(
      `INSERT INTO referentiel.centre_cout (entite_id, code, libelle, cree_par)
       VALUES ($1, $2, $2, $3) RETURNING id`,
      [entiteId, code, utilisateurId],
    );
    return cree.rows[0]!.id;
  }

  private async verrouiller(
    client: PoolClient,
    entiteId: string,
    id: string,
    versionAttendue: number,
  ): Promise<LigneStructure> {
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
  ): Promise<LigneStructure> {
    const resultat = await client.query<LigneStructure>(
      `${SELECT} WHERE s.id = $1 AND s.entite_id = $2${pourMiseAJour ? ' FOR UPDATE OF s' : ''}`,
      [id, entiteId],
    );
    const ligne = resultat.rows[0];
    if (!ligne) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Structure introuvable.');
    return ligne;
  }
}

function versStructure(ligne: LigneStructure): Structure {
  return {
    id: ligne.id,
    entiteId: ligne.entite_id,
    code: ligne.code,
    libelle: ligne.libelle,
    niveau: ligne.niveau,
    parentId: ligne.parent_id,
    responsableAgentId: ligne.responsable_agent_id,
    ...(ligne.centre_cout ? { centreCout: ligne.centre_cout } : {}),
    ...(ligne.programme_budgetaire ? { programmeBudgetaire: ligne.programme_budgetaire } : {}),
    ...(ligne.adresse ? { adresse: ligne.adresse } : {}),
    dateDebutValidite: ligne.date_debut_validite,
    dateFinValidite: ligne.date_fin_validite,
    statut: ligne.statut,
    version: ligne.version,
    creeLe: ligne.cree_le.toISOString(),
    creePar: ligne.cree_par,
    ...(ligne.modifie_le ? { modifieLe: ligne.modifie_le.toISOString() } : {}),
    ...(ligne.modifie_par ? { modifiePar: ligne.modifie_par } : {}),
  };
}
