import { randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import type {
  ControleConformite,
  CreationControleConformite,
  CreationExigenceConformite,
  ExigenceConformite,
  PageExigenceConformite,
} from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';

import { type ContexteTrace, JournalService } from '../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';
import { jour } from '../socle/jour.js';

const DOMAINES = new Set([
  'INCENDIE',
  'ELECTRIQUE',
  'EXTINCTION',
  'GROUPE_ELECTROGENE',
  'CVC',
  'ASCENSEUR',
  'ENVIRONNEMENT',
  'AUTRE',
]);

@Injectable()
export class ConformiteService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
  ) {}

  async lister(
    entiteId: string,
    page: number,
    taille: number,
    filtres: { domaine?: string; enRetard?: boolean } = {},
  ): Promise<PageExigenceConformite> {
    return this.base.avecEntites([entiteId], async (client) => {
      const vals: unknown[] = [entiteId];
      const parts = ['entite_id = $1', 'actif = true'];
      if (filtres.domaine) {
        vals.push(filtres.domaine);
        parts.push(`domaine = $${vals.length}`);
      }
      if (filtres.enRetard) {
        parts.push(`prochaine_echeance < CURRENT_DATE`);
      }
      const where = parts.join(' AND ');
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM maintenance.exigence_conformite WHERE ${where}`,
        vals,
      );
      vals.push(taille, (page - 1) * taille);
      const rows = await client.query(
        `SELECT * FROM maintenance.exigence_conformite WHERE ${where}
         ORDER BY prochaine_echeance NULLS LAST, code
         LIMIT $${vals.length - 1} OFFSET $${vals.length}`,
        vals,
      );
      return {
        donnees: rows.rows.map((r) => this.mapExigence(r)),
        page,
        taille,
        total: Number(total.rows[0]!.n),
      };
    });
  }

  async creer(
    entiteId: string,
    utilisateurId: string,
    demande: CreationExigenceConformite,
    contexte: ContexteTrace,
  ): Promise<ExigenceConformite> {
    return this.base.avecEntites([entiteId], async (client) => {
      if (!DOMAINES.has(demande.domaine)) {
        throw new ErreurMetier('REQUETE_INVALIDE', 'Domaine de conformité invalide.');
      }
      const id = randomUUID();
      await client.query(
        `INSERT INTO maintenance.exigence_conformite
           (id, entite_id, code, libelle, domaine, periodicite_jours, bien_id, categorie_id,
            localisation_id, actif, prochaine_echeance, alerte_jours_avant, cree_par, version)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,true,$10::date,$11,$12,1)`,
        [
          id,
          entiteId,
          demande.code,
          demande.libelle,
          demande.domaine,
          demande.periodiciteJours,
          demande.bienId ?? null,
          demande.categorieId ?? null,
          demande.localisationId ?? null,
          demande.prochaineEcheance ?? null,
          demande.alerteJoursAvant ?? 30,
          utilisateurId,
        ],
      );
      const row = await client.query(`SELECT * FROM maintenance.exigence_conformite WHERE id = $1`, [id]);
      const dto = this.mapExigence(row.rows[0]!);
      await this.journal.insererCreation(
        client,
        entiteId,
        utilisateurId,
        'exigence-conformite',
        id,
        dto,
        contexte,
      );
      return dto;
    });
  }

  async enregistrerControle(
    entiteId: string,
    utilisateurId: string,
    demande: CreationControleConformite,
    contexte: ContexteTrace,
  ): Promise<ControleConformite> {
    return this.base.avecEntites([entiteId], async (client) => {
      const exigence = await client.query<{ periodicite_jours: number; prochaine_echeance: string | null }>(
        `SELECT periodicite_jours, prochaine_echeance FROM maintenance.exigence_conformite
         WHERE entite_id = $1 AND id = $2 AND actif`,
        [entiteId, demande.exigenceConformiteId],
      );
      if (!exigence.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Exigence introuvable.');
      const id = randomUUID();
      await client.query(
        `INSERT INTO maintenance.controle_conformite
           (id, entite_id, exigence_conformite_id, date_controle, resultat, observations,
            document_id, controleur_id, cree_par, version)
         VALUES ($1,$2,$3,$4::date,$5,$6,$7,$8,$8,1)`,
        [
          id,
          entiteId,
          demande.exigenceConformiteId,
          demande.dateControle,
          demande.resultat,
          demande.observations ?? null,
          demande.documentId ?? null,
          utilisateurId,
        ],
      );
      const base = new Date(demande.dateControle);
      base.setDate(base.getDate() + Number(exigence.rows[0]!.periodicite_jours));
      await client.query(
        `UPDATE maintenance.exigence_conformite
         SET prochaine_echeance = $1::date, modifie_par = $2, modifie_le = now(), version = version + 1
         WHERE id = $3`,
        [base.toISOString().slice(0, 10), utilisateurId, demande.exigenceConformiteId],
      );
      const dto: ControleConformite = {
        id,
        exigenceConformiteId: demande.exigenceConformiteId,
        dateControle: demande.dateControle,
        resultat: demande.resultat,
        observations: demande.observations ?? null,
        documentId: demande.documentId ?? null,
        version: 1,
      };
      await this.journal.insererCreation(
        client,
        entiteId,
        utilisateurId,
        'controle-conformite',
        id,
        dto,
        contexte,
      );
      return dto;
    });
  }

  private mapExigence(r: Record<string, unknown>): ExigenceConformite {
    return {
      id: String(r.id),
      entiteId: String(r.entite_id),
      code: String(r.code),
      libelle: String(r.libelle),
      domaine: String(r.domaine),
      periodiciteJours: Number(r.periodicite_jours),
      bienId: r.bien_id == null ? null : String(r.bien_id),
      categorieId: r.categorie_id == null ? null : String(r.categorie_id),
      localisationId: r.localisation_id == null ? null : String(r.localisation_id),
      actif: Boolean(r.actif),
      prochaineEcheance: r.prochaine_echeance == null ? null : jour(r.prochaine_echeance),
      alerteJoursAvant: Number(r.alerte_jours_avant),
      version: Number(r.version),
    };
  }
}
