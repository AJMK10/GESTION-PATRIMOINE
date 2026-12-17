import { describe, expect, it } from 'vitest';

import type { LieuCarte } from './api.js';
import { centreDuPays, lieuxAPlacer, regrouperParPosition } from './carte-points.js';

const lieu = (id: string, plus: Partial<LieuCarte> = {}): LieuCarte => ({
  id,
  code: id,
  libelle: id,
  niveau: 'LOCAL',
  version: 1,
  nbBiens: 0,
  ...plus,
});

describe('points de la carte', () => {
  it('regroupe les lieux d’une même position et additionne leurs biens', () => {
    const points = regrouperParPosition([
      lieu('site', { niveau: 'SITE', latitude: 5.3, longitude: -4 }),
      lieu('a', { latitude: 5.3, longitude: -4, positionDe: 'site', nbBiens: 2 }),
      lieu('vide', { latitude: 5.3, longitude: -4, positionDe: 'site' }),
      lieu('b', { latitude: 7.7, longitude: -5, nbBiens: 1 }),
      lieu('sans', { nbBiens: 4 }),
    ]);
    expect(points.map((p) => [p.lieux.map((l) => l.id), p.nbBiens])).toEqual([
      [['site', 'a'], 2],
      [['b'], 1],
    ]);
  });

  it('accepte une position à zéro degré', () => {
    const zero = lieu('a', { latitude: 0, longitude: 0 });
    expect(regrouperParPosition([zero])).toHaveLength(1);
    expect(lieuxAPlacer([zero]).lieux).toEqual([]);
  });

  it('propose d’abord les lieux qui contiennent des biens, et les sites à part', () => {
    const r = lieuxAPlacer([
      lieu('vide'),
      lieu('plein', { nbBiens: 3 }),
      lieu('etage', { niveau: 'ETAGE' }),
      lieu('site', { niveau: 'SITE' }),
    ]);
    expect(r.lieux.map((l) => l.id)).toEqual(['plein', 'vide']);
    expect(r.sites.map((l) => l.id)).toEqual(['site']);
  });

  it('retombe sur la Côte d’Ivoire pour un pays inconnu', () => {
    expect(centreDuPays('XX')).toEqual(centreDuPays('CI'));
  });
});
