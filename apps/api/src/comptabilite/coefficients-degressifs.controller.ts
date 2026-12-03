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
import type { CreationTableCoefficientsDegressifs, TableCoefficientsDegressifs } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { dateIso, estObjet, uuid, versionLue } from '../referentiel/http.js';
import { contexteTrace } from '../socle/audit/journal.service.js';
import { GardeAuthentification } from '../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../socle/identite/entite-de-travail.js';
import { CoefficientsDegressifsService } from './coefficients-degressifs.service.js';

/** Coefficients dégressifs (US-051 / Q-05). */
@Controller('api/v1/tables-coefficients-degressifs')
@UseGuards(GardeAuthentification)
export class CoefficientsDegressifsController {
  constructor(
    @Inject(CoefficientsDegressifsService) private readonly coefficients: CoefficientsDegressifsService,
  ) {}

  @Get()
  @PermissionExigee('plan-amortissement:lire')
  async lister(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Query('typePlan') typePlan?: string,
  ): Promise<TableCoefficientsDegressifs[]> {
    return this.coefficients.lister(contexte.entiteIds[0]!, typePlan);
  }

  @Post()
  @PermissionExigee('schema-comptable:modifier')
  async creer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<TableCoefficientsDegressifs> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    const { table, rejouee } = await this.coefficients.creer(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      creation(corps),
      cle.trim(),
      contexteTrace(requete),
    );
    void reponse
      .status(201)
      .header('Location', `/api/v1/tables-coefficients-degressifs/${table.id}`)
      .header('ETag', `"${table.version}"`);
    if (rejouee) void reponse.header('Idempotency-Replayed', 'true');
    return table;
  }

  @Post(':id/validation')
  @PermissionExigee('parametre-comptable:valider')
  async valider(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<TableCoefficientsDegressifs> {
    const table = await this.coefficients.valider(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${table.version}"`);
    return table;
  }
}

function creation(corps: unknown): CreationTableCoefficientsDegressifs {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
  const typePlan = String(corps['typePlan'] ?? '');
  if (!['COMPTABLE', 'FISCAL', 'IFRS'].includes(typePlan)) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'typePlan invalide.');
  }
  const dateEffet = dateIso(corps['dateEffet']);
  const lignesBrutes = corps['lignes'];
  if (!Array.isArray(lignesBrutes) || lignesBrutes.length === 0) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'lignes[] obligatoire.');
  }
  const lignes = lignesBrutes.map((l, i) => {
    if (!estObjet(l)) throw new ErreurMetier('REQUETE_INVALIDE', `Ligne ${i} invalide.`);
    const dureeMinMois = Number(l['dureeMinMois']);
    const dureeMaxMois = Number(l['dureeMaxMois']);
    if (!Number.isInteger(dureeMinMois) || !Number.isInteger(dureeMaxMois)) {
      throw new ErreurMetier('REQUETE_INVALIDE', `Durées ligne ${i} invalides.`);
    }
    const coefficient =
      typeof l['coefficient'] === 'number'
        ? String(l['coefficient'])
        : typeof l['coefficient'] === 'string'
          ? l['coefficient']
          : '';
    if (!coefficient) throw new ErreurMetier('REQUETE_INVALIDE', `Coefficient ligne ${i} obligatoire.`);
    return { dureeMinMois, dureeMaxMois, coefficient };
  });
  return {
    typePlan: typePlan as CreationTableCoefficientsDegressifs['typePlan'],
    dateEffet,
    lignes,
  };
}
