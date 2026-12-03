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
import type { CreationDeclarationPerte, DeclarationPerte, PageDeclarationPerte } from '@sigp/contracts';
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
import { DeclarationsPerteService } from './declarations-perte.service.js';

/** Déclarations perte / vol (US-083). */
@Controller('api/v1/declarations-perte')
@UseGuards(GardeAuthentification)
export class DeclarationsPerteController {
  constructor(@Inject(DeclarationsPerteService) private readonly declarations: DeclarationsPerteService) {}

  @Get()
  @PermissionExigee('dossier-sortie:lire')
  async lister(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
  ): Promise<PageDeclarationPerte> {
    return this.declarations.lister(
      contexte.entiteIds[0]!,
      entierQuery(page, 1, 1),
      entierQuery(taille, 50, 1, 200),
    );
  }

  @Post()
  @PermissionExigee('perte-vol:declarer')
  async creer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<DeclarationPerte> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    const { declaration, rejouee } = await this.declarations.creer(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      creation(corps),
      cle.trim(),
      contexteTrace(requete),
    );
    void reponse
      .status(201)
      .header('Location', `/api/v1/declarations-perte/${declaration.id}`)
      .header('ETag', `"${declaration.version}"`);
    if (rejouee) void reponse.header('Idempotency-Replayed', 'true');
    return declaration;
  }

  @Get(':id')
  @PermissionExigee('dossier-sortie:lire')
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<DeclarationPerte> {
    const declaration = await this.declarations.lire(contexte.entiteIds[0]!, uuid(id, 'id'));
    void reponse.header('ETag', `"${declaration.version}"`);
    return declaration;
  }

  @Post(':id/plainte')
  @HttpCode(200)
  @PermissionExigee('perte-vol:declarer')
  async plainte(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<DeclarationPerte> {
    if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
    const declaration = await this.declarations.enregistrerPlainte(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      {
        numero: texte(corps['numero'], 100, true),
        date: dateIso(corps['date']),
        autorite: texte(corps['autorite'], 200, true),
      },
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${declaration.version}"`);
    return declaration;
  }

  @Post(':id/qualification')
  @HttpCode(200)
  @PermissionExigee('perte-vol:qualifier')
  async qualifier(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<DeclarationPerte> {
    if (!estObjet(corps) || typeof corps['imputer'] !== 'boolean') {
      throw new ErreurMetier('REQUETE_INVALIDE', 'imputer (boolean) obligatoire.');
    }
    const declaration = await this.declarations.qualifier(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      corps['imputer'],
      corps['agentImputeId'] !== undefined ? uuid(corps['agentImputeId'], 'agentImputeId') : undefined,
      typeof corps['commentaire'] === 'string'
        ? texte(corps['commentaire'], 2000, true)
        : 'Qualification acceptée',
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${declaration.version}"`);
    return declaration;
  }
}

function creation(corps: unknown): CreationDeclarationPerte {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
  const type = texte(corps['type'], 10, true);
  if (type !== 'PERTE' && type !== 'VOL') throw new ErreurMetier('REQUETE_INVALIDE', 'type invalide.');
  return {
    bienId: uuid(corps['bienId'], 'bienId'),
    type,
    dateConstat: dateIso(corps['dateConstat']),
    lieuConstat: texte(corps['lieuConstat'], 200, true),
    circonstances: texte(corps['circonstances'], 4000, true),
    ...(estObjet(corps['plainte'])
      ? {
          plainte: {
            numero: texte(corps['plainte']['numero'], 100, true),
            date: dateIso(corps['plainte']['date']),
            autorite: texte(corps['plainte']['autorite'], 200, true),
          },
        }
      : {}),
  };
}
