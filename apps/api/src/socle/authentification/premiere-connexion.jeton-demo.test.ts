import { describe, expect, it, afterEach } from 'vitest';

import {
  HASH_JETON_DEMO_SIGP_INIT,
  empreinteJeton,
  jetonDemoInterditEnProduction,
} from './premiere-connexion.controller.js';

describe('jetonDemoInterditEnProduction', () => {
  const env = { ...process.env };

  afterEach(() => {
    process.env = { ...env };
  });

  it('autorise le jeton démo hors production', () => {
    process.env['NODE_ENV'] = 'development';
    expect(jetonDemoInterditEnProduction('SIGP-INIT-DEV', HASH_JETON_DEMO_SIGP_INIT)).toBe(false);
  });

  it('refuse le jeton démo en production', () => {
    process.env['NODE_ENV'] = 'production';
    delete process.env['SIGP_AUTORISER_JETON_DEMO'];
    expect(jetonDemoInterditEnProduction('SIGP-INIT-DEV', HASH_JETON_DEMO_SIGP_INIT)).toBe(true);
    expect(jetonDemoInterditEnProduction('autre', empreinteJeton('autre'))).toBe(false);
  });

  it('autorise le jeton démo en production si SIGP_AUTORISER_JETON_DEMO=true', () => {
    process.env['NODE_ENV'] = 'production';
    process.env['SIGP_AUTORISER_JETON_DEMO'] = 'true';
    expect(jetonDemoInterditEnProduction('SIGP-INIT-DEV', HASH_JETON_DEMO_SIGP_INIT)).toBe(false);
  });
});
