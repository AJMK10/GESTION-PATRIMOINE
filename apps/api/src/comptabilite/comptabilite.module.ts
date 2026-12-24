import { Module } from '@nestjs/common';

import { SocleModule } from '../socle/socle.module.js';
import { CoefficientsDegressifsController } from './coefficients-degressifs.controller.js';
import { ReglagesAmortissementController } from './reglages-amortissement.controller.js';
import { RelevesUnitesController } from './releves-unites.controller.js';
import { ReglagesAmortissementService } from './reglages-amortissement.service.js';
import { CoefficientsDegressifsService } from './coefficients-degressifs.service.js';
import { DerogatoiresController } from './derogatoires.controller.js';
import { DerogatoiresService } from './derogatoires.service.js';
import { DetteLocativeController } from './dette-locative.controller.js';
import { DetteLocativeService } from './dette-locative.service.js';
import { EcrituresController } from './ecritures.controller.js';
import { EcrituresService } from './ecritures.service.js';
import { ExercicesController } from './exercices.controller.js';
import { ExercicesService } from './exercices.service.js';
import { LotsExportController } from './lots-export.controller.js';
import { LotsExportService } from './lots-export.service.js';
import { OperationsValorisationController } from './operations-valorisation.controller.js';
import { OperationsValorisationService } from './operations-valorisation.service.js';
import { PlansAmortissementController } from './plans-amortissement.controller.js';
import { PlansAmortissementService } from './plans-amortissement.service.js';
import { RapprochementsComptablesController } from './rapprochements-comptables.controller.js';
import { RapprochementsComptablesService } from './rapprochements-comptables.service.js';
import { SchemasComptablesController } from './schemas-comptables.controller.js';
import { SchemasComptablesService } from './schemas-comptables.service.js';
import { SubventionsController } from './subventions.controller.js';
import { SubventionsService } from './subventions.service.js';
import { TraitementsDotationController } from './traitements-dotation.controller.js';
import { TraitementsDotationService } from './traitements-dotation.service.js';

/** Comptabilité : exercices / plans / dotations / valorisation / schémas / écritures. */
@Module({
  imports: [SocleModule],
  controllers: [
    ExercicesController,
    PlansAmortissementController,
    TraitementsDotationController,
    OperationsValorisationController,
    SchemasComptablesController,
    CoefficientsDegressifsController,
    ReglagesAmortissementController,
    RelevesUnitesController,
    EcrituresController,
    LotsExportController,
    RapprochementsComptablesController,
    DerogatoiresController,
    SubventionsController,
    DetteLocativeController,
  ],
  providers: [
    ExercicesService,
    PlansAmortissementService,
    TraitementsDotationService,
    OperationsValorisationService,
    SchemasComptablesService,
    CoefficientsDegressifsService,
    ReglagesAmortissementService,
    EcrituresService,
    LotsExportService,
    RapprochementsComptablesService,
    DerogatoiresService,
    SubventionsService,
    DetteLocativeService,
  ],
  exports: [
    ExercicesService,
    PlansAmortissementService,
    TraitementsDotationService,
    OperationsValorisationService,
    SchemasComptablesService,
    CoefficientsDegressifsService,
    EcrituresService,
    LotsExportService,
    RapprochementsComptablesService,
    DerogatoiresService,
    DetteLocativeService,
  ],
})
export class ComptabiliteModule {}
