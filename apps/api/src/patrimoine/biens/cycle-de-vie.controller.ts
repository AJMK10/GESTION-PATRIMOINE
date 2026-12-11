import { Controller, Get, Inject, UseGuards } from '@nestjs/common';
import type { CycleDeVie } from '@sigp/contracts';

import { GardeAuthentification } from '../../socle/authentification/garde-authentification.js';
import { BaseDeDonnees } from '../../socle/base-de-donnees.service.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../../socle/identite/entite-de-travail.js';

/** Cycle de vie du bien (AJ-09, AJ-10) : libellés uniques des statuts et transitions autorisées. */
@Controller('api/v1/cycle-de-vie')
@UseGuards(GardeAuthentification)
export class CycleDeVieController {
  constructor(@Inject(BaseDeDonnees) private readonly base: BaseDeDonnees) {}

  @Get()
  @PermissionExigee('bien:lire')
  async lire(@EntiteDeTravail(false) c: ContexteEntite): Promise<CycleDeVie> {
    return this.base.avecEntites(c.entiteIds, async (client) => {
      const statuts = await client.query<{
        objet: CycleDeVie['statuts'][number]['objet'];
        code: string;
        libelle: string;
        description: string;
        ordre: number;
        terminal: boolean;
      }>(
        `SELECT objet, code, libelle, description, ordre, terminal FROM patrimoine.statut_cycle_vie
         ORDER BY CASE objet WHEN 'BIEN' THEN 1 WHEN 'REGIME' THEN 2 ELSE 3 END, ordre`,
      );
      const transitions = await client.query<{
        code: string;
        de: string | null;
        vers: string;
        declencheur: string;
        mode: string | null;
        source: string;
      }>(
        `SELECT code, statut_de AS de, statut_vers AS vers, declencheur, mode_sortie_requis AS mode, source
         FROM patrimoine.transition_statut WHERE actif ORDER BY code`,
      );
      const regimes = await client.query<{
        code: string;
        de: string | null;
        vers: string;
        declencheur: string;
        source: string;
      }>(
        `SELECT code, regime_de AS de, regime_vers AS vers, declencheur, source
         FROM patrimoine.transition_regime ORDER BY code`,
      );
      return {
        statuts: statuts.rows.map((r) => ({ ...r, ordre: Number(r.ordre) })),
        transitions: transitions.rows.map((t) => ({
          code: t.code,
          de: t.de,
          vers: t.vers,
          declencheur: t.declencheur,
          modeSortieRequis: t.mode,
          source: t.source,
        })),
        transitionsRegime: regimes.rows.map((t) => ({ ...t, modeSortieRequis: null })),
      };
    });
  }
}
