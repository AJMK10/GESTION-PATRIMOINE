import { Controller, Get, Inject, Param, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { DefinitionEtat } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { texte } from '../referentiel/http.js';
import { GardeAuthentification } from '../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../socle/identite/entite-de-travail.js';
import { etatAutorise, LIBELLES_MODULES, MODULE_PAR_ETAT } from '../socle/modules-offre.js';
import { RapportsService } from './rapports.service.js';

/** Modules de l'offre pour l'entité de travail (null : pas d'abonnement, aucune restriction). */
function modulesDeLEntite(requete: FastifyRequest, entiteId: string): ReadonlySet<string> | null {
  const modules = requete.acteur?.modulesParEntite?.[entiteId];
  return modules ? new Set(modules) : null;
}

/** États standards (US-101). */
@Controller('api/v1/rapports')
@UseGuards(GardeAuthentification)
export class RapportsController {
  constructor(@Inject(RapportsService) private readonly rapports: RapportsService) {}

  @Get()
  @PermissionExigee('etat:produire')
  lister(@EntiteDeTravail(false) contexte: ContexteEntite, @Req() requete: FastifyRequest): DefinitionEtat[] {
    const modules = modulesDeLEntite(requete, contexte.entiteIds[0]!);
    return this.rapports.lister().filter((e) => etatAutorise(e.code, modules));
  }

  @Get(':codeEtat')
  @PermissionExigee('etat:produire')
  async produire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Param('codeEtat') codeEtat: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
    @Query('format') format = 'csv',
    @Query('exercice') exercice?: string,
    @Query('plan') plan?: string,
    @Query('bienId') bienId?: string,
    @Query('du') du?: string,
    @Query('au') au?: string,
    @Query('campagneId') campagneId?: string,
    @Query('localisationId') localisationId?: string,
    @Query('detenteurId') detenteurId?: string,
  ): Promise<string | Buffer> {
    const code = texte(codeEtat, 10, true).toUpperCase();
    if (!etatAutorise(code, modulesDeLEntite(requete, contexte.entiteIds[0]!))) {
      const module = MODULE_PAR_ETAT[code] ?? '';
      throw new ErreurMetier(
        'MODULE_NON_INCLUS',
        `L’état ${code} fait partie du module « ${LIBELLES_MODULES[module] ?? module} », non inclus dans votre offre.`,
        { complements: { module } },
      );
    }
    const fichier = await this.rapports.produire(contexte.entiteIds[0]!, code, texte(format, 10, true), {
      ...(exercice ? { exercice } : {}),
      ...(plan ? { plan: plan.toUpperCase() } : {}),
      ...(bienId ? { bienId } : {}),
      ...(du ? { du } : {}),
      ...(au ? { au } : {}),
      ...(campagneId ? { campagneId } : {}),
      ...(localisationId ? { localisationId } : {}),
      ...(detenteurId ? { detenteurId } : {}),
    });
    void reponse
      .header('content-type', fichier.contentType)
      .header('content-disposition', `attachment; filename="${fichier.nomFichier}"`);
    return fichier.contenu;
  }
}
