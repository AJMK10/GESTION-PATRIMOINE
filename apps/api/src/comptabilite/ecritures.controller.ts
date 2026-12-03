import { Controller, Get, Inject, Param, Query, UseGuards } from '@nestjs/common';
import type { Ecriture, PageEcriture } from '@sigp/contracts';

import { entierQuery, uuid } from '../referentiel/http.js';
import { GardeAuthentification } from '../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../socle/identite/entite-de-travail.js';
import { EcrituresService } from './ecritures.service.js';

/** Écritures comptables (US-057 T1). */
@Controller('api/v1/ecritures')
@UseGuards(GardeAuthentification)
export class EcrituresController {
  constructor(@Inject(EcrituresService) private readonly ecritures: EcrituresService) {}

  @Get()
  @PermissionExigee('ecriture:lire')
  async lister(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
  ): Promise<PageEcriture> {
    return this.ecritures.lister(
      contexte.entiteIds[0]!,
      entierQuery(page, 1, 1),
      entierQuery(taille, 50, 1, 200),
    );
  }

  @Get(':id')
  @PermissionExigee('ecriture:lire')
  async lire(@EntiteDeTravail(false) contexte: ContexteEntite, @Param('id') id: string): Promise<Ecriture> {
    return this.ecritures.lire(contexte.entiteIds[0]!, uuid(id, 'id'));
  }
}
