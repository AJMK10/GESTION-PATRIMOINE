import { describe, expect, it } from 'vitest';

import {
  calculerAlertesInventaire,
  detecterChangements,
  normaliserInventaire,
  typeMateriel,
} from './inventaire-poste.js';

const GO = 1024 ** 3;

/** Inventaire tel que l'envoie l'agent (PowerShell : tailles en octets, dates du registre). */
const brut = (autre: Record<string, unknown> = {}) => ({
  materiel: {
    typeBoitier: 10,
    processeurs: { nom: ' Intel(R) Core(TM) i5-1235U ', coeurs: 10, threads: 12, frequenceMhz: 1300 },
    memoire: {
      totaleOctets: 16 * GO,
      emplacements: 2,
      barrettes: [
        { capaciteOctets: 8 * GO, emplacement: 'DIMM A', numeroSerie: 'AB12CD34' },
        { capaciteOctets: 8 * GO, emplacement: 'DIMM B', numeroSerie: 'EF56GH78' },
      ],
    },
    disques: [{ nom: 'NVMe 512', type: 'SSD', tailleOctets: 512 * GO, numeroSerie: 'S4EV.', bus: 'NVMe' }],
    ecrans: [{ fabricant: 'DEL', modele: 'P2422H', numeroSerie: 'CN0ABC123', annee: 2023 }],
    reseau: [
      { nom: 'Wi-Fi', mac: '10-e1-8e-8e-ba-28' },
      { nom: 'Wi-Fi (doublon)', mac: '10-E1-8E-8E-BA-28' },
    ],
  },
  systeme: { nom: 'Microsoft Windows 11 Professionnel', version: '10.0.26100', build: 26100, active: true },
  securite: {
    antivirus: [{ nom: 'Windows Defender', actif: true, aJour: true }],
    pareFeuActif: true,
    derniereMiseAJourLe: '2026-12-10',
  },
  logiciels: [
    { nom: 'Microsoft Office', version: '16.0', editeur: 'Microsoft', installeLe: '20260115' },
    { nom: 'microsoft office', version: '16.0' },
    { nom: '7-Zip', version: '24.08' },
  ],
  ...autre,
});

const LE_28_DECEMBRE = new Date('2026-12-28T10:00:00Z');

describe('inventaire complet envoyé par l’agent SIGP', () => {
  it('normalise le matériel, les logiciels et la sécurité', () => {
    const inv = normaliserInventaire(brut());
    expect(inv.materiel.type).toBe('PORTABLE');
    expect(inv.materiel.processeurs[0]!.nom).toBe('Intel(R) Core(TM) i5-1235U');
    expect(inv.materiel.memoire.totaleGo).toBe(16);
    expect(inv.materiel.disques[0]).toMatchObject({ tailleGo: 512, numeroSerie: 'S4EV' });
    expect(inv.materiel.reseau).toEqual([{ nom: 'Wi-Fi', mac: '10:E1:8E:8E:BA:28', vitesseMbps: null }]);
    expect(inv.logiciels.map((l) => l.nom)).toEqual(['7-Zip', 'Microsoft Office']);
    expect(inv.logiciels[1]!.installeLe).toBe('2026-01-15');
    expect(calculerAlertesInventaire(inv, [], LE_28_DECEMBRE)).toEqual([]);
  });

  it('refuse un inventaire vide et borne les listes', () => {
    expect(() => normaliserInventaire({ materiel: {}, systeme: {} })).toThrow();
    const inv = normaliserInventaire(
      brut({ logiciels: Array.from({ length: 3000 }, (_, i) => ({ nom: `Logiciel ${i}` })) }),
    );
    expect(inv.logiciels).toHaveLength(1500);
  });

  it('reconnaît le type de machine', () => {
    expect(typeMateriel(3)).toBe('FIXE');
    expect(typeMateriel(13)).toBe('TOUT_EN_UN');
    expect(typeMateriel(23)).toBe('SERVEUR');
    expect(typeMateriel(null)).toBeNull();
  });

  it('signale l’état logiciel et la sécurité', () => {
    const inv = normaliserInventaire(
      brut({
        systeme: {
          nom: 'Microsoft Windows 10 Professionnel',
          version: '10.0.19045',
          build: 19045,
          active: false,
        },
        securite: {
          antivirus: [{ nom: 'Windows Defender', actif: false, aJour: true }],
          pareFeuActif: false,
          derniereMiseAJourLe: '2026-09-01',
        },
      }),
    );
    const codes = calculerAlertesInventaire(inv, [], LE_28_DECEMBRE).map((a) => a.code);
    expect(codes).toEqual([
      'ANTIVIRUS_ABSENT',
      'PARE_FEU_INACTIF',
      'WINDOWS_NON_ACTIVE',
      'MISES_A_JOUR_ABSENTES',
      'SYSTEME_NON_SUIVI',
    ]);
    // Antivirus actif mais périmé ; serveur Windows : pas d'alerte de fin de suivi.
    const serveur = normaliserInventaire(
      brut({
        systeme: { nom: 'Microsoft Windows Server 2019 Standard', build: 17763 },
        securite: { antivirus: [{ nom: 'ESET', actif: true, aJour: false }] },
      }),
    );
    expect(calculerAlertesInventaire(serveur, [], LE_28_DECEMBRE).map((a) => a.code)).toEqual([
      'ANTIVIRUS_PERIME',
    ]);
    // Antivirus inconnu (Windows ne le renseigne pas) : pas d'alerte.
    const inconnu = normaliserInventaire(brut({ securite: { antivirus: null } }));
    expect(calculerAlertesInventaire(inconnu, [], LE_28_DECEMBRE)).toEqual([]);
  });

  it('détecte les pièces retirées et les logiciels installés', () => {
    const avant = normaliserInventaire(brut());
    const apres = normaliserInventaire(
      brut({
        materiel: {
          ...brut().materiel,
          memoire: {
            totaleOctets: 8 * GO,
            barrettes: [{ capaciteOctets: 8 * GO, emplacement: 'DIMM A', numeroSerie: 'AB12CD34' }],
          },
          disques: [{ nom: 'SSD 1 To', type: 'SSD', tailleOctets: 1024 * GO, numeroSerie: 'XYZ999' }],
          ecrans: [],
        },
        logiciels: [
          { nom: 'Microsoft Office', version: '16.0' },
          { nom: 'AnyDesk', version: '9.0' },
        ],
      }),
    );
    expect(detecterChangements(null, apres)).toEqual([]);
    const changements = detecterChangements(avant, apres);
    expect(changements.map((c) => `${c.categorie} ${c.nature}`)).toEqual([
      'MEMOIRE RETRAIT',
      'DISQUE RETRAIT',
      'DISQUE AJOUT',
      'ECRAN RETRAIT',
      'LOGICIEL RETRAIT',
      'LOGICIEL AJOUT',
    ]);
    expect(changements[0]!.description).toBe('Barrette mémoire de 8 Go (DIMM B) retirée');
    expect(changements.at(-1)!.description).toBe('« AnyDesk 9.0 » installé');
    const alertes = calculerAlertesInventaire(apres, changements, LE_28_DECEMBRE);
    expect(alertes.map((a) => a.code)).toEqual(['MATERIEL_MODIFIE']);
    expect(alertes[0]!.message).toContain('barrette mémoire de 8 Go (DIMM B) retirée');
    expect(alertes[0]!.message).not.toContain('Écran'); // un écran débranché n'est pas une alerte
  });
});
