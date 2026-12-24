import { Controller, Inject, Param, Put, Req, Res, UseGuards } from '@nestjs/common';
import type { Document } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { uuid } from '../referentiel/http.js';
import { contexteTrace } from '../socle/audit/journal.service.js';
import { GardeAuthentification } from '../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../socle/identite/entite-de-travail.js';
import { CampagnesService } from './campagnes.service.js';

/** Photo prise pendant le comptage, envoyée après son constat (US-073, US-074, ADR-007). */
@Controller('api/v1/constats')
@UseGuards(GardeAuthentification)
export class PhotosConstatController {
  constructor(@Inject(CampagnesService) private readonly campagnes: CampagnesService) {}

  @Put(':constatId/photos/:photoId')
  @PermissionExigee('constat:saisir')
  async deposer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('constatId') constatId: string,
    @Param('photoId') photoId: string,
    @Req() requete: FastifyRequest,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Document> {
    let fichier: Buffer | undefined;
    let typeMime = 'application/octet-stream';
    for await (const partie of requete.parts()) {
      if (partie.type === 'file' && partie.fieldname === 'fichier') {
        fichier = await partie.toBuffer();
        typeMime = partie.mimetype || typeMime;
      } else if (partie.type === 'file') {
        await partie.toBuffer();
      }
    }
    if (!fichier) throw new ErreurMetier('REQUETE_INVALIDE', 'Photo manquante (champ fichier).');
    const { document, deja } = await this.campagnes.deposerPhotoConstat(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      uuid(constatId, 'constatId'),
      uuid(photoId, 'photoId'),
      { fichier, typeMime },
      contexteTrace(requete),
    );
    if (deja) void reponse.header('Idempotency-Replayed', 'true');
    return document;
  }
}
