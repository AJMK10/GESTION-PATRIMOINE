import {
  Body,
  Controller,
  Get,
  Headers,
  Inject,
  Put,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { ApercuMasqueCode, MasqueCode, ModificationMasqueCode } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { contexteTrace } from '../../socle/audit/journal.service.js';
import { GardeAuthentification } from '../../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../../socle/identite/entite-de-travail.js';
import { dateIso, estObjet, motif, texte, versionLue } from '../http.js';
import { MasqueCodeService } from './masque-code.service.js';

/** Masque de code (US-018). */
@Controller('api/v1/parametres/masque-code')
@UseGuards(GardeAuthentification)
export class MasqueCodeController {
  constructor(@Inject(MasqueCodeService) private readonly masques: MasqueCodeService) {}

  @Get()
  @PermissionExigee('masque-code:lire')
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<MasqueCode> {
    const masque = await this.masques.lire(contexte.entiteIds[0]!);
    void reponse.header('ETag', `"${masque.version}"`);
    return masque;
  }

  @Put()
  @PermissionExigee('masque-code:modifier')
  async proposer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<MasqueCode> {
    const masque = await this.masques.proposer(
      contexte.entiteIds[0]!,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      modification(corps),
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${masque.version}"`);
    return masque;
  }

  @Post('validation')
  @PermissionExigee('masque-code:valider')
  async valider(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<MasqueCode> {
    const commentaire =
      estObjet(corps) && corps.commentaire !== undefined ? texte(corps.commentaire, 500, false) : undefined;
    const masque = await this.masques.valider(
      contexte.entiteIds[0]!,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      commentaire,
      contexteTrace(requete),
    );
    void reponse.status(200).header('ETag', `"${masque.version}"`);
    return masque;
  }

  @Get('apercu')
  @PermissionExigee('masque-code:lire')
  async apercu(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Query('gabarit') gabarit: string | undefined,
    @Query('categorieId') categorieId?: string,
  ): Promise<ApercuMasqueCode> {
    if (!gabarit?.trim()) throw new ErreurMetier('REQUETE_INVALIDE', 'Le paramètre gabarit est obligatoire.');
    return this.masques.apercu(contexte.entiteIds[0]!, gabarit, categorieId);
  }

  @Get('historique')
  @PermissionExigee('masque-code:lire')
  async historique(@EntiteDeTravail(false) contexte: ContexteEntite) {
    return this.masques.historique(contexte.entiteIds[0]!);
  }
}

function modification(corps: unknown): ModificationMasqueCode {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps de modification attendu.');
  return {
    gabarit: texte(corps.gabarit, 100, true),
    dateEffet: dateIso(corps.dateEffet),
    motif: motif(corps.motif),
  };
}
