import { Controller, Get, Inject, Param, Query, UseGuards } from '@nestjs/common';
import type { AmortissementDerogatoire, PageAmortissementDerogatoire } from '@sigp/contracts';

import { entierQuery, uuid } from '../referentiel/http.js';
import { GardeAuthentification } from '../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../socle/identite/entite-de-travail.js';
import { DerogatoiresService } from './derogatoires.service.js';

/** Amortissements dérogatoires (US-060 T1). */
@Controller('api/v1')
@UseGuards(GardeAuthentification)
export class DerogatoiresController {
  constructor(@Inject(DerogatoiresService) private readonly derogatoires: DerogatoiresService) {}

  @Get('amortissements-derogatoires')
  @PermissionExigee('plan-amortissement:lire')
  async lister(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
    @Query('exercice') exercice?: string,
    @Query('bienId') bienId?: string,
    @Query('categorieId') categorieId?: string,
  ): Promise<PageAmortissementDerogatoire> {
    return this.derogatoires.lister(
      contexte.entiteIds[0]!,
      entierQuery(page, 1, 1),
      entierQuery(taille, 50, 1, 200),
      {
        ...(exercice ? { exercice } : {}),
        ...(bienId ? { bienId: uuid(bienId, 'bienId') } : {}),
        ...(categorieId ? { categorieId: uuid(categorieId, 'categorieId') } : {}),
      },
    );
  }

  @Get('biens/:id/derogatoires')
  @PermissionExigee('plan-amortissement:lire')
  async listerParBien(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
  ): Promise<AmortissementDerogatoire[]> {
    return this.derogatoires.listerParBien(contexte.entiteIds[0]!, uuid(id, 'id'));
  }
}
