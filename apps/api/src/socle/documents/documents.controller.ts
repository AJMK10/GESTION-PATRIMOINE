import {
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Document, LienTelechargement, PageDocument } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { entierQuery, uuid } from '../../referentiel/http.js';
import { contexteTrace } from '../audit/journal.service.js';
import { GardeAuthentification } from '../authentification/garde-authentification.js';
import { EntiteDeTravail, PermissionExigee, type ContexteEntite } from '../identite/entite-de-travail.js';
import { DocumentsService, verifierSignatureTelechargement } from './documents.service.js';

/** Documents GED (US-026). */
@Controller('api/v1')
@UseGuards(GardeAuthentification)
export class DocumentsController {
  constructor(@Inject(DocumentsService) private readonly documents: DocumentsService) {}

  @Get('biens/:id/documents')
  @PermissionExigee('document:lire')
  async listerBien(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
    @Query('q') q?: string,
  ): Promise<PageDocument> {
    return this.documents.listerParBien(contexte.entiteIds[0]!, id, {
      page: entierQuery(page, 1, 1),
      taille: entierQuery(taille, 50, 1, 200),
      ...(q ? { q } : {}),
    });
  }

  @Get('documents')
  @PermissionExigee('document:lire')
  async lister(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
    @Query('q') q?: string,
    @Query('objetType') objetType?: string,
    @Query('objetId') objetId?: string,
    @Query('type') type?: string,
  ): Promise<PageDocument> {
    return this.documents.lister(contexte.entiteIds[0]!, {
      page: entierQuery(page, 1, 1),
      taille: entierQuery(taille, 50, 1, 200),
      ...(q ? { q } : {}),
      ...(objetType ? { objetType } : {}),
      ...(objetId ? { objetId } : {}),
      ...(type ? { type } : {}),
    });
  }

  @Post('documents')
  @PermissionExigee('document:deposer')
  async deposer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Document> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    const depot = await lireDepotMultipart(requete);
    const { document, rejouee } = await this.documents.deposer(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      depot,
      cle.trim(),
      contexteTrace(requete),
    );
    void reponse
      .status(201)
      .header('Location', `/api/v1/documents/${document.id}`)
      .header('ETag', `"${document.version ?? 1}"`);
    if (rejouee) void reponse.header('Idempotency-Replayed', 'true');
    return document;
  }

  @Delete('documents/:id')
  @HttpCode(204)
  @PermissionExigee('document:deposer')
  async retirer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
  ): Promise<void> {
    await this.documents.retirer(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
  }

  @Get('documents/:id')
  @PermissionExigee('document:lire')
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Document> {
    const document = await this.documents.lire(contexte.entiteIds[0]!, id);
    void reponse.header('ETag', `"${document.version ?? 1}"`);
    return document;
  }

  @Get('documents/:id/contenu')
  @PermissionExigee('document:lire')
  async contenu(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
  ): Promise<LienTelechargement> {
    return this.documents.lienTelechargement(contexte.entiteIds[0]!, id);
  }

  @Get('documents/:id/fichier')
  @PermissionExigee('document:lire')
  async fichier(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Query('exp') exp: string | undefined,
    @Query('sig') sig: string | undefined,
    @Res() reponse: FastifyReply,
  ): Promise<void> {
    // Lien issu de /contenu : TTL + HMAC obligatoires. Appel session direct (SPA) : auth suffit.
    if (exp !== undefined || sig !== undefined) {
      verifierSignatureTelechargement(uuid(id, 'id'), exp, sig);
    }
    const fichier = await this.documents.lireFichier(contexte.entiteIds[0]!, uuid(id, 'id'));
    void reponse
      .header('content-type', fichier.typeMime)
      .header('content-disposition', `attachment; filename="${fichier.nomFichier.replaceAll('"', '')}"`)
      .send(fichier.buffer);
  }
}

async function lireDepotMultipart(requete: FastifyRequest): Promise<{
  objetType: string;
  objetId: string;
  typeDocument: string;
  titre?: string;
  fichier: Buffer;
  nomFichier: string;
  typeMime: string;
}> {
  let fichier: Buffer | undefined;
  let nomFichier = 'fichier.bin';
  let typeMime = 'application/octet-stream';
  let objetType = '';
  let objetId = '';
  let typeDocument = '';
  let titre: string | undefined;
  for await (const partie of requete.parts()) {
    if (partie.type === 'file') {
      fichier = await partie.toBuffer();
      nomFichier = partie.filename || nomFichier;
      typeMime = partie.mimetype || typeMime;
    } else if (partie.type === 'field') {
      const valeur = String(partie.value ?? '').trim();
      if (partie.fieldname === 'objetType') objetType = valeur;
      else if (partie.fieldname === 'objetId') objetId = valeur;
      else if (partie.fieldname === 'typeDocument') typeDocument = valeur;
      else if (partie.fieldname === 'titre') titre = valeur;
    }
  }
  if (!fichier) throw new ErreurMetier('REQUETE_INVALIDE', 'Fichier manquant (champ fichier).');
  if (!objetType) throw new ErreurMetier('REQUETE_INVALIDE', 'objetType obligatoire.');
  uuid(objetId, 'objetId');
  if (!typeDocument) throw new ErreurMetier('REQUETE_INVALIDE', 'typeDocument obligatoire.');
  return {
    objetType,
    objetId,
    typeDocument,
    ...(titre ? { titre } : {}),
    fichier,
    nomFichier,
    typeMime,
  };
}
