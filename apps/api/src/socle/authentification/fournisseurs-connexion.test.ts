import { describe, expect, it } from 'vitest';

import { estFournisseur, reglageFournisseur } from './fournisseurs-connexion.service.js';

describe('connexion par Google et Microsoft', () => {
  it('ne propose un fournisseur que si ses deux clés sont renseignées', () => {
    expect(reglageFournisseur('google', {})).toBeNull();
    expect(reglageFournisseur('google', { GOOGLE_CLIENT_ID: 'a', GOOGLE_CLIENT_SECRET: ' ' })).toBeNull();
    expect(reglageFournisseur('google', { GOOGLE_CLIENT_ID: 'a', GOOGLE_CLIENT_SECRET: 'b' })).toMatchObject({
      alias: 'google',
      config: { clientId: 'a', clientSecret: 'b' },
    });
  });

  it('fait confirmer les adresses données par Microsoft, et garde le code à 6 chiffres', () => {
    const env = {
      GOOGLE_CLIENT_ID: 'a',
      GOOGLE_CLIENT_SECRET: 'b',
      MICROSOFT_CLIENT_ID: 'c',
      MICROSOFT_CLIENT_SECRET: 'd',
    };
    expect(reglageFournisseur('google', env)?.['trustEmail']).toBe(true);
    expect(reglageFournisseur('microsoft', env)?.['trustEmail']).toBe(false);
    for (const f of ['google', 'microsoft'] as const) {
      expect(reglageFournisseur(f, env)?.['postBrokerLoginFlowAlias']).toBe('sigp-apres-fournisseur');
    }
  });

  it('refuse un fournisseur inconnu', () => {
    expect(estFournisseur('google')).toBe(true);
    expect(estFournisseur('facebook')).toBe(false);
    expect(estFournisseur(null)).toBe(false);
  });
});
