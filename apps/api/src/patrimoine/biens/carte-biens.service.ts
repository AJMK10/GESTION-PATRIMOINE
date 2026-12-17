import { Inject, Injectable } from '@nestjs/common';
import type { CarteBiens, LieuCarte } from '@sigp/contracts';

import { BaseDeDonnees } from '../../socle/base-de-donnees.service.js';

interface LigneLieu {
  id: string;
  code: string;
  libelle: string;
  niveau: LieuCarte['niveau'];
  version: number;
  nb_biens: number;
  latitude: number | null;
  longitude: number | null;
  position_de_id: string | null;
  position_de_libelle: string | null;
}

/** Carte des biens : un bien est montré à la position de son lieu, jamais à une position mesurée. */
@Injectable()
export class CarteBiensService {
  constructor(@Inject(BaseDeDonnees) private readonly base: BaseDeDonnees) {}

  async lire(entiteId: string): Promise<CarteBiens> {
    return this.base.avecEntites([entiteId], async (client) => {
      // Un lieu sans position reprend celle de son bâtiment ou de son site ; une ville ou un pays
      // sont trop vastes pour situer un bien.
      const lieux = await client.query<LigneLieu>(
        `WITH RECURSIVE remontee AS (
           SELECT l.id AS lieu_id, l.id, l.parent_id, l.libelle, l.latitude, l.longitude
           FROM referentiel.localisation l
           WHERE l.entite_id = $1
           UNION ALL
           SELECT r.lieu_id, p.id, p.parent_id, p.libelle, p.latitude, p.longitude
           FROM remontee r
           JOIN referentiel.localisation p ON p.id = r.parent_id AND p.entite_id = $1
           WHERE (r.latitude IS NULL OR r.longitude IS NULL)
             AND p.niveau IN ('SITE', 'BATIMENT', 'ETAGE')
         ), compte AS (
           SELECT localisation_id, count(*)::int AS nb
           FROM patrimoine.bien
           WHERE entite_id = $1 AND statut <> 'SORTI' AND localisation_id IS NOT NULL
           GROUP BY localisation_id
         )
         SELECT l.id, l.code, l.libelle, l.niveau, l.version, coalesce(c.nb, 0) AS nb_biens,
                r.latitude::float8 AS latitude, r.longitude::float8 AS longitude,
                r.id AS position_de_id, r.libelle AS position_de_libelle
         FROM referentiel.localisation l
         LEFT JOIN compte c ON c.localisation_id = l.id
         LEFT JOIN remontee r ON r.lieu_id = l.id AND r.latitude IS NOT NULL AND r.longitude IS NOT NULL
         WHERE l.entite_id = $1
           AND (c.nb > 0 OR (l.statut = 'ACTIF' AND l.niveau IN ('SITE', 'BATIMENT', 'ETAGE', 'LOCAL')))
         ORDER BY l.libelle, l.code`,
        [entiteId],
      );
      const autres = await client.query<{ sans_lieu: number; pays: string | null }>(
        `SELECT (SELECT count(*)::int FROM patrimoine.bien
                 WHERE entite_id = $1 AND statut <> 'SORTI' AND localisation_id IS NULL) AS sans_lieu,
                (SELECT a.pays FROM saas.abonnement a JOIN referentiel.entite e ON e.groupe_id = a.groupe_id
                 WHERE e.id = $1 LIMIT 1) AS pays`,
        [entiteId],
      );
      return {
        lieux: lieux.rows.map((l) => ({
          id: l.id,
          code: l.code,
          libelle: l.libelle,
          niveau: l.niveau,
          version: l.version,
          nbBiens: l.nb_biens,
          ...(l.latitude !== null && l.longitude !== null
            ? { latitude: l.latitude, longitude: l.longitude }
            : {}),
          ...(l.position_de_id && l.position_de_id !== l.id && l.position_de_libelle
            ? { positionDe: l.position_de_libelle }
            : {}),
        })),
        biensSansLieu: autres.rows[0]?.sans_lieu ?? 0,
        ...(autres.rows[0]?.pays ? { pays: autres.rows[0].pays } : {}),
      };
    });
  }
}
