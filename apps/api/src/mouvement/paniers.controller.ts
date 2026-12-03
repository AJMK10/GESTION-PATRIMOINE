import {
  Body,
  Controller,
  Delete,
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
  AjoutLignePanier,
  ApercuPanier,
  ConversionPanier,
  DemandeApercuPanier,
  OperationPanier,
  Panier,
  ResultatConversionPanier,
} from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { estObjet, texte, uuid } from '../referentiel/http.js';
import { contexteTrace } from '../socle/audit/journal.service.js';
import { GardeAuthentification } from '../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../socle/identite/entite-de-travail.js';
import { PaniersService } from './paniers.service.js';

const OPERATIONS: OperationPanier[] = [
  'AFFECTATION',
  'TRANSFERT',
  'RESTITUTION',
  'IMPRESSION_ETIQUETTES',
  'PROPOSITION_SORTIE',
];

/** Panier de mouvements (US-045). */
@Controller('api/v1/paniers/courant')
@UseGuards(GardeAuthentification)
export class PaniersController {
  constructor(@Inject(PaniersService) private readonly paniers: PaniersService) {}

  @Get()
  @PermissionExigee('piece-mouvement:creer')
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
  ): Promise<Panier> {
    return this.paniers.lire(contexte.entiteIds[0]!, requete.acteur!.utilisateurId);
  }

  @Post('lignes')
  @HttpCode(200)
  @PermissionExigee('piece-mouvement:creer')
  async ajouter(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
  ): Promise<Panier> {
    return this.paniers.ajouter(contexte.entiteIds[0]!, requete.acteur!.utilisateurId, ajoutLigne(corps));
  }

  @Delete('lignes/:bienId')
  @PermissionExigee('piece-mouvement:creer')
  async retirer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Param('bienId') bienId: string,
  ): Promise<Panier> {
    return this.paniers.retirer(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      uuid(bienId, 'bienId'),
    );
  }

  @Post('vidage')
  @HttpCode(200)
  @PermissionExigee('piece-mouvement:creer')
  async vider(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
  ): Promise<Panier> {
    return this.paniers.vider(contexte.entiteIds[0]!, requete.acteur!.utilisateurId);
  }

  @Post('apercu')
  @HttpCode(200)
  @PermissionExigee('piece-mouvement:creer')
  async apercu(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
  ): Promise<ApercuPanier> {
    return this.paniers.apercu(contexte.entiteIds[0]!, requete.acteur!.utilisateurId, demandeApercu(corps));
  }

  @Post('conversion')
  @PermissionExigee('piece-mouvement:creer')
  async convertir(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<ResultatConversionPanier> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    const { resultat, rejouee } = await this.paniers.convertir(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      conversion(corps),
      cle.trim(),
      contexteTrace(requete),
    );
    void reponse.status(201).header('Location', `/api/v1/pieces-mouvement/${resultat.ressourceId}`);
    if (rejouee) void reponse.header('Idempotency-Replayed', 'true');
    return resultat;
  }
}

function ajoutLigne(corps: unknown): AjoutLignePanier {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
  const out: AjoutLignePanier = {};
  if (typeof corps['codeBien'] === 'string' && corps['codeBien'].trim()) {
    out.codeBien = texte(corps['codeBien'], 64, true);
  }
  if (typeof corps['identifiantEtiquette'] === 'string' && corps['identifiantEtiquette'].trim()) {
    out.identifiantEtiquette = texte(corps['identifiantEtiquette'], 128, true);
  }
  if (!out.codeBien && !out.identifiantEtiquette) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'codeBien ou identifiantEtiquette obligatoire.');
  }
  return out;
}

function demandeApercu(corps: unknown): DemandeApercuPanier {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
  const operation = corps['operation'];
  if (typeof operation !== 'string' || !OPERATIONS.includes(operation as OperationPanier)) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'operation panier invalide.');
  }
  return {
    operation: operation as OperationPanier,
    ...(estObjet(corps['parametres']) ? { parametres: corps['parametres'] as Record<string, unknown> } : {}),
  };
}

function conversion(corps: unknown): ConversionPanier {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
  const operation = corps['operation'];
  if (typeof operation !== 'string' || !OPERATIONS.includes(operation as OperationPanier)) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'operation panier invalide.');
  }
  if (!estObjet(corps['entete'])) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'entete obligatoire.');
  }
  return {
    operation: operation as OperationPanier,
    entete: corps['entete'] as Record<string, unknown>,
    exclureNonEligibles: corps['exclureNonEligibles'] === false ? false : true,
  };
}
