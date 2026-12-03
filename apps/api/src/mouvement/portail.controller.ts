import { Controller, Get, Inject, Param, Query, Req, UseGuards } from '@nestjs/common';
import type { BienPortail, PageBienPortail, PieceASigner } from '@sigp/contracts';
import type { FastifyRequest } from 'fastify';

import { entierQuery, uuid } from '../referentiel/http.js';
import { GardeAuthentification } from '../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../socle/identite/entite-de-travail.js';
import { PortailService } from './portail.service.js';

/** Portail détenteur (US-047 T1). */
@Controller('api/v1/portail')
@UseGuards(GardeAuthentification)
export class PortailController {
  constructor(@Inject(PortailService) private readonly portail: PortailService) {}

  @Get('mes-biens')
  @PermissionExigee('portail:consulter')
  async mesBiens(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
  ): Promise<PageBienPortail> {
    return this.portail.mesBiens(
      contexte.entiteIds[0]!,
      requete.acteur!.agentId,
      entierQuery(page, 1, 1),
      entierQuery(taille, 50, 1, 200),
    );
  }

  @Get('mes-biens/:id')
  @PermissionExigee('portail:consulter')
  async monBien(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Param('id') id: string,
  ): Promise<BienPortail> {
    return this.portail.monBien(contexte.entiteIds[0]!, requete.acteur!.agentId, uuid(id, 'id'));
  }

  @Get('pieces-a-signer')
  @PermissionExigee('portail:consulter')
  async piecesASigner(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
  ): Promise<PieceASigner[]> {
    return this.portail.piecesASigner(contexte.entiteIds[0]!, requete.acteur!.agentId);
  }
}
