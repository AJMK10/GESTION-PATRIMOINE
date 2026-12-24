import { describe, expect, it } from 'vitest';

import { lireDisposition } from './disposition-accueil.js';

describe('disposition de l’accueil', () => {
  it('garde l’ordre, la taille et les blocs masqués', () => {
    const d = lireDisposition({
      blocs: [
        { id: 'alertes', taille: 'large', masque: false },
        { id: 'evolution', taille: 'petit', masque: true },
        { id: 'raccourcis', taille: 'géant' },
      ],
      chiffres: ['VNC', 'NB_BIENS_ACTIFS', 'VNC'],
    });
    expect(d.blocs).toEqual([
      { id: 'alertes', taille: 'large', masque: false },
      { id: 'evolution', taille: 'petit', masque: true },
      { id: 'raccourcis', taille: 'moyen', masque: false },
    ]);
    expect(d.chiffres).toEqual(['VNC', 'NB_BIENS_ACTIFS']);
  });

  it('accepte des chiffres par défaut', () => {
    expect(lireDisposition({ blocs: [] }).chiffres).toBeNull();
  });

  it('refuse une forme inattendue', () => {
    expect(() => lireDisposition({ blocs: [{ id: '<script>' }] })).toThrow();
    expect(() => lireDisposition({ blocs: [{ id: 'a' }, { id: 'a' }] })).toThrow();
    expect(() => lireDisposition({ blocs: [], chiffres: ['drop table'] })).toThrow();
    expect(() => lireDisposition('x')).toThrow();
  });
});
