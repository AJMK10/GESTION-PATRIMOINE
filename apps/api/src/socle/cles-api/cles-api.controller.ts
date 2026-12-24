import { Body, Controller, Get, HttpCode, Inject, Param, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { CleApi, CleApiCreee, CreationCleApi, DroitCleApi } from '@sigp/contracts';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { contexteTrace } from '../audit/journal.service.js';
import { GardeAuthentification } from '../authentification/garde-authentification.js';
import {
  type ContexteEntite,
  EntiteDeTravail,
  ModuleExige,
  PermissionExigee,
} from '../identite/entite-de-travail.js';
import { ClesApiService, PERMISSION_GERER_CLES } from './cles-api.service.js';

/**
 * Clés d'accès à l'API (matrice n° 48), gérées par les administrateurs de l'organisation.
 * Une clé ne peut pas appeler ces routes (droit « cle-api:gerer » jamais confié à une clé).
 */
@Controller('api/v1/cles-api')
@UseGuards(GardeAuthentification)
export class ClesApiController {
  constructor(@Inject(ClesApiService) private readonly service: ClesApiService) {}

  @Get()
  @PermissionExigee(PERMISSION_GERER_CLES)
  @ModuleExige('API_BI')
  async lister(@EntiteDeTravail(false) contexte: ContexteEntite): Promise<CleApi[]> {
    return this.service.lister(contexte.entiteIds[0]!);
  }

  @Get('droits-possibles')
  @PermissionExigee(PERMISSION_GERER_CLES)
  @ModuleExige('API_BI')
  async droitsPossibles(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
  ): Promise<DroitCleApi[]> {
    return this.service.droitsPossibles(requete.acteur!, contexte.entiteIds[0]!);
  }

  /** La clé complète n'est rendue qu'ici, une seule fois, et jamais mise en cache. */
  @Post()
  @HttpCode(201)
  @PermissionExigee(PERMISSION_GERER_CLES)
  @ModuleExige('API_BI')
  async creer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Res({ passthrough: true }) reponse: FastifyReply,
    @Body() corps: CreationCleApi,
  ): Promise<CleApiCreee> {
    void reponse.header('cache-control', 'no-store').header('pragma', 'no-cache');
    return this.service.creer(
      requete.acteur!,
      contexte.entiteIds[0]!,
      (corps ?? {}) as CreationCleApi,
      contexteTrace(requete),
    );
  }

  @Post(':id/revocation')
  @HttpCode(200)
  @PermissionExigee(PERMISSION_GERER_CLES)
  @ModuleExige('API_BI')
  async revoquer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Param('id') id: string,
    @Body() corps: { motif?: unknown } | undefined,
  ): Promise<CleApi> {
    const motif = typeof corps?.motif === 'string' ? corps.motif : null;
    return this.service.revoquer(requete.acteur!, contexte.entiteIds[0]!, id, motif, contexteTrace(requete));
  }
}
