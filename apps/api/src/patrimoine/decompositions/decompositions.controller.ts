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
import type { CreationDecomposition, PieceDecomposition } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { dateIso, estObjet, montant, motif, texte, uuid, versionLue } from '../../referentiel/http.js';
import { contexteTrace } from '../../socle/audit/journal.service.js';
import { GardeAuthentification } from '../../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../../socle/identite/entite-de-travail.js';
import { DecompositionsService } from './decompositions.service.js';

/** Décompositions DCP- (US-025 T2). */
@Controller('api/v1')
@UseGuards(GardeAuthentification)
export class DecompositionsController {
  constructor(@Inject(DecompositionsService) private readonly decompositions: DecompositionsService) {}

  @Get('biens/:id/decompositions')
  @PermissionExigee('bien:lire')
  async listerParBien(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
  ): Promise<PieceDecomposition[]> {
    return this.decompositions.listerParBien(contexte.entiteIds[0]!, id);
  }

  @Post('biens/:id/decompositions')
  @PermissionExigee('decomposition:creer')
  async creer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<PieceDecomposition> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    const { piece, rejouee } = await this.decompositions.creer(
      contexte.entiteIds[0]!,
      id,
      requete.acteur!.utilisateurId,
      creationDecomposition(corps),
      cle.trim(),
      contexteTrace(requete),
    );
    void reponse
      .status(201)
      .header('Location', `/api/v1/decompositions/${piece.id}`)
      .header('ETag', `"${piece.version}"`);
    if (rejouee) void reponse.header('Idempotency-Replayed', 'true');
    return piece;
  }

  @Get('decompositions/:id')
  @PermissionExigee('bien:lire')
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<PieceDecomposition> {
    const piece = await this.decompositions.lire(contexte.entiteIds[0]!, id);
    void reponse.header('ETag', `"${piece.version}"`);
    return piece;
  }

  @Post('decompositions/:id/soumission')
  @HttpCode(200)
  @PermissionExigee('decomposition:creer')
  async soumettre(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<PieceDecomposition> {
    const piece = await this.decompositions.soumettre(
      contexte.entiteIds[0]!,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${piece.version}"`);
    return piece;
  }

  @Post('decompositions/:id/validation')
  @HttpCode(200)
  @PermissionExigee('decomposition:valider')
  async valider(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<PieceDecomposition> {
    const piece = await this.decompositions.valider(
      contexte.entiteIds[0]!,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${piece.version}"`);
    return piece;
  }

  @Post('decompositions/:id/rejet')
  @HttpCode(200)
  @PermissionExigee('decomposition:valider')
  async rejeter(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<PieceDecomposition> {
    if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
    const piece = await this.decompositions.rejeter(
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

function creationDecomposition(corps: unknown): CreationDecomposition {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
  if (!Array.isArray(corps.composants) || corps.composants.length < 2) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'Au moins deux composants sont obligatoires.');
  }
  return {
    composants: corps.composants.map((c, i) => {
      if (!estObjet(c)) throw new ErreurMetier('REQUETE_INVALIDE', `Composant ${i + 1} invalide.`);
      return {
        libelle: texte(c.libelle, 150, true),
        categorieId: uuid(c.categorieId, 'categorieId'),
        valeurOrigine: montant(c.valeurOrigine, 'valeurOrigine'),
        ...(c.dureeUtiliteMois !== undefined
          ? {
              dureeUtiliteMois:
                typeof c.dureeUtiliteMois === 'number' &&
                Number.isInteger(c.dureeUtiliteMois) &&
                c.dureeUtiliteMois > 0
                  ? c.dureeUtiliteMois
                  : (() => {
                      throw new ErreurMetier('REQUETE_INVALIDE', 'dureeUtiliteMois invalide.');
                    })(),
            }
          : {}),
      };
    }),
    dateEffet: dateIso(corps.dateEffet),
    motif: motif(corps.motif),
  };
}
