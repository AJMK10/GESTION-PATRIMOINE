import { Body, Controller, Get, Inject, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { CreationTauxChange, PageTauxChange, TauxChange } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { contexteTrace } from '../../socle/audit/journal.service.js';
import { GardeAuthentification } from '../../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../../socle/identite/entite-de-travail.js';
import { dateIso, entierQuery, estObjet, texte } from '../http.js';
import { TauxService } from './taux.service.js';

/** Taux de change (US-016, Q-24). */
@Controller('api/v1/referentiels/devises/:codeDevise/taux')
@UseGuards(GardeAuthentification)
export class TauxController {
  constructor(@Inject(TauxService) private readonly taux: TauxService) {}

  @Get()
  @PermissionExigee('parametre-entite:lire')
  async lister(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('codeDevise') codeDevise: string,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
    @Query('du') du?: string,
    @Query('au') au?: string,
    @Query('aLaDate') aLaDate?: string,
  ): Promise<PageTauxChange> {
    return this.taux.lister(contexte.entiteIds[0]!, codeDevise, {
      page: entierQuery(page, 1, 1),
      taille: entierQuery(taille, 50, 1, 200),
      ...(du ? { du } : {}),
      ...(au ? { au } : {}),
      ...(aLaDate ? { aLaDate } : {}),
    });
  }

  @Post()
  @PermissionExigee('taux-change:saisir')
  async saisir(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('codeDevise') codeDevise: string,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<TauxChange> {
    const taux = await this.taux.saisir(
      contexte.entiteIds[0]!,
      codeDevise,
      requete.acteur!.utilisateurId,
      creation(corps),
      contexteTrace(requete),
    );
    void reponse
      .status(201)
      .header('Location', `/api/v1/referentiels/devises/${codeDevise}/taux/${taux.id}`)
      .header('ETag', `"${taux.version}"`);
    return taux;
  }
}

function creation(corps: unknown): CreationTauxChange {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps de création attendu.');
  return {
    deviseCible: texte(corps.deviseCible, 3, true).toUpperCase() as CreationTauxChange['deviseCible'],
    date: dateIso(corps.date),
    taux: String(corps.taux),
  };
}
