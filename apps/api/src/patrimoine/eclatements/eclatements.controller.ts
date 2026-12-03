import {
  Body,
  Controller,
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
import type { CreationEclatement, PieceEclatement } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { dateIso, estObjet, montant, motif, uuid, versionLue } from '../../referentiel/http.js';
import { contexteTrace } from '../../socle/audit/journal.service.js';
import { GardeAuthentification } from '../../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../../socle/identite/entite-de-travail.js';
import { EclatementsService } from './eclatements.service.js';

/** Éclatements ECL- (US-030). */
@Controller('api/v1')
@UseGuards(GardeAuthentification)
export class EclatementsController {
  constructor(@Inject(EclatementsService) private readonly eclatements: EclatementsService) {}

  @Post('biens/:id/eclatements')
  @PermissionExigee('eclatement:creer')
  async creer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<PieceEclatement> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    const { piece, rejouee } = await this.eclatements.creer(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      requete.acteur!.utilisateurId,
      creationEclatement(corps),
      cle.trim(),
      contexteTrace(requete),
    );
    void reponse
      .status(201)
      .header('Location', `/api/v1/eclatements/${piece.id}`)
      .header('ETag', `"${piece.version}"`);
    if (rejouee) void reponse.header('Idempotency-Replayed', 'true');
    return piece;
  }

  @Get('eclatements/:id')
  @PermissionExigee('bien:lire')
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<PieceEclatement> {
    const piece = await this.eclatements.lire(contexte.entiteIds[0]!, uuid(id, 'id'));
    void reponse.header('ETag', `"${piece.version}"`);
    return piece;
  }

  @Post('eclatements/:id/soumission')
  @HttpCode(200)
  @PermissionExigee('eclatement:creer')
  async soumettre(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<PieceEclatement> {
    const piece = await this.eclatements.soumettre(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${piece.version}"`);
    return piece;
  }

  @Post('eclatements/:id/validation')
  @HttpCode(200)
  @PermissionExigee('eclatement:valider')
  async valider(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<PieceEclatement> {
    const piece = await this.eclatements.valider(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${piece.version}"`);
    return piece;
  }

  @Post('eclatements/:id/rejet')
  @HttpCode(200)
  @PermissionExigee('eclatement:valider')
  async rejeter(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<PieceEclatement> {
    if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
    const piece = await this.eclatements.rejeter(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      motif(corps['motif']),
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${piece.version}"`);
    return piece;
  }
}

function creationEclatement(corps: unknown): CreationEclatement {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
  const base: CreationEclatement = {
    dateEffet: dateIso(corps.dateEffet),
    motif: motif(corps.motif),
  };
  if (corps.repartition === undefined) return base;
  if (!Array.isArray(corps.repartition) || corps.repartition.length < 1) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'Répartition invalide.');
  }
  return {
    ...base,
    repartition: corps.repartition.map((r, i) => {
      if (!estObjet(r)) throw new ErreurMetier('REQUETE_INVALIDE', `Ligne répartition ${i + 1} invalide.`);
      const q = Number(r.quantite);
      if (!Number.isFinite(q) || q < 1) {
        throw new ErreurMetier('REQUETE_INVALIDE', `Quantité invalide (ligne ${i + 1}).`);
      }
      return {
        quantite: String(q),
        ...(r.valeurOrigine !== undefined
          ? { valeurOrigine: montant(r.valeurOrigine, 'valeurOrigine') }
          : {}),
        ...(r.cumulAmortissements !== undefined
          ? { cumulAmortissements: montant(r.cumulAmortissements, 'cumulAmortissements') }
          : {}),
      };
    }),
  };
}
