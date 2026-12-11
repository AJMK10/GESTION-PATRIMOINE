import { Body, Controller, Get, HttpCode, Inject, Param, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { estObjet, uuid } from '../referentiel/http.js';
import { GardeAuthentification } from '../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../socle/identite/entite-de-travail.js';
import { type EtatAbonnementVue, FacturationService, type PaiementVue } from './facturation.service.js';

/** Abonnement du client connecté : état, factures, paiement Jèko. */
@Controller('api/v1/abonnement')
@UseGuards(GardeAuthentification)
export class AbonnementController {
  constructor(@Inject(FacturationService) private readonly facturation: FacturationService) {}

  @Get()
  @PermissionExigee('parametre-entite:lire')
  etat(@EntiteDeTravail(false) contexte: ContexteEntite): Promise<EtatAbonnementVue> {
    return this.facturation.etat(contexte.entiteIds);
  }

  @Post('paiements')
  @HttpCode(201)
  @PermissionExigee('parametre-entite:modifier')
  initier(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
  ): Promise<PaiementVue> {
    const c = estObjet(corps) ? corps : {};
    return this.facturation.initierPaiement(contexte.entiteIds, requete.acteur!.utilisateurId, {
      moyen: c['moyen'],
      offre: c['offre'],
      periodicite: c['periodicite'],
    });
  }

  @Get('paiements/:id')
  @PermissionExigee('parametre-entite:lire')
  suivre(@EntiteDeTravail(false) contexte: ContexteEntite, @Param('id') id: string): Promise<PaiementVue> {
    return this.facturation.suivrePaiement(contexte.entiteIds, uuid(id, 'id'));
  }

  @Get('factures/:id')
  @PermissionExigee('parametre-entite:lire')
  async facture(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<string> {
    const html = await this.facturation.factureHtml(contexte.entiteIds, uuid(id, 'id'));
    void reponse.header('content-type', 'text/html; charset=utf-8');
    return html;
  }
}
