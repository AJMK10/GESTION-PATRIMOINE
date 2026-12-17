import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import * as client from 'openid-client';

import { JETON_CONFIGURATION, type Configuration } from '../configuration.js';

export interface DemandeDeConnexion {
  url: URL;
  state: string;
  verificateur: string;
}

/** Client OIDC confidentiel du BFF (ADR-005) : Authorization Code + PKCE, jetons jamais exposés au navigateur. */
export interface IdentiteConnectee {
  identifiant: string;
  /** Adresse prouvée par le fournisseur d'identité ; null si elle n'est pas vérifiée. */
  emailVerifie: string | null;
  prenom: string;
  nom: string;
  jetonRafraichissement?: string;
}

export function emailVerifie(claims: Record<string, unknown> | undefined): string | null {
  return claims?.['email_verified'] === true && typeof claims['email'] === 'string' ? claims['email'] : null;
}

const texte = (v: unknown): string => (typeof v === 'string' ? v : '');

@Injectable()
export class OidcService implements OnModuleInit {
  private configuration!: client.Configuration;

  constructor(@Inject(JETON_CONFIGURATION) private readonly configurationSigp: Configuration) {}

  async onModuleInit(): Promise<void> {
    // HTTP uniquement en développement : le fournisseur d'identité de production est en HTTPS (ADR-005).
    const autoriserHttp = this.configurationSigp.oidc.emetteur.startsWith('http://');
    // Plusieurs tentatives : sur Render (plan gratuit), Keycloak se met en veille après inactivité
    // et son réveil (démarrage JVM complet) peut dépasser les 30 s de découverte OIDC par défaut —
    // sans ça, l'API entière plantait au lieu d'attendre que Keycloak soit prêt.
    const tentativesMax = 5;
    for (let tentative = 1; tentative <= tentativesMax; tentative++) {
      try {
        this.configuration = await client.discovery(
          new URL(this.configurationSigp.oidc.emetteur),
          this.configurationSigp.oidc.clientId,
          this.configurationSigp.oidc.secret,
          undefined,
          {
            timeout: 60,
            ...(autoriserHttp ? { execute: [client.allowInsecureRequests] } : {}),
          },
        );
        return;
      } catch (erreur) {
        if (tentative === tentativesMax) throw erreur;
        await new Promise((resoudre) => setTimeout(resoudre, tentative * 10_000));
      }
    }
  }

  async preparerConnexion(
    options: { forcerFormulaire?: boolean; fournisseur?: string } = {},
  ): Promise<DemandeDeConnexion> {
    const state = client.randomState();
    const verificateur = client.randomPKCECodeVerifier();
    const defi = await client.calculatePKCECodeChallenge(verificateur);
    const url = client.buildAuthorizationUrl(this.configuration, {
      redirect_uri: this.configurationSigp.oidc.uriRappel,
      scope: 'openid',
      state,
      code_challenge: defi,
      code_challenge_method: 'S256',
      ...(options.forcerFormulaire ? { prompt: 'login' } : {}),
      // Keycloak ouvre directement la page du fournisseur, sans passer par son formulaire.
      ...(options.fournisseur ? { kc_idp_hint: options.fournisseur } : {}),
    });
    return { url, state, verificateur };
  }

  /** Échange le code et renvoie l'identité : identifiant (preferred_username) et e-mail s'il est vérifié. */
  async terminerConnexion(urlRappel: URL, verificateur: string, state: string): Promise<IdentiteConnectee> {
    const jetons = await client.authorizationCodeGrant(this.configuration, urlRappel, {
      pkceCodeVerifier: verificateur,
      expectedState: state,
    });
    const claims = jetons.claims();
    const identifiant = claims?.['preferred_username'];
    if (typeof identifiant !== 'string') {
      throw new Error('Jeton sans preferred_username.');
    }
    return {
      identifiant,
      emailVerifie: emailVerifie(claims),
      prenom: texte(claims?.['given_name']),
      nom: texte(claims?.['family_name']),
      ...(jetons.refresh_token ? { jetonRafraichissement: jetons.refresh_token } : {}),
    };
  }

  /** Ferme la session du fournisseur d'identité, pour pouvoir se connecter avec un autre compte. */
  async fermerSession(jetonRafraichissement: string): Promise<void> {
    const { emetteur, clientId, secret } = this.configurationSigp.oidc;
    await fetch(`${emetteur}/protocol/openid-connect/logout`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: secret,
        refresh_token: jetonRafraichissement,
      }),
    });
  }
}
