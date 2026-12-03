import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyRequest } from 'fastify';

import { contexteTrace, JournalService } from '../audit/journal.service.js';
import { IdentiteService } from '../identite/identite.service.js';
import { type JetonVerifie, JetonService } from './jeton.service.js';
import { SessionService } from './session.service.js';

export const NOM_COOKIE = 'sigp_session';

/** Exige une session de BFF (cookie) ou un jeton d'accès valide, et résout l'acteur (US-001). */
@Injectable()
export class GardeAuthentification implements CanActivate {
  constructor(
    @Inject(SessionService) private readonly sessions: SessionService,
    @Inject(JetonService) private readonly jetons: JetonService,
    @Inject(IdentiteService) private readonly identite: IdentiteService,
    @Inject(JournalService) private readonly journal: JournalService,
  ) {}

  async canActivate(contexte: ExecutionContext): Promise<boolean> {
    const requete = contexte.switchToHttp().getRequest<FastifyRequest>();
    const trace = contexteTrace(requete);
    // Bearer prime sur le cookie BFF : le mobile (et tout client porteur) ne doit pas
    // être écrasé par une session web partagée sur localhost (même host, ports différents).
    const porteur = await this.jetonPresente(requete, trace);
    const session = porteur ? null : await this.identifiantDeSession(requete, trace);
    const identifiant = porteur?.identifiant ?? session ?? null;
    if (!identifiant) {
      throw new ErreurMetier('NON_AUTHENTIFIE', 'Authentification requise.');
    }

    try {
      requete.acteur = await this.identite.resoudre(identifiant);
    } catch (erreur) {
      await this.journal.tracerConnexion('ECHEC_CONNEXION', identifiant, null, null, trace);
      throw erreur;
    }

    // La session de BFF est tracée à son ouverture. Un jeton d'accès l'est à sa première présentation.
    if (porteur && (await this.sessions.reserver(porteur.cle, porteur.dureeSecondes))) {
      await this.journal.tracerConnexion(
        'CONNEXION',
        identifiant,
        requete.acteur.utilisateurId,
        requete.acteur.derniereEntiteId,
        trace,
        true,
      );
    }
    return true;
  }

  private async identifiantDeSession(
    requete: FastifyRequest,
    trace: ReturnType<typeof contexteTrace>,
  ): Promise<string | null> {
    const id = requete.cookies[NOM_COOKIE];
    if (!id) return null;
    const session = await this.sessions.lire(id);
    if (session) return session.identifiant;
    if (await this.sessions.reserver(`expiration:${id}`, 3600)) {
      await this.journal.tracerConnexion('EXPIRATION_SESSION', null, null, null, trace);
    }
    return null;
  }

  /** `null` si aucun jeton n'est présenté. Un jeton présenté mais refusé est tracé et rejeté. */
  private async jetonPresente(
    requete: FastifyRequest,
    trace: ReturnType<typeof contexteTrace>,
  ): Promise<JetonVerifie | null> {
    const entete = requete.headers.authorization;
    if (!entete?.startsWith('Bearer ')) return null;
    const verifie = await this.jetons.verifier(entete.slice('Bearer '.length));
    if (verifie) return verifie;
    await this.journal.tracerConnexion('ECHEC_CONNEXION', null, null, null, trace);
    throw new ErreurMetier('NON_AUTHENTIFIE', 'Jeton d’accès refusé.');
  }
}
