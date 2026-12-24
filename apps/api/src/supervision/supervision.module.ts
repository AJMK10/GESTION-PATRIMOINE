import { Module } from '@nestjs/common';

import { SocleModule } from '../socle/socle.module.js';
import { AgentSigpController, SupervisionController } from './supervision.controller.js';
import { SupervisionService } from './supervision.service.js';

/** Agent SIGP sur les ordinateurs : identification matérielle, santé, présence aux inventaires. */
@Module({
  imports: [SocleModule],
  controllers: [AgentSigpController, SupervisionController],
  providers: [SupervisionService],
})
export class SupervisionModule {}
