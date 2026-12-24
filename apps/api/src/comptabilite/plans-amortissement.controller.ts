import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query, Res, UseGuards } from '@nestjs/common';
import type {
  DemandeSimulationPlan,
  PageLigneAmortissement,
  PlanAmortissement,
  SimulationAmortissement,
} from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply } from 'fastify';

import { entierQuery, estObjet, uuid } from '../referentiel/http.js';
import { GardeAuthentification } from '../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../socle/identite/entite-de-travail.js';
import { PlansAmortissementService } from './plans-amortissement.service.js';

/** Plans d'amortissement (US-051 / US-052). */
@Controller('api/v1')
@UseGuards(GardeAuthentification)
export class PlansAmortissementController {
  constructor(@Inject(PlansAmortissementService) private readonly plans: PlansAmortissementService) {}

  @Post('simulations-plan')
  @HttpCode(200)
  @PermissionExigee('plan-amortissement:simuler')
  async simuler(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Body() corps: unknown,
  ): Promise<SimulationAmortissement> {
    return this.plans.simuler(contexte.entiteIds[0]!, demandeSimulation(corps));
  }

  @Get('biens/:id/plans-amortissement')
  @PermissionExigee('plan-amortissement:lire')
  async parBien(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
  ): Promise<PlanAmortissement[]> {
    return this.plans.listerParBien(contexte.entiteIds[0]!, uuid(id, 'id'));
  }

  @Get('plans-amortissement/:id')
  @PermissionExigee('plan-amortissement:lire')
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<PlanAmortissement> {
    const plan = await this.plans.lire(contexte.entiteIds[0]!, uuid(id, 'id'));
    void reponse.header('ETag', `"${plan.version}"`);
    return plan;
  }

  @Get('plans-amortissement/:id/lignes')
  @PermissionExigee('plan-amortissement:lire')
  async lignes(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
  ): Promise<PageLigneAmortissement> {
    return this.plans.listerLignes(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      entierQuery(page, 1, 1),
      entierQuery(taille, 50, 1, 200),
    );
  }
}

function demandeSimulation(corps: unknown): DemandeSimulationPlan {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
  const parametres = estObjet(corps['parametres'])
    ? (corps['parametres'] as Record<string, unknown>)
    : undefined;
  const out: DemandeSimulationPlan = {
    ...(typeof corps['bienId'] === 'string' ? { bienId: uuid(corps['bienId'], 'bienId') } : {}),
  };
  if (parametres) {
    out.parametres = {
      ...(typeof parametres['typePlan'] === 'string'
        ? { typePlan: parametres['typePlan'] as 'COMPTABLE' | 'FISCAL' }
        : {}),
      ...(typeof parametres['methode'] === 'string'
        ? { methode: parametres['methode'] as 'LINEAIRE' | 'NON_AMORTISSABLE' }
        : {}),
      ...(typeof parametres['dureeMois'] === 'number' ? { dureeMois: parametres['dureeMois'] } : {}),
      ...(typeof parametres['baseAmortissable'] === 'string'
        ? { baseAmortissable: parametres['baseAmortissable'] }
        : {}),
      ...(typeof parametres['valeurResiduelle'] === 'string'
        ? { valeurResiduelle: parametres['valeurResiduelle'] }
        : {}),
      ...(typeof parametres['dateDebut'] === 'string' ? { dateDebut: parametres['dateDebut'] } : {}),
      // Coefficient dégressif choisi pour la simulation (sinon celui du plan ou de la table).
      ...(typeof parametres['coefficientDegressif'] === 'string' &&
      /^\d{1,2}(\.\d{1,4})?$/.test(parametres['coefficientDegressif']) &&
      Number(parametres['coefficientDegressif']) > 0
        ? { coefficientDegressif: parametres['coefficientDegressif'] }
        : {}),
      // Convention de prorata choisie pour la simulation (sinon celle du plan).
      ...(parametres['conventionProrata'] === 'MOIS_ENTIERS' ||
      parametres['conventionProrata'] === 'JOURS_REELS' ||
      parametres['conventionProrata'] === 'TRENTE_360'
        ? { conventionProrata: parametres['conventionProrata'] }
        : {}),
    };
  }
  return out;
}
