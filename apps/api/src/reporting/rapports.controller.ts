import { Controller, Get, Inject, Param, Query, Res, UseGuards } from '@nestjs/common';
import type { DefinitionEtat } from '@sigp/contracts';
import type { FastifyReply } from 'fastify';

import { texte } from '../referentiel/http.js';
import { GardeAuthentification } from '../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../socle/identite/entite-de-travail.js';
import { RapportsService } from './rapports.service.js';

/** États standards (US-101). */
@Controller('api/v1/rapports')
@UseGuards(GardeAuthentification)
export class RapportsController {
  constructor(@Inject(RapportsService) private readonly rapports: RapportsService) {}

  @Get()
  @PermissionExigee('etat:produire')
  lister(): DefinitionEtat[] {
    return this.rapports.lister();
  }

  @Get(':codeEtat')
  @PermissionExigee('etat:produire')
  async produire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('codeEtat') codeEtat: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
    @Query('format') format = 'csv',
    @Query('exercice') exercice?: string,
    @Query('plan') plan?: string,
    @Query('bienId') bienId?: string,
    @Query('du') du?: string,
    @Query('au') au?: string,
    @Query('campagneId') campagneId?: string,
    @Query('localisationId') localisationId?: string,
    @Query('detenteurId') detenteurId?: string,
  ): Promise<string | Buffer> {
    const fichier = await this.rapports.produire(
      contexte.entiteIds[0]!,
      texte(codeEtat, 10, true).toUpperCase(),
      texte(format, 10, true),
      {
        ...(exercice ? { exercice } : {}),
        ...(plan ? { plan: plan.toUpperCase() } : {}),
        ...(bienId ? { bienId } : {}),
        ...(du ? { du } : {}),
        ...(au ? { au } : {}),
        ...(campagneId ? { campagneId } : {}),
        ...(localisationId ? { localisationId } : {}),
        ...(detenteurId ? { detenteurId } : {}),
      },
    );
    void reponse
      .header('content-type', fichier.contentType)
      .header('content-disposition', `attachment; filename="${fichier.nomFichier}"`);
    return fichier.contenu;
  }
}
