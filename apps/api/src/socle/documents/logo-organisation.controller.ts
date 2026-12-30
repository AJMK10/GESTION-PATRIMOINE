import { Body, Controller, Delete, Get, HttpCode, Inject, Put, Req, UseGuards } from '@nestjs/common';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyRequest } from 'fastify';

import { estObjet } from '../../referentiel/http.js';
import { contexteTrace } from '../audit/journal.service.js';
import { GardeAuthentification } from '../authentification/garde-authentification.js';
import { EntiteDeTravail, PermissionExigee, type ContexteEntite } from '../identite/entite-de-travail.js';
import { LogoOrganisationService } from './logo-organisation.js';

/** Logo de l'organisation, imprimé en tête des documents. */
@Controller('api/v1/organisation/logo')
@UseGuards(GardeAuthentification)
export class LogoOrganisationController {
  constructor(@Inject(LogoOrganisationService) private readonly logos: LogoOrganisationService) {}

  /** Toute personne qui peut consulter les biens imprime des documents : elle lit le logo. */
  @Get()
  @PermissionExigee('bien:lire')
  async lire(@EntiteDeTravail(false) contexte: ContexteEntite): Promise<{ image: string | null }> {
    return this.logos.lire(contexte.entiteIds[0]!);
  }

  @Put()
  @PermissionExigee('parametre-entite:modifier')
  async enregistrer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
  ): Promise<{ image: string | null }> {
    if (!estObjet(corps) || typeof corps['image'] !== 'string') {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Joignez l’image du logo.');
    }
    return this.logos.enregistrer(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      corps['image'],
      contexteTrace(requete),
    );
  }

  @Delete()
  @HttpCode(204)
  @PermissionExigee('parametre-entite:modifier')
  async retirer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
  ): Promise<void> {
    await this.logos.retirer(contexte.entiteIds[0]!, requete.acteur!.utilisateurId, contexteTrace(requete));
  }
}
