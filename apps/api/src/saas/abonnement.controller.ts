import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { estObjet, uuid } from '../referentiel/http.js';
import { contexteTrace } from '../socle/audit/journal.service.js';
import { GardeAuthentification } from '../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../socle/identite/entite-de-travail.js';
import { type AttestationResiliation } from './document-resiliation.js';
import {
  type EtatAbonnementVue,
  FacturationService,
  type PaiementHistoriqueVue,
  type PaiementVue,
  type ResiliationVue,
} from './facturation.service.js';

/** Abonnement du client connecté : état, factures, paiement en ligne. */
@Controller('api/v1/abonnement')
@UseGuards(GardeAuthentification)
export class AbonnementController {
  constructor(@Inject(FacturationService) private readonly facturation: FacturationService) {}

  @Get()
  @PermissionExigee('parametre-entite:lire')
  etat(@EntiteDeTravail(false) contexte: ContexteEntite): Promise<EtatAbonnementVue> {
    return this.facturation.etat(contexte.entiteIds);
  }

  /** Montant exact (HT, TVA, TTC) d'un achat de paquets, tel qu'il sera demandé au paiement. */
  @Get('paquets/devis')
  @PermissionExigee('parametre-entite:lire')
  devisPaquets(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Query('nombre') nombre: string | undefined,
  ): ReturnType<FacturationService['devisPaquets']> {
    return this.facturation.devisPaquets(contexte.entiteIds, Number(nombre));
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
      paquets: c['paquets'],
    });
  }

  /** Attestation à lire avant de résilier (son empreinte doit être représentée à la signature). */
  @Post('resiliation/apercu')
  @HttpCode(200)
  @PermissionExigee('parametre-entite:modifier')
  apercuResiliation(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Body() corps: unknown,
  ): Promise<AttestationResiliation> {
    const c = estObjet(corps) ? corps : {};
    const motif = typeof c['motif'] === 'string' ? c['motif'].slice(0, 500) : null;
    return this.facturation.apercuResiliation(contexte.entiteIds, motif);
  }

  /**
   * Résiliation sans remboursement, signée électroniquement (mode simple, portail) : immédiate en
   * essai/suspendu/impayé, sinon à la prochaine échéance. L'empreinte doit être celle rendue par
   * resiliation/apercu pour les mêmes données, sinon le document a changé entre-temps.
   */
  @Post('resiliation')
  @HttpCode(200)
  @PermissionExigee('parametre-entite:modifier')
  demanderResiliation(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
  ): Promise<ResiliationVue> {
    const c = estObjet(corps) ? corps : {};
    const motif = typeof c['motif'] === 'string' ? c['motif'].slice(0, 500) : null;
    return this.facturation.demanderResiliation(
      contexte.entiteIds,
      requete.acteur!.utilisateurId,
      { motif, empreinte: c['empreinte'], attestationLecture: c['attestationLecture'] },
      contexteTrace(requete),
    );
  }

  /** Annule une résiliation pas encore effective (le client change d'avis). */
  @Delete('resiliation')
  @HttpCode(204)
  @PermissionExigee('parametre-entite:modifier')
  async annulerResiliation(@EntiteDeTravail(false) contexte: ContexteEntite): Promise<void> {
    await this.facturation.annulerResiliation(contexte.entiteIds);
  }

  /** Historique des transactions (abonnement passé comme actuel), factures associées incluses. */
  @Get('paiements')
  @PermissionExigee('parametre-entite:lire')
  historique(@EntiteDeTravail(false) contexte: ContexteEntite): Promise<PaiementHistoriqueVue[]> {
    return this.facturation.historiquePaiements(contexte.entiteIds);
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
