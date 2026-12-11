import { Inject, Injectable, Logger } from '@nestjs/common';
import { ErreurMetier } from '@sigp/shared-kernel';

import { JETON_CONFIGURATION, type Configuration } from '../configuration.js';
import type { Acteur } from '../identite/acteur.js';
import { KeycloakAdminService } from './keycloak-admin.service.js';

const DUREE_CACHE_MS = 5 * 60 * 1000;

/**
 * SEC-01 (F-ADM-01, US-001) : un compte au profil sensible, ou marqué mfa_force, doit avoir
 * enrôlé un second facteur TOTP. Sinon l'API refuse l'accès et Keycloak impose l'enrôlement
 * (action requise CONFIGURE_TOTP) à la connexion suivante ; une fois enrôlé, le parcours de
 * connexion Keycloak demande le code à chaque connexion.
 */
@Injectable()
export class DoubleAuthentificationService {
  private readonly journal = new Logger('DoubleAuthentification');
  private readonly cache = new Map<string, { ok: boolean; expire: number }>();

  constructor(
    @Inject(JETON_CONFIGURATION) private readonly configuration: Configuration,
    @Inject(KeycloakAdminService) private readonly keycloak: KeycloakAdminService,
  ) {}

  async verifier(acteur: Acteur): Promise<void> {
    if (!this.configuration.mfaProfilsSensibles || !acteur.mfaExigee) return;
    const enCache = this.cache.get(acteur.identifiant);
    if (enCache && enCache.expire > Date.now() && enCache.ok) return;
    let ok: boolean;
    try {
      ok = await this.keycloak.aOtpConfigure(acteur.identifiant);
    } catch (erreur) {
      // Keycloak injoignable : on ne bloque pas l'accès sur une panne d'annuaire (journalisé).
      this.journal.warn(
        `Contrôle du second facteur impossible pour ${acteur.identifiant} : ${String(erreur)}`,
      );
      return;
    }
    this.cache.set(acteur.identifiant, { ok, expire: Date.now() + DUREE_CACHE_MS });
    if (ok) return;
    await this.keycloak.exigerConfigurationOtp(acteur.identifiant).catch(() => undefined);
    throw new ErreurMetier(
      'DOUBLE_AUTHENTIFICATION_REQUISE',
      'Votre profil exige la double authentification : déconnectez-vous puis reconnectez-vous pour enregistrer votre application d’authentification (code à 6 chiffres).',
      { regle: 'F-ADM-01' },
    );
  }
}
