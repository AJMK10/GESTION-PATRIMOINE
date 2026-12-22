import { describe, expect, it } from 'vitest';

import {
  compteARebours,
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
});
