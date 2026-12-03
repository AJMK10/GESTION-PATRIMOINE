import {
  Body,
  Controller,
  Get,
  Headers,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { CreationValeurReferentiel, PageValeurReferentiel, ValeurReferentiel } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { contexteTrace } from '../../socle/audit/journal.service.js';
import { GardeAuthentification } from '../../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../../socle/identite/entite-de-travail.js';
import { entierQuery, estObjet, texte, versionLue } from '../http.js';
import { ListesService } from './listes.service.js';

/** Listes de valeurs (US-016). */
@Controller('api/v1/referentiels/listes')
@UseGuards(GardeAuthentification)
export class ListesController {
  constructor(@Inject(ListesService) private readonly listes: ListesService) {}

  @Get(':typeReferentiel')
  @PermissionExigee('categorie:lire')
  async lister(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('typeReferentiel') typeReferentiel: string,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
    @Query('q') q?: string,
    @Query('statut') statut?: string,
  ): Promise<PageValeurReferentiel> {
    return this.listes.lister(contexte.entiteIds[0]!, typeReferentiel, {
      page: entierQuery(page, 1, 1),
      taille: entierQuery(taille, 50, 1, 200),
      ...(q ? { q } : {}),
      ...(statut ? { statut } : {}),
    });
  }

  @Post(':typeReferentiel')
  @PermissionExigee('liste-valeur:gerer')
  async creer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('typeReferentiel') typeReferentiel: string,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<ValeurReferentiel> {
    const valeur = await this.listes.creer(
      contexte.entiteIds[0]!,
      typeReferentiel,
      requete.acteur!.utilisateurId,
      creation(corps),
      contexteTrace(requete),
    );
    void reponse
      .status(201)
      .header('Location', `/api/v1/referentiels/listes/${typeReferentiel}/${valeur.id}`)
      .header('ETag', `"${valeur.version}"`);
    return valeur;
  }
}

/** Actions isolées (évite les conflits de routage Nest sur les chemins imbriqués). */
@Controller('api/v1/referentiels/valeurs')
@UseGuards(GardeAuthentification)
export class ValeursActionsController {
  constructor(@Inject(ListesService) private readonly listes: ListesService) {}

  @Put(':id')
  @PermissionExigee('liste-valeur:gerer')
  async modifier(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<ValeurReferentiel> {
    if (!estObjet(corps) || typeof corps.typeReferentiel !== 'string') {
      throw new ErreurMetier('REQUETE_INVALIDE', 'typeReferentiel obligatoire.');
    }
    const valeur = await this.listes.modifier(
      contexte.entiteIds[0]!,
      corps.typeReferentiel,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      texte(corps.libelle, 150, true),
      contexteTrace(requete),
    );
    void reponse.status(200).header('ETag', `"${valeur.version}"`);
    return valeur;
  }

  @Post(':id/desactivation')
  @PermissionExigee('liste-valeur:gerer')
  async desactiver(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<ValeurReferentiel> {
    if (!estObjet(corps) || typeof corps.typeReferentiel !== 'string') {
      throw new ErreurMetier('REQUETE_INVALIDE', 'typeReferentiel obligatoire.');
    }
    const valeur = await this.listes.desactiver(
      contexte.entiteIds[0]!,
      corps.typeReferentiel,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
    void reponse.status(200).header('ETag', `"${valeur.version}"`);
    return valeur;
  }
}

function creation(corps: unknown): CreationValeurReferentiel {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps de création attendu.');
  return {
    code: texte(corps.code, 30, true),
    libelle: texte(corps.libelle, 150, true),
    ...(corps.ordre !== undefined ? { ordre: Number(corps.ordre) } : {}),
  };
}
