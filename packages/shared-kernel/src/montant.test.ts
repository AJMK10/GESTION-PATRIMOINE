import { describe, expect, it } from 'vitest';

import { ErreurMetier } from './erreurs.js';
import { Montant } from './montant.js';

describe('Montant', () => {
  it('additionne sans erreur de flottant', () => {
    const somme = Montant.deChaine('0.10', 'EUR').plus(Montant.deChaine('0.20', 'EUR'));
    expect(somme.versChaine()).toBe('0.30');
  });

  it('arrondit le XOF au franc, demi supérieur (Q-03)', () => {
    expect(Montant.deChaine('1200000', 'XOF').divisePar(7).arrondi().versChaine()).toBe('171429');
    expect(Montant.deChaine('2.5', 'XOF').arrondi().versChaine()).toBe('3');
  });

  it("arrondit les négatifs en s'éloignant de zéro (D-17)", () => {
    expect(Montant.deChaine('-2.5', 'XOF').arrondi().versChaine()).toBe('-3');
  });

  it('calcule la dotation du cas de référence : 1 200 000 XOF sur 60 mois, 12 mois', () => {
    const dotation = Montant.deChaine('1200000', 'XOF').fois(12).divisePar(60).arrondi();
    expect(dotation.versChaine()).toBe('240000');
  });

  it('refuse un montant mal formé et une opération entre devises', () => {
    expect(() => Montant.deChaine('1e3', 'XOF')).toThrow(ErreurMetier);
    expect(() => Montant.deChaine('10', 'XOF').plus(Montant.deChaine('10', 'EUR'))).toThrow(
      /devises différentes/,
    );
  });

  it('sérialise en chaîne décimale pour l’API', () => {
    expect(JSON.stringify({ m: Montant.deChaine('15.5', 'EUR') })).toBe('{"m":"15.50"}');
  });
});
