import { Body, Controller, Get, Headers, Inject, Param, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { CreationDefinitionAttribut, DefinitionAttribut } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { contexteTrace } from '../../socle/audit/journal.service.js';
import { GardeAuthentification } from '../../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../../socle/identite/entite-de-travail.js';
import { estObjet, texte, versionLue } from '../http.js';
import { AttributsService } from './attributs.service.js';

const TYPES = new Set(['TEXTE', 'NOMBRE', 'DATE', 'BOOLEEN', 'LISTE', 'MONTANT']);

/** Attributs dynamiques d'une catégorie (US-013). */
@Controller('api/v1/referentiels/categories/:id/attributs')
@UseGuards(GardeAuthentification)
export class AttributsController {
  constructor(@Inject(AttributsService) private readonly attributs: AttributsService) {}

  @Get()
  @PermissionExigee('categorie:lire')
  async lister(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
  ): Promise<DefinitionAttribut[]> {
    return this.attributs.lister(contexte.entiteIds[0]!, id);
  }

  @Post()
  @PermissionExigee('attribut-dynamique:gerer')
  async creer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<DefinitionAttribut> {
    const attribut = await this.attributs.creer(
      contexte.entiteIds[0]!,
      id,
      requete.acteur!.utilisateurId,
      creation(corps),
      contexteTrace(requete),
    );
    void reponse
      .status(201)
      .header('Location', `/api/v1/referentiels/categories/${id}/attributs/${attribut.id}`)
      .header('ETag', `"${attribut.version}"`);
    return attribut;
  }

  @Post(':attributId/desactivation')
  @PermissionExigee('attribut-dynamique:gerer')
  async desactiver(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Param('attributId') attributId: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() requete: FastifyRequest,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<DefinitionAttribut> {
    const attribut = await this.attributs.desactiver(
      contexte.entiteIds[0]!,
      id,
      attributId,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
    void reponse.status(200).header('ETag', `"${attribut.version}"`);
    return attribut;
  }
}

function creation(corps: unknown): CreationDefinitionAttribut {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps de création attendu.');
  const type = corps.type;
  if (typeof type !== 'string' || !TYPES.has(type)) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'Type d’attribut invalide.');
  }
  return {
    code: texte(corps.code, 40, true),
    libelle: texte(corps.libelle, 80, true),
    type: type as CreationDefinitionAttribut['type'],
    ...(corps.obligatoire !== undefined ? { obligatoire: Boolean(corps.obligatoire) } : {}),
    ...(corps.valeurParDefaut !== undefined ? { valeurParDefaut: String(corps.valeurParDefaut) } : {}),
    ...(corps.format !== undefined ? { format: texte(corps.format, 200, false) } : {}),
    ...(corps.valeursListe !== undefined
      ? {
          valeursListe: Array.isArray(corps.valeursListe)
            ? corps.valeursListe.map((v) => String(v))
            : (() => {
                throw new ErreurMetier('REQUETE_INVALIDE', 'valeursListe doit être un tableau.');
              })(),
        }
      : {}),
    ...(corps.filtrable !== undefined ? { filtrable: Boolean(corps.filtrable) } : {}),
    ...(corps.ordre !== undefined ? { ordre: Number(corps.ordre) } : {}),
  };
}
