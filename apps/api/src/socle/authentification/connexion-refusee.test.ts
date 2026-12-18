import { describe, expect, it } from 'vitest';

import { emailVerifie } from './oidc.service.js';
import { pageConnexionRefusee } from './page-connexion-refusee.js';

describe('connexion sans espace SIGP', () => {
  it('ne retient que l’e-mail vérifié par le fournisseur d’identité', () => {
    expect(emailVerifie({ email: 'a@b.ci', email_verified: true })).toBe('a@b.ci');
    expect(emailVerifie({ email: 'a@b.ci', email_verified: false })).toBeNull();
    expect(emailVerifie({ email: 'a@b.ci' })).toBeNull();
    expect(emailVerifie(undefined)).toBeNull();
  });

  it('propose de créer un espace et échappe le nom du compte', () => {
    const page = pageConnexionRefusee({ type: 'SANS_ESPACE', compte: '<b>x</b>' }, 'https://site');
    expect(page).toContain('https://site/#/inscription');
    expect(page).not.toContain('<b>x</b>');
  });

  it('propose de se reconnecter quand la page a expiré', () => {
    const page = pageConnexionRefusee({ type: 'EXPIREE' }, 'https://site');
    expect(page).toContain('/auth/connexion?force=1');
    expect(page).not.toContain('Créer mon espace');
  });
});

describe('compte suspendu', () => {
  it('le dit clairement, sans proposer de créer un autre espace', () => {
    const page = pageConnexionRefusee({ type: 'SUSPENDU' }, 'https://site');
    expect(page).toContain('Votre compte est suspendu');
    expect(page).not.toContain('Créer mon espace');
    expect(page).toContain('href="https://site"');
  });
});
