import { describe, expect, it } from 'vitest';

import { lireActionCompte, lireModificationCompte } from './comptes-console.js';

describe('modification d’un compte par la console', () => {
  it('nettoie les champs et met l’adresse en minuscules', () => {
    const m = lireModificationCompte({
      version: 3,
      prenoms: '  Awa   Marie ',
      nom: 'Kouamé',
      email: ' Awa.Kouame@Exemple.CI ',
      telephone: ' ',
    });
    expect(m).toEqual({
      version: 3,
      prenoms: 'Awa Marie',
      nom: 'Kouamé',
      email: 'awa.kouame@exemple.ci',
      telephone: null,
    });
  });

  it('refuse ce qui ne peut pas être enregistré', () => {
    const bon = { version: 0, prenoms: 'Awa', nom: 'Kouamé', email: 'a@b.ci', telephone: '+225 07 00 00 00' };
    expect(lireModificationCompte(bon).telephone).toBe('+225 07 00 00 00');
    for (const x of [
      { version: undefined },
      { version: -1 },
      { prenoms: '' },
      { nom: 'x'.repeat(101) },
      { email: 'pas-une-adresse' },
      { telephone: 'appelez-moi' },
    ]) {
      expect(() => lireModificationCompte({ ...bon, ...x }), JSON.stringify(x)).toThrow();
    }
  });
});

describe('action sur un compte', () => {
  it('exige un motif pour suspendre, et la version lue', () => {
    expect(() => lireActionCompte({ action: 'SUSPENDRE', version: 1 })).toThrow(/pourquoi/);
    expect(() => lireActionCompte({ action: 'SUSPENDRE', motif: 'Impayé' })).toThrow();
    expect(lireActionCompte({ action: 'SUSPENDRE', version: 1, motif: ' Impayé ' })).toEqual({
      action: 'SUSPENDRE',
      version: 1,
      motif: 'Impayé',
      prevenir: true,
    });
  });

  it('les envois de lien ne dépendent pas de la version, et l’on peut ne pas prévenir', () => {
    expect(lireActionCompte({ action: 'LIEN_MOT_DE_PASSE' }).version).toBeNull();
    expect(lireActionCompte({ action: 'REACTIVER', version: 2, prevenir: false }).prevenir).toBe(false);
    expect(() => lireActionCompte({ action: 'EFFACER_TOUT' })).toThrow(/inconnue/);
    // Supprimer exige la version lue et un motif.
    expect(() => lireActionCompte({ action: 'SUPPRIMER', version: 2 })).toThrow(/pourquoi/);
    expect(lireActionCompte({ action: 'SUPPRIMER', version: 2, motif: 'doublon' }).version).toBe(2);
  });
});
