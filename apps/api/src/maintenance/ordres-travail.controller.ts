import {
  Body,
  Controller,
  Get,
  Headers,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type {
  CompteRendu,
  CreationCompteRendu,
  CreationDemandeIntervention,
  CreationOrdreTravail,
  CriticiteBien,
  DemandeIntervention,
  IndicateursGmao,
  OrdreTravail,
  PageDemandeIntervention,
  PageOrdreTravail,
  ValideurPossible,
} from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import {
  checklistBornee,
  dateIso,
  entierQuery,
  estObjet,
  nombre,
  parmi,
  texte,
  uuid,
  versionLue,
} from '../referentiel/http.js';
import { contexteTrace } from '../socle/audit/journal.service.js';
import { GardeAuthentification } from '../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../socle/identite/entite-de-travail.js';
import { OrdresTravailService } from './ordres-travail.service.js';

const TYPES_OT = ['CORRECTIF', 'PREVENTIF', 'CONFORMITE', 'AMELIORATION'] as const;
const URGENCES = ['BASSE', 'NORMALE', 'HAUTE', 'CRITIQUE'] as const;

@Controller()
@UseGuards(GardeAuthentification)
export class OrdresTravailController {
  constructor(@Inject(OrdresTravailService) private readonly service: OrdresTravailService) {}

  @Get('api/v1/indicateurs-gmao')
  @PermissionExigee('ordre-travail:lire')
  async indicateurs(@EntiteDeTravail(false) contexte: ContexteEntite): Promise<IndicateursGmao> {
    return this.service.indicateurs(contexte.entiteIds[0]!);
  }

  @Get('api/v1/ordres-travail/valideurs')
  @PermissionExigee('ordre-travail:creer')
  async valideurs(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
  ): Promise<ValideurPossible[]> {
    return this.service.valideursPossibles(contexte.entiteIds[0]!, requete.acteur!.utilisateurId);
  }

  @Get('api/v1/ordres-travail')
  @PermissionExigee('ordre-travail:lire')
  async lister(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
    @Query('statut') statut?: string | string[],
    @Query('bienId') bienId?: string,
    @Query('q') q?: string,
  ): Promise<PageOrdreTravail> {
    const statuts = statut === undefined ? undefined : Array.isArray(statut) ? statut : [statut];
    return this.service.listerOt(
      contexte.entiteIds[0]!,
      entierQuery(page, 1, 1),
      entierQuery(taille, 50, 1, 200),
      {
        ...(statuts ? { statut: statuts } : {}),
        ...(bienId ? { bienId: uuid(bienId, 'bienId') } : {}),
        ...(q ? { q } : {}),
      },
    );
  }

  @Post('api/v1/ordres-travail')
  @PermissionExigee('ordre-travail:creer')
  async creer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<OrdreTravail> {
    const ot = await this.service.creerOt(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      creationOt(corps),
      contexteTrace(requete),
    );
    void reponse
      .status(201)
      .header('Location', `/api/v1/ordres-travail/${ot.id}`)
      .header('ETag', `"${ot.version}"`);
    return ot;
  }

  @Get('api/v1/ordres-travail/:id')
  @PermissionExigee('ordre-travail:lire')
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
  ): Promise<OrdreTravail> {
    return this.service.lireOt(contexte.entiteIds[0]!, uuid(id, 'id'));
  }

  @Post('api/v1/ordres-travail/:id/soumission')
  @PermissionExigee('ordre-travail:creer')
  async soumettre(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() corps: unknown,
  ): Promise<OrdreTravail> {
    const valideurId =
      estObjet(corps) && corps['valideurId'] != null ? uuid(corps['valideurId'], 'valideurId') : undefined;
    return this.service.soumettreOt(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
      valideurId,
    );
  }

  @Post('api/v1/ordres-travail/:id/validation')
  @PermissionExigee('ordre-travail:valider')
  async valider(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
  ): Promise<OrdreTravail> {
    return this.service.validerOt(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
  }

  @Post('api/v1/ordres-travail/:id/annulation')
  @PermissionExigee('ordre-travail:creer')
  async annuler(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
  ): Promise<OrdreTravail> {
    return this.service.annulerOt(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
  }

  @Post('api/v1/ordres-travail/:id/demarrage')
  @PermissionExigee('ordre-travail:creer')
  async demarrer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
  ): Promise<OrdreTravail> {
    return this.service.demarrerOt(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
  }

  @Post('api/v1/ordres-travail/:id/cloture')
  @PermissionExigee('ordre-travail:creer')
  async cloturer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() corps: unknown,
  ): Promise<{ ot: OrdreTravail; compteRendu: CompteRendu }> {
    return this.service.cloturerOt(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      creationCr(corps),
      contexteTrace(requete),
    );
  }

  @Get('api/v1/demandes-intervention')
  @PermissionExigee('ordre-travail:lire')
  async listerDi(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
    @Query('statut') statut?: string | string[],
    @Query('bienId') bienId?: string,
  ): Promise<PageDemandeIntervention> {
    const statuts = statut === undefined ? undefined : Array.isArray(statut) ? statut : [statut];
    return this.service.listerDi(
      contexte.entiteIds[0]!,
      entierQuery(page, 1, 1),
      entierQuery(taille, 50, 1, 200),
      {
        ...(statuts ? { statut: statuts } : {}),
        ...(bienId ? { bienId: uuid(bienId, 'bienId') } : {}),
      },
    );
  }

  @Post('api/v1/demandes-intervention')
  @PermissionExigee('incident:declarer')
  async creerDi(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<DemandeIntervention> {
    const di = await this.service.creerDi(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      creationDi(corps),
      contexteTrace(requete),
    );
    void reponse.status(201).header('Location', `/api/v1/demandes-intervention/${di.id}`);
    return di;
  }

  @Post('api/v1/biens/:id/criticite')
  @PermissionExigee('bien:modifier')
  async criticite(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() corps: unknown,
  ): Promise<{ id: string; criticite: string; version: number }> {
    if (!estObjet(corps) || !['A', 'B', 'C'].includes(String(corps.criticite))) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'criticite A|B|C obligatoire.');
    }
    return this.service.mettreCriticite(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      corps.criticite as CriticiteBien,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
    );
  }
}

function creationOt(corps: unknown): CreationOrdreTravail {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps invalide.');
  return {
    bienId: uuid(corps.bienId, 'bienId'),
    libelle: texte(corps.libelle, 200, true),
    ...(corps.description !== undefined ? { description: texte(corps.description, 2000, false) } : {}),
    ...(corps.typeOt !== undefined ? { typeOt: parmi(corps.typeOt, 'typeOt', TYPES_OT) } : {}),
    ...(corps.priorite !== undefined ? { priorite: parmi(corps.priorite, 'priorite', URGENCES) } : {}),
    ...(corps.contratId !== undefined ? { contratId: uuid(corps.contratId, 'contratId') } : {}),
    ...(corps.datePlanifiee !== undefined ? { datePlanifiee: dateIso(corps.datePlanifiee) } : {}),
    ...(corps.demandeInterventionId !== undefined
      ? { demandeInterventionId: uuid(corps.demandeInterventionId, 'demandeInterventionId') }
      : {}),
    ...(corps.checklist !== undefined ? { checklist: checklistBornee(corps.checklist, 'checklist') } : {}),
  };
}

function creationDi(corps: unknown): CreationDemandeIntervention {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps invalide.');
  return {
    bienId: uuid(corps.bienId, 'bienId'),
    libelle: texte(corps.libelle, 200, true),
    ...(corps.description !== undefined ? { description: texte(corps.description, 2000, false) } : {}),
    ...(corps.urgence !== undefined ? { urgence: parmi(corps.urgence, 'urgence', URGENCES) } : {}),
    ...(corps.incidentId !== undefined ? { incidentId: uuid(corps.incidentId, 'incidentId') } : {}),
  };
}

function creationCr(corps: unknown): CreationCompteRendu {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps invalide.');
  return {
    resume: texte(corps.resume, 2000, true),
    ...(corps.travauxRealises !== undefined
      ? { travauxRealises: texte(corps.travauxRealises, 4000, false) }
      : {}),
    ...(corps.checklistResultat !== undefined
      ? { checklistResultat: checklistBornee(corps.checklistResultat, 'checklistResultat') }
      : {}),
    ...(corps.compteurReleve !== undefined
      ? { compteurReleve: nombre(corps.compteurReleve, 'compteurReleve', 0) }
      : {}),
    ...(corps.documentId !== undefined ? { documentId: uuid(corps.documentId, 'documentId') } : {}),
    ...(corps.photoAvantDocumentId !== undefined
      ? { photoAvantDocumentId: uuid(corps.photoAvantDocumentId, 'photoAvantDocumentId') }
      : {}),
    ...(corps.photoApresDocumentId !== undefined
      ? { photoApresDocumentId: uuid(corps.photoApresDocumentId, 'photoApresDocumentId') }
      : {}),
    ...(typeof corps.signatureBase64 === 'string' && corps.signatureBase64.length > 0
      ? { signatureBase64: texte(corps.signatureBase64, 200_000, false) }
      : {}),
  };
}
