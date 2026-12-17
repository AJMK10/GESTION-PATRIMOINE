import { describe, expect, it } from 'vitest';

import { ficheContact, numeroBadge } from './badge-professionnel.js';

describe('badge professionnel', () => {
  it('donne un numéro court et stable', () => {
    expect(numeroBadge('0b6f7c1e-1111-4222-8333-9a1bc2d3e4f5')).toBe('C2D3-E4F5');
  });

  it('protège les caractères spéciaux du contact', () => {
    const fiche = ficheContact({ nom: 'Awa KONÉ', organisation: 'Koné, Fils; SA', fonction: 'Comptable' });
    expect(fiche).toContain('ORG:Koné\\, Fils\\; SA');
    expect(fiche).not.toContain('EMAIL');
  });
});
