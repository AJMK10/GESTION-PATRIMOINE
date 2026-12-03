import { describe, expect, it } from 'vitest';

import { statutHttpDuCode } from './erreurs.js';

describe('statutHttpDuCode', () => {
  it('suit la table des codes du guide API', () => {
    expect(statutHttpDuCode('NON_AUTHENTIFIE')).toBe(401);
    expect(statutHttpDuCode('SEPARATION_DES_TACHES')).toBe(403);
    expect(statutHttpDuCode('VERSION_PERIMEE')).toBe(412);
    expect(statutHttpDuCode('PERIODE_CLOTUREE')).toBe(422);
  });
});
