import { describe, expect, it } from 'vitest';

import { lireModificationOffre } from './offres-console.js';

const BONNE = {
  version: 0,
  libelle: ' Essentiel ',
  accroche: 'Pour commencer.',
  prixMensuel: 5000,
  prixAnnuel: 50000,
  plafondBiens: 1000,
  plafondUtilisateurs: null,
  plafondEntites: 1,
  modules: ['SORTIE', 'COMPTABILITE'],
  avantages: ['Jusqu’à 1 000 biens', '  '],
  miseEnAvant: false,
  publique: true,
};

describe('modification d’une offre', () => {
  it('nettoie les textes et range les fonctions toujours dans le même ordre', () => {
    const o = lireModificationOffre(BONNE);
    expect(o.libelle).toBe('Essentiel');
    expect(o.avantages).toEqual(['Jusqu’à 1 000 biens']);
    expect(o.modules).toEqual(['COMPTABILITE', 'SORTIE']);
    expect(o.plafondUtilisateurs).toBeNull();
  });

  it('refuse un prix ou une limite impossible', () => {
    for (const x of [
      { prixMensuel: 0 },
      { prixMensuel: -5 },
      { prixMensuel: 99.5 },
      { prixMensuel: '5000' },
      { prixAnnuel: null }, // un prix sans l'autre
      { plafondBiens: 0 },
      { version: undefined },
      { modules: ['REFERENTIEL'] }, // le socle ne se retire pas et ne se choisit pas
      { avantages: [] },
      { publique: 'oui' },
    ]) {
      expect(() => lireModificationOffre({ ...BONNE, ...x }), JSON.stringify(x)).toThrow();
    }
  });
});
