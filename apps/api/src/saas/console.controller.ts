import { Body, Controller, Get, HttpCode, Inject, Logger, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyRequest } from 'fastify';

import { estObjet, uuid } from '../referentiel/http.js';
import { GardeAuthentification } from '../socle/authentification/garde-authentification.js';
import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';
import { estAdminPlateforme } from '../socle/plateforme.js';
import { RelancesService } from './relances.service.js';

const STATUTS_DEMANDE = ['NOUVELLE', 'CONTACTEE', 'GAGNEE', 'PERDUE'] as const;

/**
 * Console d'exploitation de la plateforme (équipe Burinfort SA) : clients, paiements, démos.
 * Lecture transverse via des fonctions SQL dédiées (saas.console_*), jamais via les tables clients.
 */
@Controller('api/v1/plateforme')
@UseGuards(GardeAuthentification)
export class ConsoleController {
  private readonly journal = new Logger('Console');

  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(RelancesService) private readonly relances: RelancesService,
  ) {}

  private exigerAdmin(requete: FastifyRequest): string {
    const identifiant = requete.acteur?.identifiant ?? '';
    if (!estAdminPlateforme(identifiant)) {
      throw new ErreurMetier('ACCES_REFUSE', 'Console réservée à l’équipe d’exploitation de la plateforme.');
    }
    return identifiant;
  }

  @Get('synthese')
  async synthese(@Req() requete: FastifyRequest) {
    this.exigerAdmin(requete);
    return this.base.avecEntites([], async (client) => {
      const clients = await client.query<Record<string, unknown>>(`SELECT * FROM saas.console_clients()`);
      const paiements = await client.query<Record<string, unknown>>(
        `SELECT * FROM saas.console_paiements(50)`,
      );
      const demandes = await client.query<Record<string, unknown>>(
        `SELECT id, nom, organisation, email, telephone, pays, nombre_biens, message, offre_code, statut, cree_le
         FROM saas.demande_demo ORDER BY cree_le DESC LIMIT 100`,
      );
      const maintenant = Date.now();
      const lignes = clients.rows;
      const encaisse30j = paiements.rows
        .filter(
          (p) =>
            p['statut'] === 'REUSSI' && maintenant - new Date(String(p['cree_le'])).getTime() < 30 * 864e5,
        )
        .reduce((s, p) => s + Number(p['montant']), 0);
      return {
        indicateurs: {
          clients: lignes.length,
          essais: lignes.filter((c) => c['statut'] === 'ESSAI').length,
          actifs: lignes.filter((c) => c['statut'] === 'ACTIF').length,
          suspendus: lignes.filter((c) => c['statut'] === 'SUSPENDU').length,
          resiliationsProgrammees: lignes.filter((c) => c['statut'] !== 'RESILIE' && c['fin_prevue_le'])
            .length,
          encaisse30j,
          demandesNouvelles: demandes.rows.filter((d) => d['statut'] === 'NOUVELLE').length,
        },
        clients: lignes,
        paiements: paiements.rows,
        demandes: demandes.rows,
      };
    });
  }

  @Post('clients/:groupeId/actions')
  @HttpCode(200)
  async agir(@Req() requete: FastifyRequest, @Param('groupeId') groupeId: string, @Body() corps: unknown) {
    const admin = this.exigerAdmin(requete);
    const c = estObjet(corps) ? corps : {};
    const action = String(c['action'] ?? '');
    if (!['PROLONGER_ESSAI', 'SUSPENDRE', 'REACTIVER'].includes(action)) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Action : PROLONGER_ESSAI, SUSPENDRE ou REACTIVER.');
    }
    const jours = c['jours'] === undefined ? null : Number(c['jours']);
    const id = uuid(groupeId, 'groupeId');
    await this.base.avecEntites([], (client) =>
      client.query(`SELECT saas.console_agir($1, $2, $3)`, [id, action, jours]),
    );
    this.journal.log(`${admin} : ${action}${jours ? ` (${jours} j)` : ''} sur le client ${id}`);
    return { action, groupeId: id };
  }

  @Post('demandes/:id/statut')
  @HttpCode(200)
  async statutDemande(@Req() requete: FastifyRequest, @Param('id') id: string, @Body() corps: unknown) {
    this.exigerAdmin(requete);
    const statut = estObjet(corps) ? String(corps['statut'] ?? '') : '';
    if (!(STATUTS_DEMANDE as readonly string[]).includes(statut)) {
      throw new ErreurMetier('REQUETE_INVALIDE', `Statut : ${STATUTS_DEMANDE.join(', ')}.`);
    }
    const r = await this.base.avecEntites([], (client) =>
      client.query(`UPDATE saas.demande_demo SET statut = $2 WHERE id = $1`, [uuid(id, 'id'), statut]),
    );
    if (!r.rowCount) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Demande introuvable.');
    return { id, statut };
  }

  /** Preuve de signature électronique de la résiliation (document.signature, voir V052/V060). */
  @Get('clients/:groupeId/signature-resiliation')
  async signatureResiliation(@Req() requete: FastifyRequest, @Param('groupeId') groupeId: string) {
    this.exigerAdmin(requete);
    const id = uuid(groupeId, 'groupeId');
    const r = await this.base.avecEntites([], (client) =>
      client.query<Record<string, unknown>>(`SELECT * FROM saas.console_signatures_resiliation($1)`, [id]),
    );
    return r.rows;
  }

  @Post('relances/executer')
  @HttpCode(200)
  async executerRelances(@Req() requete: FastifyRequest) {
    this.exigerAdmin(requete);
    return { envoyees: await this.relances.executer() };
  }
}
