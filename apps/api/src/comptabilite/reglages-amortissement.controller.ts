import { Body, Controller, Get, Headers, Inject, Param, Post, Put, Req, UseGuards } from '@nestjs/common';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyRequest } from 'fastify';

import { estObjet, uuid, versionLue } from '../referentiel/http.js';
import { contexteTrace } from '../socle/audit/journal.service.js';
import { GardeAuthentification } from '../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../socle/identite/entite-de-travail.js';
import type { ConventionProrata, ModeArrondi } from './lineaire.js';
import {
  CONVENTIONS,
  type EtatReglesAmortissement,
  MODES_ARRONDI,
  type ReglesAmortissement,
  ReglagesAmortissementService,
} from './reglages-amortissement.service.js';

/** Règles d'amortissement de l'organisation : prorata et arrondi (Q-03, Q-04). */
@Controller('api/v1/regles-amortissement')
@UseGuards(GardeAuthentification)
export class ReglagesAmortissementController {
  constructor(@Inject(ReglagesAmortissementService) private readonly regles: ReglagesAmortissementService) {}

  @Get()
  @PermissionExigee('plan-amortissement:lire')
  async lire(@EntiteDeTravail(false) contexte: ContexteEntite): Promise<EtatReglesAmortissement> {
    return this.regles.lire(contexte.entiteIds[0]!);
  }

  @Put()
  @PermissionExigee('schema-comptable:modifier')
  async proposer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
  ): Promise<EtatReglesAmortissement> {
    return this.regles.proposer(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      lireRegles(corps),
      contexteTrace(requete),
    );
  }

  @Post(':id/validation')
  @PermissionExigee('parametre-comptable:valider')
  async valider(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
  ): Promise<EtatReglesAmortissement> {
    return this.regles.valider(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
  }
}

export function lireRegles(corps: unknown): ReglesAmortissement {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
  const convention = corps['conventionProrata'];
  const fiscal = corps['conventionProrataFiscal'];
  const mode = corps['modeArrondi'] ?? 'DEMI_SUPERIEUR';
  if (!CONVENTIONS.includes(convention as ConventionProrata)) {
    throw new ErreurMetier(
      'REQUETE_INVALIDE',
      'conventionProrata : JOURS_REELS, TRENTE_360 ou MOIS_ENTIERS.',
    );
  }
  if (fiscal != null && !CONVENTIONS.includes(fiscal as ConventionProrata)) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'conventionProrataFiscal invalide.');
  }
  if (!MODES_ARRONDI.includes(mode as ModeArrondi)) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'modeArrondi invalide.');
  }
  return {
    conventionProrata: convention as ConventionProrata,
    conventionProrataFiscal: (fiscal as ConventionProrata | null | undefined) ?? null,
    modeArrondi: mode as ModeArrondi,
    dateEffet: null,
  };
}
