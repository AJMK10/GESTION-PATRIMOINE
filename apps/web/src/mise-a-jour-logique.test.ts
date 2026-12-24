import { describe, expect, it } from 'vitest';

import {
  apercuAvantMiseAJour,
  avancer,
  compteARebours,
  nouveautesPour,
  miseAJourObligatoire,
  nouveautesDepuis,
  versionsApres,
} from './mise-a-jour-logique.js';

const journal = {
  versions: [
    { version: 'v4', titre: 'Quatre' },
    { version: 'v3', obligatoire: true, titre: 'Trois' },
    { version: 'v2', titre: 'Deux' },
    { version: 'v1', titre: 'Un' },
  ],
};

describe('mise à jour', () => {
  it('liste les versions publiées après la version courante', () => {
    expect(versionsApres(journal, 'v2').map((v) => v.version)).toEqual(['v4', 'v3']);
    expect(versionsApres(journal, 'v4')).toEqual([]);
    expect(versionsApres(journal, 'inconnue')).toHaveLength(4);
  });

  it('rend la mise à jour obligatoire si un correctif urgent a été publié depuis', () => {
    expect(miseAJourObligatoire(journal, 'v2')).toBe(true);
    expect(miseAJourObligatoire(journal, 'v3')).toBe(false);
    expect(miseAJourObligatoire(journal, 'v4')).toBe(false);
  });

  it('présente les nouveautés depuis la dernière version vue', () => {
    expect(nouveautesDepuis(journal, 'v1', 'v4').map((v) => v.version)).toEqual(['v4', 'v3', 'v2']);
    expect(nouveautesDepuis(journal, 'v3', 'v4').map((v) => v.version)).toEqual(['v4']);
    expect(nouveautesDepuis(journal, 'v4', 'v4')).toEqual([]);
    expect(nouveautesDepuis(journal, 'disparue', 'v4').map((v) => v.version)).toEqual(['v4']);
  });

  it('affiche le compte à rebours en minutes et secondes', () => {
    expect(compteARebours(600_000)).toBe('10:00');
    expect(compteARebours(61_500)).toBe('1:02');
    expect(compteARebours(-5)).toBe('0:00');
  });

  it('n’annonce à chacun que ce qui le concerne', () => {
    const versions = [
      {
        version: 'v2',
        titre: 'Remise',
        points: ['Pour tous', { texte: 'Pour les gestionnaires', permissions: ['piece-mouvement:creer'] }],
      },
      {
        version: 'v1',
        titre: 'Réservé',
        points: [{ texte: 'Maintenance', permissions: ['ordre-travail:lire'] }],
      },
    ];
    expect(nouveautesPour(versions, ['piece-mouvement:creer'])).toEqual([
      { version: 'v2', titre: 'Remise', points: ['Pour tous', 'Pour les gestionnaires'] },
    ]);
    expect(nouveautesPour(versions, null)).toEqual([
      { version: 'v2', titre: 'Remise', points: ['Pour tous'] },
    ]);
    expect(nouveautesPour(versions, ['ordre-travail:lire']).map((v) => v.version)).toEqual(['v2', 'v1']);
  });

  it('fait progresser le pourcentage sans dépasser la cible', () => {
    let p = 0;
    for (let i = 0; i < 200; i++) p = avancer(p, 35);
    expect(p).toBe(35);
    expect(avancer(10, 35)).toBeGreaterThan(10);
    expect(avancer(50, 35)).toBe(35);
  });

  it('annonce avant le clic ce que la mise à jour apporte à la personne', () => {
    const j = {
      versions: [
        { version: 'v3', titre: 'Compta', points: [{ texte: 'Dotations', permissions: ['dotation:creer'] }] },
        { version: 'v2', titre: 'Pour tous', points: ['Accueil'] },
        { version: 'v1', titre: 'Ancienne', points: ['Déjà vue'] },
      ],
    };
    expect(apercuAvantMiseAJour(j, 'v1', ['dotation:creer']).map((v) => v.titre)).toEqual([
      'Compta',
      'Pour tous',
    ]);
    expect(apercuAvantMiseAJour(j, 'v1', null).map((v) => v.titre)).toEqual(['Pour tous']);
    expect(apercuAvantMiseAJour(j, 'v3', null)).toEqual([]);
    const longue = { versions: Array.from({ length: 9 }, (_, i) => ({ version: `x${i}`, points: ['p'] })) };
    expect(apercuAvantMiseAJour(longue, 'inconnue', null)).toHaveLength(5);
  });
});
