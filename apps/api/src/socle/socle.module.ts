import { Module } from '@nestjs/common';

import { AbonnementGardeService } from './abonnement-garde.service.js';
import { CourrielService } from './courriel.service.js';
import { JournalService } from './audit/journal.service.js';
import { JETON_CONFIGURATION, lireConfiguration } from './configuration.js';
import { BaseDeDonnees } from './base-de-donnees.service.js';
import { AuthController, SanteController } from './authentification/auth.controller.js';
import { GardeAuthentification } from './authentification/garde-authentification.js';
import { JetonService } from './authentification/jeton.service.js';
import { FournisseursConnexionService } from './authentification/fournisseurs-connexion.service.js';
import { KeycloakAdminService } from './authentification/keycloak-admin.service.js';
import { OidcService } from './authentification/oidc.service.js';
import { PremiereConnexionController } from './authentification/premiere-connexion.controller.js';
import { SessionService } from './authentification/session.service.js';
import { CircuitsController } from './circuits/circuits.controller.js';
import { ClesApiController } from './cles-api/cles-api.controller.js';
import { ClesApiService } from './cles-api/cles-api.service.js';
import { CircuitsService } from './circuits/circuits.service.js';
import { DocumentsController } from './documents/documents.controller.js';
import { DocumentsService } from './documents/documents.service.js';
import { LogoOrganisationController } from './documents/logo-organisation.controller.js';
import { LogoOrganisationService } from './documents/logo-organisation.js';
import { IdentiteController } from './identite/identite.controller.js';
import { IdentiteService } from './identite/identite.service.js';
import { ImportsController } from './imports/imports.controller.js';
import { ImportsService } from './imports/imports.service.js';
import { NotificationsController } from './notifications/notifications.controller.js';
import { NotificationsService } from './notifications/notifications.service.js';
import { DoubleAuthentificationService } from './authentification/double-authentification.service.js';
import { MoteurEcritures } from './comptabilite/moteur-ecritures.service.js';
import { DonneesPersonnellesController } from './donnees-personnelles/donnees-personnelles.controller.js';
import { DonneesPersonnellesService } from './donnees-personnelles/donnees-personnelles.service.js';
import { ModelesDocumentsController } from './documents/modeles-documents.controller.js';
import { ModelesDocumentsService } from './documents/modeles-documents.service.js';
import { RelaisNotifications } from './notifications/relais-notifications.service.js';
import { SmsService } from './notifications/sms.service.js';
import { NumerotationService } from './numerotation/numerotation.service.js';
import { OutboxService } from './outbox/outbox.service.js';
import { RelaisOutbox } from './outbox/relais-outbox.service.js';
import { DispositionAccueilController } from './pilotage/disposition-accueil.controller.js';
import { TableauDeBordController } from './pilotage/tableau-de-bord.controller.js';
import { TableauDeBordService } from './pilotage/tableau-de-bord.service.js';
import { ReprisesController } from './reprises/reprises.controller.js';
import { ReprisesService } from './reprises/reprises.service.js';
import { TachesAsynchronesController } from './taches/taches-asynchrones.controller.js';
import { TachesController } from './taches-workflow/taches.controller.js';
import { TachesService } from './taches-workflow/taches.service.js';
import { UtilisateursController } from './utilisateurs/utilisateurs.controller.js';
import { UtilisateursService } from './utilisateurs/utilisateurs.service.js';
import { WorkflowService } from './workflow/workflow.service.js';

/** Socle transverse : auth, identité, utilisateurs, documents, notifications, tâches. */
@Module({
  controllers: [
    SanteController,
    AuthController,
    PremiereConnexionController,
    IdentiteController,
    UtilisateursController,
    DocumentsController,
    LogoOrganisationController,
    ModelesDocumentsController,
    DonneesPersonnellesController,
    NotificationsController,
    TachesController,
    TableauDeBordController,
    DispositionAccueilController,
    ImportsController,
    TachesAsynchronesController,
    CircuitsController,
    ReprisesController,
    ClesApiController,
  ],
  providers: [
    MoteurEcritures,
    ModelesDocumentsService,
    DonneesPersonnellesService,
    SmsService,
    RelaisNotifications,
    DoubleAuthentificationService,
    { provide: JETON_CONFIGURATION, useFactory: lireConfiguration },
    BaseDeDonnees,
    SessionService,
    JournalService,
    OutboxService,
    RelaisOutbox,
    NumerotationService,
    WorkflowService,
    OidcService,
    JetonService,
    KeycloakAdminService,
    FournisseursConnexionService,
    IdentiteService,
    UtilisateursService,
    DocumentsService,
    LogoOrganisationService,
    NotificationsService,
    TachesService,
    CircuitsService,
    ReprisesService,
    TableauDeBordService,
    AbonnementGardeService,
    CourrielService,
    GardeAuthentification,
    ImportsService,
    ClesApiService,
  ],
  exports: [
    JETON_CONFIGURATION,
    MoteurEcritures,
    ModelesDocumentsService,
    SmsService,
    DoubleAuthentificationService,
    BaseDeDonnees,
    JournalService,
    NumerotationService,
    WorkflowService,
    IdentiteService,
    SessionService,
    JetonService,
    GardeAuthentification,
    ClesApiService,
    ImportsService,
    DocumentsService,
    NotificationsService,
    KeycloakAdminService,
    FournisseursConnexionService,
    AbonnementGardeService,
    CourrielService,
  ],
})
export class SocleModule {}
