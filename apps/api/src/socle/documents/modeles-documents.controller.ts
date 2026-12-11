import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { estObjet, texte, uuid, versionLue } from '../../referentiel/http.js';
import { contexteTrace } from '../audit/journal.service.js';
import { GardeAuthentification } from '../authentification/garde-authentification.js';
import { EntiteDeTravail, PermissionExigee, type ContexteEntite } from '../identite/entite-de-travail.js';
import { TAILLE_MAX_GABARIT } from './gabarits.js';
import {
  type ModeleDocument,
  ModelesDocumentsService,
  type TypeDocumentResume,
} from './modeles-documents.service.js';

function gabaritOptionnel(v: unknown): string | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'string' || v.trim().length === 0) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'gabarit : texte HTML attendu.');
  }
  if (v.length > TAILLE_MAX_GABARIT) {
    throw new ErreurMetier('REQUETE_INVALIDE', `gabarit : ${TAILLE_MAX_GABARIT} caractères au plus.`);
  }
  return v;
}

/** Modèles de documents (WKF-04) : PV, bordereaux — versionnés et validés (Q-109). */
@Controller('api/v1/modeles-documents')
@UseGuards(GardeAuthentification)
export class ModelesDocumentsController {
  constructor(@Inject(ModelesDocumentsService) private readonly modeles: ModelesDocumentsService) {}

  @Get('catalogue')
  @PermissionExigee('modele-document:lire')
  catalogue(): ReturnType<ModelesDocumentsService['catalogue']> {
    return this.modeles.catalogue();
  }

  @Get()
  @PermissionExigee('modele-document:lire')
  async types(@EntiteDeTravail(false) c: ContexteEntite): Promise<TypeDocumentResume[]> {
    return this.modeles.types(c.entiteIds[0]!);
  }

  @Get('a-valider')
  @PermissionExigee('circuit:valider')
  async aValider(@EntiteDeTravail(false) c: ContexteEntite): Promise<TypeDocumentResume[]> {
    return (await this.modeles.types(c.entiteIds[0]!)).filter((t) => t.brouillon);
  }

  @Get('types/:code/versions')
  @PermissionExigee('modele-document:lire')
  async versions(
    @EntiteDeTravail(false) c: ContexteEntite,
    @Param('code') code: string,
  ): Promise<ModeleDocument[]> {
    return this.modeles.versions(c.entiteIds[0]!, code);
  }

  @Get(':id')
  @PermissionExigee('modele-document:lire')
  async lire(
    @EntiteDeTravail(false) c: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<ModeleDocument> {
    const m = await this.modeles.lire(c.entiteIds[0]!, uuid(id, 'id'));
    void reponse.header('ETag', `"${m.version}"`);
    return m;
  }

  @Post()
  @PermissionExigee('modele-document:gerer')
  async creer(
    @EntiteDeTravail(false) c: ContexteEntite,
    @Req() req: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<ModeleDocument> {
    if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
    const libelle = corps['libelle'] === undefined ? undefined : texte(corps['libelle'], 200, false);
    const gabarit = gabaritOptionnel(corps['gabarit']);
    const m = await this.modeles.creerBrouillon(
      c.entiteIds[0]!,
      req.acteur!.utilisateurId,
      {
        code: texte(corps['code'], 40, true),
        ...(libelle ? { libelle } : {}),
        ...(gabarit ? { gabarit } : {}),
      },
      contexteTrace(req),
    );
    void reponse.status(201).header('ETag', `"${m.version}"`);
    return m;
  }

  @Put(':id')
  @PermissionExigee('modele-document:gerer')
  async modifier(
    @EntiteDeTravail(false) c: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() req: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<ModeleDocument> {
    if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
    const libelle = corps['libelle'] === undefined ? undefined : texte(corps['libelle'], 200, false);
    const gabarit = gabaritOptionnel(corps['gabarit']);
    const m = await this.modeles.modifierBrouillon(
      c.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      req.acteur!.utilisateurId,
      { ...(libelle ? { libelle } : {}), ...(gabarit ? { gabarit } : {}) },
      contexteTrace(req),
    );
    void reponse.header('ETag', `"${m.version}"`);
    return m;
  }

  @Delete(':id')
  @HttpCode(204)
  @PermissionExigee('modele-document:gerer')
  async abandonner(
    @EntiteDeTravail(false) c: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() req: FastifyRequest,
  ): Promise<void> {
    await this.modeles.abandonnerBrouillon(
      c.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      req.acteur!.utilisateurId,
      contexteTrace(req),
    );
  }

  @Post(':id/validation')
  @HttpCode(200)
  @PermissionExigee('circuit:valider')
  async valider(
    @EntiteDeTravail(false) c: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<ModeleDocument> {
    const m = await this.modeles.valider(
      c.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      req.acteur!.utilisateurId,
      contexteTrace(req),
    );
    void reponse.header('ETag', `"${m.version}"`);
    return m;
  }

  @Post('apercu')
  @HttpCode(200)
  @PermissionExigee('modele-document:lire')
  apercu(@Body() corps: unknown): { html: string } {
    if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
    const gabarit = gabaritOptionnel(corps['gabarit']);
    if (!gabarit) throw new ErreurMetier('REQUETE_INVALIDE', 'gabarit obligatoire.');
    return this.modeles.apercu(texte(corps['code'], 40, true), gabarit);
  }
}
