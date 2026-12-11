import { describe, expect, it } from 'vitest';

import { regleEquilibree } from './moteur-ecritures.service.js';

/** CPT-05 : les règles standard ACQUISITION et PRODUIT_CESSION doivent rester équilibrées
 *  une fois la TVA déductible / collectée introduite (V057). */
describe('regleEquilibree — TVA (CPT-05)', () => {
  it('ACQUISITION : immobilisation + TVA déductible = fournisseur en TTC', () => {
    expect(
      regleEquilibree([
        { sens: 'DEBIT', montantSource: 'VALEUR_ORIGINE' },
        { sens: 'DEBIT', montantSource: 'TVA_DEDUCTIBLE' },
        { sens: 'CREDIT', montantSource: 'MONTANT_TTC' },
      ]),
    ).toBe(true);
  });

  it('PRODUIT_CESSION : créance en TTC = produit de cession + TVA collectée', () => {
    expect(
      regleEquilibree([
        { sens: 'DEBIT', montantSource: 'PRIX_CESSION_TTC' },
        { sens: 'CREDIT', montantSource: 'PRIX_CESSION' },
        { sens: 'CREDIT', montantSource: 'TVA_COLLECTEE' },
      ]),
    ).toBe(true);
  });

  it('rejette une règle qui omettrait la TVA déductible côté débit', () => {
    expect(
      regleEquilibree([
        { sens: 'DEBIT', montantSource: 'VALEUR_ORIGINE' },
        { sens: 'CREDIT', montantSource: 'MONTANT_TTC' },
      ]),
    ).toBe(false);
  });
});

/** ENT-03 : dette locative IFRS 16 — reclassement 4011 → 17x, puis échéance intérêt + principal = loyer. */
describe('regleEquilibree — dette locative IFRS 16 (ENT-03)', () => {
  it('CONSTATATION_DETTE_LOCATIVE : reclassement fournisseur → dette locative', () => {
    expect(
      regleEquilibree([
        { sens: 'DEBIT', montantSource: 'VALEUR_ORIGINE' },
        { sens: 'CREDIT', montantSource: 'VALEUR_ORIGINE' },
      ]),
    ).toBe(true);
  });

  it('ECHEANCE_LOCATIVE : intérêt + principal = loyer (montant de l’opération)', () => {
    expect(
      regleEquilibree([
        { sens: 'DEBIT', montantSource: 'INTERET_LOCATIF' },
        { sens: 'DEBIT', montantSource: 'PRINCIPAL_LOCATIF' },
        { sens: 'CREDIT', montantSource: 'MONTANT_OPERATION' },
      ]),
    ).toBe(true);
  });

  it('rejette une échéance qui omettrait le principal côté débit', () => {
    expect(
      regleEquilibree([
        { sens: 'DEBIT', montantSource: 'INTERET_LOCATIF' },
        { sens: 'CREDIT', montantSource: 'MONTANT_OPERATION' },
      ]),
    ).toBe(false);
  });
});
