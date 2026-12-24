import { describe, expect, it } from 'vitest';

import {
  calculerAlertes,
  etatGlobal,
  normaliserIdentite,
  normaliserSante,
  numeroSerieUtile,
} from './regles-sante.js';

const bonne = () =>
  normaliserSante({
    disques: [{ nom: 'SSD', type: 'SSD', tailleGo: 512, sante: 'Healthy', predictionPanne: false }],
    volumes: [{ lettre: 'C:', tailleGo: 500, libreGo: 200 }],
    batterie: { capaciteConcueMwh: 50000, capacitePleineMwh: 45000 },
    temperatureC: 50,
    plantages7j: 0,
    arretsBrutaux7j: 0,
    erreursMemoire7j: 0,
  });

const codes = (s: ReturnType<typeof normaliserSante>) => calculerAlertes(s).map((a) => a.code);

describe('règles de santé de l’agent SIGP', () => {
  it('ne signale rien sur une machine en bon état', () => {
    expect(calculerAlertes(bonne())).toEqual([]);
    expect(etatGlobal([])).toBe('BON');
  });

  it('écarte les numéros de série génériques des fabricants', () => {
    for (const generique of ['To be filled by O.E.M.', 'Default string', '0000000', '123', '  ', null]) {
      expect(numeroSerieUtile(generique)).toBeNull();
    }
    expect(numeroSerieUtile(' W3N0KD00B063111 ')).toBe('W3N0KD00B063111');
  });

  it('exige l’identifiant matériel et normalise les adresses MAC', () => {
    expect(() => normaliserIdentite({ nomMachine: 'PC' })).toThrow();
    const id = normaliserIdentite({
      uuidMateriel: '71792844-3036-cc4f-8d9e-11784d226bdc',
      nomMachine: 'PC-01',
      adressesMac: ['10-e1-8e-8e-ba-28', 'pas une adresse'],
    });
    expect(id.uuidMateriel).toBe('71792844-3036-CC4F-8D9E-11784D226BDC');
    expect(id.adressesMac).toEqual(['10:E1:8E:8E:BA:28']);
  });

  it('accepte un disque seul envoyé sans crochets', () => {
    const s = normaliserSante({ disques: { nom: 'HDD', sante: 'Unhealthy' }, volumes: [] });
    expect(s.disques).toHaveLength(1);
    expect(codes(s)).toEqual(['DISQUE_DEFAILLANT']);
  });

  it('classe chaque panne au bon niveau', () => {
    const s = bonne();
    s.disques[0]!.predictionPanne = true;
    s.disques.push({ ...s.disques[0]!, nom: 'SSD 2', predictionPanne: false, usurePourcent: 95 });
    s.volumes[0] = { lettre: 'C:', tailleGo: 500, libreGo: 4 };
    s.batterie = { capaciteConcueMwh: 50000, capacitePleineMwh: 20000 };
    s.temperatureC = 95;
    s.plantages7j = 2;
    s.arretsBrutaux7j = 3;
    s.erreursMemoire7j = 1;
    const alertes = calculerAlertes(s);
    expect(Object.fromEntries(alertes.map((a) => [a.code, a.niveau]))).toEqual({
      DISQUE_DEFAILLANT: 'PANNE',
      DISQUE_USE: 'ATTENTION',
      DISQUE_PLEIN: 'ATTENTION',
      BATTERIE_USEE: 'ATTENTION',
      SURCHAUFFE: 'ATTENTION',
      PLANTAGES: 'PANNE',
      ARRETS_BRUTAUX: 'ATTENTION',
      MEMOIRE_DEFAILLANTE: 'PANNE',
    });
    expect(etatGlobal(alertes)).toBe('PANNE');
  });

  it('reste sous les seuils sans fausse alerte', () => {
    const s = bonne();
    s.volumes[0] = { lettre: 'D:', tailleGo: 4000, libreGo: 150 }; // 3,75 % mais 150 Go libres
    s.batterie = { capaciteConcueMwh: 50000, capacitePleineMwh: 26000 };
    s.plantages7j = 1;
    s.arretsBrutaux7j = 2;
    expect(codes(s)).toEqual([]);
  });

  it('borne les valeurs aberrantes', () => {
    const s = normaliserSante({
      disques: Array.from({ length: 40 }, () => ({ nom: 'x'.repeat(500), usurePourcent: 900 })),
      plantages7j: -5,
      temperatureC: 'chaud',
    });
    expect(s.disques).toHaveLength(16);
    expect(s.disques[0]!.nom).toHaveLength(100);
    expect(s.disques[0]!.usurePourcent).toBe(100);
    expect(s.plantages7j).toBe(0);
    expect(s.temperatureC).toBeNull();
  });
});
