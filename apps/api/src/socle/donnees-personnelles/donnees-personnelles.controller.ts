import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyRequest } from 'fastify';

import { entierQuery, estObjet, motif, texte, uuid, versionLue } from '../../referentiel/http.js';
import { contexteTrace } from '../audit/journal.service.js';
import { GardeAuthentification } from '../authentification/garde-authentification.js';
import { EntiteDeTravail, PermissionExigee, type ContexteEntite } from '../identite/entite-de-travail.js';
import {
  type AgentAAnonymiser,
  type DemandeDroit,
  DonneesPersonnellesService,
  TYPES_DROITS,
  type TypeDroit,
} from './donnees-personnelles.service.js';

/** Droits des personnes et conservation des données personnelles (SEC-07, ARTCI). */
@Controller('api/v1')
@UseGuards(GardeAuthentification)
export class DonneesPersonnellesController {
  constructor(@Inject(DonneesPersonnellesService) private readonly donnees: DonneesPersonnellesService) {}

  // ----- libre-service : toute personne authentifiée, sur ses propres données

  @Get('moi/donnees-personnelles')
  async mesDonnees(
    @EntiteDeTravail(false) c: ContexteEntite,
    @Req() req: FastifyRequest,
  ): Promise<Record<string, unknown>> {
    return this.donnees.exporterPersonne(c.entiteIds[0]!, {
      utilisateurId: req.acteur!.utilisateurId,
      agentId: req.acteur!.agentId,
    });
  }

  @Get('moi/demandes-droits')
  async mesDemandes(
    @EntiteDeTravail(false) c: ContexteEntite,
    @Req() req: FastifyRequest,
  ): Promise<DemandeDroit[]> {
    return this.donnees.mesDemandes(c.entiteIds[0]!, req.acteur!.utilisateurId);
  }

  @Post('moi/demandes-droits')
  async deposer(
    @EntiteDeTravail(false) c: ContexteEntite,
    @Req() req: FastifyRequest,
    @Body() corps: unknown,
  ): Promise<DemandeDroit> {
    if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
    const type = texte(corps['typeDroit'], 20, true);
    if (!(TYPES_DROITS as readonly string[]).includes(type)) {
      throw new ErreurMetier('REQUETE_INVALIDE', `typeDroit : ${TYPES_DROITS.join(', ')}.`);
    }
    const message = texte(corps['message'], 2000, true);
    if (message.length < 3)
      throw new ErreurMetier('REQUETE_INVALIDE', 'Précisez votre demande (3 caractères au moins).');
    return this.donnees.deposerDemande(
      c.entiteIds[0]!,
      { utilisateurId: req.acteur!.utilisateurId, agentId: req.acteur!.agentId },
      { typeDroit: type as TypeDroit, message },
      contexteTrace(req),
    );
  }

  // ----- correspondant à la protection des données

  @Get('donnees-personnelles/demandes')
  @PermissionExigee('donnees-personnelles:gerer')
  async demandes(
    @EntiteDeTravail(false) c: ContexteEntite,
    @Query('ouvertes') ouvertes?: string,
  ): Promise<DemandeDroit[]> {
    return this.donnees.demandes(c.entiteIds[0]!, ouvertes === 'true');
  }

  @Post('donnees-personnelles/demandes/:id/traitement')
  @HttpCode(200)
  @PermissionExigee('donnees-personnelles:gerer')
  async traiter(
    @EntiteDeTravail(false) c: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() req: FastifyRequest,
    @Body() corps: unknown,
  ): Promise<DemandeDroit> {
    if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
    const statut = texte(corps['statut'], 20, true);
    if (statut !== 'EN_COURS' && statut !== 'TRAITEE' && statut !== 'REJETEE') {
      throw new ErreurMetier('REQUETE_INVALIDE', 'statut : EN_COURS, TRAITEE ou REJETEE.');
    }
    const reponse =
      corps['reponse'] === undefined || corps['reponse'] === null
        ? null
        : texte(corps['reponse'], 2000, false);
    return this.donnees.traiterDemande(
      c.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      req.acteur!.utilisateurId,
      { statut, reponse },
      contexteTrace(req),
    );
  }

  @Get('donnees-personnelles/politique')
  @PermissionExigee('donnees-personnelles:gerer')
  async politique(@EntiteDeTravail(false) c: ContexteEntite) {
    return this.donnees.politique(c.entiteIds[0]!);
  }

  @Put('donnees-personnelles/politique')
  @PermissionExigee('donnees-personnelles:gerer')
  async modifierPolitique(
    @EntiteDeTravail(false) c: ContexteEntite,
    @Req() req: FastifyRequest,
    @Body() corps: unknown,
  ) {
    if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
    return this.donnees.modifierPolitique(
      c.entiteIds[0]!,
      req.acteur!.utilisateurId,
      {
        conservationAgentsMois: entierQuery(String(corps['conservationAgentsMois'] ?? ''), 0, 0, 1000),
        delaiReponseDroitsJours: entierQuery(String(corps['delaiReponseDroitsJours'] ?? ''), 0, 0, 1000),
      },
      contexteTrace(req),
    );
  }

  @Get('donnees-personnelles/echeances')
  @PermissionExigee('donnees-personnelles:gerer')
  async echeances(@EntiteDeTravail(false) c: ContexteEntite): Promise<AgentAAnonymiser[]> {
    return this.donnees.echeances(c.entiteIds[0]!);
  }

  @Get('donnees-personnelles/agents/:id/export')
  @PermissionExigee('donnees-personnelles:gerer')
  async exporterAgent(
    @EntiteDeTravail(false) c: ContexteEntite,
    @Param('id') id: string,
  ): Promise<Record<string, unknown>> {
    return this.donnees.exporterPersonne(c.entiteIds[0]!, { agentId: uuid(id, 'id') });
  }

  @Post('donnees-personnelles/agents/:id/anonymisation')
  @HttpCode(200)
  @PermissionExigee('donnees-personnelles:gerer')
  async anonymiser(
    @EntiteDeTravail(false) c: ContexteEntite,
    @Param('id') id: string,
    @Req() req: FastifyRequest,
    @Body() corps: unknown,
  ): Promise<{ agentId: string; matricule: string; anonymiseLe: string }> {
    if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
    return this.donnees.anonymiserAgent(
      c.entiteIds[0]!,
      uuid(id, 'id'),
      req.acteur!.utilisateurId,
      motif(corps['motif']),
      contexteTrace(req),
    );
  }
}
