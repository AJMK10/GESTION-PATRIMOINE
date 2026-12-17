import { randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import type {
  CreationPlanMaintenance,
  OrdreTravail,
  PagePlanMaintenance,
  PlanMaintenance,
} from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';

import { type ContexteTrace, JournalService } from '../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';
import { jour } from '../socle/jour.js';

@Injectable()
export class PlansMaintenanceService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
  ) {}

  async lister(
    entiteId: string,
    page: number,
    taille: number,
    filtres: { actif?: boolean; q?: string } = {},
  ): Promise<PagePlanMaintenance> {
    return this.base.avecEntites([entiteId], async (client) => {
      const vals: unknown[] = [entiteId];
      const parts = ['entite_id = $1'];
      if (filtres.actif !== undefined) {
        vals.push(filtres.actif);
        parts.push(`actif = $${vals.length}`);
      }
      if (filtres.q?.trim()) {
        vals.push(`%${filtres.q.trim()}%`);
        parts.push(`(code ILIKE $${vals.length} OR libelle ILIKE $${vals.length})`);
      }
      const where = parts.join(' AND ');
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM maintenance.plan_maintenance WHERE ${where}`,
        vals,
      );
      vals.push(taille, (page - 1) * taille);
      const rows = await client.query(
        `SELECT * FROM maintenance.plan_maintenance WHERE ${where}
         ORDER BY code LIMIT $${vals.length - 1} OFFSET $${vals.length}`,
        vals,
      );
      return {
        donnees: rows.rows.map((r) => this.map(r)),
        page,
        taille,
        total: Number(total.rows[0]!.n),
      };
    });
  }

  async creer(
    entiteId: string,
    utilisateurId: string,
    demande: CreationPlanMaintenance,
    contexte: ContexteTrace,
  ): Promise<PlanMaintenance> {
    return this.base.avecEntites([entiteId], async (client) => {
      if (!demande.bienId && !demande.categorieId) {
        throw new ErreurMetier('REQUETE_INVALIDE', 'bienId ou categorieId obligatoire.');
      }
      const id = randomUUID();
      await client.query(
        `INSERT INTO maintenance.plan_maintenance
           (id, entite_id, code, libelle, bien_id, categorie_id, contrat_id, type_declencheur,
            periodicite_jours, seuil_compteur, unite_compteur, checklist, priorite, actif,
            prochaine_echeance, cree_par, version)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13,true,$14::date,$15,1)`,
        [
          id,
          entiteId,
          demande.code,
          demande.libelle,
          demande.bienId ?? null,
          demande.categorieId ?? null,
          demande.contratId ?? null,
          demande.typeDeclencheur,
          demande.periodiciteJours ?? null,
          demande.seuilCompteur ?? null,
          demande.uniteCompteur ?? null,
          JSON.stringify(demande.checklist ?? []),
          demande.priorite ?? 'NORMALE',
          demande.prochaineEcheance ?? null,
          utilisateurId,
        ],
      );
      const plan = await this.vue(client, entiteId, id);
      await this.journal.insererCreation(
        client,
        entiteId,
        utilisateurId,
        'plan-maintenance',
        id,
        plan,
        contexte,
      );
      return plan;
    });
  }

  /** Génère les occurrences dues et crée un OT PREVENTIF par occurrence. */
  async generer(
    entiteId: string,
    planId: string,
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<{ occurrences: number; ordresTravail: OrdreTravail[] }> {
    return this.base.avecEntites([entiteId], async (client) => {
      const planRow = await client.query(
        `SELECT * FROM maintenance.plan_maintenance WHERE entite_id = $1 AND id = $2`,
        [entiteId, planId],
      );
      if (!planRow.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Plan introuvable.');
      const plan = planRow.rows[0]!;
      if (!plan.actif) throw new ErreurMetier('STATUT_INVALIDE', 'Plan inactif.');

      const biens = await client.query<{ id: string; libelle: string }>(
        plan.bien_id
          ? `SELECT id, libelle FROM patrimoine.bien WHERE entite_id = $1 AND id = $2`
          : `SELECT id, libelle FROM patrimoine.bien WHERE entite_id = $1 AND categorie_id = $2
             AND statut IN ('EN_SERVICE','EN_STOCK','EN_MAINTENANCE')`,
        plan.bien_id ? [entiteId, plan.bien_id] : [entiteId, plan.categorie_id],
      );

      const echeance =
        plan.prochaine_echeance != null
          ? jour(plan.prochaine_echeance)
          : new Date().toISOString().slice(0, 10);

      const ordres: OrdreTravail[] = [];
      for (const bien of biens.rows) {
        const occId = randomUUID();
        await client.query(
          `INSERT INTO maintenance.occurrence_plan
             (id, entite_id, plan_maintenance_id, bien_id, echeance, statut, cree_par, version)
           VALUES ($1,$2,$3,$4,$5::date,'DUE',$6,1)`,
          [occId, entiteId, planId, bien.id, echeance, utilisateurId],
        );

        const otId = randomUUID();
        const criticite = await client.query<{ criticite: string | null }>(
          `SELECT criticite FROM patrimoine.bien WHERE id = $1`,
          [bien.id],
        );
        await client.query(
          `INSERT INTO maintenance.ordre_travail
             (id, entite_id, bien_id, plan_occurrence_id, contrat_id, type_ot, libelle, description,
              priorite, criticite_bien, statut, date_planifiee, checklist, initie_par, cree_par, version)
           VALUES ($1,$2,$3,$4,$5,'PREVENTIF',$6,$7,$8,$9,'BROUILLON',$10::date,$11::jsonb,$12,$12,1)`,
          [
            otId,
            entiteId,
            bien.id,
            occId,
            plan.contrat_id ?? null,
            `Préventif ${plan.code} — ${bien.libelle}`,
            `Généré depuis le plan ${plan.code}`,
            plan.priorite,
            criticite.rows[0]?.criticite ?? null,
            echeance,
            JSON.stringify(Array.isArray(plan.checklist) ? plan.checklist : []),
            utilisateurId,
          ],
        );
        await client.query(
          `UPDATE maintenance.occurrence_plan
           SET statut = 'OT_CREE', ordre_travail_id = $1, modifie_par = $2, modifie_le = now(), version = version + 1
           WHERE id = $3`,
          [otId, utilisateurId, occId],
        );
        const otRow = await client.query(`SELECT * FROM maintenance.ordre_travail WHERE id = $1`, [otId]);
        const r = otRow.rows[0]!;
        const ot: OrdreTravail = {
          id: String(r.id),
          entiteId: String(r.entite_id),
          numero: null,
          bienId: String(r.bien_id),
          planOccurrenceId: occId,
          contratId: r.contrat_id == null ? null : String(r.contrat_id),
          typeOt: 'PREVENTIF',
          libelle: String(r.libelle),
          description: r.description == null ? null : String(r.description),
          priorite: r.priorite as OrdreTravail['priorite'],
          criticiteBien: (r.criticite_bien as OrdreTravail['criticiteBien']) ?? null,
          statut: 'BROUILLON',
          datePlanifiee: echeance,
          checklist: Array.isArray(r.checklist) ? r.checklist : [],
          coutMainOeuvre: '0',
          coutPieces: '0',
          coutExterne: '0',
          version: Number(r.version),
        };
        await this.journal.insererCreation(
          client,
          entiteId,
          utilisateurId,
          'ordre-travail',
          otId,
          ot,
          contexte,
        );
        ordres.push(ot);
      }

      if (plan.periodicite_jours != null) {
        const next = new Date(echeance);
        next.setDate(next.getDate() + Number(plan.periodicite_jours));
        await client.query(
          `UPDATE maintenance.plan_maintenance
           SET prochaine_echeance = $1::date, modifie_par = $2, modifie_le = now(), version = version + 1
           WHERE id = $3`,
          [next.toISOString().slice(0, 10), utilisateurId, planId],
        );
      }

      return { occurrences: ordres.length, ordresTravail: ordres };
    });
  }

  private async vue(
    client: { query: (sql: string, vals?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> },
    entiteId: string,
    id: string,
  ): Promise<PlanMaintenance> {
    const row = await client.query(
      `SELECT * FROM maintenance.plan_maintenance WHERE entite_id = $1 AND id = $2`,
      [entiteId, id],
    );
    return this.map(row.rows[0]!);
  }

  private map(r: Record<string, unknown>): PlanMaintenance {
    return {
      id: String(r.id),
      entiteId: String(r.entite_id),
      code: String(r.code),
      libelle: String(r.libelle),
      bienId: r.bien_id == null ? null : String(r.bien_id),
      categorieId: r.categorie_id == null ? null : String(r.categorie_id),
      contratId: r.contrat_id == null ? null : String(r.contrat_id),
      typeDeclencheur: r.type_declencheur as PlanMaintenance['typeDeclencheur'],
      periodiciteJours: r.periodicite_jours == null ? null : Number(r.periodicite_jours),
      seuilCompteur: r.seuil_compteur == null ? null : String(r.seuil_compteur),
      uniteCompteur: (r.unite_compteur as PlanMaintenance['uniteCompteur']) ?? null,
      checklist: Array.isArray(r.checklist) ? r.checklist : [],
      priorite: r.priorite as PlanMaintenance['priorite'],
      actif: Boolean(r.actif),
      prochaineEcheance: r.prochaine_echeance == null ? null : jour(r.prochaine_echeance),
      version: Number(r.version),
    };
  }
}
