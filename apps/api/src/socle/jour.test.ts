import { describe, expect, it } from 'vitest';

import { jour } from './jour.js';

describe('jour', () => {
  it('rend le jour d’une colonne date, déjà en texte ou non', () => {
    expect(jour(new Date(2026, 11, 7))).toBe('2026-12-07');
    expect(jour('2026-12-07T00:00:00.000Z')).toBe('2026-12-07');
  });
});
