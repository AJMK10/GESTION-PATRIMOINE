import { Module } from '@nestjs/common';

import { SocleModule } from '../socle/socle.module.js';
import { AgentsController } from './agents/agents.controller.js';
import { AxesAnalytiquesController } from './axes-analytiques/axes-analytiques.controller.js';
import { AxesAnalytiquesService } from './axes-analytiques/axes-analytiques.service.js';
import { AgentsService } from './agents/agents.service.js';
import { AttributsController } from './categories/attributs.controller.js';
import { AttributsService } from './categories/attributs.service.js';
import { CategoriesController } from './categories/categories.controller.js';
import { CategoriesService } from './categories/categories.service.js';
import { ContratsController } from './contrats/contrats.controller.js';
import { ContratsService } from './contrats/contrats.service.js';
import { FournisseursController } from './fournisseurs/fournisseurs.controller.js';
import { FournisseursService } from './fournisseurs/fournisseurs.service.js';
import { ListesController, ValeursActionsController } from './listes/listes.controller.js';
import { ListesService } from './listes/listes.service.js';
import { LocalisationsController } from './localisations/localisations.controller.js';
import { LocalisationsService } from './localisations/localisations.service.js';
import { MarquesController } from './marques/marques.controller.js';
import { MarquesService } from './marques/marques.service.js';
import { ModelesController } from './modeles/modeles.controller.js';
import { ModelesService } from './modeles/modeles.service.js';
import { MasqueCodeController } from './parametres/masque-code.controller.js';
import { MasqueCodeService } from './parametres/masque-code.service.js';
import { ModelesEtiquettesController } from './parametres/modeles-etiquettes.controller.js';
import { ModelesEtiquettesService } from './parametres/modeles-etiquettes.service.js';
import { StructuresController } from './structures/structures.controller.js';
import { StructuresService } from './structures/structures.service.js';
import { TauxController } from './taux/taux.controller.js';
import { TauxService } from './taux/taux.service.js';

/** Référentiel (itération 1) : structures → … → agents → masque / étiquettes. */
@Module({
  imports: [SocleModule],
  controllers: [
    StructuresController,
    AxesAnalytiquesController,
    LocalisationsController,
    CategoriesController,
    AttributsController,
    FournisseursController,
    MarquesController,
    ModelesController,
    ContratsController,
    ListesController,
    ValeursActionsController,
    TauxController,
    AgentsController,
    MasqueCodeController,
    ModelesEtiquettesController,
  ],
  providers: [
    AxesAnalytiquesService,
    StructuresService,
    LocalisationsService,
    CategoriesService,
    AttributsService,
    FournisseursService,
    MarquesService,
    ModelesService,
    ContratsService,
    ListesService,
    TauxService,
    AgentsService,
    MasqueCodeService,
    ModelesEtiquettesService,
  ],
  exports: [MasqueCodeService, LocalisationsService],
})
export class ReferentielModule {}
