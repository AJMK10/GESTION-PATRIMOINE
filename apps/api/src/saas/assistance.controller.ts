import { Body, Controller, Get, HttpCode, Inject, Param, Post, Req, UseGuards } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';

import { estObjet, uuid } from '../referentiel/http.js';
import { GardeAuthentification } from '../socle/authentification/garde-authentification.js';
import {
  type ContexteEntite,
  EntiteDeTravail,
  PermissionExigee,
} from '../socle/identite/entite-de-travail.js';
import { AssistanceService, lireSignalement, type SignalementVue } from './assistance.service.js';

/** « Aide et problèmes » : tout utilisateur connecté peut écrire à l'équipe d'exploitation. */
@Controller('api/v1/assistance/signalements')
@UseGuards(GardeAuthentification)
export class AssistanceController {
  constructor(@Inject(AssistanceService) private readonly assistance: AssistanceService) {}

  @Get()
  @PermissionExigee('authentifie')
  lister(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
  ): Promise<SignalementVue[]> {
    return this.assistance.lister(contexte.entiteIds[0] as string, requete.acteur!.utilisateurId);
  }

  @Post()
  @HttpCode(201)
  @PermissionExigee('authentifie')
  signaler(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
  ): Promise<{ id: string }> {
    return this.assistance.signaler(
      contexte.entiteIds[0] as string,
      requete.acteur!,
      lireSignalement(estObjet(corps) ? corps : {}),
    );
  }

  @Post(':id/messages')
  @HttpCode(204)
  @PermissionExigee('authentifie')
  poursuivre(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Param('id') id: string,
    @Body() corps: unknown,
  ): Promise<void> {
    return this.assistance.poursuivre(
      contexte.entiteIds[0] as string,
      requete.acteur!,
      uuid(id, 'id'),
      estObjet(corps) ? corps : {},
    );
  }
}
