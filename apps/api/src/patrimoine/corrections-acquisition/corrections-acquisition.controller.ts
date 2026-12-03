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
import type { CorrectionAcquisition, CreationCorrectionAcquisition } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import {
  dateIso,
  estObjet,
  montant,
  motif,
  nombre,
  texte,
  uuid,
  versionLue,
} from '../../referentiel/http.js';
import { contexteTrace } from '../../socle/audit/journal.service.js';
import { GardeAuthentification } from '../../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../../socle/identite/entite-de-travail.js';
import { CorrectionsAcquisitionService } from './corrections-acquisition.service.js';

/** Corrections d’acquisition COR- (US-029). */
@Controller('api/v1')
@UseGuards(GardeAuthentification)
export class CorrectionsAcquisitionController {
  constructor(
    @Inject(CorrectionsAcquisitionService) private readonly corrections: CorrectionsAcquisitionService,
  ) {}

  @Post('biens/:id/corrections-acquisition')
  @PermissionExigee('correction-acquisition:creer')
  async creer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<CorrectionAcquisition> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    const { piece, rejouee } = await this.corrections.creer(
      contexte.entiteIds[0]!,
      id,
      requete.acteur!.utilisateurId,
      creationCorrection(corps),
      cle.trim(),
      contexteTrace(requete),
    );
    void reponse
      .status(201)
      .header('Location', `/api/v1/corrections-acquisition/${piece.id}`)
      .header('ETag', `"${piece.version}"`);
    if (rejouee) void reponse.header('Idempotency-Replayed', 'true');
    return piece;
  }

  @Get('corrections-acquisition/:id')
  @PermissionExigee('bien:lire')
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<CorrectionAcquisition> {
    const piece = await this.corrections.lire(contexte.entiteIds[0]!, id);
    void reponse.header('ETag', `"${piece.version}"`);
    return piece;
  }

  @Post('corrections-acquisition/:id/validation')
  @HttpCode(200)
  @PermissionExigee('correction-acquisition:valider')
  async valider(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<CorrectionAcquisition> {
    const piece = await this.corrections.valider(
      contexte.entiteIds[0]!,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${piece.version}"`);
    return piece;
  }

  @Post('corrections-acquisition/:id/rejet')
  @HttpCode(200)
  @PermissionExigee('correction-acquisition:valider')
  async rejeter(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<CorrectionAcquisition> {
    if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
    const piece = await this.corrections.rejeter(
      contexte.entiteIds[0]!,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      motif(corps['motif']),
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${piece.version}"`);
    return piece;
  }
}

function creationCorrection(corps: unknown): CreationCorrectionAcquisition {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
  if (!estObjet(corps['corrections'])) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'corrections obligatoire.');
  }
  const c = corps['corrections'];
  const corrections: CreationCorrectionAcquisition['corrections'] = {};
  if (c['valeurAcquisitionHt'] !== undefined) {
    corrections.valeurAcquisitionHt = montant(c['valeurAcquisitionHt'], 'valeurAcquisitionHt');
  }
  if (c['fraisAccessoires'] !== undefined) {
    corrections.fraisAccessoires = montant(c['fraisAccessoires'], 'fraisAccessoires');
  }
  if (c['dateAcquisition'] !== undefined) corrections.dateAcquisition = dateIso(c['dateAcquisition']);
  if (c['dateMiseEnService'] !== undefined) {
    corrections.dateMiseEnService =
      c['dateMiseEnService'] === null ? undefined : dateIso(c['dateMiseEnService']);
  }
  if (c['categorieId'] !== undefined) corrections.categorieId = uuid(c['categorieId'], 'categorieId');
  if (c['dureeUtiliteMois'] !== undefined) {
    corrections.dureeUtiliteMois = nombre(c['dureeUtiliteMois'], 'dureeUtiliteMois', 1);
  }
  if (c['sourceFinancement'] !== undefined) {
    corrections.sourceFinancement = texte(c['sourceFinancement'], 100, true);
  }
  return {
    corrections,
    motif: motif(corps['motif']),
    ...(Array.isArray(corps['documentIds'])
      ? { documentIds: corps['documentIds'].map((d, i) => uuid(d, `documentIds[${i}]`)) }
      : {}),
  };
}
