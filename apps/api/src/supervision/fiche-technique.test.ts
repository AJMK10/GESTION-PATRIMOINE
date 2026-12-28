import { describe, expect, it } from 'vitest';

import { ficheTechnique, fusionnerDescription } from './fiche-technique.js';

const source = {
  fabricant: 'HP',
  modele: 'EliteBook 840 G8',
  numeroSerie: 'W3N0KD00B063111',
  systeme: 'Windows 11 Professionnel',
  dernierReleveLe: '2026-12-28T10:00:00.000Z',
  sante: {
    disques: [
      {
        nom: 'HFS001TEM9X174N',
        type: 'SSD',
        tailleGo: 953.87,
        sante: 'Healthy',
        predictionPanne: false,
        usurePourcent: 0,
        temperatureC: 31,
        erreursLectureNonCorrigees: null,
      },
    ],
    volumes: [{ lettre: 'C:', tailleGo: 951.3, libreGo: 420.3 }],
    batterie: { capaciteConcueMwh: 50000, capacitePleineMwh: 50000 },
    temperatureC: null,
    memoireGo: 15.6,
    plantages7j: 0,
    arretsBrutaux7j: 0,
    erreursMemoire7j: 0,
    demarreLe: null,
  },
  inventaire: null,
};

describe('fiche technique de l’agent SIGP', () => {
  it('reprend l’état du matériel, en clair', () => {
    expect(ficheTechnique(source)).toBe(
      [
        'Relevé par l’agent SIGP le 28/12/2026 :',
        '- HP EliteBook 840 G8',
        '- N° de série : W3N0KD00B063111',
        '- Système : Windows 11 Professionnel',
        '- Mémoire : 15,6 Go',
        '- Disque HFS001TEM9X174N : SSD, 953,9 Go, bon état, usure 0 %',
        '- Lecteur C: : 420,3 Go libres sur 951,3 Go',
        '- Batterie : 100 % de sa charge d’origine',
      ].join('\n'),
    );
  });

  it('ne rend rien quand l’agent n’a rien relevé', () => {
    expect(
      ficheTechnique({
        fabricant: null,
        modele: null,
        numeroSerie: null,
        systeme: null,
        dernierReleveLe: null,
        sante: null,
        inventaire: null,
      }),
    ).toBeNull();
  });

  it('garde le texte écrit par une personne et remplace l’ancien relevé', () => {
    const fiche = 'Relevé par l’agent SIGP le 28/12/2026 :\n- Mémoire : 16 Go';
    expect(fusionnerDescription(null, fiche)).toBe(fiche);
    expect(fusionnerDescription('Bureau du DAF.', fiche)).toBe(`Bureau du DAF.\n\n${fiche}`);
    expect(
      fusionnerDescription('Bureau du DAF.\n\nRelevé par l’agent SIGP : Ordinateur portable', fiche),
    ).toBe(`Bureau du DAF.\n\n${fiche}`);
  });
});
