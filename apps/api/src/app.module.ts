import { Module } from '@nestjs/common';

import { AcquisitionModule } from './acquisition/acquisition.module.js';
import { AssistantModule } from './assistant/assistant.module.js';
import { ComptabiliteModule } from './comptabilite/comptabilite.module.js';
import { DemarrageModule } from './demarrage/demarrage.module.js';
import { ExploitationModule } from './exploitation/exploitation.module.js';
import { InventaireModule } from './inventaire/inventaire.module.js';
import { MaintenanceModule } from './maintenance/maintenance.module.js';
import { MouvementModule } from './mouvement/mouvement.module.js';
import { PatrimoineModule } from './patrimoine/patrimoine.module.js';
import { ReferentielModule } from './referentiel/referentiel.module.js';
import { ReportingModule } from './reporting/reporting.module.js';
import { SaasModule } from './saas/saas.module.js';
import { SocleModule } from './socle/socle.module.js';
import { SortieModule } from './sortie/sortie.module.js';
import { SupervisionModule } from './supervision/supervision.module.js';

@Module({
  imports: [
    SocleModule,
    ReferentielModule,
    AcquisitionModule,
    PatrimoineModule,
    MouvementModule,
    ComptabiliteModule,
    InventaireModule,
    SortieModule,
    ReportingModule,
    MaintenanceModule,
    ExploitationModule,
    SaasModule,
    DemarrageModule,
    AssistantModule,
    SupervisionModule,
  ],
})
export class AppModule {}
