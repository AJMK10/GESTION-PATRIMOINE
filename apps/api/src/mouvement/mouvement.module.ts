import { Module } from '@nestjs/common';

import { ComptabiliteModule } from '../comptabilite/comptabilite.module.js';
import { SocleModule } from '../socle/socle.module.js';
import { AttestationsController } from './attestations.controller.js';
import { AttestationsService } from './attestations.service.js';
import { DetenteursController } from './detenteurs.controller.js';
import { DetenteursService } from './detenteurs.service.js';
import { DocumentsMouvementController } from './documents-mouvement.controller.js';
import { DocumentsMouvementService } from './documents-mouvement.service.js';
import { PaniersController } from './paniers.controller.js';
import { PaniersService } from './paniers.service.js';
import { PiecesMouvementController } from './pieces-mouvement.controller.js';
import { PiecesMouvementService } from './pieces-mouvement.service.js';
import { PortailController } from './portail.controller.js';
import { PortailService } from './portail.service.js';

/** Mouvements : pièces, détenteurs, panier, quitus, portail (US-040 à US-047). */
@Module({
  imports: [SocleModule, ComptabiliteModule],
  controllers: [
    PiecesMouvementController,
    PaniersController,
    DetenteursController,
    AttestationsController,
    PortailController,
    DocumentsMouvementController,
  ],
  providers: [
    DocumentsMouvementService,
    PiecesMouvementService,
    PaniersService,
    DetenteursService,
    AttestationsService,
    PortailService,
  ],
  exports: [PiecesMouvementService, PaniersService, DetenteursService, AttestationsService, PortailService],
})
export class MouvementModule {}
