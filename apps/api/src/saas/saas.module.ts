import { Module } from '@nestjs/common';

import { SocleModule } from '../socle/socle.module.js';
import { AbonnementController } from './abonnement.controller.js';
import { AssistanceController } from './assistance.controller.js';
import { AssistanceService } from './assistance.service.js';
import { ComptesConsoleService } from './comptes-console.service.js';
import { ConsoleController } from './console.controller.js';
import { FacturationService } from './facturation.service.js';
import { JekoClient } from './jeko.client.js';
import { PaiementsPublicsController } from './paiements-publics.controller.js';
import { PaystackClient } from './paystack.client.js';
import { RelancesService } from './relances.service.js';
import { SaasController } from './saas.controller.js';
import { SaasService } from './saas.service.js';
import { SystemeService } from './systeme.service.js';

/**
 * Commercialisation SaaS : offres, inscription, abonnement, facturation en ligne (Paystack ou Jèko), relances e-mail
 * et console d'exploitation Burinfort.
 */
@Module({
  imports: [SocleModule],
  controllers: [
    SaasController,
    AbonnementController,
    PaiementsPublicsController,
    AssistanceController,
    ConsoleController,
  ],
  providers: [
    SaasService,
    FacturationService,
    JekoClient,
    PaystackClient,
    RelancesService,
    AssistanceService,
    ComptesConsoleService,
    SystemeService,
  ],
  exports: [SaasService, FacturationService],
})
export class SaasModule {}
