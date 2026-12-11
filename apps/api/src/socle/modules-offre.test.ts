import { describe, expect, it } from 'vitest';

import { verifierModule } from './identite/entite-de-travail.js';
import { etatAutorise, filtrerParOffre, moduleDePermission, type ModulesParEntite } from './modules-offre.js';

const ESSENTIEL = new Set([
  'REFERENTIEL',
  'PATRIMOINE',
  'ACQUISITION',
  'MOUVEMENT',
  'INVENTAIRE',
  'REPORTING',
]);
const PRO = new Set([...ESSENTIEL, 'COMPTABILITE', 'SORTIE', 'MAINTENANCE']);

describe('modules des offres', () => {
  it('rattache les droits à leur module, le reste au socle', () => {
    expect(moduleDePermission('traitement-dotation:creer')).toBe('COMPTABILITE');
    expect(moduleDePermission('ordre-travail:valider')).toBe('MAINTENANCE');
    expect(moduleDePermission('exploitation-vehicule:creer')).toBe('FLOTTE');
    expect(moduleDePermission('bien:lire-valorisation')).toBe('COMPTABILITE');
    expect(moduleDePermission('bien:lire')).toBeNull();
    expect(moduleDePermission('campagne:creer')).toBeNull();
    expect(moduleDePermission('fournisseur:gerer')).toBeNull();
  });

  it('retire les droits hors offre, par entité, et ne restreint pas les espaces sans abonnement', () => {
    const modules: ModulesParEntite = new Map([
      ['essentiel', ESSENTIEL],
      ['pro', PRO],
      ['pilote', null],
    ]);
    const droits = [
      'bien:lire',
      'traitement-dotation:creer',
      'ordre-travail:lire',
      'immobilier:gerer',
    ].flatMap((permission) => ['essentiel', 'pro', 'pilote'].map((entiteId) => ({ permission, entiteId })));
    const garde = (entiteId: string) =>
      filtrerParOffre(droits, modules)
        .filter((d) => d.entiteId === entiteId)
        .map((d) => d.permission);
    expect(garde('essentiel')).toEqual(['bien:lire']);
    expect(garde('pro')).toEqual(['bien:lire', 'traitement-dotation:creer', 'ordre-travail:lire']);
    expect(garde('pilote')).toHaveLength(4);
  });

  it('filtre les états standards selon le module', () => {
    expect(etatAutorise('E01', ESSENTIEL)).toBe(true);
    expect(etatAutorise('E19', ESSENTIEL)).toBe(false); // liasse : Comptabilité
    expect(etatAutorise('E19', PRO)).toBe(true);
    expect(etatAutorise('E13', PRO)).toBe(false); // carburant : Flotte
    expect(etatAutorise('E14', PRO)).toBe(false); // comptabilité-matières
    expect(etatAutorise('E14', null)).toBe(true);
  });
});

describe('module exigé par une route (ModuleExige)', () => {
  const acteur = (modules: string[] | null) =>
    ({ modulesParEntite: { e1: modules } }) as unknown as Parameters<typeof verifierModule>[0];

  it('refuse avec MODULE_NON_INCLUS si l’offre n’a pas le module', () => {
    expect(() => verifierModule(acteur([...PRO]), ['e1'], 'API_BI')).toThrow(/non incluse dans votre offre/);
    try {
      verifierModule(acteur([...PRO]), ['e1'], 'API_BI');
    } catch (erreur) {
      expect((erreur as { code: string }).code).toBe('MODULE_NON_INCLUS');
    }
  });

  it('laisse passer si le module est inclus, sans abonnement, ou sans module exigé', () => {
    expect(() => verifierModule(acteur([...PRO, 'API_BI']), ['e1'], 'API_BI')).not.toThrow();
    expect(() => verifierModule(acteur(null), ['e1'], 'API_BI')).not.toThrow();
    expect(() => verifierModule(acteur([...ESSENTIEL]), ['e1'], undefined)).not.toThrow();
  });
});
