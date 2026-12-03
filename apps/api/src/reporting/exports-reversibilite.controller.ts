import { Body, Controller, Get, Headers, Inject, Param, Post, Req, Res, UseGuards } from '@nestjs/common';
import type {
  DemandeExportReversibilite,
  ExportReversibilite,
  Manifeste,
  TacheAsynchrone,
} from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { estObjet, motif, uuid, versionLue } from '../referentiel/http.js';
import { GardeAuthentification } from '../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../socle/identite/entite-de-travail.js';
import { ExportsReversibiliteService } from './exports-reversibilite.service.js';

/** Exports de réversibilité (US-103 T1). */
@Controller('api/v1/exports-reversibilite')
@UseGuards(GardeAuthentification)
export class ExportsReversibiliteController {
  constructor(@Inject(ExportsReversibiliteService) private readonly exports: ExportsReversibiliteService) {}

  @Post()
  @PermissionExigee('export-reversibilite:creer')
  async demander(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Headers('idempotency-key') cle: string | undefined,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<ExportReversibilite> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    if (!estObjet(corps) || (corps['format'] !== 'CSV_ZIP' && corps['format'] !== 'JSON_ZIP')) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'format CSV_ZIP ou JSON_ZIP obligatoire.');
    }
    const demande: DemandeExportReversibilite = {
      format: corps['format'],
      ...(typeof corps['inclureDocuments'] === 'boolean'
        ? { inclureDocuments: corps['inclureDocuments'] }
        : {}),
      ...(Array.isArray(corps['entiteIds'])
        ? { entiteIds: corps['entiteIds'].map((x) => uuid(x, 'entiteIds')) }
        : {}),
    };
    const export_ = await this.exports.demander(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      demande,
    );
    void reponse
      .status(201)
      .header('Location', `/api/v1/exports-reversibilite/${export_.id}`)
      .header('ETag', `"${export_.version}"`);
    return export_;
  }

  @Get(':id')
  @PermissionExigee('export-reversibilite:creer')
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<ExportReversibilite> {
    const export_ = await this.exports.lire(contexte.entiteIds[0]!, uuid(id, 'id'));
    void reponse.header('ETag', `"${export_.version}"`);
    return export_;
  }

  @Get(':id/manifeste')
  @PermissionExigee('export-reversibilite:creer')
  async manifeste(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
  ): Promise<Manifeste> {
    return this.exports.lireManifeste(contexte.entiteIds[0]!, uuid(id, 'id'));
  }

  @Post(':id/approbation')
  @PermissionExigee('export-reversibilite:valider')
  async approuver(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Headers('idempotency-key') cle: string | undefined,
    @Req() requete: FastifyRequest,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<TacheAsynchrone> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    const tache = await this.exports.approuver(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      uuid(id, 'id'),
      versionLue(ifMatch),
    );
    void reponse
      .status(202)
      .header('Location', `/api/v1/taches-asynchrones/${tache.id}`)
      .header('Retry-After', '2');
    return tache;
  }

  @Post(':id/rejet')
  @PermissionExigee('export-reversibilite:valider')
  async rejeter(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() corps: unknown,
    @Req() requete: FastifyRequest,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<ExportReversibilite> {
    const texteMotif = estObjet(corps) ? motif(corps['motif']) : motif(undefined);
    const export_ = await this.exports.rejeter(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      uuid(id, 'id'),
      versionLue(ifMatch),
      texteMotif,
    );
    void reponse.status(200).header('ETag', `"${export_.version}"`);
    return export_;
  }
}
