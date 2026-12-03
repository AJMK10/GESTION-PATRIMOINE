import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { CreationExecutionSortie, ExecutionSortieActe } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { dateIso, estObjet, texte, uuid, versionLue } from '../referentiel/http.js';
import { contexteTrace } from '../socle/audit/journal.service.js';
import { GardeAuthentification } from '../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../socle/identite/entite-de-travail.js';
import { ExecutionsSortieService, type PageSorties } from './executions-sortie.service.js';

/** Exécutions de sortie (US-082). */
@Controller('api/v1')
@UseGuards(GardeAuthentification)
export class ExecutionsSortieController {
  constructor(@Inject(ExecutionsSortieService) private readonly executions: ExecutionsSortieService) {}

  @Get('executions-sortie')
  @PermissionExigee('dossier-sortie:lire')
  async lister(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Query('page') pageRaw?: string,
    @Query('taille') tailleRaw?: string,
    @Query('statut') statut?: string,
  ): Promise<PageSorties> {
    const page = Math.max(1, Number(pageRaw) || 1);
    const taille = Math.min(100, Math.max(1, Number(tailleRaw) || 50));
    const filtre =
      statut && ['BROUILLON', 'SOUMISE', 'VALIDEE', 'REJETEE'].includes(statut) ? statut : undefined;
    return this.executions.lister(contexte.entiteIds[0]!, page, taille, filtre);
  }

  @Post('dossiers-sortie/:id/execution')
  @PermissionExigee('sortie:executer')
  async creer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') dossierId: string,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<ExecutionSortieActe> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    const { execution, rejouee } = await this.executions.creer(
      contexte.entiteIds[0]!,
      uuid(dossierId, 'id'),
      requete.acteur!.utilisateurId,
      creation(corps),
      cle.trim(),
      contexteTrace(requete),
    );
    void reponse
      .status(201)
      .header('Location', `/api/v1/executions-sortie/${execution.id}`)
      .header('ETag', `"${execution.version}"`);
    if (rejouee) void reponse.header('Idempotency-Replayed', 'true');
    return execution;
  }

  @Get('dossiers-sortie/:id/execution')
  @PermissionExigee('dossier-sortie:lire')
  async lireParDossier(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') dossierId: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<ExecutionSortieActe | Record<string, never>> {
    const execution = await this.executions.lireParDossier(contexte.entiteIds[0]!, uuid(dossierId, 'id'));
    if (!execution) {
      void reponse.status(204);
      return {};
    }
    void reponse.header('ETag', `"${execution.version}"`);
    return execution;
  }

  @Get('executions-sortie/:id')
  @PermissionExigee('dossier-sortie:lire')
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<ExecutionSortieActe> {
    const execution = await this.executions.lire(contexte.entiteIds[0]!, uuid(id, 'id'));
    void reponse.header('ETag', `"${execution.version}"`);
    return execution;
  }

  @Post('executions-sortie/:id/soumission')
  @HttpCode(200)
  @PermissionExigee('sortie:executer')
  async soumettre(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<ExecutionSortieActe> {
    const execution = await this.executions.soumettre(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${execution.version}"`);
    return execution;
  }

  @Post('executions-sortie/:id/validation')
  @HttpCode(200)
  @PermissionExigee('sortie:valider')
  async valider(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<ExecutionSortieActe> {
    const execution = await this.executions.valider(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${execution.version}"`);
    return execution;
  }
}

function creation(corps: unknown): CreationExecutionSortie {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
  if (!Array.isArray(corps['ligneIds']) || corps['ligneIds'].length === 0) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'ligneIds obligatoires.');
  }
  return {
    ligneIds: corps['ligneIds'].map((l, i) => uuid(l, `ligneIds[${i}]`)),
    modeSortie: texte(corps['modeSortie'], 40, true) as CreationExecutionSortie['modeSortie'],
    dateSortie: dateIso(corps['dateSortie']),
    devise: (typeof corps['devise'] === 'string'
      ? corps['devise']
      : 'XOF') as CreationExecutionSortie['devise'],
    ...(typeof corps['tiers'] === 'string' ? { tiers: texte(corps['tiers'], 200, true) } : {}),
    ...(typeof corps['referenceActe'] === 'string'
      ? { referenceActe: texte(corps['referenceActe'], 100, true) }
      : {}),
    ...(typeof corps['prixGlobalHt'] === 'string' ? { prixGlobalHt: corps['prixGlobalHt'] } : {}),
  };
}
