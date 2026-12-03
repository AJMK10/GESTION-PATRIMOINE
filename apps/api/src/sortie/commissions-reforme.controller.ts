import {
  Body,
  Controller,
  Get,
  Headers,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { CommissionReforme, CreationCommissionReforme, PageCommissionReforme } from '@sigp/contracts';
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
import { CommissionsReformeService } from './commissions-reforme.service.js';

/** Commissions de réforme (US-081). */
@Controller('api/v1/commissions-reforme')
@UseGuards(GardeAuthentification)
export class CommissionsReformeController {
  constructor(@Inject(CommissionsReformeService) private readonly commissions: CommissionsReformeService) {}

  @Get()
  @PermissionExigee('dossier-sortie:lire')
  async lister(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
  ): Promise<PageCommissionReforme> {
    return this.commissions.lister(
      contexte.entiteIds[0]!,
      entierQuery(page, 1, 1),
      entierQuery(taille, 50, 1, 200),
    );
  }

  @Post()
  @PermissionExigee('avis-reforme:emettre')
  async creer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<CommissionReforme> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    const { commission, rejouee } = await this.commissions.creer(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      creation(corps),
      cle.trim(),
      contexteTrace(requete),
    );
    void reponse
      .status(201)
      .header('Location', `/api/v1/commissions-reforme/${commission.id}`)
      .header('ETag', `"${commission.version}"`);
    if (rejouee) void reponse.header('Idempotency-Replayed', 'true');
    return commission;
  }

  @Get(':id')
  @PermissionExigee('dossier-sortie:lire')
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<CommissionReforme> {
    const commission = await this.commissions.lire(contexte.entiteIds[0]!, uuid(id, 'id'));
    void reponse.header('ETag', `"${commission.version}"`);
    return commission;
  }

  @Patch(':id')
  @PermissionExigee('avis-reforme:emettre')
  async modifier(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<CommissionReforme> {
    const commission = await this.commissions.modifier(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      creation(corps),
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${commission.version}"`);
    return commission;
  }
}

function creation(corps: unknown): CreationCommissionReforme {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
  const libelle = texte(corps['libelle'], 150, true);
  const membresBruts = corps['membres'];
  if (!Array.isArray(membresBruts) || membresBruts.length === 0) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'membres[] obligatoire.');
  }
  const roles = new Set(['PRESIDENT', 'SECRETAIRE', 'MEMBRE']);
  const membres = membresBruts.map((m, i) => {
    if (!estObjet(m)) throw new ErreurMetier('REQUETE_INVALIDE', `Membre ${i} invalide.`);
    const role = String(m['role'] ?? '');
    if (!roles.has(role)) throw new ErreurMetier('REQUETE_INVALIDE', `Rôle membre ${i} invalide.`);
    return {
      agentId: uuid(m['agentId'], `membres[${i}].agentId`),
      role: role as 'PRESIDENT' | 'SECRETAIRE' | 'MEMBRE',
    };
  });
  return {
    libelle,
    membres,
    ...(corps['dateSeance'] !== undefined ? { dateSeance: dateIso(corps['dateSeance']) } : {}),
  };
}
