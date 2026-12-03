import { createHash } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import type {
  DemandeExportReversibilite,
  ExportReversibilite,
  Manifeste,
  TacheAsynchrone,
} from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';

import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';

/** Export de réversibilité (US-103). */
@Injectable()
export class ExportsReversibiliteService {
  constructor(@Inject(BaseDeDonnees) private readonly base: BaseDeDonnees) {}

  async demander(
    entiteId: string,
    utilisateurId: string,
    corps: DemandeExportReversibilite,
  ): Promise<ExportReversibilite> {
    const format = corps.format === 'JSON_ZIP' ? 'JSON_ZIP' : 'CSV_ZIP';
    const entiteIds = corps.entiteIds && corps.entiteIds.length > 0 ? corps.entiteIds : [entiteId];
    if (!entiteIds.includes(entiteId)) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'L’entité de travail doit figurer dans entiteIds.');
    }
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query(
        `INSERT INTO reporting.export_reversibilite
           (entite_id, entite_ids, format, inclure_documents, demandeur_id, cree_par)
         VALUES ($1, $2::uuid[], $3, $4, $5, $5)
         RETURNING *`,
        [entiteId, entiteIds, format, Boolean(corps.inclureDocuments), utilisateurId],
      );
      return this.map(r.rows[0] as Record<string, unknown>);
    });
  }

  async lire(entiteId: string, id: string): Promise<ExportReversibilite> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query(
        `SELECT * FROM reporting.export_reversibilite WHERE entite_id = $1 AND id = $2`,
        [entiteId, id],
      );
      if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Export de réversibilité introuvable.');
      return this.map(r.rows[0] as Record<string, unknown>);
    });
  }

  async lireManifeste(entiteId: string, id: string): Promise<Manifeste> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query(
        `SELECT * FROM reporting.export_reversibilite WHERE entite_id = $1 AND id = $2`,
        [entiteId, id],
      );
      if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Export de réversibilité introuvable.');
      const row = r.rows[0] as Record<string, unknown>;
      if (String(row['statut']) !== 'TERMINE') {
        throw new ErreurMetier('TRANSITION_INVALIDE', 'Manifeste disponible après terminaison.');
      }
      const resultat = await client.query<{ resultat: { manifeste?: Manifeste } | null }>(
        `SELECT resultat FROM socle.tache_asynchrone WHERE id = $1`,
        [row['tache_asynchrone_id']],
      );
      const manifeste = resultat.rows[0]?.resultat?.manifeste;
      if (manifeste) return manifeste;
      return this.construireManifeste(client, id, row['entite_ids'] as string[]);
    });
  }

  async approuver(
    entiteId: string,
    utilisateurId: string,
    id: string,
    versionAttendue: number,
  ): Promise<TacheAsynchrone> {
    return this.base.avecEntites([entiteId], async (client) => {
      const cur = await client.query(
        `SELECT * FROM reporting.export_reversibilite WHERE entite_id = $1 AND id = $2`,
        [entiteId, id],
      );
      if (!cur.rows[0])
        throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Export de réversibilité introuvable.');
      const row = cur.rows[0] as Record<string, unknown>;
      if (Number(row['version']) + 1 !== versionAttendue) {
        throw new ErreurMetier('CONFLIT_VERSION', 'Version obsolète.');
      }
      if (String(row['statut']) !== 'EN_ATTENTE_APPROBATION') {
        throw new ErreurMetier('TRANSITION_INVALIDE', 'Export déjà traité.');
      }
      if (String(row['demandeur_id']) === utilisateurId) {
        throw new ErreurMetier('SEPARATION_DES_FONCTIONS', 'Le demandeur ne peut pas approuver (SoD).');
      }

      const manifeste = await this.construireManifeste(
        client,
        id,
        row['entite_ids'] as string[],
        Boolean(row['inclure_documents']),
      );
      const payload = JSON.stringify(manifeste);
      const empreinte = createHash('sha256').update(payload).digest('hex');

      const tache = await client.query<{
        id: string;
        entite_id: string;
        type_tache: string;
        statut: string;
        progression: number;
        resultat: unknown;
        demande_par: string;
        demande_le: Date;
        demarre_le: Date | null;
        termine_le: Date | null;
      }>(
        `INSERT INTO socle.tache_asynchrone
           (entite_id, type_tache, parametres, demande_par, statut, progression, demarre_le, termine_le, resultat)
         VALUES ($1,'EXPORT_REVERSIBILITE',$2::jsonb,$3,'TERMINEE',100,now(),now(),$4::jsonb)
         RETURNING id, entite_id, type_tache, statut, progression, resultat, demande_par, demande_le, demarre_le, termine_le`,
        [
          entiteId,
          JSON.stringify({ exportId: id }),
          utilisateurId,
          JSON.stringify({
            message: `Export ${String(row['format'])} — ${manifeste.tables?.length ?? 0} tables`,
            ressourceType: 'ExportReversibilite',
            ressourceId: id,
            manifeste,
            empreinte,
          }),
        ],
      );

      await client.query(
        `UPDATE reporting.export_reversibilite
         SET statut = 'TERMINE',
             approbateur_id = $2,
             approuve_le = now(),
             tache_asynchrone_id = $3,
             modifie_le = now(),
             modifie_par = $2,
             version = version + 1
         WHERE id = $1`,
        [id, utilisateurId, tache.rows[0]!.id],
      );

      return {
        id: tache.rows[0]!.id,
        type: 'EXPORT_REVERSIBILITE',
        statut: 'TERMINEE',
        progression: 100,
        message: 'Export terminé (manifeste enrichi).',
        entiteId,
        demandeurId: utilisateurId,
        creeLe: tache.rows[0]!.demande_le.toISOString(),
        debuteLe: tache.rows[0]!.demarre_le?.toISOString() ?? null,
        termineLe: tache.rows[0]!.termine_le?.toISOString() ?? null,
        resultat: {
          ressourceType: 'ExportReversibilite',
          ressourceId: id,
          lien: `/api/v1/exports-reversibilite/${id}/manifeste`,
        },
      };
    });
  }

  async rejeter(
    entiteId: string,
    utilisateurId: string,
    id: string,
    versionAttendue: number,
    motif: string,
  ): Promise<ExportReversibilite> {
    return this.base.avecEntites([entiteId], async (client) => {
      const cur = await client.query(
        `SELECT * FROM reporting.export_reversibilite WHERE entite_id = $1 AND id = $2`,
        [entiteId, id],
      );
      if (!cur.rows[0])
        throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Export de réversibilité introuvable.');
      const row = cur.rows[0] as Record<string, unknown>;
      if (Number(row['version']) + 1 !== versionAttendue) {
        throw new ErreurMetier('CONFLIT_VERSION', 'Version obsolète.');
      }
      if (String(row['statut']) !== 'EN_ATTENTE_APPROBATION') {
        throw new ErreurMetier('TRANSITION_INVALIDE', 'Export déjà traité.');
      }
      if (String(row['demandeur_id']) === utilisateurId) {
        throw new ErreurMetier('SEPARATION_DES_FONCTIONS', 'Le demandeur ne peut pas rejeter (SoD).');
      }
      const r = await client.query(
        `UPDATE reporting.export_reversibilite
         SET statut = 'REJETE', approbateur_id = $2, motif_rejet = $3,
             modifie_le = now(), modifie_par = $2, version = version + 1
         WHERE id = $1
         RETURNING *`,
        [id, utilisateurId, motif],
      );
      return this.map(r.rows[0] as Record<string, unknown>);
    });
  }

  private async construireManifeste(
    client: import('pg').PoolClient,
    exportId: string,
    entiteIds: string[],
    inclureDocuments = false,
  ): Promise<Manifeste> {
    const tablesCibles: { nom: string; sql: string }[] = [
      {
        nom: 'patrimoine.bien',
        sql: `SELECT count(*)::text AS n FROM patrimoine.bien WHERE entite_id = ANY($1::uuid[])`,
      },
      {
        nom: 'mouvement.piece_mouvement',
        sql: `SELECT count(*)::text AS n FROM mouvement.piece_mouvement WHERE entite_id = ANY($1::uuid[])`,
      },
      {
        nom: 'comptabilite.plan_amortissement',
        sql: `SELECT count(*)::text AS n FROM comptabilite.plan_amortissement WHERE entite_id = ANY($1::uuid[])`,
      },
      {
        nom: 'comptabilite.ecriture',
        sql: `SELECT count(*)::text AS n FROM comptabilite.ecriture WHERE entite_id = ANY($1::uuid[])`,
      },
      {
        nom: 'inventaire.campagne',
        sql: `SELECT count(*)::text AS n FROM inventaire.campagne WHERE entite_id = ANY($1::uuid[])`,
      },
      {
        nom: 'sortie.dossier_sortie',
        sql: `SELECT count(*)::text AS n FROM sortie.dossier_sortie WHERE entite_id = ANY($1::uuid[])`,
      },
      {
        nom: 'acquisition.commande',
        sql: `SELECT count(*)::text AS n FROM acquisition.commande WHERE entite_id = ANY($1::uuid[])`,
      },
      {
        nom: 'referentiel.agent',
        sql: `SELECT count(*)::text AS n FROM referentiel.agent WHERE entite_id = ANY($1::uuid[])`,
      },
      {
        nom: 'referentiel.localisation',
        sql: `SELECT count(*)::text AS n FROM referentiel.localisation WHERE entite_id = ANY($1::uuid[])`,
      },
      {
        nom: 'maintenance.ordre_travail',
        sql: `SELECT count(*)::text AS n FROM maintenance.ordre_travail WHERE entite_id = ANY($1::uuid[])`,
      },
    ];
    if (inclureDocuments) {
      tablesCibles.push({
        nom: 'document.document',
        sql: `SELECT count(*)::text AS n FROM document.document WHERE entite_id = ANY($1::uuid[])`,
      });
    }
    const tables: { nom: string; lignes: number }[] = [];
    for (const t of tablesCibles) {
      try {
        const r = await client.query<{ n: string }>(t.sql, [entiteIds]);
        tables.push({ nom: t.nom, lignes: Number(r.rows[0]?.n ?? 0) });
      } catch {
        tables.push({ nom: t.nom, lignes: 0 });
      }
    }
    const resume = tables.map((t) => `${t.nom}:${t.lignes}`).join('|');
    const empreinte = createHash('sha256').update(resume).digest('hex');
    const taille = Buffer.byteLength(resume, 'utf8');
    return {
      exportId,
      genereLe: new Date().toISOString(),
      volumes: [{ numero: 1, taille, empreinte }],
      tables,
    };
  }

  private map(r: Record<string, unknown>): ExportReversibilite {
    const ids = r['entite_ids'];
    return {
      id: String(r['id']),
      entiteIds: Array.isArray(ids) ? ids.map(String) : [],
      format: String(r['format']) as 'CSV_ZIP' | 'JSON_ZIP',
      inclureDocuments: Boolean(r['inclure_documents']),
      statut: String(r['statut']) as ExportReversibilite['statut'],
      demandeurId: String(r['demandeur_id']),
      approbateurId: r['approbateur_id'] != null ? String(r['approbateur_id']) : null,
      tacheAsynchroneId: r['tache_asynchrone_id'] != null ? String(r['tache_asynchrone_id']) : null,
      nombreVolumes: String(r['statut']) === 'TERMINE' ? 1 : 0,
      version: Number(r['version'] ?? 0) + 1,
      ...(r['cree_le'] instanceof Date ? { creeLe: r['cree_le'].toISOString() } : {}),
      ...(r['cree_par'] ? { creePar: String(r['cree_par']) } : {}),
    };
  }
}
