import { Module } from '@nestjs/common';

import { ReferentielModule } from '../referentiel/referentiel.module.js';
import { SocleModule } from '../socle/socle.module.js';
import { CommandesController } from './commandes/commandes.controller.js';
import { CommandesService } from './commandes/commandes.service.js';
import { PiecesEntreeController } from './pieces-entree/pieces-entree.controller.js';
import { PiecesEntreeService } from './pieces-entree/pieces-entree.service.js';

/** Acquisition (itération patrimoine) : commandes (US-020) et PV (US-021). */
@Module({
  imports: [SocleModule, ReferentielModule],
  controllers: [CommandesController, PiecesEntreeController],
  providers: [CommandesService, PiecesEntreeService],
  exports: [CommandesService, PiecesEntreeService],
})
export class AcquisitionModule {}
