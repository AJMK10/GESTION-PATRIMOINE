import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { PageTache, Tache } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { entierQuery, estObjet, motif, versionLue } from '../../referentiel/http.js';
import { contexteTrace } from '../audit/journal.service.js';
import { GardeAuthentification } from '../authentification/garde-authentification.js';
import { EntiteDeTravail, PermissionExigee, type ContexteEntite } from '../identite/entite-de-travail.js';
import { TachesService } from './taches.service.js';

/** Corbeille de tâches (US-091). */
@Controller('api/v1/taches')
@UseGuards(GardeAuthentification)
export class TachesController {
  constructor(@Inject(TachesService) private readonly taches: TachesService) {}

  @Get()
  @PermissionExigee('authentifie')
  async lister(
    @EntiteDeTravail(true) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
    @Query('statut') statut?: string | string[],
  ): Promise<PageTache> {
    const statuts = statut === undefined ? undefined : Array.isArray(statut) ? statut : [statut];
    return this.taches.lister(requete.acteur!, contexte.entiteIds, {
      page: entierQuery(page, 1, 1),
      taille: entierQuery(taille, 50, 1, 200),
      ...(statuts ? { statut: statuts } : {}),
    });
  }

  @Get(':id')
  @PermissionExigee('authentifie')
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Tache> {
    const tache = await this.taches.lire(requete.acteur!, contexte.entiteIds, id);
    void reponse.header('ETag', `"${tache.version}"`);
    return tache;
  }

  @Post(':id/prise-en-charge')
  @HttpCode(200)
  @PermissionExigee('authentifie')
  async priseEnCharge(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Tache> {
    const tache = await this.taches.prendreEnCharge(
      requete.acteur!,
      contexte.entiteIds,
      id,
      versionLue(ifMatch),
    );
    void reponse.header('ETag', `"${tache.version}"`);
    return tache;
  }

  @Post(':id/approbation')
  @HttpCode(200)
  @PermissionExigee('authentifie')
  async approuver(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Tache> {
    const tache = await this.taches.decider(
      requete.acteur!,
      contexte.entiteIds,
      id,
      versionLue(ifMatch),
      'APPROUVER',
      null,
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${tache.version}"`);
    return tache;
  }

  @Post(':id/rejet')
  @HttpCode(200)
  @PermissionExigee('authentifie')
  async rejeter(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Tache> {
    if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
    const tache = await this.taches.decider(
      requete.acteur!,
      contexte.entiteIds,
      id,
      versionLue(ifMatch),
      'REJETER',
      motif(corps['motif']),
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${tache.version}"`);
    return tache;
  }

  @Post(':id/renvoi')
  @HttpCode(200)
  @PermissionExigee('authentifie')
  async renvoyer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Tache> {
    if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
    const tache = await this.taches.decider(
      requete.acteur!,
      contexte.entiteIds,
      id,
      versionLue(ifMatch),
      'RENVOYER',
      motif(corps['motif']),
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${tache.version}"`);
    return tache;
  }
}
