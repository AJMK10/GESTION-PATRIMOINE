import { createHmac, timingSafeEqual } from 'node:crypto';

import { Injectable, Logger } from '@nestjs/common';
import { ErreurMetier } from '@sigp/shared-kernel';

import type { DemandePaiement } from './jeko.client.js';

/**
 * Client Paystack (https://paystack.com/docs/api/transaction).
 *  - POST /transaction/initialize         : ouvre la page de paiement (carte ou Mobile Money)
 *  - GET  /transaction/verify/{reference} : statut, montant et moyen réellement utilisé
 * La même clé secrète authentifie les appels et signe les webhooks. Clé sk_test_ : aucun argent réel.
 */
const URL_API = 'https://api.paystack.co';

/** Une transaction ouverte mais non payée est dite « abandoned » alors que le client peut encore la régler. */
const DELAI_ABANDON_MS = 24 * 3600 * 1000;

export interface ConfigurationPaystack {
  cleSecrete: string;
  modeTest: boolean;
}

export function lireConfigurationPaystack(env: NodeJS.ProcessEnv = process.env): ConfigurationPaystack {
  const cleSecrete = (env['PAYSTACK_SECRET_KEY'] ?? '').trim();
  return { cleSecrete, modeTest: cleSecrete.startsWith('sk_test_') };
}

/** Webhook Paystack : HMAC-SHA512 du corps brut avec la clé secrète (en-tête x-paystack-signature). */
export function signaturePaystackValide(
  corpsBrut: Buffer,
  cleSecrete: string,
  signature: string | undefined,
): boolean {
  if (!signature || !cleSecrete) return false;
  const attendue = Buffer.from(createHmac('sha512', cleSecrete).update(corpsBrut).digest('hex'), 'utf8');
  const recue = Buffer.from(signature.trim().toLowerCase(), 'utf8');
  return attendue.length === recue.length && timingSafeEqual(attendue, recue);
}

const texte = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);

/** Traduit une transaction Paystack ; les montants Paystack sont × 100, y compris en XOF. */
export function versDemandePaystack(
  d: Record<string, unknown>,
  maintenant: Date = new Date(),
): DemandePaiement {
  const statut = d['status'];
  const ouverteLe = Date.parse(texte(d['created_at']) ?? texte(d['createdAt']) ?? '');
  const perimee = statut === 'abandoned' && maintenant.getTime() - ouverteLe > DELAI_ABANDON_MS;
  const canal = d['channel'];
  return {
    id: texte(d['reference']) ?? '',
    statut:
      statut === 'success'
        ? 'success'
        : statut === 'failed' || statut === 'reversed' || perimee
          ? 'error'
          : 'pending',
    urlPaiement: null,
    motifEchec: perimee ? 'Paiement abandonné.' : texte(d['gateway_response']),
    regle: {
      montantXof: d['currency'] === 'XOF' && typeof d['amount'] === 'number' ? d['amount'] / 100 : null,
      transactionId: d['id'] === undefined || d['id'] === null ? null : String(d['id']),
      frais: typeof d['fees'] === 'number' ? Math.round(d['fees'] / 100) : null,
      moyen: canal === 'card' ? 'carte' : canal === 'mobile_money' ? 'mobile_money' : 'paystack',
    },
  };
}

@Injectable()
export class PaystackClient {
  private readonly journal = new Logger('Paystack');
  readonly configuration = lireConfigurationPaystack();

  configure(): boolean {
    return this.configuration.cleSecrete.startsWith('sk_');
  }

  async creerDemande(params: {
    reference: string;
    montantXof: number;
    email: string;
    urlRetour: string;
    urlAnnulation: string;
  }): Promise<DemandePaiement> {
    const d = await this.appeler('/transaction/initialize', {
      email: params.email,
      amount: params.montantXof * 100,
      currency: 'XOF',
      reference: params.reference,
      callback_url: params.urlRetour,
      metadata: { cancel_action: params.urlAnnulation },
    });
    const urlPaiement = texte(d['authorization_url']);
    if (!urlPaiement) {
      throw new ErreurMetier(
        'PRESTATAIRE_PAIEMENT_INDISPONIBLE',
        'Réponse illisible du service de paiement.',
      );
    }
    return { id: params.reference, statut: 'pending', urlPaiement, motifEchec: null };
  }

  async lireDemande(reference: string): Promise<DemandePaiement> {
    return versDemandePaystack(await this.appeler(`/transaction/verify/${encodeURIComponent(reference)}`));
  }

  private async appeler(chemin: string, corps?: unknown): Promise<Record<string, unknown>> {
    if (!this.configure()) {
      throw new ErreurMetier(
        'PAIEMENT_NON_CONFIGURE',
        'Le paiement en ligne n’est pas encore configuré. Contactez le support.',
      );
    }
    let reponse: Response;
    let contenu: { status?: boolean; message?: string; data?: Record<string, unknown> };
    try {
      reponse = await fetch(`${URL_API}${chemin}`, {
        method: corps ? 'POST' : 'GET',
        headers: {
          authorization: `Bearer ${this.configuration.cleSecrete}`,
          accept: 'application/json',
          ...(corps ? { 'content-type': 'application/json' } : {}),
        },
        ...(corps ? { body: JSON.stringify(corps) } : {}),
        signal: AbortSignal.timeout(20_000),
      });
      contenu = (await reponse.json()) as typeof contenu;
    } catch (erreur) {
      this.journal.error(
        `Paystack injoignable : ${erreur instanceof Error ? erreur.message : String(erreur)}`,
      );
      throw new ErreurMetier(
        'PRESTATAIRE_PAIEMENT_INDISPONIBLE',
        'Le service de paiement est momentanément indisponible.',
      );
    }
    if (!reponse.ok || !contenu.status || !contenu.data) {
      // Le détail du prestataire reste dans le journal, jamais renvoyé au client.
      this.journal.error(`Paystack ${chemin} → ${reponse.status} ${(contenu.message ?? '').slice(0, 300)}`);
      throw new ErreurMetier(
        'PRESTATAIRE_PAIEMENT_INDISPONIBLE',
        reponse.status === 401
          ? 'Le paiement en ligne est mal configuré. Contactez le support.'
          : 'La demande de paiement a été refusée par le prestataire.',
      );
    }
    return contenu.data;
  }
}
