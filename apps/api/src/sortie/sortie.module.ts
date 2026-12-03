import { Module } from '@nestjs/common';

import { SocleModule } from '../socle/socle.module.js';
import { CommissionsReformeController } from './commissions-reforme.controller.js';
import { CommissionsReformeService } from './commissions-reforme.service.js';
import { DeclarationsPerteController } from './declarations-perte.controller.js';
import { DeclarationsPerteService } from './declarations-perte.service.js';
import { DossiersSortieController } from './dossiers-sortie.controller.js';
import { DossiersSortieService } from './dossiers-sortie.service.js';
import { ExecutionsSortieController } from './executions-sortie.controller.js';
import { ExecutionsSortieService } from './executions-sortie.service.js';

/** Sortie / réforme (US-080+). */
@Module({
  imports: [SocleModule],
  controllers: [
    DossiersSortieController,
    CommissionsReformeController,
    ExecutionsSortieController,
    DeclarationsPerteController,
  ],
  providers: [
    DossiersSortieService,
    CommissionsReformeService,
    ExecutionsSortieService,
    DeclarationsPerteService,
  ],
  exports: [
    DossiersSortieService,
    CommissionsReformeService,
    ExecutionsSortieService,
    DeclarationsPerteService,
  ],
})
export class SortieModule {}
