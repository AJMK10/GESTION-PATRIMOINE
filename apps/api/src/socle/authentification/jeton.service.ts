import { createHash } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import { createRemoteJWKSet, jwtVerify } from 'jose';

import { JETON_CONFIGURATION, type Configuration } from '../configuration.js';
import { emailVerifie } from './oidc.service.js';

export interface JetonVerifie {
  identifiant: string;
  emailVerifie: string | null;
  /** Clé de dédoublonnage : `jti` du jeton, ou son empreinte s'il n'en a pas. */
  cle: string;
  /** Durée pendant laquelle une nouvelle présentation ne retrace pas la connexion. */
  dureeSecondes: number;
}

/**
 * Vérifie les jetons d'accès présentés directement (application mobile, ADR-005) :
 * signature sur les clés publiées par le fournisseur d'identité, émetteur contrôlé.
 */
@Injectable()
export class JetonService {
  private readonly cles: ReturnType<typeof createRemoteJWKSet>;
  private readonly emetteur: string;
  private readonly audience: string;
  private readonly clientId: string;
  private readonly clientMobile: string;

  constructor(@Inject(JETON_CONFIGURATION) configuration: Configuration) {
    this.emetteur = configuration.oidc.emetteur;
    // Chaîne vide = ne pas exiger `aud` (certains clients Keycloak n'émettent pas d'audience).
    const aud = process.env['OIDC_AUDIENCE'];
    this.audience = aud === undefined ? 'account' : aud.trim();
    this.clientId = configuration.oidc.clientId;
    // Client utilisé par l'application mobile ; sans lui, elle serait refusée juste après la connexion.
    this.clientMobile = (process.env['OIDC_MOBILE_CLIENT_ID'] ?? 'sigp-test').trim();
    this.cles = createRemoteJWKSet(new URL(`${this.emetteur}/protocol/openid-connect/certs`));
  }

  async verifier(jeton: string): Promise<JetonVerifie | null> {
    try {
      const { payload } = await jwtVerify(jeton, this.cles, {
        issuer: this.emetteur,
        ...(this.audience ? { audience: this.audience } : {}),
      });
      if (typeof payload['preferred_username'] !== 'string') return null;
      // Rejeter les jetons émis pour un autre client du même realm (azp / client_id).
      const azp = typeof payload['azp'] === 'string' ? payload['azp'] : null;
      const clientsAutorises = new Set([this.clientId, this.clientMobile].filter(Boolean) as string[]);
      if (azp && clientsAutorises.size > 0 && !clientsAutorises.has(azp)) {
        return null;
      }
      const reste = typeof payload.exp === 'number' ? payload.exp - Math.floor(Date.now() / 1000) : 600;
      return {
        identifiant: payload['preferred_username'],
        emailVerifie: emailVerifie(payload),
        cle: typeof payload.jti === 'string' ? payload.jti : createHash('sha256').update(jeton).digest('hex'),
        dureeSecondes: Math.max(60, reste),
      };
    } catch {
      return null;
    }
  }
}
