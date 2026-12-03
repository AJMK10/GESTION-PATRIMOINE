import { Inject, Injectable } from '@nestjs/common';
import type { AmortissementDerogatoire, PageAmortissementDerogatoire } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';

import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';

/** Amortissements dérogatoires (US-060 T1 lecture). */
@Injectable()
export class DerogatoiresService {
  constructor(@Inject(BaseDeDonnees) private readonly base: BaseDeDonnees) {}

  async lister(
    entiteId: string,
    page: number,
    taille: number,
    filtres: { exercice?: string; bienId?: string; categorieId?: string },
  ): Promise<PageAmortissementDerogatoire> {
    return this.base.avecEntites([entiteId], async (client) => {
      const params: unknown[] = [entiteId];
      const where: string[] = ['d.entite_id = $1', `d.statut = 'COMPTABILISEE'`];
      if (filtres.bienId) {
        params.push(filtres.bienId);
        where.push(`d.bien_id = $${params.length}`);
      }
      if (filtres.categorieId) {
        params.push(filtres.categorieId);
        where.push(`b.categorie_id = $${params.length}`);
      }
      if (filtres.exercice) {
        params.push(Number(filtres.exercice));
        where.push(
          `d.periode_id IN (
             SELECT p.id FROM comptabilite.periode p
             JOIN comptabilite.exercice e ON e.id = p.exercice_id
             WHERE e.entite_id = $1 AND e.annee = $${params.length}
           )`,
        );
      }
      const whereSql = where.join(' AND ');
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n
         FROM comptabilite.ligne_derogatoire d
         JOIN patrimoine.bien b ON b.id = d.bien_id
         WHERE ${whereSql}`,
        params,
      );
      params.push(taille, (page - 1) * taille);
      const rows = await client.query(
        `SELECT d.bien_id, b.code_bien, p.exercice_id,
                d.dotation_comptable::text, d.dotation_fiscale::text,
                d.dotation_derogatoire::text, d.reprise_derogatoire::text, d.cumul_derogatoire::text
         FROM comptabilite.ligne_derogatoire d
         JOIN patrimoine.bien b ON b.id = d.bien_id
         JOIN comptabilite.periode p ON p.id = d.periode_id
         WHERE ${whereSql}
         ORDER BY b.code_bien, p.date_debut
         LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params,
      );
      return {
        donnees: rows.rows.map((r) => mapLigne(r as Record<string, unknown>)),
        page,
        taille,
        total: Number(total.rows[0]!.n),
      };
    });
  }

  async listerParBien(entiteId: string, bienId: string): Promise<AmortissementDerogatoire[]> {
    return this.base.avecEntites([entiteId], async (client) => {
      const bien = await client.query(`SELECT id FROM patrimoine.bien WHERE entite_id = $1 AND id = $2`, [
        entiteId,
        bienId,
      ]);
      if (!bien.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Bien introuvable.');
      const rows = await client.query(
        `SELECT d.bien_id, b.code_bien, p.exercice_id,
                d.dotation_comptable::text, d.dotation_fiscale::text,
                d.dotation_derogatoire::text, d.reprise_derogatoire::text, d.cumul_derogatoire::text
         FROM comptabilite.ligne_derogatoire d
         JOIN patrimoine.bien b ON b.id = d.bien_id
         JOIN comptabilite.periode p ON p.id = d.periode_id
         WHERE d.entite_id = $1 AND d.bien_id = $2 AND d.statut = 'COMPTABILISEE'
         ORDER BY p.date_debut`,
        [entiteId, bienId],
      );
      return rows.rows.map((r) => mapLigne(r as Record<string, unknown>));
    });
  }
}

function mapLigne(r: Record<string, unknown>): AmortissementDerogatoire {
  return {
    bienId: String(r['bien_id']),
    codeBien: String(r['code_bien']),
    exerciceId: String(r['exercice_id']),
    dotationComptable: String(r['dotation_comptable']),
    dotationFiscale: String(r['dotation_fiscale']),
    dotation: String(r['dotation_derogatoire']),
    reprise: String(r['reprise_derogatoire']),
    cumul: String(r['cumul_derogatoire']),
    devise: 'XOF',
  };
}
