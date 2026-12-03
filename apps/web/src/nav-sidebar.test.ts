import { describe, expect, it } from 'vitest';

import {
  NAV_SCROLL_KEY,
  NAV_SECTIONS_EXCLUSIVES,
  aDuContenuVisible,
  attributTitleNav,
  basculerGroupeExclusif,
  cheminActifGroupe,
  choisirFlyout,
  clampScroll,
  doitAfficherFlyout,
  formaterBadgeCompteur,
  groupePourVue,
  vuesEnfantsActifs,
} from './nav-sidebar.js';

describe('formaterBadgeCompteur', () => {
  it('masque le badge quand le compteur est 0 ou négatif', () => {
    expect(formaterBadgeCompteur(0)).toBeNull();
    expect(formaterBadgeCompteur(-1)).toBeNull();
  });

  it('affiche le nombre exact jusqu’à 99', () => {
    expect(formaterBadgeCompteur(1)).toBe('1');
    expect(formaterBadgeCompteur(99)).toBe('99');
  });

  it('plafonne à 99+ au-delà', () => {
    expect(formaterBadgeCompteur(100)).toBe('99+');
    expect(formaterBadgeCompteur(250)).toBe('99+');
  });
});

describe('vuesEnfantsActifs', () => {
  it('retire Biens du groupe Actifs (déjà en raccourci Principal)', () => {
    expect(vuesEnfantsActifs()).toEqual(['etiquetage', 'iec']);
  });

  it('ne contient jamais le doublon biens', () => {
    expect(vuesEnfantsActifs()).not.toContain('biens');
  });
});

describe('attributTitleNav', () => {
  it('fournit un title en sidebar réduite pour le tooltip', () => {
    expect(attributTitleNav('Biens', true)).toBe('Biens');
  });

  it('conserve le title aussi en sidebar ouverte (accessibilité)', () => {
    expect(attributTitleNav('Biens', false)).toBe('Biens');
  });

  it('trim les libellés vides', () => {
    expect(attributTitleNav('   ', true)).toBeUndefined();
  });
});

describe('basculerGroupeExclusif', () => {
  const patrimoine = NAV_SECTIONS_EXCLUSIVES.patrimoine;

  it('ouvre un groupe et ferme les autres de la même section', () => {
    const avant = {
      acquisition: true,
      actifs: true,
      selfservice: false,
      inventaire: false,
    };
    const apres = basculerGroupeExclusif(avant, 'inventaire', patrimoine);
    expect(apres.inventaire).toBe(true);
    expect(apres.acquisition).toBe(false);
    expect(apres.actifs).toBe(false);
    expect(apres.selfservice).toBe(false);
  });

  it('referme le groupe courant s’il était déjà ouvert', () => {
    const avant = { acquisition: false, actifs: true, selfservice: false, inventaire: false };
    const apres = basculerGroupeExclusif(avant, 'actifs', patrimoine);
    expect(apres.actifs).toBe(false);
  });

  it('ne touche pas aux groupes hors section', () => {
    const avant = { actifs: false, finances: true, flotte: true };
    const apres = basculerGroupeExclusif(avant, 'actifs', patrimoine);
    expect(apres.finances).toBe(true);
    expect(apres.flotte).toBe(true);
    expect(apres.actifs).toBe(true);
  });
});

describe('groupePourVue', () => {
  it('associe etiquetage au groupe actifs', () => {
    expect(groupePourVue('etiquetage')).toBe('actifs');
  });

  it('associe flotte au groupe flotte', () => {
    expect(groupePourVue('flotte')).toBe('flotte');
  });

  it('place polices et sinistres dans Assurances (hors flotte)', () => {
    expect(groupePourVue('assurances')).toBe('assurances');
    expect(groupePourVue('sinistres')).toBe('assurances');
    expect(groupePourVue('sinistres')).not.toBe('flotte');
  });

  it('retourne null pour une vue racine (tableau)', () => {
    expect(groupePourVue('tableau')).toBeNull();
  });
});

describe('NAV_SECTIONS_EXCLUSIVES.operations', () => {
  it('inclut Assurances entre Maintenance et Flotte', () => {
    expect([...NAV_SECTIONS_EXCLUSIVES.operations]).toEqual([
      'maintenance',
      'assurances',
      'flotte',
      'immobilier',
      'services',
    ]);
  });
});

describe('aDuContenuVisible', () => {
  it('masque une section sans entrée visible', () => {
    expect(aDuContenuVisible([false, null, undefined])).toBe(false);
  });

  it('affiche dès qu’un enfant est présent', () => {
    expect(aDuContenuVisible([false, 'ok'])).toBe(true);
  });
});

describe('cheminActifGroupe', () => {
  it('signale le parent même si le groupe est fermé', () => {
    expect(cheminActifGroupe('etiquetage', 'actifs')).toBe(true);
  });

  it('reste faux hors du groupe', () => {
    expect(cheminActifGroupe('etiquetage', 'flotte')).toBe(false);
  });
});

describe('clampScroll', () => {
  it('normalise les valeurs invalides à 0', () => {
    expect(clampScroll(Number.NaN)).toBe(0);
    expect(clampScroll(-12)).toBe(0);
  });

  it('arrondit vers le bas les positions valides', () => {
    expect(clampScroll(42.9)).toBe(42);
  });
});

describe('NAV_SCROLL_KEY', () => {
  it('utilise une clé versionnée', () => {
    expect(NAV_SCROLL_KEY).toBe('sigp.nav.scroll.v1');
  });
});

describe('doitAfficherFlyout', () => {
  it('n’affiche rien si la sidebar est ouverte', () => {
    expect(doitAfficherFlyout(false, 'flotte', 'flotte')).toBe(false);
  });

  it('affiche le flyout du groupe survolé en mode réduit', () => {
    expect(doitAfficherFlyout(true, 'flotte', 'flotte')).toBe(true);
    expect(doitAfficherFlyout(true, 'actifs', 'flotte')).toBe(false);
  });
});

describe('choisirFlyout', () => {
  it('ouvre un flyout ou le referme si déjà actif', () => {
    expect(choisirFlyout(null, 'flotte')).toBe('flotte');
    expect(choisirFlyout('flotte', 'flotte')).toBeNull();
    expect(choisirFlyout('actifs', 'flotte')).toBe('flotte');
  });
});
