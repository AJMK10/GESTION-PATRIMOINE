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
import type {
  DecisionEcart,
  EcartInventaire,
  LotRegularisation,
  ResultatActionsMasse,
} from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { estObjet, texte, uuid, versionLue } from '../referentiel/http.js';
import { contexteTrace } from '../socle/audit/journal.service.js';
import { GardeAuthentification } from '../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../socle/identite/entite-de-travail.js';
import { EcartsService } from './ecarts.service.js';

const TYPES_DECISION: DecisionEcart['type'][] = [
  'REGULARISER_LOCALISATION',
  'REGULARISER_ETAT',
  'DECLARER_MANQUANT',
  'JUSTIFIER_SANS_REGULARISATION',
  'INTEGRER_EXCEDENT',
  'RATTACHER_A_UN_BIEN',
  'CORRIGER_ETIQUETTE',
  'RECHERCHE_COMPLEMENTAIRE',
];

/** Décisions d'écarts et lots LRI (US-078). */
@Controller('api/v1')
@UseGuards(GardeAuthentification)
export class EcartsController {
  constructor(@Inject(EcartsService) private readonly ecarts: EcartsService) {}

  @Post('ecarts-inventaire/:id/decision')
  @HttpCode(200)
  @PermissionExigee('ecart:traiter')
  async decider(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<EcartInventaire> {
    const ecart = await this.ecarts.decider(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      decision(corps),
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${ecart.version}"`);
    return ecart;
  }

  @Post('ecarts-inventaire/decisions')
  @HttpCode(200)
  @PermissionExigee('ecart:traiter')
  async deciderMasse(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
  ): Promise<ResultatActionsMasse> {
    if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
    if (!Array.isArray(corps['ecartIds']) || corps['ecartIds'].length === 0) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'ecartIds obligatoire.');
    }
    return this.ecarts.deciderEnMasse(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      corps['ecartIds'].map((x) => uuid(String(x), 'ecartIds')),
      decision(corps['decision']),
      Boolean(corps['confirmation']),
    );
  }

  @Get('lots-regularisation/:id')
  @PermissionExigee('campagne:lire')
  async lireLot(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<LotRegularisation> {
    const lot = await this.ecarts.lireLot(contexte.entiteIds[0]!, uuid(id, 'id'));
    void reponse.header('ETag', `"${lot.version}"`);
    return lot;
  }

  @Post('lots-regularisation/:id/soumission')
  @HttpCode(200)
  @PermissionExigee('ecart:traiter')
  async soumettre(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<LotRegularisation> {
    const lot = await this.ecarts.soumettre(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${lot.version}"`);
    return lot;
  }

  @Post('lots-regularisation/:id/approbation')
  @HttpCode(200)
  @PermissionExigee('ecart:valider')
  async approuver(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<LotRegularisation> {
    const lot = await this.ecarts.approuver(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${lot.version}"`);
    return lot;
  }
}

function decision(corps: unknown): DecisionEcart {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Décision invalide.');
  const type = texte(corps['type'], 40, true);
  if (!TYPES_DECISION.includes(type as DecisionEcart['type'])) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'type de décision invalide.');
  }
  return {
    type: type as DecisionEcart['type'],
    motif: texte(corps['motif'], 500, true),
    ...(corps['bienRattacheId'] != null
      ? { bienRattacheId: uuid(String(corps['bienRattacheId']), 'bienRattacheId') }
      : {}),
  };
}
