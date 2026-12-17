import { Body, Controller, Get, HttpCode, Inject, Post } from '@nestjs/common';

import { ErreurMetier } from '@sigp/shared-kernel';

import { FournisseursConnexionService } from '../socle/authentification/fournisseurs-connexion.service.js';
import { type CompteSansEspace, SessionService } from '../socle/authentification/session.service.js';
import { estRobot, PAYS, validerDemandeDemo, validerInscription } from './inscription.js';
import { type OffrePublique, type ResultatInscription, SaasService } from './saas.service.js';

/**
 * Routes publiques du site vitrine (sans authentification).
 * Protégées par la limitation de débit par IP (rate-limit.ts : préfixe /api/v1/public/).
 */
@Controller('api/v1/public')
export class SaasController {
  constructor(
    @Inject(SaasService) private readonly saas: SaasService,
    @Inject(SessionService) private readonly sessions: SessionService,
    @Inject(FournisseursConnexionService) private readonly fournisseurs: FournisseursConnexionService,
  ) {}

  @Get('offres')
  offres(): Promise<OffrePublique[]> {
    return this.saas.offres();
  }

  @Get('pays')
  pays(): { code: string; libelle: string; devise: string }[] {
    return Object.entries(PAYS).map(([code, p]) => ({ code, libelle: p.libelle, devise: p.devise }));
  }

  /** Comptes extérieurs proposés à l'inscription : google, microsoft. */
  @Get('connexions')
  async connexions(): Promise<{ fournisseurs: string[] }> {
    return { fournisseurs: await this.fournisseurs.disponibles() };
  }

  /** Compte déjà prouvé, rappelé dans le formulaire d'inscription. */
  @Post('inscriptions/compte')
  @HttpCode(200)
  async compte(@Body() corps: unknown): Promise<CompteSansEspace> {
    return this.compteProuve((corps as { jeton?: unknown } | null)?.jeton);
  }

  private async compteProuve(jeton: unknown): Promise<CompteSansEspace> {
    const compte = await this.sessions.lireCompte(jeton);
    if (!compte) throw new ErreurMetier('REQUETE_INVALIDE', 'Votre connexion a expiré : recommencez.');
    return compte;
  }

  @Post('inscriptions')
  @HttpCode(201)
  async inscrire(@Body() corps: unknown): Promise<ResultatInscription | { recu: true }> {
    // Robot (champ piège rempli) : réponse neutre, rien n'est créé.
    if (estRobot(corps)) return { recu: true };
    const jeton = (corps as { jeton?: unknown } | null)?.jeton;
    if (!jeton) return this.saas.inscrire(validerInscription(corps));
    const resultat = await this.saas.inscrire(validerInscription(corps, await this.compteProuve(jeton)));
    await this.sessions.oublierCompte(jeton as string);
    return resultat;
  }

  @Post('demandes-demo')
  @HttpCode(202)
  async demanderDemo(@Body() corps: unknown): Promise<{ recu: true }> {
    if (!estRobot(corps)) await this.saas.demanderDemo(validerDemandeDemo(corps));
    return { recu: true };
  }
}
