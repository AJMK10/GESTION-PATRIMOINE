import { describe, expect, it } from 'vitest';
import { ErreurMetier } from '@sigp/shared-kernel';

import { checklistBornee, nombre, parmi } from '../src/referentiel/http.js';
import { verifierSignatureTelechargement } from '../src/socle/documents/documents.service.js';
import { createHmac } from 'node:crypto';

describe('parmi (enums OT)', () => {
  const TYPES = ['CORRECTIF', 'PREVENTIF', 'CONFORMITE', 'AMELIORATION'] as const;

  it('accepte une valeur autorisée', () => {
    expect(parmi('PREVENTIF', 'typeOt', TYPES)).toBe('PREVENTIF');
  });

  it('refuse une valeur hors liste', () => {
    expect(() => parmi('PIRATE', 'typeOt', TYPES)).toThrow(ErreurMetier);
  });
});

describe('nombre (finite)', () => {
  it('accepte un nombre fini borné', () => {
    expect(nombre(12.5, 'montant', 0, 100)).toBe(12.5);
  });

  it('refuse NaN / Infinity', () => {
    expect(() => nombre(Number.NaN, 'x')).toThrow(ErreurMetier);
    expect(() => nombre(Number.POSITIVE_INFINITY, 'x')).toThrow(ErreurMetier);
  });
});

describe('checklistBornee', () => {
  it('accepte une checklist courte de chaînes', () => {
    expect(checklistBornee(['a', 'b'], 'checklist')).toEqual(['a', 'b']);
  });

  it('refuse plus de 50 éléments', () => {
    expect(() =>
      checklistBornee(
        Array.from({ length: 51 }, (_, i) => String(i)),
        'c',
      ),
    ).toThrow(ErreurMetier);
  });
});

describe('verifierSignatureTelechargement', () => {
  const id = '11111111-1111-1111-1111-111111111111';

  it('accepte une signature HMAC valide non expirée', () => {
    const exp = Math.floor(Date.now() / 1000) + 300;
    const secret =
      process.env['SIGP_TELECHARGEMENT_SECRET'] ??
      process.env['OIDC_CLIENT_SECRET'] ??
      'sigp-dev-telechargement';
    const sig = createHmac('sha256', secret).update(`${id}.${exp}`).digest('base64url');
    expect(() => verifierSignatureTelechargement(id, String(exp), sig)).not.toThrow();
  });

  it('refuse une signature expirée', () => {
    const exp = Math.floor(Date.now() / 1000) - 10;
    const secret =
      process.env['SIGP_TELECHARGEMENT_SECRET'] ??
      process.env['OIDC_CLIENT_SECRET'] ??
      'sigp-dev-telechargement';
    const sig = createHmac('sha256', secret).update(`${id}.${exp}`).digest('base64url');
    expect(() => verifierSignatureTelechargement(id, String(exp), sig)).toThrow(ErreurMetier);
  });

  it('refuse une signature altérée', () => {
    const exp = Math.floor(Date.now() / 1000) + 300;
    expect(() => verifierSignatureTelechargement(id, String(exp), 'pas-bon')).toThrow(ErreurMetier);
  });
});
