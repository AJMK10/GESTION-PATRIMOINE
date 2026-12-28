import { Module } from '@nestjs/common';

import { DemarrageModule } from '../demarrage/demarrage.module.js';
import { SocleModule } from '../socle/socle.module.js';
import { AgentSigpController, SupervisionController } from './supervision.controller.js';
import { SupervisionService } from './supervision.service.js';

/** Agent SIGP sur les ordinateurs : identification matérielle, santé, présence aux inventaires. */
@Module({
  imports: [SocleModule, DemarrageModule],
  controllers: [AgentSigpController, SupervisionController],
  providers: [SupervisionService],
})
export class SupervisionModule {}
