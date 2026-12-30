import { Module } from '@nestjs/common';

import { ComptabiliteModule } from '../comptabilite/comptabilite.module.js';
import { ReferentielModule } from '../referentiel/referentiel.module.js';
import { SocleModule } from '../socle/socle.module.js';
import { BiensController } from './biens/biens.controller.js';
import { BiensService } from './biens/biens.service.js';
import { CarteBiensService } from './biens/carte-biens.service.js';
import { EtatsBiensService } from './biens/etats-biens.service.js';
import { CycleDeVieController } from './biens/cycle-de-vie.controller.js';
import { CorrectionsAcquisitionController } from './corrections-acquisition/corrections-acquisition.controller.js';
import { CorrectionsAcquisitionService } from './corrections-acquisition/corrections-acquisition.service.js';
import { DecompositionsController } from './decompositions/decompositions.controller.js';
import { DecompositionsService } from './decompositions/decompositions.service.js';
import { EclatementsController } from './eclatements/eclatements.controller.js';
import { EclatementsService } from './eclatements/eclatements.service.js';
import { ImmobilisationsEnCoursController } from './immobilisations-en-cours/iec.controller.js';
import { ImmobilisationsEnCoursService } from './immobilisations-en-cours/iec.service.js';

/** Patrimoine : biens, étiquetage, IEC, décompositions, éclatements, corrections. */
@Module({
  imports: [SocleModule, ReferentielModule, ComptabiliteModule],
  controllers: [
    BiensController,
    CycleDeVieController,
    ImmobilisationsEnCoursController,
    DecompositionsController,
    EclatementsController,
    CorrectionsAcquisitionController,
  ],
  providers: [
    BiensService,
    CarteBiensService,
    EtatsBiensService,
    ImmobilisationsEnCoursService,
    DecompositionsService,
    EclatementsService,
    CorrectionsAcquisitionService,
  ],
  exports: [
    BiensService,
    ImmobilisationsEnCoursService,
    DecompositionsService,
    EclatementsService,
    CorrectionsAcquisitionService,
  ],
})
export class PatrimoineModule {}
