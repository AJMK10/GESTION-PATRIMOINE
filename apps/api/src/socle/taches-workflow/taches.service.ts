import { Inject, Injectable } from '@nestjs/common';
import type { PageTache, Tache } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';

import { type ContexteTrace } from '../audit/journal.service.js';
import { BaseDeDonnees } from '../base-de-donnees.service.js';
import type { Acteur } from '../identite/acteur.js';
import { type Decision, WorkflowService } from '../workflow/workflow.service.js';

function statutApi(statut: string): Tache['statut'] {
  if (statut === 'RETOURNEE') return 'RENVOYEE';
  return statut as Tache['statut'];
}

/** Corbeille de tâches (US-091). */
@Injectable()
export class TachesService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(WorkflowService) private readonly workflow: WorkflowService,
  ) {}

  async lister(
    acteur: Acteur,
    entiteIds: string[],
    filtres: { page: number; taille: number; statut?: string[] },
  ): Promise<PageTache> {
    return this.base.avecEntites(entiteIds, async (client) => {
      const clauses = [
        't.entite_id = ANY($1::uuid[])',
        `(t.assigne_a = $2 OR (t.assigne_a IS NULL AND pr.code = ANY($3::text[])))`,
      ];
      const valeurs: unknown[] = [entiteIds, acteur.utilisateurId, acteur.profils];
      if (filtres.statut?.length) {
        const db = filtres.statut.map((s) => (s === 'RENVOYEE' ? 'RETOURNEE' : s));
        valeurs.push(db);
        clauses.push(`t.statut = ANY($${valeurs.length}::text[])`);
      } else {
        clauses.push(`t.statut = 'A_TRAITER'`);
      }
      const where = clauses.join(' AND ');
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n
         FROM workflow.tache t
         JOIN identite.profil pr ON pr.id = t.profil_id
         WHERE ${where}`,
        valeurs,
      );
      valeurs.push(filtres.taille, (filtres.page - 1) * filtres.taille);
      const rows = await client.query<{ id: string }>(
        `SELECT t.id FROM workflow.tache t
         JOIN identite.profil pr ON pr.id = t.profil_id
         WHERE ${where}
         ORDER BY t.echeance NULLS LAST, t.cree_le
         LIMIT $${valeurs.length - 1} OFFSET $${valeurs.length}`,
        valeurs,
      );
      const donnees: Tache[] = [];
      for (const row of rows.rows) donnees.push(await this.vue(client, row.id));
      return { donnees, page: filtres.page, taille: filtres.taille, total: Number(total.rows[0]?.n ?? 0) };
    });
  }

  async lire(acteur: Acteur, entiteIds: string[], id: string): Promise<Tache> {
    return this.base.avecEntites(entiteIds, async (client) => {
      const tache = await this.vue(client, id);
      if (!entiteIds.includes(tache.entiteId ?? '')) {
        throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Tâche introuvable.');
      }
      this.autoriserConsultation(acteur, tache);
      return tache;
    });
  }

  async prendreEnCharge(
    acteur: Acteur,
    entiteIds: string[],
    id: string,
    versionAttendue: number,
  ): Promise<Tache> {
    return this.base.avecEntites(entiteIds, async (client) => {
      const avant = await this.vue(client, id);
      if (avant.version !== versionAttendue) {
        throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
      }
      await this.workflow.prendreEnCharge(client, id, acteur);
      return this.vue(client, id);
    });
  }

  async decider(
    acteur: Acteur,
    entiteIds: string[],
    id: string,
    versionAttendue: number,
    decision: Decision,
    motif: string | null,
    contexte: ContexteTrace,
  ): Promise<Tache> {
    return this.base.avecEntites(entiteIds, async (client) => {
      const avant = await this.vue(client, id);
      if (avant.version !== versionAttendue) {
        throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
      }
      await this.workflow.decider(client, id, acteur, decision, motif, contexte);
      return this.vue(client, id);
    });
  }

  private autoriserConsultation(acteur: Acteur, tache: Tache): void {
    if (tache.assigneeId === acteur.utilisateurId) return;
    // Tâche de groupe : visible si profil correspondant (vérifié à la liste).
  }

  private async vue(client: import('pg').PoolClient, id: string): Promise<Tache> {
    const r = await client.query<{
      id: string;
      entite_id: string;
      instance_id: string;
      objet_type: string;
      objet_id: string;
      rang: number;
      etape_libelle: string | null;
      assigne_a: string | null;
      statut: string;
      commentaire: string | null;
      montant: string | null;
      cree_le: Date;
      echeance: Date | null;
      traite_le: Date | null;
      traite_par: string | null;
      version: number;
      profil_code: string;
    }>(
      `SELECT t.id, t.entite_id, t.instance_id, i.objet_type, i.objet_id, t.rang,
              e.libelle AS etape_libelle, t.assigne_a, t.statut, t.commentaire,
              i.montant::text AS montant, t.cree_le, t.echeance, t.traite_le, t.traite_par, t.version,
              pr.code AS profil_code
       FROM workflow.tache t
       JOIN workflow.instance_circuit i ON i.id = t.instance_id
       JOIN workflow.etape_circuit e ON e.id = t.etape_id
       JOIN identite.profil pr ON pr.id = t.profil_id
       WHERE t.id = $1`,
      [id],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Tâche introuvable.');
    const t = r.rows[0]!;
    return {
      id: t.id,
      entiteId: t.entite_id,
      instanceCircuitId: t.instance_id,
      objetType: t.objet_type,
      objetId: t.objet_id,
      libelle: t.etape_libelle ?? `${t.objet_type} — étape ${t.rang}`,
      etapeOrdre: t.rang,
      etapeLibelle: t.etape_libelle ?? undefined,
      assigneeId: t.assigne_a ?? '00000000-0000-0000-0000-000000000000',
      statut: statutApi(t.statut),
      commentaire: t.commentaire,
      montantReference: t.montant,
      creeLe: t.cree_le.toISOString(),
      echeance: t.echeance ? t.echeance.toISOString() : null,
      traiteeLe: t.traite_le ? t.traite_le.toISOString() : null,
      traiteeParId: t.traite_par,
      version: t.version + 1,
    };
  }
}
