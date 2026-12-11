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
  UseGuards,
} from '@nestjs/common';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyRequest } from 'fastify';

import { dateIso, estObjet, montant, motif, parmi, texte, uuid, versionLue } from '../referentiel/http.js';
import { contexteTrace } from '../socle/audit/journal.service.js';
import { GardeAuthentification } from '../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../socle/identite/entite-de-travail.js';
import { type Subvention, SubventionsService } from './subventions.service.js';

/** Subventions d'investissement (AJ-01). */
@Controller('api/v1')
@UseGuards(GardeAuthentification)
export class SubventionsController {
  constructor(@Inject(SubventionsService) private readonly subventions: SubventionsService) {}

  @Get('subventions')
  @PermissionExigee('subvention:lire')
  async lister(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Query('bienId') bienId?: string,
  ): Promise<Subvention[]> {
    return this.subventions.lister(contexte.entiteIds[0]!, bienId ? uuid(bienId, 'bienId') : null);
  }

  @Post('biens/:id/subventions')
  @PermissionExigee('subvention:gerer')
  async declarer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') bienId: string,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
  ): Promise<Subvention> {
    if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
    const compte = texte(corps['compte'] ?? '1418', 20, true).toUpperCase();
    if (!/^14[0-9A-Z]{0,18}$/.test(compte)) {
      throw new ErreurMetier(
        'REQUETE_INVALIDE',
        'Le compte d’une subvention d’investissement commence par 14.',
      );
    }
    const valeur = montant(corps['montant']);
    if (Number(valeur) <= 0) throw new ErreurMetier('REQUETE_INVALIDE', 'Le montant doit être positif.');
    return this.subventions.declarer(
      contexte.entiteIds[0]!,
      uuid(bienId, 'id'),
      {
        origine: parmi(corps['origine'], 'origine', [
          'SUBVENTION_BAILLEUR',
          'SUBVENTION_ETAT',
          'AUTRE',
        ] as const),
        organisme: texte(corps['organisme'], 200, true),
        compte,
        montant: valeur,
        dateOctroi: dateIso(corps['dateOctroi']),
        reference: corps['reference'] ? texte(corps['reference'], 100, false) : null,
      },
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
  }

  @Post('subventions/:id/annulation')
  @HttpCode(200)
  @PermissionExigee('subvention:gerer')
  async annuler(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() corps: unknown,
  ): Promise<Subvention> {
    return this.subventions.annuler(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      motif(estObjet(corps) ? corps['motif'] : undefined),
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
  }
}
