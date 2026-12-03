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
import type { CreationModele, DemandeFusion, Desactivation, Modele, PageModele } from '@sigp/contracts';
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
import { ModelesService } from './modeles.service.js';

/** Modèles (US-014). */
@Controller('api/v1/referentiels/modeles')
@UseGuards(GardeAuthentification)
export class ModelesController {
  constructor(@Inject(ModelesService) private readonly modeles: ModelesService) {}

  @Get()
  @PermissionExigee('fournisseur:lire')
  async lister(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
    @Query('q') q?: string,
    @Query('statut') statut?: string,
    @Query('marqueId') marqueId?: string,
    @Query('categorieId') categorieId?: string,
  ): Promise<PageModele> {
    return this.modeles.lister(contexte.entiteIds[0]!, {
      page: entierQuery(page, 1, 1),
      taille: entierQuery(taille, 50, 1, 200),
      ...(q ? { q } : {}),
      ...(statut ? { statut } : {}),
      ...(marqueId ? { marqueId } : {}),
      ...(categorieId ? { categorieId } : {}),
    });
  }

  @Get(':id')
  @PermissionExigee('fournisseur:lire')
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Modele> {
    const modele = await this.modeles.lire(contexte.entiteIds[0]!, id);
    void reponse.header('ETag', `"${modele.version}"`);
    return modele;
  }

  @Post()
  @PermissionExigee('fournisseur:gerer')
  async creer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Modele> {
    const modele = await this.modeles.creer(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      creation(corps),
      contexteTrace(requete),
    );
    void reponse
      .status(201)
      .header('Location', `/api/v1/referentiels/modeles/${modele.id}`)
      .header('ETag', `"${modele.version}"`);
    return modele;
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
  ): Promise<Modele> {
    const modele = await this.modeles.modifier(
      contexte.entiteIds[0]!,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      creation(corps, false),
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${modele.version}"`);
    return modele;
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
  ): Promise<Modele> {
    const demande = desactivation(corps);
    const modele = await this.modeles.desactiver(
      contexte.entiteIds[0]!,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      demande.motif,
      contexteTrace(requete),
    );
    void demande.dateEffet;
    void reponse.status(200).header('ETag', `"${modele.version}"`);
    return modele;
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
  ): Promise<Modele> {
    const modele = await this.modeles.fusionner(
      contexte.entiteIds[0]!,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      fusion(corps),
      contexteTrace(requete),
    );
    void reponse.status(200).header('ETag', `"${modele.version}"`);
    return modele;
  }
}

function desactivation(corps: unknown): Desactivation {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps de désactivation attendu.');
  return { dateEffet: dateIso(corps.dateEffet), motif: motif(corps.motif) };
}

function creation(corps: unknown, obligatoire = true): CreationModele {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps de création attendu.');
  if (obligatoire) {
    return {
      marqueId: uuid(corps.marqueId, 'marqueId'),
      libelle: texte(corps.libelle, 100, true),
      ...(corps.categorieIds !== undefined
        ? {
            categorieIds: Array.isArray(corps.categorieIds)
              ? corps.categorieIds.map((id) => uuid(id, 'categorieIds'))
              : (() => {
                  throw new ErreurMetier('REQUETE_INVALIDE', 'categorieIds doit être un tableau.');
                })(),
          }
        : {}),
      ...(corps.caracteristiques !== undefined
        ? { caracteristiques: texte(corps.caracteristiques, 2000, false) }
        : {}),
    };
  }
  return {
    marqueId:
      corps.marqueId !== undefined ? uuid(corps.marqueId, 'marqueId') : (undefined as unknown as string),
    libelle: corps.libelle !== undefined ? texte(corps.libelle, 100, true) : (undefined as unknown as string),
    ...(corps.categorieIds !== undefined
      ? {
          categorieIds: Array.isArray(corps.categorieIds)
            ? corps.categorieIds.map((id) => uuid(id, 'categorieIds'))
            : (() => {
                throw new ErreurMetier('REQUETE_INVALIDE', 'categorieIds doit être un tableau.');
              })(),
        }
      : {}),
    ...(corps.caracteristiques !== undefined
      ? { caracteristiques: texte(corps.caracteristiques, 2000, false) }
      : {}),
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
