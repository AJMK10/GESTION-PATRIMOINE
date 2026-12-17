import { describe, expect, it } from 'vitest';

import type { Indicateur } from './api.js';
import { choisirIndicateurs, RECAP_PAR_PROFIL, sectionsPourProfil, type ProfilUi } from './recap-profil.js';

const ind = (code: string): Indicateur => ({ code, libelle: code, valeur: '1' });
const TOUS = [
  'NB_BIENS_ACTIFS',
  'VALEUR_BRUTE',
  'VNC',
  'NB_SANS_DETENTEUR',
  'NB_SANS_ETIQUETTE',
  'INV_AVANCEMENT',
  'DOTATIONS_PERIODE',
  'ACQUISITIONS_EXERCICE',
  'NB_OT_OUVERTS',
  'NB_OT_RETARD',
  'NB_EN_MAINTENANCE',
  'COUT_OT_PERIODE',
].map(ind);
const DROITS = ['bien:lire-valorisation', 'ordre-travail:lire'];

describe('récapitulatif par profil', () => {
  it.each(Object.keys(RECAP_PAR_PROFIL) as ProfilUi[])(
    '%s : chaque indicateur apparaît une fois, récapitulatif compris',
    (profil) => {
      const vus = [
        ...choisirIndicateurs(TOUS, RECAP_PAR_PROFIL[profil]),
        ...sectionsPourProfil(TOUS, profil, DROITS).flatMap((s) => s.indicateurs),
      ].map((i) => i.code);
      expect([...vus].sort()).toEqual(TOUS.map((i) => i.code).sort());
    },
  );

  it('place le thème du profil en premier', () => {
    expect(sectionsPourProfil(TOUS, 'PATRIMOINE', DROITS)[0]?.titre).not.toBe('Finances');
    expect(sectionsPourProfil([...TOUS, ind('SORTIES_EXERCICE')], 'FINANCES', DROITS)[0]?.titre).toBe(
      'Finances',
    );
  });

  it('omet les thèmes sans droit de lecture', () => {
    expect(sectionsPourProfil(TOUS, 'PATRIMOINE', []).map((s) => s.titre)).toEqual(['Les biens']);
  });
});
