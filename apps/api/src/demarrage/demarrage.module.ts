import { Module } from '@nestjs/common';

import { ComptabiliteModule } from '../comptabilite/comptabilite.module.js';
import { ReferentielModule } from '../referentiel/referentiel.module.js';
import { SocleModule } from '../socle/socle.module.js';
import { AjoutSimpleService } from './ajout-simple.service.js';
import { DemarrageController } from './demarrage.controller.js';
import { DemarrageService } from './demarrage.service.js';

/** Parcours simplifié : guide de démarrage, lieux en une étape, ajout d'un bien en une page. */
@Module({
  imports: [SocleModule, ReferentielModule, ComptabiliteModule],
  controllers: [DemarrageController],
  providers: [DemarrageService, AjoutSimpleService],
  exports: [AjoutSimpleService],
})
export class DemarrageModule {}
