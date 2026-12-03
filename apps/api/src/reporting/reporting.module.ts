import { Module } from '@nestjs/common';

import { SocleModule } from '../socle/socle.module.js';
import { ExportsReversibiliteController } from './exports-reversibilite.controller.js';
import { ExportsReversibiliteService } from './exports-reversibilite.service.js';
import { RapportsController } from './rapports.controller.js';
import { RapportsService } from './rapports.service.js';

/** Reporting / états (US-101) et export réversibilité (US-103). */
@Module({
  imports: [SocleModule],
  controllers: [RapportsController, ExportsReversibiliteController],
  providers: [RapportsService, ExportsReversibiliteService],
  exports: [RapportsService],
})
export class ReportingModule {}
