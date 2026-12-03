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
import type { Contrat, CreationContrat, PageContrat, RattachementBiens } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { contexteTrace } from '../../socle/audit/journal.service.js';
import { GardeAuthentification } from '../../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../../socle/identite/entite-de-travail.js';
import { dateIso, entierQuery, estObjet, texte, uuid, versionLue } from '../http.js';
import { ContratsService } from './contrats.service.js';

const TYPES = new Set(['GARANTIE', 'MAINTENANCE', 'ASSURANCE', 'BAIL', 'AUTRE']);

/** Contrats (US-015) — ressource racine `/api/v1/contrats`. */
@Controller('api/v1/contrats')
@UseGuards(GardeAuthentification)
export class ContratsController {
  constructor(@Inject(ContratsService) private readonly contrats: ContratsService) {}

  @Get()
  @PermissionExigee('contrat:lire')
  async lister(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
    @Query('q') q?: string,
    @Query('type') type?: string,
    @Query('bienId') bienId?: string,
    @Query('fournisseurId') fournisseurId?: string,
    @Query('echeanceAvant') echeanceAvant?: string,
  ): Promise<PageContrat> {
    return this.contrats.lister(contexte.entiteIds[0]!, {
      page: entierQuery(page, 1, 1),
      taille: entierQuery(taille, 50, 1, 200),
      ...(q ? { q } : {}),
      ...(type ? { type } : {}),
      ...(bienId ? { bienId } : {}),
      ...(fournisseurId ? { fournisseurId } : {}),
      ...(echeanceAvant ? { echeanceAvant } : {}),
    });
  }

  @Get(':id')
  @PermissionExigee('contrat:lire')
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Contrat> {
    const contrat = await this.contrats.lire(contexte.entiteIds[0]!, id);
    void reponse.header('ETag', `"${contrat.version}"`);
    return contrat;
  }

  @Get(':id/biens')
  @PermissionExigee('contrat:lire')
  async listerBiens(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
  ): Promise<{ id: string; codeBien: string; libelle: string; statut: string }[]> {
    return this.contrats.listerBiens(contexte.entiteIds[0]!, id);
  }

  @Post()
  @PermissionExigee('contrat:gerer')
  async creer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Contrat> {
    const contrat = await this.contrats.creer(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      creation(corps),
      contexteTrace(requete),
    );
    void reponse
      .status(201)
      .header('Location', `/api/v1/contrats/${contrat.id}`)
      .header('ETag', `"${contrat.version}"`);
    return contrat;
  }

  @Post(':id/resiliation')
  @PermissionExigee('contrat:gerer')
  async resilier(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Contrat> {
    if (!estObjet(corps) || typeof corps.dateResiliation !== 'string') {
      throw new ErreurMetier('REQUETE_INVALIDE', 'dateResiliation obligatoire.');
    }
    const contrat = await this.contrats.resilier(
      contexte.entiteIds[0]!,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      dateIso(corps.dateResiliation),
      contexteTrace(requete),
    );
    void reponse.status(200).header('ETag', `"${contrat.version}"`);
    return contrat;
  }

  @Patch(':id')
  @PermissionExigee('contrat:gerer')
  async modifier(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Contrat> {
    const contrat = await this.contrats.modifier(
      contexte.entiteIds[0]!,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      creation(corps, false),
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${contrat.version}"`);
    return contrat;
  }

  @Post(':id/biens')
  @PermissionExigee('contrat:gerer')
  async rattacher(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Contrat> {
    const contrat = await this.contrats.rattacherBiens(
      contexte.entiteIds[0]!,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      rattachement(corps),
      contexteTrace(requete),
    );
    void reponse.status(200).header('ETag', `"${contrat.version}"`);
    return contrat;
  }
}

function creation(corps: unknown, obligatoire = true): CreationContrat {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps de création attendu.');
  if (obligatoire) {
    if (typeof corps.type !== 'string' || !TYPES.has(corps.type)) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Type de contrat invalide.');
    }
    return {
      type: corps.type as CreationContrat['type'],
      numero: texte(corps.numero, 40, true),
      dateDebut: dateIso(corps.dateDebut),
      dateFin: dateIso(corps.dateFin),
      ...(corps.fournisseurId !== undefined
        ? { fournisseurId: uuid(corps.fournisseurId, 'fournisseurId') }
        : {}),
      ...(corps.montant !== undefined ? { montant: String(corps.montant) } : {}),
      ...(corps.devise !== undefined
        ? { devise: texte(corps.devise, 3, true) as CreationContrat['devise'] }
        : {}),
      ...(corps.conditions !== undefined ? { conditions: texte(corps.conditions, 4000, false) } : {}),
    };
  }
  return {
    type:
      corps.type !== undefined
        ? TYPES.has(String(corps.type))
          ? (corps.type as CreationContrat['type'])
          : (() => {
              throw new ErreurMetier('REQUETE_INVALIDE', 'Type de contrat invalide.');
            })()
        : (undefined as unknown as CreationContrat['type']),
    numero: corps.numero !== undefined ? texte(corps.numero, 40, true) : (undefined as unknown as string),
    dateDebut: corps.dateDebut !== undefined ? dateIso(corps.dateDebut) : (undefined as unknown as string),
    dateFin: corps.dateFin !== undefined ? dateIso(corps.dateFin) : (undefined as unknown as string),
    ...(corps.fournisseurId !== undefined
      ? { fournisseurId: uuid(corps.fournisseurId, 'fournisseurId') }
      : {}),
    ...(corps.montant !== undefined ? { montant: String(corps.montant) } : {}),
    ...(corps.devise !== undefined
      ? { devise: texte(corps.devise, 3, true) as CreationContrat['devise'] }
      : {}),
    ...(corps.conditions !== undefined ? { conditions: texte(corps.conditions, 4000, false) } : {}),
  };
}

function rattachement(corps: unknown): RattachementBiens {
  if (!estObjet(corps) || !Array.isArray(corps.bienIds) || corps.bienIds.length === 0) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'Au moins un bien est requis.');
  }
  return { bienIds: corps.bienIds.map((id) => uuid(id, 'bienIds')) };
}
