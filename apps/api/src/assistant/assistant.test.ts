import { describe, expect, it } from 'vitest';

import { contexteQuestion, periodeDu, quotaPour } from './assistant.service.js';

describe('assistant d’aide', () => {
  it('applique les quotas de l’offre', () => {
    expect(quotaPour({ statut: 'ESSAI', offre: 'PROFESSIONNEL' })).toEqual({ limite: 20, parJour: true });
    expect(quotaPour({ statut: 'ACTIF', offre: 'PARTICULIER' })).toEqual({ limite: 30, parJour: false });
    expect(quotaPour({ statut: 'ACTIF', offre: 'ENTREPRISE' })).toEqual({ limite: 300, parJour: false });
    expect(quotaPour({ statut: null, offre: null })).toEqual({ limite: 300, parJour: false });
  });

  it('compte par jour pendant l’essai, par mois ensuite', () => {
    const d = new Date('2026-12-22T23:30:00Z');
    expect(periodeDu(d, true)).toBe('2026-12-22');
    expect(periodeDu(d, false)).toBe('2026-12');
  });

  it('n’envoie que la structure de l’application', () => {
    const c = contexteQuestion({
      page: { vue: 'campagnes', titre: 'Inventaires' },
      pages: [{ vue: 'affecter-bien', titre: 'Affecter un bien' }],
      profils: ['GESTIONNAIRE_PATRIMOINE'],
      offre: 'Professionnel',
      essai: true,
      validationSimple: false,
    });
    expect(c).toContain('Page ouverte : « Inventaires » [campagnes]');
    expect(c).toContain('Rôle : Gestionnaire');
    expect(c).toContain('(essai gratuit en cours)');
    expect(c).toContain('- affecter-bien : Affecter un bien');
    expect(c).toContain('contrôlée');
  });
});
