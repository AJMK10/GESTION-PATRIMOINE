import { afterEach, describe, expect, it } from 'vitest';

import { NOM_COOKIE } from './authentification/garde-authentification.js';
import { lireTrustProxy } from './configuration.js';
import { cleDebit, LIMITES_DEBIT, maxPourRequete, rateLimitDesactive } from './rate-limit.js';

describe('rate-limit', () => {
  const env = { ...process.env };

  afterEach(() => {
    process.env = { ...env };
  });

  it('désactive sous Vitest / test / flag', () => {
    process.env['VITEST'] = 'true';
    expect(rateLimitDesactive()).toBe(true);
    delete process.env['VITEST'];
    process.env['NODE_ENV'] = 'test';
    expect(rateLimitDesactive()).toBe(true);
    process.env['NODE_ENV'] = 'development';
    process.env['RATE_LIMIT_DISABLED'] = 'true';
    expect(rateLimitDesactive()).toBe(true);
  });

  it('applique les plafonds ASVS §17', () => {
    expect(
      maxPourRequete({ url: '/api/v1/auth-mobile/definir-mot-de-passe', method: 'POST', query: {} }),
    ).toBe(LIMITES_DEBIT.authMobileParMinute);
    expect(maxPourRequete({ url: '/api/v1/biens?q=chaise', method: 'GET', query: { q: 'chaise' } })).toBe(
      LIMITES_DEBIT.rechercheParMinute,
    );
    expect(maxPourRequete({ url: '/api/v1/biens', method: 'GET', query: {} })).toBe(
      LIMITES_DEBIT.apiGeneraleParMinute,
    );
  });

  it('ignore le cookie sur les routes non authentifiées (pas de contournement par cookie aléatoire)', () => {
    const ip = '203.0.113.7';
    for (const url of ['/api/v1/auth-mobile/definir-mot-de-passe', '/auth/connexion?retour=/']) {
      const a = cleDebit({ url, ip, cookies: { [NOM_COOKIE]: 'aleatoire-1' } });
      const b = cleDebit({ url, ip, cookies: { [NOM_COOKIE]: 'aleatoire-2' } });
      expect(a).toBe(url.includes('/auth-mobile/') ? `ip-auth-mobile:${ip}` : `ip:${ip}`);
      expect(b).toBe(a);
    }
  });

  it('utilise la session sur les routes authentifiées, l’IP à défaut', () => {
    const ip = '203.0.113.7';
    expect(cleDebit({ url: '/api/v1/biens', ip, cookies: { [NOM_COOKIE]: 'sess' } })).toBe('session:sess');
    expect(cleDebit({ url: '/api/v1/biens', ip, cookies: {} })).toBe(`ip:${ip}`);
  });

  it('site vitrine : lecture large, inscriptions strictes et comptées à part, par IP', () => {
    const ip = '198.51.100.4';
    expect(maxPourRequete({ url: '/api/v1/public/offres', method: 'GET', query: {} })).toBe(
      LIMITES_DEBIT.publicLectureParMinute,
    );
    expect(maxPourRequete({ url: '/api/v1/public/inscriptions', method: 'POST', query: {} })).toBe(
      LIMITES_DEBIT.publicEcritureParMinute,
    );
    expect(
      cleDebit({ url: '/api/v1/public/offres', ip, method: 'GET', cookies: { [NOM_COOKIE]: 'x' } }),
    ).toBe(`ip:${ip}`);
    expect(cleDebit({ url: '/api/v1/public/inscriptions', ip, method: 'POST' })).toBe(
      `ip-public-ecriture:${ip}`,
    );
  });

  it('interprète TRUST_PROXY', () => {
    expect(lireTrustProxy(undefined)).toBe(false);
    expect(lireTrustProxy('false')).toBe(false);
    expect(lireTrustProxy('true')).toBe(true);
    const unSaut = lireTrustProxy('1');
    expect(typeof unSaut).toBe('function');
    if (typeof unSaut === 'function') {
      expect(unSaut('10.0.0.1', 0)).toBe(true);
      expect(unSaut('10.0.0.2', 1)).toBe(false);
    }
    expect(lireTrustProxy('10.0.0.0/8, 127.0.0.1')).toBe('10.0.0.0/8, 127.0.0.1');
  });
});
