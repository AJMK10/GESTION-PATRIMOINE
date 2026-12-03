import { Inject, Injectable } from '@nestjs/common';
import type { SchemaComptable } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';

import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';

/** Schémas comptables (US-056 T1 lecture). */
@Injectable()
export class SchemasComptablesService {
  constructor(@Inject(BaseDeDonnees) private readonly base: BaseDeDonnees) {}

  async lister(entiteId: string): Promise<SchemaComptable[]> {
    return this.base.avecEntites([entiteId], async (client) => {
      const rows = await client.query(
        `SELECT s.*,
                (SELECT count(*)::int FROM comptabilite.regle_schema_comptable r WHERE r.schema_id = s.id) AS nb_regles
         FROM comptabilite.schema_comptable s
         WHERE s.entite_id = $1
         ORDER BY s.date_effet DESC`,
        [entiteId],
      );
      return rows.rows.map((r) => this.map(r as Record<string, unknown>));
    });
  }

  async lire(entiteId: string, id: string): Promise<SchemaComptable> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query(
        `SELECT s.*,
                (SELECT count(*)::int FROM comptabilite.regle_schema_comptable rg WHERE rg.schema_id = s.id) AS nb_regles
         FROM comptabilite.schema_comptable s
         WHERE s.entite_id = $1 AND s.id = $2`,
        [entiteId, id],
      );
      if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Schéma comptable introuvable.');
      const regles = await client.query(
        `SELECT evenement_comptable, sans_ecriture, categorie_id
         FROM comptabilite.regle_schema_comptable WHERE schema_id = $1 ORDER BY evenement_comptable`,
        [id],
      );
      const statutMap: Record<string, 'BROUILLON' | 'SOUMISE' | 'VALIDEE' | 'REJETEE'> = {
        BROUILLON: 'BROUILLON',
        SOUMIS: 'SOUMISE',
        VALIDE: 'VALIDEE',
        REJETE: 'REJETEE',
        REMPLACE: 'VALIDEE',
      };
      const row = r.rows[0] as Record<string, unknown>;
      return {
        ...this.map(row),
        versions: [
          {
            numero: 1,
            dateEffet:
              row['date_effet'] instanceof Date
                ? row['date_effet'].toISOString().slice(0, 10)
                : String(row['date_effet']).slice(0, 10),
            statut: statutMap[String(row['statut'])] ?? 'BROUILLON',
            version: Number(row['version'] ?? 1),
            auteurId: String(row['initie_par']),
            valideParId: row['valide_par'] != null ? String(row['valide_par']) : null,
            regles: regles.rows.map((rg) => {
              const g = rg as Record<string, unknown>;
              return {
                evenement: String(g['evenement_comptable']) as never,
                categorieId:
                  g['categorie_id'] != null
                    ? String(g['categorie_id'])
                    : '00000000-0000-0000-0000-000000000000',
                sansEcriture: Boolean(g['sans_ecriture']),
                lignes: [],
              };
            }),
          },
        ],
      };
    });
  }

  private map(r: Record<string, unknown>): SchemaComptable {
    return {
      id: String(r['id']),
      entiteId: String(r['entite_id']),
      journal: String(r['code']),
      versionEnVigueur: String(r['statut']) === 'VALIDE' ? 1 : null,
      version: Number(r['version'] ?? 1),
      versions: [],
      ...(r['cree_le'] instanceof Date ? { creeLe: r['cree_le'].toISOString() } : {}),
      ...(r['cree_par'] ? { creePar: String(r['cree_par']) } : {}),
    };
  }
}
