import { createHmac } from 'node:crypto';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { lireConfigurationJeko } from './jeko.client.js';
import {
  lireConfigurationPaystack,
  PaystackClient,
  signaturePaystackValide,
  versDemandePaystack,
} from './paystack.client.js';

describe('Paystack', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('est autorisé en production et distingue les clés de test', () => {
    expect(lireConfigurationJeko({ NODE_ENV: 'production', SAAS_PAIEMENT_MODE: 'PAYSTACK' }).mode).toBe(
      'PAYSTACK',
    );
    expect(lireConfigurationPaystack({ PAYSTACK_SECRET_KEY: ' sk_test_a ' })).toEqual({
      cleSecrete: 'sk_test_a',
      modeTest: true,
    });
    expect(lireConfigurationPaystack({ PAYSTACK_SECRET_KEY: 'sk_live_a' }).modeTest).toBe(false);
  });

  it('vérifie la signature HMAC-SHA512 du webhook', () => {
    const corps = Buffer.from('{"event":"charge.success"}');
    const sig = createHmac('sha512', 'sk_test_a').update(corps).digest('hex');
    expect(signaturePaystackValide(corps, 'sk_test_a', sig)).toBe(true);
    expect(signaturePaystackValide(Buffer.from('{}'), 'sk_test_a', sig)).toBe(false);
    expect(signaturePaystackValide(corps, 'autre', sig)).toBe(false);
    expect(signaturePaystackValide(corps, 'sk_test_a', undefined)).toBe(false);
    expect(signaturePaystackValide(corps, '', sig)).toBe(false);
  });

  it('traduit une transaction réussie (montants ÷ 100)', () => {
    expect(
      versDemandePaystack({
        id: 42,
        reference: 'SIGP-A',
        status: 'success',
        amount: 17700,
        fees: 346,
        currency: 'XOF',
        channel: 'mobile_money',
        gateway_response: 'Approved',
      }),
    ).toMatchObject({
      id: 'SIGP-A',
      statut: 'success',
      regle: { montantXof: 177, transactionId: '42', frais: 3, moyen: 'mobile_money' },
    });
    // Autre devise : montant non reconnu, donc jamais confirmé.
    expect(
      versDemandePaystack({ status: 'success', amount: 17700, currency: 'NGN' }).regle?.montantXof,
    ).toBeNull();
  });

  it('garde une transaction « abandoned » en attente pendant 24 h', () => {
    const d = { status: 'abandoned', created_at: '2026-12-16T10:00:00Z' };
    expect(versDemandePaystack(d, new Date('2026-12-16T11:00:00Z')).statut).toBe('pending');
    expect(versDemandePaystack(d, new Date('2026-12-17T11:00:00Z')).statut).toBe('error');
    expect(versDemandePaystack({ status: 'failed' }).statut).toBe('error');
    expect(versDemandePaystack({ status: 'ongoing' }).statut).toBe('pending');
  });

  it('ouvre la page de paiement avec un montant × 100', async () => {
    vi.stubEnv('PAYSTACK_SECRET_KEY', 'sk_test_a');
    const appel = vi.fn<typeof fetch>(() =>
      Promise.resolve(
        new Response(JSON.stringify({ status: true, data: { authorization_url: 'https://checkout/x' } })),
      ),
    );
    vi.stubGlobal('fetch', appel);
    const d = await new PaystackClient().creerDemande({
      reference: 'SIGP-A',
      montantXof: 177,
      email: 'a@b.ci',
      urlRetour: 'http://l/retour',
      urlAnnulation: 'http://l/retour?annule=1',
    });
    expect(d).toMatchObject({ id: 'SIGP-A', statut: 'pending', urlPaiement: 'https://checkout/x' });
    expect(JSON.parse(appel.mock.calls[0]![1]!.body as string)).toMatchObject({
      amount: 17700,
      currency: 'XOF',
      email: 'a@b.ci',
    });
  });
});
