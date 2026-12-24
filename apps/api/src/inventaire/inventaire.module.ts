import { Module } from '@nestjs/common';

import { SocleModule } from '../socle/socle.module.js';
import { CampagnesController } from './campagnes.controller.js';
import { CampagnesService } from './campagnes.service.js';
import { EcartsController } from './ecarts.controller.js';
import { EcartsService } from './ecarts.service.js';
import { PassationsController } from './passations.controller.js';
import { PassationsService } from './passations.service.js';
import { PhotosConstatController } from './photos-constat.controller.js';
import { ZonesInventaireController } from './zones-inventaire.controller.js';

/** Inventaire physique (US-070+). */
@Module({
  imports: [SocleModule],
  controllers: [
    CampagnesController,
    ZonesInventaireController,
    EcartsController,
    PhotosConstatController,
    PassationsController,
  ],
  providers: [CampagnesService, EcartsService, PassationsService],
  exports: [CampagnesService, EcartsService],
})
export class InventaireModule {}
