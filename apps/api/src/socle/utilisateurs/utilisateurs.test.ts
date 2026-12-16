import { describe, expect, it } from 'vitest';

import { messageDoublonCompte } from './utilisateurs.service.js';

describe('messageDoublonCompte', () => {
  it('désigne le champ en double', () => {
    expect(messageDoublonCompte('ux_utilisateur_email')).toContain('adresse e-mail');
    expect(messageDoublonCompte('ux_utilisateur_identifiant_externe')).toContain('identifiant');
    expect(messageDoublonCompte('ux_utilisateur_agent')).toContain('agent');
    expect(messageDoublonCompte(undefined)).toContain('existe déjà');
  });
});
