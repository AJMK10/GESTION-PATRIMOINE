import { describe, expect, it } from 'vitest';

import { BLOCS_PAR_DEFAUT, deplacerDUnCran, deplacerVers, fusionnerBlocs } from './accueil-disposition.js';

describe('accueil personnalisé', () => {
  it('sans choix, garde l’accueil d’origine', () => {
    expect(fusionnerBlocs(null)).toEqual(BLOCS_PAR_DEFAUT);
  });

  it('respecte le choix et replace un bloc nouveau à sa place d’origine', () => {
    const blocs = fusionnerBlocs([
      { id: 'alertes', taille: 'large', masque: false },
      { id: 'actions', taille: 'large', masque: true },
      { id: 'inconnu', taille: 'petit', masque: false },
    ]);
    expect(blocs[0]).toEqual({ id: 'alertes', taille: 'large', masque: false });
    expect(blocs.find((b) => b.id === 'actions')?.masque).toBe(true);
    expect(blocs.some((b) => b.id === ('inconnu' as never))).toBe(false);
    // « guide » suit « actions » par défaut : il est remis juste après.
    expect(blocs.findIndex((b) => b.id === 'guide')).toBe(blocs.findIndex((b) => b.id === 'actions') + 1);
    expect(blocs).toHaveLength(BLOCS_PAR_DEFAUT.length);
  });

  it('déplace par glisser-déposer et d’un cran en sautant les blocs absents', () => {
    const l = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
    expect(deplacerVers(l, 'd', 'a').map((x) => x.id)).toEqual(['d', 'a', 'b', 'c']);
    expect(deplacerVers(l, 'a', 'c').map((x) => x.id)).toEqual(['b', 'c', 'a', 'd']);
    const visibles = new Set(['a', 'c', 'd']);
    expect(deplacerDUnCran(l, 'a', 1, visibles).map((x) => x.id)).toEqual(['b', 'c', 'a', 'd']);
    expect(deplacerDUnCran(l, 'a', -1, visibles).map((x) => x.id)).toEqual(['a', 'b', 'c', 'd']);
  });
});
