import { Controller, Get, Inject, Param, Query, UseGuards } from '@nestjs/common';
import type { PageTacheAsynchrone, TacheAsynchrone } from '@sigp/contracts';

import { GardeAuthentification } from '../authentification/garde-authentification.js';
import { EntiteDeTravail, PermissionExigee, type ContexteEntite } from '../identite/entite-de-travail.js';
import { entierQuery } from '../../referentiel/http.js';
import { ImportsService } from '../imports/imports.service.js';

/** Suivi des traitements longs (US-019). */
@Controller('api/v1/taches-asynchrones')
@UseGuards(GardeAuthentification)
export class TachesAsynchronesController {
  constructor(@Inject(ImportsService) private readonly imports: ImportsService) {}

  @Get()
  @PermissionExigee('authentifie')
  async lister(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
  ): Promise<PageTacheAsynchrone> {
    return this.imports.listerTaches(contexte.entiteIds[0]!, {
      page: entierQuery(page, 1, 1),
      taille: entierQuery(taille, 50, 1, 200),
    });
  }

  @Get(':id')
  @PermissionExigee('authentifie')
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
  ): Promise<TacheAsynchrone> {
    return this.imports.lireTache(contexte.entiteIds[0]!, id);
  }
}
