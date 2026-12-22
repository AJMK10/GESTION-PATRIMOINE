import { Module } from '@nestjs/common';

import { SocleModule } from '../socle/socle.module.js';
import { AssistantController } from './assistant.controller.js';
import { AssistantService } from './assistant.service.js';

/** Assistant d'aide en ligne (IA), avec quotas par offre. */
@Module({
  imports: [SocleModule],
  controllers: [AssistantController],
  providers: [AssistantService],
})
export class AssistantModule {}
