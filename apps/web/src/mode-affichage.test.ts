import { describe, expect, it } from 'vitest';

import { entreeSimplePourVue, estSimpleUtilisateur } from './mode-affichage.js';

describe('entreeSimplePourVue', () => {
  it('allume l’entrée de la page elle-même', () => {
    expect(entreeSimplePourVue('tableau')).toBe('tableau');
    expect(entreeSimplePourVue('campagnes')).toBe('campagnes');
    expect(entreeSimplePourVue('portail')).toBe('portail');
    expect(entreeSimplePourVue('parametres')).toBe('parametres');
  });

  it('range les mouvements et les rapports sous Biens', () => {
    for (const vue of ['ajouter-bien', 'affecter-bien', 'deplacer-bien', 'declarations-perte', 'rapports']) {
      expect(entreeSimplePourVue(vue)).toBe('biens');
    }
  });

  it('range les pages avancées sous Réglages', () => {
    expect(entreeSimplePourVue('schema-comptable')).toBe('parametres');
    expect(entreeSimplePourVue('utilisateurs')).toBe('parametres');
  });
});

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
