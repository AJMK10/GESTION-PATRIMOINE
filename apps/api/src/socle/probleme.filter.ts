import { inspect } from 'node:util';

import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { Probleme } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

/**
 * Toutes les erreurs sortent en Problem Details (RFC 9457, guide-api.md §6) :
 * application/problem+json, code stable, identifiant de corrélation.
 */
@Catch()
export class FiltreProbleme implements ExceptionFilter {
  private readonly journal = new Logger(FiltreProbleme.name);

  catch(exception: unknown, hote: ArgumentsHost): void {
    const reponse = hote.switchToHttp().getResponse<FastifyReply>();
    const requete = hote.switchToHttp().getRequest<FastifyRequest>();
    const correlationId = requete.correlationId;

    const probleme = (
      exception instanceof ErreurMetier
        ? {
            type: `https://sigp.example/erreurs/${exception.code.toLowerCase().replaceAll('_', '-')}`,
            title: exception.code,
            status: exception.statut,
            detail: exception.message,
            instance: requete.url,
            code: exception.code as Probleme['code'],
            correlationId,
            ...(exception.regle ? { regle: exception.regle } : {}),
            ...(exception.erreurs ? { erreurs: exception.erreurs } : {}),
            ...(exception.complements ?? {}),
          }
        : this.problemeInattendu(exception, requete.url, correlationId)
    ) as Probleme;

    if (probleme.status >= 500) this.journal.error(`${correlationId} ${probleme.detail}`);
    void reponse.status(probleme.status).header('content-type', 'application/problem+json').send(probleme);
  }

  private problemeInattendu(exception: unknown, url: string, correlationId: string): Probleme {
    const pg = this.depuisPostgres(exception);
    if (pg) {
      this.journal.warn(`${correlationId} ${url} ${pg.code}: ${pg.detail}`);
      return {
        type: `https://sigp.example/erreurs/${pg.code.toLowerCase().replaceAll('_', '-')}`,
        title: pg.code,
        status: pg.statut,
        detail: pg.detail,
        instance: url,
        code: pg.code as Probleme['code'],
        correlationId,
      };
    }

    // La limitation de débit lève un objet simple, pas une exception Nest.
    const limite = exception as { statusCode?: number; message?: string } | null;
    const tropDeDemandes = limite?.statusCode === 429;
    const statut = exception instanceof HttpException ? exception.getStatus() : tropDeDemandes ? 429 : 500;
    if (statut >= 500) {
      this.journal.error(
        `${correlationId} ${url} ${exception instanceof Error ? (exception.stack ?? exception.message) : inspect(exception, { depth: 5 })}`,
      );
    }
    return {
      type: 'https://sigp.example/erreurs/erreur-interne',
      title: 'ERREUR_INTERNE',
      status: statut,
      detail:
        statut >= 500
          ? `Erreur interne. Communiquez l'identifiant ${correlationId} au support.`
          : exception instanceof Error || tropDeDemandes
            ? (limite?.message ?? 'Requête refusée.')
            : 'Requête refusée.',
      instance: url,
      code: 'REQUETE_INVALIDE',
      correlationId,
    };
  }

  /** Traduit les exceptions métier levées par PostgreSQL (ERRCODE SGxxx / contraintes). */
  private depuisPostgres(exception: unknown): { code: string; detail: string; statut: number } | null {
    if (!(exception instanceof Error)) return null;
    const err = exception as Error & { code?: string; detail?: string; constraint?: string; message: string };
    const message = err.message ?? '';
    const detailPg = typeof err.detail === 'string' ? err.detail : undefined;

    if (err.code === 'SG001' || message.includes('BIEN_TRANSITION_INTERDITE')) {
      return {
        code: 'BIEN_TRANSITION_INTERDITE',
        detail: detailPg ?? 'Transition de statut interdite pour ce bien (RG-CYC-01).',
        statut: 422,
      };
    }
    if (err.code === 'SG004' || message.includes('BIEN_SORTI_LECTURE_SEULE')) {
      return {
        code: 'BIEN_SORTI_LECTURE_SEULE',
        detail: detailPg ?? 'Bien sorti : fiche en lecture seule.',
        statut: 422,
      };
    }
    if (err.code === 'SG020' || message.includes('QUOTA_OFFRE_ATTEINT')) {
      return {
        code: 'QUOTA_OFFRE_ATTEINT',
        detail: detailPg ?? 'Plafond de votre offre atteint : passez à l’offre supérieure.',
        statut: 402,
      };
    }
    if (err.code === 'SG021') {
      return {
        code: message === 'ABONNEMENT_INTROUVABLE' ? 'RESSOURCE_INTROUVABLE' : 'TRANSITION_INTERDITE',
        detail:
          detailPg ??
          (message === 'ABONNEMENT_INTROUVABLE' ? 'Abonnement introuvable.' : 'Action impossible.'),
        statut: message === 'ABONNEMENT_INTROUVABLE' ? 404 : 422,
      };
    }
    if (err.code === 'SG006' || message.includes('CODE_BIEN_IMMUABLE')) {
      return {
        code: 'CODE_BIEN_IMMUABLE',
        detail: detailPg ?? 'Le code bien est immuable.',
        statut: 422,
      };
    }
    if (
      err.constraint === 'ex_affectation_chevauchement' ||
      message.includes('ex_affectation_chevauchement')
    ) {
      return {
        code: 'BIEN_DEJA_ENGAGE',
        detail: 'Chevauchement d’affectation : une période ouverte ou fermée chevauche déjà cette date.',
        statut: 409,
      };
    }
    if (err.constraint === 'ex_historique_localisation' || message.includes('ex_historique_localisation')) {
      return {
        code: 'BIEN_DEJA_ENGAGE',
        detail: 'Chevauchement d’historique de localisation pour cette date.',
        statut: 409,
      };
    }
    if (err.code === '23505') {
      return {
        code: 'DOUBLON',
        detail: err.constraint?.endsWith('_bien_id_key')
          ? 'Ce bien a déjà une fiche : choisissez un autre bien.'
          : 'Cet élément est déjà enregistré.',
        statut: 409,
      };
    }
    return null;
  }
}
