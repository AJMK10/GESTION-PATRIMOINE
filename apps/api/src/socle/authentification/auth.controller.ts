import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common';
// Les @Inject explicites compensent l'absence de design:paramtypes sous esbuild (tsx, vitest).
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { contexteTrace, JournalService } from '../audit/journal.service.js';
import { JETON_CONFIGURATION, type Configuration } from '../configuration.js';
import { IdentiteService } from '../identite/identite.service.js';
import { NOM_COOKIE } from './garde-authentification.js';
import { type IdentiteConnectee, OidcService } from './oidc.service.js';
import { pageConnexionRefusee } from './page-connexion-refusee.js';
import { SessionService } from './session.service.js';

/** Parcours de connexion du BFF (ADR-005). Hors du préfixe /api/v1 : ce n'est pas une ressource métier. */
@Controller('auth')
export class AuthController {
  constructor(
    @Inject(OidcService) private readonly oidc: OidcService,
    @Inject(SessionService) private readonly sessions: SessionService,
    @Inject(IdentiteService) private readonly identite: IdentiteService,
    @Inject(JournalService) private readonly journal: JournalService,
    @Inject(JETON_CONFIGURATION) private readonly configuration: Configuration,
  ) {}

  @Get('connexion')
  async connexion(@Req() requete: FastifyRequest, @Res() reponse: FastifyReply) {
    const forcer = new URL(requete.url, 'http://localhost').searchParams.get('force') === '1';
    const demande = await this.oidc.preparerConnexion({ forcerFormulaire: forcer });
    await this.sessions.memoriserDefi(demande.state, demande.verificateur);
    return reponse.status(302).redirect(demande.url.href);
  }

  @Get('rappel')
  async rappel(@Req() requete: FastifyRequest, @Res() reponse: FastifyReply) {
    const trace = contexteTrace(requete);
    const navigateur = requete.headers.accept?.includes('text/html') === true;
    const url = new URL(requete.url, this.configuration.oidc.uriRappel);
    const state = url.searchParams.get('state');
    const verificateur = state ? await this.sessions.consommerDefi(state) : null;
    if (!state || !verificateur) {
      await this.journal.tracerConnexion('ECHEC_CONNEXION', null, null, null, trace);
      if (navigateur) return this.refuser(reponse, { type: 'EXPIREE' });
      throw new ErreurMetier('NON_AUTHENTIFIE', 'Demande de connexion expirée ou déjà utilisée.');
    }
    let connecte: IdentiteConnectee;
    try {
      connecte = await this.oidc.terminerConnexion(url, verificateur, state);
    } catch (erreur) {
      await this.journal.tracerConnexion('ECHEC_CONNEXION', null, null, null, trace);
      throw erreur;
    }
    const { identifiant } = connecte;
    let acteur;
    try {
      acteur = await this.identite.resoudre(identifiant, connecte.emailVerifie);
    } catch (erreur) {
      await this.journal.tracerConnexion('ECHEC_CONNEXION', identifiant, null, null, trace);
      if (navigateur && erreur instanceof ErreurMetier && erreur.code === 'NON_AUTHENTIFIE') {
        if (connecte.jetonRafraichissement) {
          await this.oidc.fermerSession(connecte.jetonRafraichissement).catch(() => undefined);
        }
        return this.refuser(reponse, { type: 'SANS_ESPACE', compte: connecte.emailVerifie ?? identifiant });
      }
      throw erreur;
    }
    await this.journal.tracerConnexion(
      'CONNEXION',
      identifiant,
      acteur.utilisateurId,
      acteur.derniereEntiteId,
      trace,
      true,
    );
    const session = await this.sessions.ouvrir(acteur.identifiant);
    return reponse
      .setCookie(NOM_COOKIE, session, {
        httpOnly: true,
        sameSite: 'lax',
        secure: this.configuration.origineWeb.startsWith('https'),
        path: '/',
      })
      .status(302)
      .redirect(this.configuration.origineWeb);
  }

  private refuser(reponse: FastifyReply, motif: Parameters<typeof pageConnexionRefusee>[0]) {
    const site = (process.env['SAAS_URL_SITE'] ?? 'http://localhost:5174').replace(/\/$/, '');
    return reponse
      .status(401)
      .header('content-type', 'text/html; charset=utf-8')
      .header('cache-control', 'no-store')
      .send(pageConnexionRefusee(motif, site));
  }

  @Post('deconnexion')
  async deconnexion(@Req() requete: FastifyRequest, @Res() reponse: FastifyReply) {
    const id = requete.cookies[NOM_COOKIE];
    const session = id ? await this.sessions.lire(id) : null;
    if (session)
      await this.journal.tracerConnexion(
        'DECONNEXION',
        session.identifiant,
        null,
        null,
        contexteTrace(requete),
      );
    if (id) await this.sessions.fermer(id);
    return reponse.clearCookie(NOM_COOKIE, { path: '/' }).status(204).send();
  }
}

/** Santé de l'API (supervision, hors contrat métier), sans authentification. */
@Controller()
export class SanteController {
  @Get('sante')
  sante(): { statut: 'ok' } {
    return { statut: 'ok' };
  }
}
