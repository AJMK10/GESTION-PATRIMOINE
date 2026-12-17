import { ErreurMetier } from '@sigp/shared-kernel';
import { describe, expect, it } from 'vitest';

import { estRobot, genererCodeClient, validerDemandeDemo, validerInscription } from './inscription.js';

const VALIDE = {
  organisation: 'Burin Fort SARL',
  typeOrganisation: 'PRIVE',
  pays: 'ci',
  prenom: 'Awa',
  nom: 'Koné',
  email: '  Awa.Kone@Example.CI ',
  telephone: '+225 07 00 00 00 00',
  offre: 'professionnel',
  periodicite: 'ANNUELLE',
  motDePasse: 'Patrimoine2026!',
  accepteConditions: true,
};

function champsEnErreur(corps: unknown): string[] {
  try {
    validerInscription(corps);
    return [];
  } catch (erreur) {
    expect(erreur).toBeInstanceOf(ErreurMetier);
    return ((erreur as ErreurMetier).erreurs ?? []).map((e) => e.champ);
  }
}

describe('inscription SaaS', () => {
  it('normalise une inscription valide', () => {
    expect(validerInscription(VALIDE)).toEqual({
      organisation: 'Burin Fort SARL',
      typeOrganisation: 'PRIVE',
      pays: 'CI',
      prenom: 'Awa',
      nom: 'Koné',
      email: 'awa.kone@example.ci',
      telephone: '+225 07 00 00 00 00',
      offre: 'PROFESSIONNEL',
      periodicite: 'ANNUELLE',
      motDePasse: 'Patrimoine2026!',
    });
  });

  it('donne son nom à l’espace d’un particulier, sans demander d’organisation', () => {
    const d = validerInscription({
      ...VALIDE,
      organisation: undefined,
      typeOrganisation: 'PARTICULIER',
      offre: 'PARTICULIER',
    });
    expect(d.organisation).toBe('Awa Koné');
    expect(champsEnErreur({ ...VALIDE, typeOrganisation: 'AUTRE' })).toEqual(['typeOrganisation']);
  });

  it('liste tous les champs invalides d’un coup', () => {
    expect(
      champsEnErreur({
        ...VALIDE,
        email: 'pas-un-email',
        pays: 'CM',
        motDePasse: 'court',
        accepteConditions: false,
      }),
    ).toEqual(expect.arrayContaining(['email', 'pays', 'motDePasse', 'accepteConditions']));
    expect(champsEnErreur({})).toEqual(
      expect.arrayContaining(['organisation', 'prenom', 'nom', 'email', 'pays', 'offre', 'motDePasse']),
    );
  });

  it('refuse un texte reçu mal encodé (caractère de remplacement U+FFFD)', () => {
    expect(champsEnErreur({ ...VALIDE, organisation: 'Cabinet D�mo' })).toEqual(['organisation']);
  });

  it('refuse les pays hors UEMOA en libre-service (devise XOF codée en dur)', () => {
    expect(champsEnErreur({ ...VALIDE, pays: 'CM' })).toContain('pays');
    expect(champsEnErreur({ ...VALIDE, pays: 'SN' })).toEqual([]);
  });

  it('détecte le champ piège des robots', () => {
    expect(estRobot({ ...VALIDE, siteWeb: 'http://spam' })).toBe(true);
    expect(estRobot(VALIDE)).toBe(false);
  });

  it('génère un code client conforme à ^[A-Z0-9]{2,10}$', () => {
    let i = 0;
    const tirage = () => i++ % 32;
    expect(genererCodeClient('Société Ivoirienne d’Électricité', tirage)).toBe('SOCIETABCD');
    expect(genererCodeClient('***', tirage)).toMatch(/^CLIENT[A-Z2-9]{4}$/);
    for (const nom of ['Mairie de Bouaké', 'É', 'Ministère des Finances et du Budget', 'ab']) {
      expect(genererCodeClient(nom)).toMatch(/^[A-Z0-9]{2,10}$/);
    }
  });

  it('accepte une demande de démo de tout pays, avec un minimum de champs', () => {
    const demande = validerDemandeDemo({
      nom: 'Jean Mbarga',
      organisation: 'Ministère des Finances',
      email: 'j.mbarga@finances.cm',
      pays: 'cm',
      nombreBiens: '250 000',
    });
    expect(demande).toMatchObject({ pays: 'CM', nombreBiens: '250 000', telephone: null, offre: null });
    expect(() => validerDemandeDemo({ nom: 'X' })).toThrow(ErreurMetier);
  });
});
