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
import type {
  CreationTraitementDotation,
  PageTraitementDotation,
  TacheAsynchrone,
  TraitementDotation,
} from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { entierQuery, estObjet, texte, uuid, versionLue } from '../referentiel/http.js';
import { contexteTrace } from '../socle/audit/journal.service.js';
import { GardeAuthentification } from '../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../socle/identite/entite-de-travail.js';
import { TraitementsDotationService } from './traitements-dotation.service.js';

/** Traitements de dotation (US-053). */
@Controller('api/v1/traitements-dotation')
@UseGuards(GardeAuthentification)
export class TraitementsDotationController {
  constructor(@Inject(TraitementsDotationService) private readonly traitements: TraitementsDotationService) {}

  @Get()
  @PermissionExigee('plan-amortissement:lire')
  async lister(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
  ): Promise<PageTraitementDotation> {
    return this.traitements.lister(
      contexte.entiteIds[0]!,
      entierQuery(page, 1, 1),
      entierQuery(taille, 50, 1, 200),
    );
  }

  @Post()
  @PermissionExigee('traitement-dotation:creer')
  async lancer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<TacheAsynchrone> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    const { tache, rejouee } = await this.traitements.lancer(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      creation(corps),
      cle.trim(),
      contexteTrace(requete),
    );
    void reponse.status(202).header('Location', `/api/v1/taches-asynchrones/${tache.id}`);
    if (rejouee) void reponse.header('Idempotency-Replayed', 'true');
    return tache;
  }

  @Get(':id')
  @PermissionExigee('plan-amortissement:lire')
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<TraitementDotation> {
    const t = await this.traitements.lire(contexte.entiteIds[0]!, uuid(id, 'id'));
    void reponse.header('ETag', `"${t.version}"`);
    return t;
  }

  @Post(':id/validation')
  @HttpCode(200)
  @PermissionExigee('traitement-dotation:valider')
  async valider(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<TraitementDotation> {
    const t = await this.traitements.valider(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${t.version}"`);
    return t;
  }
}

function creation(corps: unknown): CreationTraitementDotation {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
  const mode = texte(corps['mode'], 20, true);
  if (mode !== 'SIMULATION' && mode !== 'DEFINITIF') {
    throw new ErreurMetier('REQUETE_INVALIDE', 'mode invalide.');
  }
  const granularite = texte(corps['granularite'], 20, true);
  if (granularite !== 'MOIS' && granularite !== 'TRIMESTRE' && granularite !== 'ANNEE') {
    throw new ErreurMetier('REQUETE_INVALIDE', 'granularite invalide.');
  }
  if (!Array.isArray(corps['typePlans']) || corps['typePlans'].length === 0) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'typePlans obligatoire.');
  }
  return {
    mode,
    granularite,
    periodeId: uuid(corps['periodeId'], 'periodeId'),
    typePlans: corps['typePlans'].map((t) => {
      const v = texte(t, 20, true);
      if (v !== 'COMPTABLE' && v !== 'FISCAL' && v !== 'IFRS') {
        throw new ErreurMetier('REQUETE_INVALIDE', 'typePlans invalide.');
      }
      return v;
    }),
  };
}
