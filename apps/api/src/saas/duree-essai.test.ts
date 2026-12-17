import { describe, expect, it } from 'vitest';

import { dureeEssaiMs } from './saas.service.js';

const MINUTE = 60 * 1000;
const JOUR = 24 * 60 * MINUTE;

describe('durée de l’essai gratuit', () => {
  it('dure 5 minutes tant que le paiement est en test', () => {
    expect(dureeEssaiMs({ PAYSTACK_SECRET_KEY: 'sk_test_a' })).toBe(5 * MINUTE);
    expect(dureeEssaiMs({})).toBe(5 * MINUTE);
  });

  it('se règle par variable ; 0 rétablit 14 jours', () => {
    expect(dureeEssaiMs({ SAAS_ESSAI_MINUTES: '30' })).toBe(30 * MINUTE);
    expect(dureeEssaiMs({ SAAS_ESSAI_MINUTES: '0' })).toBe(14 * JOUR);
  });

  it('dure toujours 14 jours avec la clé de paiement réelle', () => {
    expect(dureeEssaiMs({ PAYSTACK_SECRET_KEY: 'sk_live_a', SAAS_ESSAI_MINUTES: '5' })).toBe(14 * JOUR);
  });
});
