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
import type { BienAjoute } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { demandeAjout } from '../demarrage/demarrage.controller.js';
import { estObjet, uuid } from '../referentiel/http.js';
import { contexteTrace } from '../socle/audit/journal.service.js';
import { GardeAuthentification } from '../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../socle/identite/entite-de-travail.js';
import {
  type DetailPoste,
  type JetonInscription,
  type PosteSupervise,
  type ReponseBattement,
  type ReponseReleve,
  type SuiviInventaire,
  SupervisionService,
} from './supervision.service.js';

function objet(corps: unknown): Record<string, unknown> {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps de requête JSON attendu.');
  return corps;
}

/**
 * Routes de l'agent SIGP installé sur les machines : pas de session, pas de cookie. L'inscription
 * présente le jeton d'installation, le relevé la clé propre à la machine (en-tête Authorization).
 */
@Controller('api/v1/agent-sigp')
export class AgentSigpController {
  constructor(@Inject(SupervisionService) private readonly service: SupervisionService) {}

  @Post('inscription')
  async inscrire(
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<{ cle: string; intervalleMinutes: number; bienReconnu: boolean }> {
    const r = await this.service.inscrire(objet(corps), contexteTrace(requete));
    void reponse.status(201).header('Cache-Control', 'no-store');
    return r;
  }

  @Post('releves')
  @HttpCode(200)
  async releve(
    @Req() requete: FastifyRequest,
    @Headers('authorization') autorisation: string | undefined,
    @Body() corps: unknown,
  ): Promise<ReponseReleve> {
    return this.service.recevoirReleve(autorisation, objet(corps), contexteTrace(requete));
  }

  @Post('battement')
  @HttpCode(200)
  async battement(@Headers('authorization') autorisation: string | undefined): Promise<ReponseBattement> {
    return this.service.battement(autorisation);
  }
}

/** Côté organisation : jetons d'installation et machines suivies. */
@Controller('api/v1/agent-sigp/gestion')
@UseGuards(GardeAuthentification)
export class SupervisionController {
  constructor(@Inject(SupervisionService) private readonly service: SupervisionService) {}

  @Get('jetons')
  @PermissionExigee('agent-sigp:gerer')
  async jetons(@EntiteDeTravail(false) contexte: ContexteEntite): Promise<JetonInscription[]> {
    return this.service.listerJetons(contexte.entiteIds[0]!);
  }

  @Post('jetons')
  @PermissionExigee('agent-sigp:gerer')
  async creerJeton(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<{ jeton: string; jetonInscription: JetonInscription }> {
    const r = await this.service.creerJeton(
      requete.acteur!,
      contexte.entiteIds[0]!,
      objet(corps),
      contexteTrace(requete),
    );
    void reponse.status(201).header('Cache-Control', 'no-store');
    return r;
  }

  @Post('jetons/:id/revocation')
  @HttpCode(204)
  @PermissionExigee('agent-sigp:gerer')
  async revoquerJeton(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
  ): Promise<void> {
    await this.service.revoquerJeton(
      requete.acteur!,
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      contexteTrace(requete),
    );
  }

  @Get('postes')
  @PermissionExigee('agent-sigp:lire')
  async postes(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Query('bienId') bienId: string | undefined,
  ): Promise<PosteSupervise[]> {
    return this.service.listerPostes(contexte.entiteIds[0]!, bienId ? uuid(bienId, 'bienId') : undefined);
  }

  @Get('inventaires')
  @PermissionExigee('agent-sigp:lire')
  async inventaires(@EntiteDeTravail(false) contexte: ContexteEntite): Promise<SuiviInventaire[]> {
    return this.service.suiviInventaires(contexte.entiteIds[0]!);
  }

  @Get('postes/:id')
  @PermissionExigee('agent-sigp:lire')
  async poste(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
  ): Promise<DetailPoste> {
    return this.service.lirePoste(contexte.entiteIds[0]!, uuid(id, 'id'));
  }

  @Post('postes/:id/rattachement')
  @HttpCode(200)
  @PermissionExigee('agent-sigp:gerer')
  async rattacher(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
  ): Promise<DetailPoste> {
    const c = objet(corps);
    const bienId =
      c['bienId'] === null || c['bienId'] === undefined ? null : uuid(String(c['bienId']), 'bienId');
    return this.service.rattacher(
      requete.acteur!,
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      bienId,
      contexteTrace(requete),
    );
  }

  @Post('demandes-inventaire')
  @HttpCode(200)
  @PermissionExigee('agent-sigp:gerer')
  async demanderInventaire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
  ): Promise<{ machines: number }> {
    const posteId = objet(corps)['posteId'];
    return this.service.demanderInventaire(
      requete.acteur!,
      contexte.entiteIds[0]!,
      typeof posteId === 'string' ? uuid(posteId, 'posteId') : null,
      contexteTrace(requete),
    );
  }

  @Post('postes/:id/ajout-patrimoine')
  @HttpCode(200)
  @PermissionExigee('agent-sigp:gerer')
  async ajouterAuPatrimoine(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
  ): Promise<{ bien: BienAjoute; poste: DetailPoste }> {
    return this.service.ajouterAuPatrimoine(
      requete.acteur!,
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      demandeAjout(corps),
      contexteTrace(requete),
    );
  }

  /** Reprend ce que l'agent a relevé dans la description du bien relié (droit bien:modifier en plus). */
  @Post('postes/:id/description-bien')
  @HttpCode(200)
  @PermissionExigee('agent-sigp:gerer')
  async completerDescriptionBien(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
  ): Promise<{ bienId: string; description: string }> {
    return this.service.completerDescriptionBien(
      requete.acteur!,
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      contexteTrace(requete),
    );
  }

  @Post('postes/:id/hors-patrimoine')
  @HttpCode(200)
  @PermissionExigee('agent-sigp:gerer')
  async deciderHorsPatrimoine(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
  ): Promise<DetailPoste> {
    const motif = objet(corps)['motif'];
    return this.service.deciderHorsPatrimoine(
      requete.acteur!,
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      typeof motif === 'string' ? motif : null,
      contexteTrace(requete),
    );
  }

  @Post('postes/:id/retrait')
  @HttpCode(200)
  @PermissionExigee('agent-sigp:gerer')
  async retirer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
  ): Promise<DetailPoste> {
    const motif = objet(corps)['motif'];
    return this.service.retirer(
      requete.acteur!,
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      typeof motif === 'string' ? motif : '',
      contexteTrace(requete),
    );
  }
}
