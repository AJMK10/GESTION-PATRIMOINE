import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { estObjet, uuid, versionLue } from '../referentiel/http.js';
import { contexteTrace } from '../socle/audit/journal.service.js';
import { GardeAuthentification } from '../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../socle/identite/entite-de-travail.js';
import type { MandatComptable, Passation, PvPassation } from './passation.types.js';
import { PassationsService } from './passations.service.js';

function objet(corps: unknown): Record<string, unknown> {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps de requête JSON attendu.');
  return corps;
}

/**
 * Passation de service entre comptables-matières (EF-PUB-02, RG-CMAT-03).
 * Lecture : passation:lire. Préparation, bilan, réserves, PV papier, annulation : passation:gerer.
 * Désignation, cessation, approbation : passation:valider. Signature : le comptable lui-même.
 */
@Controller('api/v1')
@UseGuards(GardeAuthentification)
export class PassationsController {
  constructor(@Inject(PassationsService) private readonly passations: PassationsService) {}

  @Get('comptables-matieres')
  @PermissionExigee('passation:lire')
  async mandats(@EntiteDeTravail(false) contexte: ContexteEntite): Promise<MandatComptable[]> {
    return this.passations.listerMandats(contexte.entiteIds[0]!);
  }

  @Post('comptables-matieres')
  @HttpCode(201)
  @PermissionExigee('passation:valider')
  async installer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
  ): Promise<MandatComptable[]> {
    return this.passations.installer(
      requete.acteur!,
      contexte.entiteIds[0]!,
      objet(corps),
      contexteTrace(requete),
    );
  }

  @Post('comptables-matieres/:id/cessation')
  @HttpCode(200)
  @PermissionExigee('passation:valider')
  async cesser(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
  ): Promise<MandatComptable[]> {
    return this.passations.cesser(
      requete.acteur!,
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      objet(corps),
      contexteTrace(requete),
    );
  }

  @Get('passations')
  @PermissionExigee('passation:lire')
  async lister(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
  ): Promise<Passation[]> {
    return this.passations.lister(requete.acteur!, contexte.entiteIds[0]!);
  }

  /** Passations à mon nom (comptable sortant ou entrant), sans autre droit. */
  @Get('passations/miennes')
  @PermissionExigee('authentifie')
  async miennes(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
  ): Promise<Passation[]> {
    return this.passations.listerMiennes(requete.acteur!, contexte.entiteIds[0]!);
  }

  @Get('passations/:id')
  @PermissionExigee('authentifie')
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Passation> {
    const p = await this.passations.lireAutorise(requete.acteur!, contexte.entiteIds[0]!, uuid(id, 'id'));
    void reponse.header('ETag', `"${p.version}"`);
    return p;
  }

  @Get('passations/:id/pv')
  @PermissionExigee('authentifie')
  async pv(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
  ): Promise<PvPassation> {
    const entiteId = contexte.entiteIds[0]!;
    await this.passations.lireAutorise(requete.acteur!, entiteId, uuid(id, 'id'));
    return this.passations.pv(entiteId, id);
  }

  @Post('passations')
  @HttpCode(201)
  @PermissionExigee('passation:gerer')
  async creer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Passation> {
    const p = await this.passations.creer(
      requete.acteur!,
      contexte.entiteIds[0]!,
      objet(corps),
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${p.version}"`);
    return p;
  }

  @Post('passations/:id/bilan')
  @HttpCode(200)
  @PermissionExigee('passation:gerer')
  async bilan(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() requete: FastifyRequest,
  ): Promise<Passation> {
    return this.passations.etablirBilan(
      requete.acteur!,
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      contexteTrace(requete),
    );
  }

  @Post('passations/:id/reserves')
  @HttpCode(201)
  @PermissionExigee('passation:gerer')
  async ajouterReserve(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
  ): Promise<Passation> {
    return this.passations.ajouterReserve(
      requete.acteur!,
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      objet(corps),
      contexteTrace(requete),
    );
  }

  @Delete('passations/:id/reserves/:reserveId')
  @HttpCode(200)
  @PermissionExigee('passation:gerer')
  async retirerReserve(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Param('reserveId') reserveId: string,
    @Req() requete: FastifyRequest,
  ): Promise<Passation> {
    return this.passations.retirerReserve(
      requete.acteur!,
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      uuid(reserveId, 'reserveId'),
      contexteTrace(requete),
    );
  }

  /** Le comptable sortant ou entrant signe avec son propre compte (aucun autre droit requis). */
  @Post('passations/:id/signature')
  @HttpCode(200)
  @PermissionExigee('authentifie')
  async signer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
  ): Promise<Passation> {
    return this.passations.signer(
      requete.acteur!,
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      contexteTrace(requete),
    );
  }

  @Post('passations/:id/signature-papier')
  @HttpCode(200)
  @PermissionExigee('passation:gerer')
  async signerPapier(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
  ): Promise<Passation> {
    return this.passations.signerPapier(
      requete.acteur!,
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      objet(corps),
      contexteTrace(requete),
    );
  }

  @Post('passations/:id/approbation')
  @HttpCode(200)
  @PermissionExigee('passation:valider')
  async approuver(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() requete: FastifyRequest,
  ): Promise<Passation> {
    return this.passations.approuver(
      requete.acteur!,
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      contexteTrace(requete),
    );
  }

  @Post('passations/:id/annulation')
  @HttpCode(200)
  @PermissionExigee('passation:gerer')
  async annuler(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
  ): Promise<Passation> {
    return this.passations.annuler(
      requete.acteur!,
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      objet(corps),
      contexteTrace(requete),
    );
  }
}
