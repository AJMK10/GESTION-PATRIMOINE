import { Controller, Get, Inject, Param, Query, Res, UseGuards } from '@nestjs/common';
import type { AttestationNonDetention, FicheDetenteur, PageBienResume } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply } from 'fastify';

import { entierQuery, uuid } from '../referentiel/http.js';
import { GardeAuthentification } from '../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../socle/identite/entite-de-travail.js';
import { DetenteursService } from './detenteurs.service.js';

/** Fiche détenteur (US-043). */
@Controller('api/v1/detenteurs')
@UseGuards(GardeAuthentification)
export class DetenteursController {
  constructor(@Inject(DetenteursService) private readonly detenteurs: DetenteursService) {}

  @Get(':typeDetenteur/:detenteurId/biens')
  @PermissionExigee('detenteur:lire')
  async biens(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('typeDetenteur') typeDetenteur: string,
    @Param('detenteurId') detenteurId: string,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
    @Query('actuels') actuels?: string,
  ): Promise<PageBienResume> {
    return this.detenteurs.listerBiens(
      contexte.entiteIds[0]!,
      normaliserType(typeDetenteur),
      uuid(detenteurId, 'detenteurId'),
      entierQuery(page, 1, 1),
      entierQuery(taille, 50, 1, 200),
      actuels !== 'false',
    );
  }

  @Get(':typeDetenteur/:detenteurId/quitus')
  @PermissionExigee('detenteur:lire')
  async quitus(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('typeDetenteur') typeDetenteur: string,
    @Param('detenteurId') detenteurId: string,
  ): Promise<AttestationNonDetention[]> {
    return this.detenteurs.listerQuitus(
      contexte.entiteIds[0]!,
      normaliserType(typeDetenteur),
      uuid(detenteurId, 'detenteurId'),
    );
  }

  @Get(':typeDetenteur/:detenteurId')
  @PermissionExigee('detenteur:lire')
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('typeDetenteur') typeDetenteur: string,
    @Param('detenteurId') detenteurId: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<FicheDetenteur> {
    const type = normaliserType(typeDetenteur);
    const fiche = await this.detenteurs.lireFiche(
      contexte.entiteIds[0]!,
      type,
      uuid(detenteurId, 'detenteurId'),
    );
    void reponse.header('ETag', `"1"`);
    return fiche;
  }
}

function normaliserType(valeur: string): 'agent' | 'structure' {
  const t = valeur.toLowerCase();
  if (t === 'agent') return 'agent';
  if (t === 'structure') return 'structure';
  throw new ErreurMetier('REQUETE_INVALIDE', 'typeDetenteur doit être agent ou structure.');
}
