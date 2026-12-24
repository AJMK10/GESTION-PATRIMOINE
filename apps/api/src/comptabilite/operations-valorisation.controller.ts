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
import type {
  CreationOperationValorisation,
  OperationValorisation,
  PageOperationValorisation,
} from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { dateIso, entierQuery, estObjet, texte, uuid, versionLue } from '../referentiel/http.js';
import { contexteTrace } from '../socle/audit/journal.service.js';
import { GardeAuthentification } from '../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../socle/identite/entite-de-travail.js';
import { OperationsValorisationService } from './operations-valorisation.service.js';

/** Opérations de valorisation (US-054). */
@Controller('api/v1/operations-valorisation')
@UseGuards(GardeAuthentification)
export class OperationsValorisationController {
  constructor(
    @Inject(OperationsValorisationService) private readonly operations: OperationsValorisationService,
  ) {}

  @Get()
  @PermissionExigee('bien:lire-valorisation')
  async lister(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
  ): Promise<PageOperationValorisation> {
    return this.operations.lister(
      contexte.entiteIds[0]!,
      entierQuery(page, 1, 1),
      entierQuery(taille, 50, 1, 200),
    );
  }

  @Post()
  @PermissionExigee('operation-valorisation:creer')
  async creer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<OperationValorisation> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    const { operation, rejouee } = await this.operations.creer(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      creation(corps),
      cle.trim(),
      contexteTrace(requete),
    );
    void reponse
      .status(201)
      .header('Location', `/api/v1/operations-valorisation/${operation.id}`)
      .header('ETag', `"${operation.version}"`);
    if (rejouee) void reponse.header('Idempotency-Replayed', 'true');
    return operation;
  }

  @Get(':id')
  @PermissionExigee('bien:lire-valorisation')
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<OperationValorisation> {
    const operation = await this.operations.lire(contexte.entiteIds[0]!, uuid(id, 'id'));
    void reponse.header('ETag', `"${operation.version}"`);
    return operation;
  }

  @Post(':id/soumission')
  @HttpCode(200)
  @PermissionExigee('operation-valorisation:creer')
  async soumettre(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<OperationValorisation> {
    const operation = await this.operations.soumettre(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${operation.version}"`);
    return operation;
  }

  @Post(':id/validation')
  @HttpCode(200)
  @PermissionExigee('operation-valorisation:valider')
  async valider(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<OperationValorisation> {
    const operation = await this.operations.valider(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${operation.version}"`);
    return operation;
  }
}

function creation(corps: unknown): CreationOperationValorisation {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
  const type = texte(corps['type'], 40, true);
  const typesOk = new Set([
    'REVISION_DUREE',
    'VALORISATION_BIEN_ANCIEN',
    'DEPRECIATION',
    'REPRISE_DEPRECIATION',
    'REEVALUATION',
    'DEPENSE_ULTERIEURE',
    'REVISION_BASE',
  ]);
  if (!typesOk.has(type)) {
    throw new ErreurMetier(
      'REQUETE_INVALIDE',
      'Type invalide (REVISION_DUREE | REVISION_BASE | DEPRECIATION | REPRISE_DEPRECIATION | REEVALUATION | DEPENSE_ULTERIEURE | VALORISATION_BIEN_ANCIEN).',
    );
  }
  const montant =
    typeof corps['valeurEstimee'] === 'number'
      ? corps['valeurEstimee']
      : typeof corps['montant'] === 'number'
        ? corps['montant']
        : undefined;
  return {
    bienId: uuid(corps['bienId'], 'bienId'),
    type: type as CreationOperationValorisation['type'],
    dateEffet: dateIso(corps['dateEffet']),
    justification: texte(corps['justification'], 4000, true),
    ...(typeof corps['nouvelleDureeMois'] === 'number'
      ? { nouvelleDureeMois: Math.trunc(corps['nouvelleDureeMois']) }
      : typeof corps['nouvelleDureeMois'] === 'string'
        ? { nouvelleDureeMois: Number.parseInt(corps['nouvelleDureeMois'], 10) }
        : {}),
    ...(montant != null ? { montant: String(montant), valeurEstimee: String(montant) } : {}),
    ...(typeof corps['methodeEstimation'] === 'string'
      ? { methodeEstimation: corps['methodeEstimation'] }
      : {}),
    ...(Array.isArray(corps['typePlans'])
      ? {
          typePlans: corps['typePlans'].filter(
            (t): t is 'COMPTABLE' | 'FISCAL' => t === 'COMPTABLE' || t === 'FISCAL',
          ),
        }
      : {}),
  };
}
