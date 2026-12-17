import { Inject, Injectable } from '@nestjs/common';
import type { Ecriture, PageEcriture } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';

import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';
import { jour } from '../socle/jour.js';

/** Écritures comptables (US-057 T1 lecture). */
@Injectable()
export class EcrituresService {
  constructor(@Inject(BaseDeDonnees) private readonly base: BaseDeDonnees) {}

  async lister(entiteId: string, page: number, taille: number): Promise<PageEcriture> {
    return this.base.avecEntites([entiteId], async (client) => {
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM comptabilite.ecriture WHERE entite_id = $1`,
        [entiteId],
      );
      const rows = await client.query(
        `SELECT * FROM comptabilite.ecriture
         WHERE entite_id = $1
         ORDER BY date_comptable DESC, numero DESC
         LIMIT $2 OFFSET $3`,
        [entiteId, taille, (page - 1) * taille],
      );
      const donnees: Ecriture[] = [];
      for (const row of rows.rows) {
        donnees.push(await this.map(client, row as Record<string, unknown>));
      }
      return { donnees, page, taille, total: Number(total.rows[0]!.n) };
    });
  }

  async lire(entiteId: string, id: string): Promise<Ecriture> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query(`SELECT * FROM comptabilite.ecriture WHERE entite_id = $1 AND id = $2`, [
        entiteId,
        id,
      ]);
      if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Écriture introuvable.');
      return this.map(client, r.rows[0] as Record<string, unknown>);
    });
  }

  private async map(client: import('pg').PoolClient, r: Record<string, unknown>): Promise<Ecriture> {
    const lignes = await client.query(
      `SELECT compte, libelle, debit::text, credit::text, centre_cout_id
       FROM comptabilite.ligne_ecriture WHERE ecriture_id = $1 ORDER BY rang`,
      [r['id']],
    );
    return {
      id: String(r['id']),
      entiteId: String(r['entite_id']),
      numero: String(r['numero']),
      evenement: r['evenement_comptable'] as Ecriture['evenement'],
      dateComptable:
        r['date_comptable'] instanceof Date
          ? r['date_comptable'].toISOString().slice(0, 10)
          : jour(r['date_comptable']),
      periodeId: String(r['periode_id']),
      journal: String(r['journal']),
      libelle: String(r['libelle']),
      devise: String(r['devise']) as Ecriture['devise'],
      statut: mapStatutIntegration(String(r['statut_integration'] ?? 'GENERE')),
      sourceType: String(r['source_type']),
      sourceId: String(r['source_id']),
      ...(r['lot_export_id'] != null ? { lotExportId: String(r['lot_export_id']) } : {}),
      lignes: lignes.rows.map((l) => {
        const x = l as Record<string, unknown>;
        return {
          compte: String(x['compte']),
          debit: String(x['debit'] ?? '0'),
          credit: String(x['credit'] ?? '0'),
          ...(x['libelle'] != null ? { libelle: String(x['libelle']) } : {}),
          centreCout: x['centre_cout_id'] != null ? String(x['centre_cout_id']) : null,
        };
      }),
    };
  }
}

function mapStatutIntegration(s: string): Ecriture['statut'] {
  switch (s) {
    case 'TRANSMIS':
      return 'EXPORTEE';
    case 'INTEGRE':
      return 'INTEGREE';
    case 'REJETE':
      return 'REJETEE';
    default:
      return 'GENEREE';
  }
}
