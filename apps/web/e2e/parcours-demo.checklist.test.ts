/**
 * Smoke « E2E documentaire » : garantit que le parcours démo reste branché
 * (nav Assurances + flotte + SoD réservation) sans Playwright.
 * Pour un parcours navigateur : suivre docs/DEMO.md manuellement.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { RUBRIQUES } from '../src/rubriques.js';

const racine = join(dirname(fileURLToPath(import.meta.url)), '../../..');

describe('parcours démo SIGP (checklist automatisée)', () => {
  const pages = (titre: string) =>
    RUBRIQUES.mouvements.find((g) => g.titre === titre)?.pages.map(([vue]) => vue);

  it('expose Assurances hors Immobilier / Véhicules', () => {
    expect(pages('Entretenir et assurer')).toEqual(expect.arrayContaining(['assurances', 'sinistres']));
    expect(pages('Véhicules')).not.toContain('sinistres');
  });

  it('conserve Missions dans les véhicules', () => {
    expect(pages('Véhicules')).toContain('reservations');
  });

  it('documente le parcours DEMO.md', () => {
    const demo = readFileSync(join(racine, 'docs/DEMO.md'), 'utf8');
    expect(demo).toMatch(/Assurances/);
    expect(demo).toMatch(/DEMANDEE/);
    expect(demo).toMatch(/exploitation-vehicule:valider/);
    expect(demo).toMatch(/SIGP-INIT-DEV/);
  });
});
