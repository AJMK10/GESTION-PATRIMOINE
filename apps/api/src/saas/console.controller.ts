import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Logger,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyRequest } from 'fastify';

import { estObjet, uuid } from '../referentiel/http.js';
import { GardeAuthentification } from '../socle/authentification/garde-authentification.js';
import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';
import {
  AssistanceService,
  lireTraitement,
  STATUTS_DEMANDE,
  STATUTS_SIGNALEMENT,
} from './assistance.service.js';
import { contexteTrace } from '../socle/audit/journal.service.js';
import { LIBELLES_MODULES } from '../socle/modules-offre.js';
import { lireActionCompte, lireModificationCompte } from './comptes-console.js';
import { ComptesConsoleService } from './comptes-console.service.js';
import { lireModificationOffre, MODULES_AU_CHOIX } from './offres-console.js';
import { PaystackClient } from './paystack.client.js';
import { RelancesService } from './relances.service.js';
import { type RapportSysteme, SystemeService } from './systeme.service.js';

const COMPTES_PAR_PAGE = 50;
const MAX_BIENS_SUPPLEMENTAIRES = 1_000_000;

/**
 * Console d'exploitation de la plateforme (équipe Burinfort SA) : clients, paiements, démos.
 * Lecture transverse via des fonctions SQL dédiées (saas.console_*), jamais via les tables clients :
 * elles ne rendent que des nombres de biens, jamais les biens eux-mêmes.
 */
@Controller('api/v1/plateforme')
@UseGuards(GardeAuthentification)
export class ConsoleController {
  private readonly journal = new Logger('Console');

  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(RelancesService) private readonly relances: RelancesService,
    @Inject(AssistanceService) private readonly assistance: AssistanceService,
    @Inject(PaystackClient) private readonly paystack: PaystackClient,
    @Inject(ComptesConsoleService) private readonly comptes: ComptesConsoleService,
    @Inject(SystemeService) private readonly systeme: SystemeService,
  ) {}

  private exigerAdmin(requete: FastifyRequest): string {
    if (!requete.acteur?.plateforme) {
      throw new ErreurMetier('ACCES_REFUSE', 'Console réservée à l’équipe d’exploitation de la plateforme.');
    }
    return requete.acteur.identifiant;
  }

  /**
   * Rubrique cachée « Système » : auteur du logiciel, contacts techniques, état de la plateforme.
   * Réservée à l'équipe d'exploitation, comme toute la console ; aucune donnée de client.
   */
  @Get('systeme')
  async systemeRapport(@Req() requete: FastifyRequest): Promise<RapportSysteme> {
    this.exigerAdmin(requete);
    return this.systeme.rapport();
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
        `SELECT * FROM saas.console_demandes(200)`,
      );
      const totaux = await client.query<Record<string, string>>(`SELECT * FROM saas.console_totaux()`);
      const revenus = await client.query<Record<string, unknown>>(
        `SELECT to_char(mois, 'YYYY-MM') AS mois, encaisse::float8, tva::float8, frais::float8,
                paiements::int, inscriptions::int
         FROM saas.console_revenus(12)`,
      );
      const signalements = await client.query<Record<string, unknown>>(
        `SELECT * FROM saas.console_signalements(200)`,
      );
      const lignes = clients.rows;
      const somme = (cle: string) => lignes.reduce((s, c) => s + Number(c[cle]), 0);
      const t = totaux.rows[0] ?? {};
      return {
        indicateurs: {
          clients: lignes.length,
          essais: lignes.filter((c) => c['statut'] === 'ESSAI').length,
          actifs: lignes.filter((c) => c['statut'] === 'ACTIF').length,
          suspendus: lignes.filter((c) => c['statut'] === 'SUSPENDU').length,
          resiliationsProgrammees: lignes.filter((c) => c['statut'] !== 'RESILIE' && c['fin_prevue_le'])
            .length,
          biens: somme('biens'),
          utilisateurs: somme('utilisateurs'),
          signalementsOuverts: signalements.rows.filter((x) => x['statut'] === 'NOUVEAU').length,
          demandesNouvelles: demandes.rows.filter((d) => d['statut'] === 'NOUVELLE').length,
        },
        argent: {
          encaisse: Number(t['encaisse'] ?? 0),
          tva: Number(t['tva'] ?? 0),
          frais: Number(t['frais'] ?? 0),
          encaisse30j: Number(t['encaisse_30j'] ?? 0),
          attenduParMois: Number(t['attendu_par_mois'] ?? 0),
          modeTest: this.paystack.configuration.modeTest,
        },
        revenus: revenus.rows,
        signalements: signalements.rows,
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

  /** Comptes des clients : qui ils sont et quand ils sont venus, rien de ce qu'ils gèrent. */
  @Get('utilisateurs')
  async utilisateurs(
    @Req() requete: FastifyRequest,
    @Query('recherche') recherche?: string,
    @Query('page') page?: string,
  ) {
    this.exigerAdmin(requete);
    const numero = Math.min(Math.max(Math.trunc(Number(page)) || 1, 1), 100_000);
    const texte = typeof recherche === 'string' ? recherche.trim().slice(0, 100) : '';
    const r = await this.base.avecEntites([], (client) =>
      client.query<Record<string, unknown>>(`SELECT * FROM saas.console_utilisateurs($1, $2, $3)`, [
        texte,
        COMPTES_PAR_PAGE,
        (numero - 1) * COMPTES_PAR_PAGE,
      ]),
    );
    return {
      donnees: r.rows.map(({ total: _total, ...u }) => u),
      total: Number(r.rows[0]?.['total'] ?? 0),
      page: numero,
      taille: COMPTES_PAR_PAGE,
    };
  }

  /** Compte d'une personne : identité, état de sa connexion, actions déjà faites par l'équipe. */
  @Get('utilisateurs/:id')
  async compte(@Req() requete: FastifyRequest, @Param('id') id: string) {
    this.exigerAdmin(requete);
    return this.comptes.lire(uuid(id, 'id'));
  }

  @Post('utilisateurs/:id')
  @HttpCode(200)
  async modifierCompte(@Req() requete: FastifyRequest, @Param('id') id: string, @Body() corps: unknown) {
    const admin = this.exigerAdmin(requete);
    return this.comptes.modifier(
      uuid(id, 'id'),
      admin,
      lireModificationCompte(estObjet(corps) ? corps : {}),
      contexteTrace(requete),
    );
  }

  @Post('utilisateurs/:id/actions')
  @HttpCode(200)
  async agirSurCompte(@Req() requete: FastifyRequest, @Param('id') id: string, @Body() corps: unknown) {
    const admin = this.exigerAdmin(requete);
    return this.comptes.agir(
      uuid(id, 'id'),
      admin,
      lireActionCompte(estObjet(corps) ? corps : {}),
      contexteTrace(requete),
    );
  }

  /** Offres vendues, fonctions au choix et dernières modifications. */
  @Get('offres')
  async offres(@Req() requete: FastifyRequest) {
    this.exigerAdmin(requete);
    return this.base.avecEntites([], async (client) => ({
      offres: (await client.query<Record<string, unknown>>(`SELECT * FROM saas.console_offres()`)).rows,
      modules: Object.entries(LIBELLES_MODULES).map(([code, libelle]) => ({ code, libelle })),
      historique: (
        await client.query<Record<string, unknown>>(`SELECT * FROM saas.console_offre_historique(30)`)
      ).rows,
    }));
  }

  @Post('offres/:code')
  @HttpCode(200)
  async modifierOffre(@Req() requete: FastifyRequest, @Param('code') code: string, @Body() corps: unknown) {
    const admin = this.exigerAdmin(requete);
    const o = lireModificationOffre(estObjet(corps) ? corps : {});
    await this.base.avecEntites([], async (client) => {
      const r = await client.query<{ sur_devis: boolean }>(
        `SELECT sur_devis FROM saas.offre WHERE code = $1`,
        [code],
      );
      if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Offre introuvable.');
      if (!r.rows[0].sur_devis && o.prixMensuel === null) {
        throw new ErreurMetier('REQUETE_INVALIDE', 'Indiquez le prix par mois et le prix par an.');
      }
      await client.query(
        `SELECT saas.console_modifier_offre($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [
          code,
          o.version,
          admin,
          o.libelle,
          o.accroche,
          o.prixMensuel,
          o.prixAnnuel,
          o.plafondBiens,
          o.plafondUtilisateurs,
          o.plafondEntites,
          o.modules,
          MODULES_AU_CHOIX,
          o.avantages,
          o.miseEnAvant,
          o.publique,
        ],
      );
      if (o.paquets) {
        // Même transaction : la modification ci-dessus vient d'augmenter la version d'une unité.
        await client.query(`SELECT saas.console_modifier_paquets($1,$2,$3,$4,$5,$6)`, [
          code,
          o.version + 1,
          admin,
          o.paquets.taille,
          o.paquets.prixMensuel,
          o.paquets.prixAnnuel,
        ]);
      }
    });
    this.journal.log(`${admin} : offre ${code} modifiée`);
    return { code };
  }

  /** Biens accordés en plus de l'offre (remplace la valeur précédente ; 0 = retour à l'offre). */
  @Post('clients/:groupeId/biens-supplementaires')
  @HttpCode(200)
  async accorderBiens(
    @Req() requete: FastifyRequest,
    @Param('groupeId') groupeId: string,
    @Body() corps: unknown,
  ) {
    const admin = this.exigerAdmin(requete);
    const biens = estObjet(corps) ? corps['biens'] : undefined;
    if (
      typeof biens !== 'number' ||
      !Number.isInteger(biens) ||
      biens < 0 ||
      biens > MAX_BIENS_SUPPLEMENTAIRES
    ) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Indiquez un nombre de biens entre 0 et 1 000 000.');
    }
    const id = uuid(groupeId, 'groupeId');
    await this.base.avecEntites([], (client) =>
      client.query(`SELECT saas.console_accorder_biens($1, $2)`, [id, biens]),
    );
    this.journal.log(`${admin} : ${biens} biens supplémentaires pour le client ${id}`);
    return { groupeId: id, biensSupplementaires: biens };
  }

  @Post('signalements/:id')
  @HttpCode(200)
  async traiterSignalement(@Req() requete: FastifyRequest, @Param('id') id: string, @Body() corps: unknown) {
    const admin = this.exigerAdmin(requete);
    const traitement = lireTraitement(estObjet(corps) ? corps : {}, STATUTS_SIGNALEMENT);
    return this.assistance.traiter(uuid(id, 'id'), admin, traitement);
  }

  @Post('demandes/:id')
  @HttpCode(200)
  async traiterDemande(@Req() requete: FastifyRequest, @Param('id') id: string, @Body() corps: unknown) {
    const admin = this.exigerAdmin(requete);
    const traitement = lireTraitement(estObjet(corps) ? corps : {}, STATUTS_DEMANDE);
    return this.assistance.traiterDemande(uuid(id, 'id'), admin, traitement);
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
