import { describe, expect, it } from 'vitest';

import { ecritureAutoriseeEnLectureSeule, etatAbonnement } from '../socle/abonnement-etat.js';
import {
  prixPaquetsJusquAEcheance,
  calculerMontants,
  estMoyenPaiement,
  lireTransaction,
  periodeFacturee,
  signatureValide,
  signerCorps,
} from './facturation.js';
import { lireConfigurationJeko, SECRET_SIMULATION } from './jeko.client.js';

describe('facturation SaaS', () => {
  it('facture les paquets achetés en cours de période au prorata des jours restants', () => {
    // Période du 1er au 31 mars (échéance 1er avril) : achat le 16 mars → 16 jours sur 31.
    expect(
      prixPaquetsJusquAEcheance(2, 3100, 'MENSUELLE', '2026-04-01', new Date('2026-03-16T10:00:00Z')),
    ).toBe(3200);
    // Le jour de l'échéance : rien à payer (le paquet sera compris dans le prochain paiement).
    expect(
      prixPaquetsJusquAEcheance(1, 1000, 'MENSUELLE', '2026-04-01', new Date('2026-04-01T08:00:00Z')),
    ).toBe(0);
    // Annuel : moitié d'année environ.
    expect(
      prixPaquetsJusquAEcheance(1, 36500, 'ANNUELLE', '2027-01-01', new Date('2026-07-02T00:00:00Z')),
    ).toBe(18300);
    // Échéance à deux mois (période payée d'avance) : un mois entier + 30 jours sur 31.
    expect(
      prixPaquetsJusquAEcheance(100, 25, 'MENSUELLE', '2027-02-21', new Date('2026-12-22T09:00:00Z')),
    ).toBe(4919);
  });

  it('calcule HT / TVA / TTC en FCFA entiers', () => {
    expect(calculerMontants(149000, 18)).toEqual({ ht: 149000, tva: 26820, ttc: 175820 });
    expect(calculerMontants(49000, 19)).toEqual({ ht: 49000, tva: 9310, ttc: 58310 });
    expect(calculerMontants(1490000, 18).ttc).toBe(1758200);
    expect(() => calculerMontants(10.5, 18)).toThrow();
  });

  it('démarre la période à la fin de la couverture en cours, sinon aujourd’hui', () => {
    const maintenant = new Date('2026-12-10T10:00:00Z');
    // Essai jusqu'au 24/12 : les jours d'essai ne sont pas perdus.
    expect(periodeFacturee(new Date('2026-12-24'), 'MENSUELLE', maintenant)).toEqual({
      debut: '2026-12-24',
      fin: '2027-01-23',
    });
    expect(periodeFacturee(new Date('2026-12-24'), 'ANNUELLE', maintenant)).toEqual({
      debut: '2026-12-24',
      fin: '2027-12-23',
    });
    // Couverture échue : on repart d'aujourd'hui.
    expect(periodeFacturee(new Date('2026-11-01'), 'MENSUELLE', maintenant).debut).toBe('2026-12-10');
    expect(periodeFacturee(null, 'MENSUELLE', maintenant).debut).toBe('2026-12-10');
    // 31 janvier + 1 mois : pas de débordement sur mars.
    expect(periodeFacturee(null, 'MENSUELLE', new Date('2027-01-31T08:00:00Z'))).toEqual({
      debut: '2027-01-31',
      fin: '2027-02-27',
    });
  });

  it('vérifie la signature HMAC-SHA256 hexadécimale du webhook Jèko', () => {
    const corps = Buffer.from('{"id":"t1","status":"success"}');
    const sig = signerCorps(corps, 'secret');
    expect(sig).toMatch(/^[0-9a-f]{64}$/);
    expect(signatureValide(corps, 'secret', sig)).toBe(true);
    expect(signatureValide(corps, 'secret', sig.toUpperCase())).toBe(true);
    expect(signatureValide(Buffer.from('{"id":"t1","status":"success" }'), 'secret', sig)).toBe(false);
    expect(signatureValide(corps, 'autre', sig)).toBe(false);
    expect(signatureValide(corps, 'secret', undefined)).toBe(false);
    expect(signatureValide(corps, '', sig)).toBe(false);
  });

  it('lit les champs utiles de TRANSACTION_COMPLETED', () => {
    expect(
      lireTransaction({
        id: 'txn_1',
        status: 'success',
        fees: 100,
        transactionDetails: { id: 'pr_1', reference: 'SIGP-ABC' },
      }),
    ).toEqual({
      transactionId: 'txn_1',
      statut: 'success',
      reference: 'SIGP-ABC',
      demandeId: 'pr_1',
      frais: 100,
    });
    expect(lireTransaction(null).reference).toBeNull();
  });

  it('n’accepte que les moyens Jèko ouverts', () => {
    expect(estMoyenPaiement('wave')).toBe(true);
    expect(estMoyenPaiement('djamo')).toBe(true);
    expect(estMoyenPaiement('pi')).toBe(false);
    expect(estMoyenPaiement('carte')).toBe(false);
  });

  it('interdit le mode simulation en production', () => {
    expect(lireConfigurationJeko({ NODE_ENV: 'development' }).secretWebhook).toBe(SECRET_SIMULATION);
    expect(() => lireConfigurationJeko({ NODE_ENV: 'production' })).toThrow(/interdit en production/);
    const prod = lireConfigurationJeko({
      NODE_ENV: 'production',
      SAAS_PAIEMENT_MODE: 'JEKO',
      JEKO_WEBHOOK_SECRET: 'whsec',
    });
    expect(prod).toMatchObject({ mode: 'JEKO', secretWebhook: 'whsec', urlApi: 'https://api.jeko.africa' });
  });

  it('autorise la simulation en production uniquement avec SAAS_SIMULATION_FORCEE', () => {
    expect(() => lireConfigurationJeko({ NODE_ENV: 'production', SAAS_PAIEMENT_MODE: 'SIMULATION' })).toThrow(
      /interdit en production/,
    );
    const demo = lireConfigurationJeko({
      NODE_ENV: 'production',
      SAAS_PAIEMENT_MODE: 'SIMULATION',
      SAAS_SIMULATION_FORCEE: 'true',
    });
    expect(demo).toMatchObject({ mode: 'SIMULATION', secretWebhook: SECRET_SIMULATION });
  });
});

describe('état d’abonnement', () => {
  const maintenant = new Date('2026-12-10T12:00:00Z');

  it('essai en cours puis expiré (lecture seule)', () => {
    expect(
      etatAbonnement(
        { statut: 'ESSAI', fin_essai_le: '2026-12-24T11:00:00Z', prochaine_echeance: null },
        maintenant,
      ),
    ).toEqual({
      etat: 'ESSAI',
      lectureSeule: false,
      joursRestants: 14,
      finPrevue: null,
    });
    expect(
      etatAbonnement(
        { statut: 'ESSAI', fin_essai_le: '2026-12-09T11:00:00Z', prochaine_echeance: null },
        maintenant,
      ),
    ).toMatchObject({ etat: 'ESSAI_EXPIRE', lectureSeule: true });
  });

  it('actif, à renouveler pendant 7 jours de grâce, puis impayé', () => {
    const etat = (echeance: string) =>
      etatAbonnement({ statut: 'ACTIF', fin_essai_le: null, prochaine_echeance: echeance }, maintenant);
    expect(etat('2027-01-10')).toMatchObject({ etat: 'ACTIF', lectureSeule: false });
    expect(etat('2026-12-05')).toMatchObject({ etat: 'A_RENOUVELER', lectureSeule: false });
    expect(etat('2026-12-01')).toMatchObject({ etat: 'IMPAYE', lectureSeule: true });
  });

  it('suspendu ou résilié : lecture seule', () => {
    expect(
      etatAbonnement({ statut: 'SUSPENDU', fin_essai_le: null, prochaine_echeance: null }).lectureSeule,
    ).toBe(true);
    expect(
      etatAbonnement({ statut: 'RESILIE', fin_essai_le: null, prochaine_echeance: null }).lectureSeule,
    ).toBe(true);
  });

  it('résiliation programmée : reste modifiable jusqu’à l’effet, puis bascule en RESILIE', () => {
    const base = { statut: 'ACTIF', fin_essai_le: null, prochaine_echeance: '2026-12-20' } as const;
    // Résiliation demandée, à effet dans le futur : l'espace reste pleinement utilisable.
    expect(etatAbonnement({ ...base, fin_prevue_le: '2026-12-20' }, maintenant)).toEqual({
      etat: 'ACTIF',
      lectureSeule: false,
      joursRestants: 10,
      finPrevue: '2026-12-20',
    });
    // Date d'effet atteinte : résilié, quel que soit le statut stocké en base.
    expect(etatAbonnement({ ...base, fin_prevue_le: '2026-12-01' }, maintenant)).toMatchObject({
      etat: 'RESILIE',
      lectureSeule: true,
      finPrevue: '2026-12-01',
    });
    // Sans résiliation en cours : finPrevue reste nul.
    expect(etatAbonnement(base, maintenant).finPrevue).toBeNull();
  });

  it('laisse payer et se déconnecter en lecture seule', () => {
    expect(ecritureAutoriseeEnLectureSeule('/api/v1/abonnement/paiements')).toBe(true);
    expect(ecritureAutoriseeEnLectureSeule('/auth/deconnexion')).toBe(true);
    expect(ecritureAutoriseeEnLectureSeule('/api/v1/biens')).toBe(false);
  });
});
