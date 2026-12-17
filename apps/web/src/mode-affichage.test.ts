import { describe, expect, it } from 'vitest';

import { estSimpleUtilisateur } from './mode-affichage.js';

describe('estSimpleUtilisateur', () => {
  const detenteur = ['bien:lire', 'portail:consulter', 'piece-mouvement:signer'];

  it('reconnaît celui qui ne fait que détenir des biens', () => {
    expect(estSimpleUtilisateur(detenteur)).toBe(true);
  });

  it('exclut les profils de gestion et ceux sans portail', () => {
    expect(estSimpleUtilisateur([...detenteur, 'piece-mouvement:creer'])).toBe(false);
    expect(estSimpleUtilisateur(['bien:lire', 'bien:exporter'])).toBe(false);
  });
});
