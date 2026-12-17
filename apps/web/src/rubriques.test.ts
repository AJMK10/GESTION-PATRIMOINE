import { existsSync, readdirSync, readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  entreePourVue,
  pageDuParticulier,
  rubriqueVisible,
  RUBRIQUES,
  RUBRIQUES_PARTICULIER,
} from './rubriques.js';

describe('rubriques', () => {
  it('ne range aucune page à deux endroits', () => {
    const pages = Object.values(RUBRIQUES).flatMap((groupes) =>
      groupes.flatMap((g) => g.pages.map(([vue]) => vue)),
    );
    expect(new Set(pages).size).toBe(pages.length);
  });

  it('a une icône pour chaque entrée et chaque page', () => {
    const pages = Object.values(RUBRIQUES).flatMap((groupes) =>
      groupes.flatMap((g) => g.pages.map(([vue]) => vue)),
    );
    const sansIcone = ['tableau', 'biens', 'campagnes', ...Object.keys(RUBRIQUES), ...pages].filter(
      (vue) => !existsSync(new URL(`../public/pictos/${vue}.svg`, import.meta.url)),
    );
    expect(sansIcone).toEqual([]);
  });

  it('ne cite que des icônes qui existent', () => {
    const dossier = new URL('./', import.meta.url);
    const citees = readdirSync(dossier)
      .filter((f) => f.endsWith('.tsx') || f === 'recap-profil.ts')
      .flatMap((f) => [
        ...readFileSync(new URL(f, dossier), 'utf8').matchAll(
          /<Picto vue="([\w-]+)"|picto: '([\w-]+)'|(?:NB|VALEUR|COUT|PCT|TAUX|PV)_\w+: '([a-z][\w-]*)'/g,
        ),
      ])
      .map((m) => m[1] ?? m[2] ?? m[3]);
    expect(citees.length).toBeGreaterThan(40);
    expect(citees.filter((v) => !existsSync(new URL(`../public/pictos/${v}.svg`, import.meta.url)))).toEqual(
      [],
    );
  });

  it('retrouve l’entrée du menu d’une page', () => {
    expect(entreePourVue('biens')).toBe('biens');
    expect(entreePourVue('carte')).toBe('biens');
    expect(entreePourVue('dotations')).toBe('comptabilite');
    expect(entreePourVue('flotte')).toBe('mouvements');
    expect(entreePourVue('utilisateurs')).toBe('parametres');
    expect(entreePourVue('taches')).toBe('tableau');
  });

  it('réduit le menu d’un particulier sans perdre une page ni en inventer', () => {
    for (const [entree, groupes] of Object.entries(RUBRIQUES_PARTICULIER)) {
      for (const [vue] of groupes.flatMap((g) => g.pages)) expect(entreePourVue(vue)).toBe(entree);
    }
    expect(pageDuParticulier('assurances')).toBe(true);
    expect(pageDuParticulier('ajouter-bien')).toBe(true);
    expect(pageDuParticulier('commandes')).toBe(false);
    expect(pageDuParticulier('dotations')).toBe(false);
  });

  it('n’affiche une rubrique que si une de ses pages est ouverte', () => {
    expect(rubriqueVisible(RUBRIQUES.comptabilite, (vue) => vue === 'ecritures')).toBe(true);
    expect(rubriqueVisible(RUBRIQUES.comptabilite, (vue) => vue === 'flotte')).toBe(false);
  });
});
