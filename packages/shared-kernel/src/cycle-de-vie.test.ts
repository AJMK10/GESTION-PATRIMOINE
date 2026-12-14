import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { TRANSITIONS, verifierTransition } from './cycle-de-vie.js';
import { ErreurMetier } from './erreurs.js';

const migrations = fileURLToPath(new URL('../../../db/migrations/', import.meta.url));

function transitionsSql(): {
  code: string;
  de: string | null;
  vers: string;
  lot: string;
  mode: string | null;
}[] {
  const sql = [
    'V004__patrimoine.sql',
    'V014__transitions_perte_stock_transit.sql',
    'V056__cycle_de_vie_complet.sql',
  ]
    .map((f) => readFileSync(migrations + f, 'utf8'))
    .join('\n');
  const ligne =
    /\('(T\d{2})',\s*(NULL|'[A-Z_]+'),\s*'([A-Z_]+)',\s*'(?:[^']|'')*',\s*'(L\d)',\s*(NULL|'[A-Z_]+')/g;
  return [...sql.matchAll(ligne)].map((m) => ({
    code: m[1]!,
    de: m[2] === 'NULL' ? null : m[2]!.slice(1, -1),
    vers: m[3]!,
    lot: m[4]!,
    mode: m[5] === 'NULL' ? null : m[5]!.slice(1, -1),
  }));
}

describe('Cycle de vie du bien', () => {
  it('est identique à la table patrimoine.transition_statut des migrations', () => {
    const attendu = TRANSITIONS.map((t) => ({
      code: t.code,
      de: t.de,
      vers: t.vers,
      lot: t.lot,
      mode: t.modeSortieRequis ?? null,
    }));
    expect(transitionsSql()).toEqual(attendu);
  });

  it('autorise la mise en service depuis le stock (T03)', () => {
    expect(verifierTransition('EN_STOCK', 'EN_SERVICE').code).toBe('T03');
  });

  it('interdit la réception directe en service (Q-12)', () => {
    expect(() => verifierTransition('RECEPTIONNE', 'EN_SERVICE')).toThrow(ErreurMetier);
  });

  it('interdit en L1 les transitions du lot 2 (T16, maintenance)', () => {
    expect(() => verifierTransition('PROPOSE_REFORME', 'EN_MAINTENANCE')).toThrow(/interdite/);
    expect(verifierTransition('PROPOSE_REFORME', 'EN_MAINTENANCE', { lotsActifs: ['L1', 'L2'] }).code).toBe(
      'T16',
    );
  });

  it('exige le mode TRANSFERT_SORTANT pour la sortie technique (T22)', () => {
    expect(() => verifierTransition('EN_TRANSIT', 'SORTI')).toThrow(ErreurMetier);
    expect(verifierTransition('EN_TRANSIT', 'SORTI', { modeSortie: 'TRANSFERT_SORTANT' }).code).toBe('T22');
  });

  it('permet la perte qualifiée d’un bien en stock (T23, R-01) et lève une erreur 422 sinon', () => {
    expect(verifierTransition('EN_STOCK', 'MANQUANT').code).toBe('T23');
    expect(() => verifierTransition('SORTI', 'EN_SERVICE')).toThrow(
      expect.objectContaining({ code: 'BIEN_TRANSITION_INTERDITE', statut: 422 }),
    );
  });
});
