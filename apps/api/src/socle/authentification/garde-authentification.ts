import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyRequest } from 'fastify';

import { ecritureAutoriseeEnLectureSeule } from '../abonnement-etat.js';
import { AbonnementGardeService } from '../abonnement-garde.service.js';
import { contexteTrace, JournalService } from '../audit/journal.service.js';
import { IdentiteService } from '../identite/identite.service.js';
import { routeDeLaPlateforme } from '../plateforme.js';
import { DoubleAuthentificationService } from './double-authentification.service.js';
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
    @Inject(AbonnementGardeService) private readonly abonnements: AbonnementGardeService,
    @Inject(DoubleAuthentificationService) private readonly mfa: DoubleAuthentificationService,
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
      requete.acteur = await this.identite.resoudre(identifiant, porteur?.emailVerifie);
    } catch (erreur) {
      await this.journal.tracerConnexion('ECHEC_CONNEXION', identifiant, null, null, trace);
      throw erreur;
    }

    // La session de BFF est tracée à son ouverture. Un jeton d'accès l'est à sa première présentation.
    if (porteur && (await this.sessions.reserver(porteur.cle, porteur.dureeSecondes))) {
      await this.journal.tracerConnexion(
        'CONNEXION',
        identifiant,
        requete.acteur.plateforme ? null : requete.acteur.utilisateurId,
        requete.acteur.derniereEntiteId,
        trace,
        true,
      );
    }
    if (requete.acteur.plateforme && !routeDeLaPlateforme(requete.url)) {
      throw new ErreurMetier(
        'ACCES_REFUSE',
        'L’équipe d’exploitation n’a pas accès aux données des clients.',
      );
    }
    await this.mfa.verifier(requete.acteur);
    await this.verifierAbonnement(requete);
    return true;
  }

  /**
   * SaaS : essai expiré, impayé, suspendu → l'espace passe en lecture seule. Les lectures et
   * exports restent permis (réversibilité) ; seules les écritures sont refusées, sauf le paiement.
   */
  private async verifierAbonnement(requete: FastifyRequest): Promise<void> {
    const methode = requete.method.toUpperCase();
    if (methode === 'GET' || methode === 'HEAD' || methode === 'OPTIONS') return;
    const chemin = requete.url.split('?')[0] ?? '';
    if (ecritureAutoriseeEnLectureSeule(chemin)) return;
    const acteur = requete.acteur!;
    const demandee = requete.headers['x-entite-id'];
    const entiteId =
      (typeof demandee === 'string' && acteur.entites.some((e) => e.id === demandee) ? demandee : null) ??
      acteur.derniereEntiteId ??
      acteur.entites[0]?.id;
    if (!entiteId) return;
    const etat = await this.abonnements.etat(entiteId);
    if (etat?.lectureSeule) {
      throw new ErreurMetier(
        'ABONNEMENT_LECTURE_SEULE',
        etat.etat === 'ESSAI_EXPIRE'
          ? 'Votre période d’essai est terminée : souscrivez un abonnement pour continuer à modifier vos données.'
          : 'Abonnement à régulariser : votre espace est en lecture seule jusqu’au paiement.',
        { complements: { etatAbonnement: etat.etat } },
      );
    }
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
