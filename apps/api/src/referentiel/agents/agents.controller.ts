import {
  Body,
  Controller,
  Get,
  Headers,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Agent, CreationAgent, DepartAgent, PageAgent } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { contexteTrace } from '../../socle/audit/journal.service.js';
import { GardeAuthentification } from '../../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../../socle/identite/entite-de-travail.js';
import { dateIso, entierQuery, estObjet, motif, texte, uuid, versionLue } from '../http.js';
import { AgentsService } from './agents.service.js';

/** Agents (US-017). */
@Controller('api/v1/referentiels/agents')
@UseGuards(GardeAuthentification)
export class AgentsController {
  constructor(@Inject(AgentsService) private readonly agents: AgentsService) {}

  @Get()
  @PermissionExigee('agent:lire')
  async lister(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
    @Query('q') q?: string,
    @Query('statut') statut?: string,
    @Query('structureId') structureId?: string,
    @Query('avecCompte') avecCompte?: string,
  ): Promise<PageAgent> {
    return this.agents.lister(contexte.entiteIds[0]!, {
      page: entierQuery(page, 1, 1),
      taille: entierQuery(taille, 50, 1, 200),
      ...(q ? { q } : {}),
      ...(statut ? { statut } : {}),
      ...(structureId ? { structureId } : {}),
      ...(avecCompte === 'true' ? { avecCompte: true } : avecCompte === 'false' ? { avecCompte: false } : {}),
    });
  }

  @Get(':id')
  @PermissionExigee('agent:lire')
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Agent> {
    const agent = await this.agents.lire(contexte.entiteIds[0]!, id);
    void reponse.header('ETag', `"${agent.version}"`);
    return agent;
  }

  @Post()
  @PermissionExigee('agent:gerer')
  async creer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Agent> {
    const agent = await this.agents.creer(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      creation(corps),
      contexteTrace(requete),
    );
    void reponse
      .status(201)
      .header('Location', `/api/v1/referentiels/agents/${agent.id}`)
      .header('ETag', `"${agent.version}"`);
    return agent;
  }

  @Patch(':id')
  @PermissionExigee('agent:gerer')
  async modifier(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Agent> {
    const agent = await this.agents.modifier(
      contexte.entiteIds[0]!,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      creation(corps, false),
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${agent.version}"`);
    return agent;
  }

  @Post(':id/depart')
  @PermissionExigee('agent:gerer')
  async depart(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Agent> {
    const agent = await this.agents.depart(
      contexte.entiteIds[0]!,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      depart(corps),
      contexteTrace(requete),
    );
    void reponse.status(200).header('ETag', `"${agent.version}"`);
    return agent;
  }
}

function creation(corps: unknown, obligatoire = true): CreationAgent {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps de création attendu.');
  if (obligatoire) {
    return {
      // Sans matricule, le système attribue le suivant.
      ...(corps.matricule ? { matricule: texte(corps.matricule, 30, true) } : {}),
      nom: texte(corps.nom, 100, true),
      prenoms: texte(corps.prenoms, 150, true),
      structureId: uuid(corps.structureId, 'structureId'),
      ...(corps.fonction !== undefined ? { fonction: texte(corps.fonction, 150, false) } : {}),
      ...(corps.emailProfessionnel !== undefined
        ? { emailProfessionnel: texte(corps.emailProfessionnel, 200, false) }
        : {}),
      ...(corps.telephoneProfessionnel !== undefined
        ? { telephoneProfessionnel: texte(corps.telephoneProfessionnel, 30, false) }
        : {}),
    };
  }
  return {
    ...(corps.matricule !== undefined ? { matricule: texte(corps.matricule, 30, true) } : {}),
    nom: corps.nom !== undefined ? texte(corps.nom, 100, true) : (undefined as unknown as string),
    prenoms: corps.prenoms !== undefined ? texte(corps.prenoms, 150, true) : (undefined as unknown as string),
    structureId:
      corps.structureId !== undefined
        ? uuid(corps.structureId, 'structureId')
        : (undefined as unknown as string),
    ...(corps.fonction !== undefined ? { fonction: texte(corps.fonction, 150, false) } : {}),
    ...(corps.emailProfessionnel !== undefined
      ? { emailProfessionnel: texte(corps.emailProfessionnel, 200, false) }
      : {}),
    ...(corps.telephoneProfessionnel !== undefined
      ? { telephoneProfessionnel: texte(corps.telephoneProfessionnel, 30, false) }
      : {}),
  };
}

function depart(corps: unknown): DepartAgent {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps de départ attendu.');
  return { dateDepart: dateIso(corps.dateDepart), motif: motif(corps.motif) };
}
