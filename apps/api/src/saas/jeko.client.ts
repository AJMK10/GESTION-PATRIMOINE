import { randomUUID } from 'node:crypto';

import { Injectable, Logger } from '@nestjs/common';
import { ErreurMetier } from '@sigp/shared-kernel';

import type { MoyenPaiement } from './facturation.js';

/**
 * Client Jèko Checkout (https://developer.jeko.africa).
 *  - POST /partner_api/payment_requests      : crée la demande, renvoie redirectUrl
 *  - GET  /partner_api/payment_requests/{id} : statut pending | success | error
 * Authentification : en-têtes X-API-KEY et X-API-KEY-ID. Jèko n'a pas de bac à sable :
 * tout appel en mode JEKO est un vrai paiement.
 *
 * Mode SIMULATION (développement, interdit si NODE_ENV=production sauf SAAS_SIMULATION_FORCEE=true
 * — réservé à une démo hébergée sans argent réel, jamais pour de vrais clients) : même cycle de
 * vie, page de paiement locale et webhook signé, sans argent réel.
 */
export type ModePaiement = 'JEKO' | 'PAYSTACK' | 'SIMULATION';

export interface ConfigurationJeko {
  mode: ModePaiement;
  urlApi: string;
  cleApi: string;
  idCleApi: string;
  idBoutique: string;
  secretWebhook: string;
  /** URL publique (HTTPS en production) de l'application, pour les retours successUrl / errorUrl. */
  urlApplication: string;
}

export interface DemandePaiement {
  id: string;
  statut: 'pending' | 'success' | 'error';
  urlPaiement: string | null;
  motifEchec: string | null;
  /** Détails relus chez le prestataire quand il les fournit (Paystack), contrôlés avant confirmation. */
  regle?: {
    montantXof: number | null;
    transactionId: string | null;
    frais: number | null;
    moyen: string;
  };
}

/** Secret de signature du mode simulation (jamais utilisé en production). */
export const SECRET_SIMULATION = 'simulation-sigp-dev-uniquement';

export function lireConfigurationJeko(env: NodeJS.ProcessEnv = process.env): ConfigurationJeko {
  const demande = (env['SAAS_PAIEMENT_MODE'] ?? 'SIMULATION').toUpperCase();
  const production = env['NODE_ENV'] === 'production';
  if (demande !== 'JEKO' && demande !== 'PAYSTACK' && demande !== 'SIMULATION') {
    throw new Error('SAAS_PAIEMENT_MODE : PAYSTACK, JEKO ou SIMULATION.');
  }
  if (demande === 'SIMULATION' && production && env['SAAS_SIMULATION_FORCEE'] !== 'true') {
    throw new Error(
      'Le mode de paiement SIMULATION est interdit en production (SAAS_PAIEMENT_MODE=PAYSTACK ou JEKO), sauf en ' +
        'posant explicitement SAAS_SIMULATION_FORCEE=true (démo sans argent réel, jamais pour de vrais clients).',
    );
  }
  return {
    mode: demande,
    urlApi: (env['JEKO_URL_API'] ?? 'https://api.jeko.africa').replace(/\/$/, ''),
    cleApi: env['JEKO_API_KEY'] ?? '',
    idCleApi: env['JEKO_API_KEY_ID'] ?? '',
    idBoutique: env['JEKO_STORE_ID'] ?? '',
    secretWebhook: demande === 'SIMULATION' ? SECRET_SIMULATION : (env['JEKO_WEBHOOK_SECRET'] ?? ''),
    urlApplication: (env['SAAS_URL_APPLICATION'] ?? env['WEB_ORIGIN'] ?? 'http://localhost:5173').replace(
      /\/$/,
      '',
    ),
  };
}

interface DemandeSimulee {
  id: string;
  reference: string;
  montant: number;
  moyen: MoyenPaiement;
  urlSucces: string;
  urlEchec: string;
  statut: DemandePaiement['statut'];
}

@Injectable()
export class JekoClient {
  private readonly journal = new Logger('Jeko');
  readonly configuration = lireConfigurationJeko();
  private readonly simulations = new Map<string, DemandeSimulee>();

  configure(): boolean {
    const c = this.configuration;
    return c.mode === 'SIMULATION' || Boolean(c.cleApi && c.idCleApi && c.idBoutique && c.secretWebhook);
  }

  async creerDemande(params: {
    reference: string;
    montantXof: number;
    moyen: MoyenPaiement;
    urlSucces: string;
    urlEchec: string;
  }): Promise<DemandePaiement> {
    if (!this.configure()) {
      throw new ErreurMetier(
        'PAIEMENT_NON_CONFIGURE',
        'Le paiement en ligne n’est pas encore configuré. Contactez le support.',
      );
    }
    if (this.configuration.mode === 'SIMULATION') {
      const id = `sim_${randomUUID()}`;
      this.simulations.set(id, { id, ...params, montant: params.montantXof, statut: 'pending' });
      return {
        id,
        statut: 'pending',
        urlPaiement: `${this.configuration.urlApplication}/api/v1/public/paiements/simulation/${id}`,
        motifEchec: null,
      };
    }
    const reponse = await this.appeler('POST', '/partner_api/payment_requests', {
      storeId: this.configuration.idBoutique,
      amountCents: params.montantXof * 100,
      currency: 'XOF',
      reference: params.reference,
      paymentDetails: {
        type: 'redirect',
        data: { paymentMethod: params.moyen, successUrl: params.urlSucces, errorUrl: params.urlEchec },
      },
    });
    return this.versDemande(reponse);
  }

  async lireDemande(id: string): Promise<DemandePaiement> {
    if (id.startsWith('sim_')) {
      const s = this.simulations.get(id);
      if (!s)
        return {
          id,
          statut: 'error',
          urlPaiement: null,
          motifEchec: 'Simulation inconnue (API redémarrée).',
        };
      return {
        id,
        statut: s.statut,
        urlPaiement: null,
        motifEchec: s.statut === 'error' ? 'Paiement refusé (simulation).' : null,
      };
    }
    return this.versDemande(
      await this.appeler('GET', `/partner_api/payment_requests/${encodeURIComponent(id)}`),
    );
  }

  /** Mode simulation : lecture et clôture d'une demande depuis la page de paiement locale. */
  simulation(id: string): DemandeSimulee | undefined {
    return this.simulations.get(id);
  }

  cloturerSimulation(id: string, statut: 'success' | 'error'): DemandeSimulee | undefined {
    const s = this.simulations.get(id);
    if (s) s.statut = statut;
    return s;
  }

  private versDemande(corps: Record<string, unknown>): DemandePaiement {
    const statut = corps['status'];
    return {
      id: String(corps['id'] ?? ''),
      statut: statut === 'success' || statut === 'error' ? statut : 'pending',
      urlPaiement: typeof corps['redirectUrl'] === 'string' ? corps['redirectUrl'] : null,
      motifEchec: typeof corps['errorReason'] === 'string' ? corps['errorReason'] : null,
    };
  }

  private async appeler(
    methode: 'GET' | 'POST',
    chemin: string,
    corps?: unknown,
  ): Promise<Record<string, unknown>> {
    const c = this.configuration;
    let reponse: Response;
    try {
      reponse = await fetch(`${c.urlApi}${chemin}`, {
        method: methode,
        headers: {
          'X-API-KEY': c.cleApi,
          'X-API-KEY-ID': c.idCleApi,
          accept: 'application/json',
          ...(corps ? { 'content-type': 'application/json' } : {}),
        },
        ...(corps ? { body: JSON.stringify(corps) } : {}),
        signal: AbortSignal.timeout(20_000),
      });
    } catch (erreur) {
      this.journal.error(`Jèko injoignable : ${erreur instanceof Error ? erreur.message : String(erreur)}`);
      throw new ErreurMetier(
        'PRESTATAIRE_PAIEMENT_INDISPONIBLE',
        'Le service de paiement est momentanément indisponible.',
      );
    }
    const texte = await reponse.text();
    if (!reponse.ok) {
      // Ne jamais renvoyer au client le détail brut du prestataire (peut contenir des identifiants).
      this.journal.error(`Jèko ${methode} ${chemin} → ${reponse.status} ${texte.slice(0, 300)}`);
      throw new ErreurMetier(
        'PRESTATAIRE_PAIEMENT_INDISPONIBLE',
        reponse.status === 401 || reponse.status === 403
          ? 'Le paiement en ligne est mal configuré. Contactez le support.'
          : 'La demande de paiement a été refusée par le prestataire.',
      );
    }
    try {
      return JSON.parse(texte) as Record<string, unknown>;
    } catch {
      throw new ErreurMetier(
        'PRESTATAIRE_PAIEMENT_INDISPONIBLE',
        'Réponse illisible du service de paiement.',
      );
    }
  }
}
