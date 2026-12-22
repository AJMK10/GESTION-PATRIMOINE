import { describe, expect, it } from 'vitest';

import {
  codeDepuisScan,
  jetonDepuisTexte,
  lienSignalementBien,
  lienSignalementOrganisation,
} from './lien-signalement.js';

const JETON = '420131ae43344460bbb0a98f293413e6';

describe('liens de signalement sans compte', () => {
  it("construit le lien d'une étiquette avec la clé et le code", () => {
    expect(lienSignalementBien('https://m.sigp.ci/', JETON, 'BUR 0042/A')).toBe(
      `https://m.sigp.ci/signaler/${JETON}?c=BUR%200042%2FA`,
    );
    expect(lienSignalementOrganisation('https://m.sigp.ci', JETON)).toBe(
      `https://m.sigp.ci/signaler/${JETON}`,
    );
  });

  it("retrouve le code d'inventaire dans un lien ou garde le code brut", () => {
    expect(codeDepuisScan(lienSignalementBien('https://m.sigp.ci', JETON, 'BUR 0042/A'))).toBe('BUR 0042/A');
    expect(codeDepuisScan('  PILOTE-LAPTOP-2026-000001 ')).toBe('PILOTE-LAPTOP-2026-000001');
    expect(codeDepuisScan('https://exemple.ci/autre')).toBe('https://exemple.ci/autre');
  });

  it('extrait la clé du lien', () => {
    expect(jetonDepuisTexte(`https://m.sigp.ci/signaler/${JETON}?c=X`)).toBe(JETON);
    expect(jetonDepuisTexte(JETON.toUpperCase())).toBe(JETON);
    expect(jetonDepuisTexte('PILOTE-LAPTOP-2026-000001')).toBeNull();
  });
});
