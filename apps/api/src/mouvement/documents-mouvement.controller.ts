import { Controller, Get, Inject, Param, UseGuards } from '@nestjs/common';

import { uuid } from '../referentiel/http.js';
import { GardeAuthentification } from '../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../socle/identite/entite-de-travail.js';
import { type DocumentPiece, DocumentsMouvementService } from './documents-mouvement.service.js';

/** PV et bordereaux imprimables (WKF-04) ; l'empreinte renvoyée est celle à présenter à la signature. */
@Controller('api/v1/pieces-mouvement')
@UseGuards(GardeAuthentification)
export class DocumentsMouvementController {
  constructor(@Inject(DocumentsMouvementService) private readonly documents: DocumentsMouvementService) {}

  @Get(':id/document')
  @PermissionExigee('piece-mouvement:lire')
  async document(@EntiteDeTravail(false) c: ContexteEntite, @Param('id') id: string): Promise<DocumentPiece> {
    return this.documents.document(c.entiteIds[0]!, uuid(id, 'id'));
  }
}
