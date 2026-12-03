/**
 * Smoke « E2E documentaire » : garantit que le parcours démo reste branché
 * (nav Assurances + flotte + SoD réservation) sans Playwright.
 * Pour un parcours navigateur : suivre docs/DEMO.md manuellement.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { NAV_GROUPES_PAR_VUE, NAV_SECTIONS_EXCLUSIVES, groupePourVue } from '../src/nav-sidebar.js';

const racine = join(dirname(fileURLToPath(import.meta.url)), '../../..');

describe('parcours démo SIGP (checklist automatisée)', () => {
  it('expose Assurances hors Immobilier / Flotte', () => {
    expect(NAV_SECTIONS_EXCLUSIVES.operations).toContain('assurances');
    expect([...NAV_GROUPES_PAR_VUE.assurances]).toEqual(['assurances', 'sinistres']);
    expect(groupePourVue('sinistres')).toBe('assurances');
    expect([...NAV_GROUPES_PAR_VUE.flotte]).not.toContain('sinistres');
  });

  it('conserve Missions dans la flotte', () => {
    expect([...NAV_GROUPES_PAR_VUE.flotte]).toContain('reservations');
  });

  it('documente le parcours DEMO.md', () => {
    const demo = readFileSync(join(racine, 'docs/DEMO.md'), 'utf8');
    expect(demo).toMatch(/Assurances/);
    expect(demo).toMatch(/DEMANDEE/);
    expect(demo).toMatch(/exploitation-vehicule:valider/);
    expect(demo).toMatch(/SIGP-INIT-DEV/);
  });
});
