import { ErreurMetier } from '@sigp/shared-kernel';
import { describe, expect, it } from 'vitest';

import type { Acteur } from '../src/socle/identite/acteur.js';
import { resoudreEntiteDeTravail } from '../src/socle/identite/entite-de-travail.js';

const PILOTE = '20000000-0000-0000-0000-000000000001';
const FILIALE = '20000000-0000-0000-0000-000000000002';

function acteur(entitesAvecDroit: string[]): Acteur {
  return {
    utilisateurId: 'u',
    agentId: 'a',
    identifiant: 'k.traore',
    nomComplet: 'Kouassi TRAORE',
    email: 'k@example',
    profils: ['DIRECTEUR_PATRIMOINE'],
    entites: [PILOTE, FILIALE].map((id) => ({
      id,
      code: id,
      raisonSociale: id,
      typeOrganisation: 'PRIVE' as const,
    })),
    derniereEntiteId: PILOTE,
    permissions: entitesAvecDroit.map((entiteId) => ({
      permission: 'tableau-bord:lire',
      entiteId,
      origine: 'PROFIL',
      delegationId: null,
    })),
  };
}

describe('Entité de travail (US-007, RG-T01)', () => {
  it('exige l’en-tête', () => {
    expect(() => resoudreEntiteDeTravail(undefined, acteur([PILOTE]), undefined, false)).toThrow(
      ErreurMetier,
    );
  });

  it('refuse une entité hors périmètre', () => {
    expect(() =>
      resoudreEntiteDeTravail('ffffffff-ffff-ffff-ffff-ffffffffffff', acteur([PILOTE]), undefined, false),
    ).toThrow(expect.objectContaining({ code: 'ENTITE_DE_TRAVAIL_NON_AUTORISEE' }));
  });

  it('refuse une entité où la permission manque', () => {
    expect(() => resoudreEntiteDeTravail(FILIALE, acteur([PILOTE]), 'tableau-bord:lire', false)).toThrow(
      expect.objectContaining({ code: 'ACCES_REFUSE' }),
    );
  });

  it('limite TOUTES aux entités où le droit est détenu', () => {
    expect(resoudreEntiteDeTravail('TOUTES', acteur([PILOTE]), 'tableau-bord:lire', true)).toEqual({
      entiteIds: [PILOTE],
    });
  });

  it('refuse TOUTES sur une route qui exige une entité précise', () => {
    expect(() => resoudreEntiteDeTravail('TOUTES', acteur([PILOTE]), undefined, false)).toThrow(
      expect.objectContaining({ code: 'ENTITE_DE_TRAVAIL_NON_AUTORISEE' }),
    );
  });
});
