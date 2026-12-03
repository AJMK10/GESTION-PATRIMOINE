import {
  Body,
  Controller,
  Get,
  Headers,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { CreationMarque, DemandeFusion, Desactivation, Marque, PageMarque } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { contexteTrace } from '../../socle/audit/journal.service.js';
import { GardeAuthentification } from '../../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../../socle/identite/entite-de-travail.js';
import { dateIso, entierQuery, estObjet, motif, texte, uuid, versionLue } from '../http.js';
import { MarquesService } from './marques.service.js';

/** Marques / fabricants (US-014). */
@Controller('api/v1/referentiels/marques')
@UseGuards(GardeAuthentification)
export class MarquesController {
  constructor(@Inject(MarquesService) private readonly marques: MarquesService) {}

  @Get()
  @PermissionExigee('fournisseur:lire')
  async lister(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
    @Query('q') q?: string,
    @Query('statut') statut?: string,
  ): Promise<PageMarque> {
    return this.marques.lister(contexte.entiteIds[0]!, {
      page: entierQuery(page, 1, 1),
      taille: entierQuery(taille, 50, 1, 200),
      ...(q ? { q } : {}),
      ...(statut ? { statut } : {}),
    });
  }

  @Get(':id')
  @PermissionExigee('fournisseur:lire')
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Marque> {
    const marque = await this.marques.lire(contexte.entiteIds[0]!, id);
    void reponse.header('ETag', `"${marque.version}"`);
    return marque;
  }

  @Post()
  @PermissionExigee('fournisseur:gerer')
  async creer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Marque> {
    const marque = await this.marques.creer(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      creation(corps),
      contexteTrace(requete),
    );
    void reponse
      .status(201)
      .header('Location', `/api/v1/referentiels/marques/${marque.id}`)
      .header('ETag', `"${marque.version}"`);
    return marque;
  }

  @Patch(':id')
  @PermissionExigee('fournisseur:gerer')
  async modifier(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Marque> {
    const marque = await this.marques.modifier(
      contexte.entiteIds[0]!,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      creation(corps, false),
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${marque.version}"`);
    return marque;
  }

  @Post(':id/desactivation')
  @PermissionExigee('fournisseur:gerer')
  async desactiver(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Marque> {
    const demande = desactivation(corps);
    const marque = await this.marques.desactiver(
      contexte.entiteIds[0]!,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      demande.motif,
      contexteTrace(requete),
    );
    void demande.dateEffet;
    void reponse.status(200).header('ETag', `"${marque.version}"`);
    return marque;
  }

  @Post(':id/fusion')
  @PermissionExigee('fournisseur:fusionner')
  async fusionner(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Marque> {
    const marque = await this.marques.fusionner(
      contexte.entiteIds[0]!,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      fusion(corps),
      contexteTrace(requete),
    );
    void reponse.status(200).header('ETag', `"${marque.version}"`);
    return marque;
  }
}

function desactivation(corps: unknown): Desactivation {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps de désactivation attendu.');
  return { dateEffet: dateIso(corps.dateEffet), motif: motif(corps.motif) };
}

function creation(corps: unknown, libelleObligatoire = true): CreationMarque {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps de création attendu.');
  return {
    libelle:
      corps.libelle !== undefined || libelleObligatoire ? texte(corps.libelle, 100, libelleObligatoire) : '',
    ...(corps.pays !== undefined ? { pays: texte(corps.pays, 2, false) } : {}),
  };
}

function fusion(corps: unknown): DemandeFusion {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps de fusion attendu.');
  if (!Array.isArray(corps.doublonIds) || corps.doublonIds.length === 0) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'Au moins un doublon est requis.');
  }
  return {
    doublonIds: corps.doublonIds.map((id) => uuid(id, 'doublonIds')),
    motif: motif(corps.motif),
  };
}
