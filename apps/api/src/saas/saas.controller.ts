import { Body, Controller, Get, HttpCode, Inject, Post } from '@nestjs/common';

import { estRobot, PAYS, validerDemandeDemo, validerInscription } from './inscription.js';
import { type OffrePublique, type ResultatInscription, SaasService } from './saas.service.js';

/**
 * Routes publiques du site vitrine (sans authentification).
 * Protégées par la limitation de débit par IP (rate-limit.ts : préfixe /api/v1/public/).
 */
@Controller('api/v1/public')
export class SaasController {
  constructor(@Inject(SaasService) private readonly saas: SaasService) {}

  @Get('offres')
  offres(): Promise<OffrePublique[]> {
    return this.saas.offres();
  }

  @Get('pays')
  pays(): { code: string; libelle: string; devise: string }[] {
    return Object.entries(PAYS).map(([code, p]) => ({ code, libelle: p.libelle, devise: p.devise }));
  }

  @Post('inscriptions')
  @HttpCode(201)
  async inscrire(@Body() corps: unknown): Promise<ResultatInscription | { recu: true }> {
    // Robot (champ piège rempli) : réponse neutre, rien n'est créé.
    if (estRobot(corps)) return { recu: true };
    return this.saas.inscrire(validerInscription(corps));
  }

  @Post('demandes-demo')
  @HttpCode(202)
  async demanderDemo(@Body() corps: unknown): Promise<{ recu: true }> {
    if (!estRobot(corps)) await this.saas.demanderDemo(validerDemandeDemo(corps));
    return { recu: true };
  }
}
