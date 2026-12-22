import { Module } from '@nestjs/common';

import { SocleModule } from '../socle/socle.module.js';
import { ConformiteService } from './conformite.service.js';
import { OrdresTravailController } from './ordres-travail.controller.js';
import { OrdresTravailService } from './ordres-travail.service.js';
import { PlansConformiteController } from './plans-conformite.controller.js';
import { PlansMaintenanceService } from './plans-maintenance.service.js';
import {
  SignalementsAgentsController,
  SignalementsPublicsController,
} from './signalements-agents.controller.js';
import { SignalementsAgentsService } from './signalements-agents.service.js';

/** GMAO facilities + conformité CI (Vague 2 / L2). */
@Module({
  imports: [SocleModule],
  controllers: [
    OrdresTravailController,
    PlansConformiteController,
    SignalementsPublicsController,
    SignalementsAgentsController,
  ],
  providers: [OrdresTravailService, PlansMaintenanceService, ConformiteService, SignalementsAgentsService],
  exports: [OrdresTravailService, PlansMaintenanceService, ConformiteService],
})
export class MaintenanceModule {}
