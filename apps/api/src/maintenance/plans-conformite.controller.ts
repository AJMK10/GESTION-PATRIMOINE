import { Body, Controller, Get, Inject, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import type {
  ControleConformite,
  CreationControleConformite,
  CreationExigenceConformite,
  CreationPlanMaintenance,
  ExigenceConformite,
  OrdreTravail,
  PageExigenceConformite,
  PagePlanMaintenance,
  PlanMaintenance,
} from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { dateIso, entierQuery, estObjet, nombre, texte, uuid } from '../referentiel/http.js';
import { contexteTrace } from '../socle/audit/journal.service.js';
import { GardeAuthentification } from '../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../socle/identite/entite-de-travail.js';
import { ConformiteService } from './conformite.service.js';
import { PlansMaintenanceService } from './plans-maintenance.service.js';

@Controller()
@UseGuards(GardeAuthentification)
export class PlansConformiteController {
  constructor(
    @Inject(PlansMaintenanceService) private readonly plans: PlansMaintenanceService,
    @Inject(ConformiteService) private readonly conformite: ConformiteService,
  ) {}

  @Get('api/v1/plans-maintenance')
  @PermissionExigee('plan-maintenance:gerer')
  async listerPlans(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
    @Query('actif') actif?: string,
    @Query('q') q?: string,
  ): Promise<PagePlanMaintenance> {
    return this.plans.lister(
      contexte.entiteIds[0]!,
      entierQuery(page, 1, 1),
      entierQuery(taille, 50, 1, 200),
      {
        ...(actif !== undefined ? { actif: actif === 'true' } : {}),
        ...(q ? { q } : {}),
      },
    );
  }

  @Post('api/v1/plans-maintenance')
  @PermissionExigee('plan-maintenance:gerer')
  async creerPlan(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<PlanMaintenance> {
    const plan = await this.plans.creer(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      creationPlan(corps),
      contexteTrace(requete),
    );
    void reponse.status(201).header('Location', `/api/v1/plans-maintenance/${plan.id}`);
    return plan;
  }

  @Post('api/v1/plans-maintenance/:id/generation')
  @PermissionExigee('plan-maintenance:gerer')
  async generer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
  ): Promise<{ occurrences: number; ordresTravail: OrdreTravail[] }> {
    return this.plans.generer(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
  }

  @Get('api/v1/exigences-conformite')
  @PermissionExigee('plan-maintenance:gerer')
  async listerExigences(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
    @Query('domaine') domaine?: string,
    @Query('enRetard') enRetard?: string,
  ): Promise<PageExigenceConformite> {
    return this.conformite.lister(
      contexte.entiteIds[0]!,
      entierQuery(page, 1, 1),
      entierQuery(taille, 50, 1, 200),
      {
        ...(domaine ? { domaine } : {}),
        ...(enRetard === 'true' ? { enRetard: true } : {}),
      },
    );
  }

  @Post('api/v1/exigences-conformite')
  @PermissionExigee('plan-maintenance:gerer')
  async creerExigence(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<ExigenceConformite> {
    const e = await this.conformite.creer(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      creationExigence(corps),
      contexteTrace(requete),
    );
    void reponse.status(201).header('Location', `/api/v1/exigences-conformite/${e.id}`);
    return e;
  }

  @Post('api/v1/controles-conformite')
  @PermissionExigee('plan-maintenance:gerer')
  async controle(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<ControleConformite> {
    const c = await this.conformite.enregistrerControle(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      creationControle(corps),
      contexteTrace(requete),
    );
    void reponse.status(201);
    return c;
  }
}

function creationPlan(corps: unknown): CreationPlanMaintenance {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps invalide.');
  return {
    code: texte(corps.code, 30, true),
    libelle: texte(corps.libelle, 150, true),
    typeDeclencheur: corps.typeDeclencheur as CreationPlanMaintenance['typeDeclencheur'],
    ...(corps.bienId !== undefined ? { bienId: uuid(corps.bienId, 'bienId') } : {}),
    ...(corps.categorieId !== undefined ? { categorieId: uuid(corps.categorieId, 'categorieId') } : {}),
    ...(corps.contratId !== undefined ? { contratId: uuid(corps.contratId, 'contratId') } : {}),
    ...(corps.periodiciteJours !== undefined
      ? { periodiciteJours: nombre(corps.periodiciteJours, 'periodiciteJours', 1) }
      : {}),
    ...(corps.seuilCompteur !== undefined
      ? { seuilCompteur: nombre(corps.seuilCompteur, 'seuilCompteur', 0) }
      : {}),
    ...(corps.uniteCompteur !== undefined
      ? { uniteCompteur: corps.uniteCompteur as CreationPlanMaintenance['uniteCompteur'] }
      : {}),
    ...(Array.isArray(corps.checklist) ? { checklist: corps.checklist } : {}),
    ...(corps.priorite !== undefined
      ? { priorite: corps.priorite as CreationPlanMaintenance['priorite'] }
      : {}),
    ...(corps.prochaineEcheance !== undefined ? { prochaineEcheance: dateIso(corps.prochaineEcheance) } : {}),
  };
}

function creationExigence(corps: unknown): CreationExigenceConformite {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps invalide.');
  return {
    code: texte(corps.code, 30, true),
    libelle: texte(corps.libelle, 200, true),
    domaine: texte(corps.domaine, 40, true),
    periodiciteJours: nombre(corps.periodiciteJours, 'periodiciteJours', 1),
    ...(corps.bienId !== undefined ? { bienId: uuid(corps.bienId, 'bienId') } : {}),
    ...(corps.categorieId !== undefined ? { categorieId: uuid(corps.categorieId, 'categorieId') } : {}),
    ...(corps.localisationId !== undefined
      ? { localisationId: uuid(corps.localisationId, 'localisationId') }
      : {}),
    ...(corps.prochaineEcheance !== undefined ? { prochaineEcheance: dateIso(corps.prochaineEcheance) } : {}),
    ...(corps.alerteJoursAvant !== undefined
      ? { alerteJoursAvant: nombre(corps.alerteJoursAvant, 'alerteJoursAvant', 0) }
      : {}),
  };
}

function creationControle(corps: unknown): CreationControleConformite {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps invalide.');
  const resultat = String(corps.resultat);
  if (!['CONFORME', 'NON_CONFORME', 'A_SURVEILLER'].includes(resultat)) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'resultat invalide.');
  }
  return {
    exigenceConformiteId: uuid(corps.exigenceConformiteId, 'exigenceConformiteId'),
    dateControle: dateIso(corps.dateControle),
    resultat: resultat as CreationControleConformite['resultat'],
    ...(corps.observations !== undefined ? { observations: texte(corps.observations, 2000, false) } : {}),
    ...(corps.documentId !== undefined ? { documentId: uuid(corps.documentId, 'documentId') } : {}),
  };
}
