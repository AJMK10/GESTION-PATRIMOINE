import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyRequest } from 'fastify';

import { dateIso, estObjet, montant, parmi, uuid } from '../referentiel/http.js';
import { contexteTrace } from '../socle/audit/journal.service.js';
import { GardeAuthentification } from '../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../socle/identite/entite-de-travail.js';
import { type DetteLocative, DetteLocativeService } from './dette-locative.service.js';

const PERIODICITES = ['MENSUELLE', 'TRIMESTRIELLE', 'ANNUELLE'] as const;

/** Dette locative IFRS 16 (ENT-03) : déclaration, échéancier, comptabilisation des échéances. */
@Controller('api/v1')
@UseGuards(GardeAuthentification)
export class DetteLocativeController {
  constructor(@Inject(DetteLocativeService) private readonly dettes: DetteLocativeService) {}

  @Get('dettes-locatives')
  @PermissionExigee('dette-locative:lire')
  async lister(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Query('bienId') bienId?: string,
  ): Promise<DetteLocative[]> {
    return this.dettes.lister(contexte.entiteIds[0]!, bienId ? uuid(bienId, 'bienId') : null);
  }

  @Post('biens/:id/dette-locative')
  @PermissionExigee('dette-locative:gerer')
  async declarer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') bienId: string,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
  ): Promise<DetteLocative> {
    if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
    const dureeMois = Number(corps['dureeMois']);
    if (!Number.isInteger(dureeMois) || dureeMois < 1 || dureeMois > 600) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'dureeMois doit être un entier entre 1 et 600.');
    }
    const taux = montant(corps['tauxActualisation'], 'tauxActualisation');
    if (Number(taux) < 0 || Number(taux) >= 100) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Le taux d’actualisation doit être entre 0 et 100.');
    }
    const loyer = montant(corps['loyerPeriodique'], 'loyerPeriodique');
    if (Number(loyer) <= 0) throw new ErreurMetier('REQUETE_INVALIDE', 'Le loyer doit être positif.');
    return this.dettes.declarer(
      contexte.entiteIds[0]!,
      uuid(bienId, 'id'),
      {
        dateDebut: dateIso(corps['dateDebut']),
        dureeMois,
        periodicite: parmi(corps['periodicite'] ?? 'MENSUELLE', 'periodicite', PERIODICITES),
        tauxActualisation: taux,
        loyerPeriodique: loyer,
        ...(corps['bailId'] ? { bailId: uuid(corps['bailId'], 'bailId') } : {}),
      },
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
  }

  @Post('dettes-locatives/:detteId/echeances/:echeanceId/comptabilisation')
  @HttpCode(200)
  @PermissionExigee('dette-locative:gerer')
  async comptabiliser(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('detteId') detteId: string,
    @Param('echeanceId') echeanceId: string,
    @Req() requete: FastifyRequest,
  ): Promise<DetteLocative> {
    return this.dettes.comptabiliserEcheance(
      contexte.entiteIds[0]!,
      uuid(detteId, 'detteId'),
      uuid(echeanceId, 'echeanceId'),
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
  }
}
