import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';

import { JETON_CONFIGURATION, type Configuration } from '../configuration.js';
import { KeycloakAdminService } from './keycloak-admin.service.js';

/** Comptes extérieurs acceptés pour se connecter. Le code est aussi l'alias chez Keycloak. */
export const FOURNISSEURS = ['google', 'microsoft'] as const;
export type Fournisseur = (typeof FOURNISSEURS)[number];

export function estFournisseur(v: unknown): v is Fournisseur {
  return typeof v === 'string' && (FOURNISSEURS as readonly string[]).includes(v);
}

const PARCOURS_CODE = 'sigp-apres-fournisseur';
const SOUS_PARCOURS_CODE = 'sigp-code-si-configure';
const DUREE_CACHE_MS = 60_000;

/** Réglage Keycloak d'un fournisseur, ou null si ses deux clés ne sont pas renseignées. */
export function reglageFournisseur(
  fournisseur: Fournisseur,
  env: NodeJS.ProcessEnv = process.env,
): Record<string, unknown> | null {
  const prefixe = fournisseur.toUpperCase();
  const clientId = env[`${prefixe}_CLIENT_ID`]?.trim();
  const clientSecret = env[`${prefixe}_CLIENT_SECRET`]?.trim();
  if (!clientId || !clientSecret) return null;
  return {
    alias: fournisseur,
    providerId: fournisseur,
    displayName: fournisseur === 'google' ? 'Google' : 'Microsoft',
    enabled: true,
    // Google ne donne que des adresses vérifiées. Chez Microsoft, l'administrateur d'une entreprise
    // peut écrire n'importe quelle adresse sur un compte : Keycloak la fait donc confirmer par e-mail.
    trustEmail: fournisseur === 'google',
    storeToken: false,
    // Une adresse déjà connue de SIGP n'est reliée qu'après preuve (mot de passe ou e-mail).
    firstBrokerLoginFlowAlias: 'first broker login',
    postBrokerLoginFlowAlias: PARCOURS_CODE,
    config: { clientId, clientSecret, syncMode: 'IMPORT', prompt: 'select_account' },
  };
}

/**
 * Connexion par Google et Microsoft : au démarrage, l'API règle Keycloak à partir des variables
 * GOOGLE_CLIENT_ID/SECRET et MICROSOFT_CLIENT_ID/SECRET. Sans elles, rien n'est proposé.
 */
@Injectable()
export class FournisseursConnexionService implements OnApplicationBootstrap {
  private readonly journal = new Logger('FournisseursConnexion');
  private cache: { liste: Fournisseur[]; expire: number } | null = null;

  constructor(
    @Inject(JETON_CONFIGURATION) private readonly configuration: Configuration,
    @Inject(KeycloakAdminService) private readonly keycloak: KeycloakAdminService,
  ) {}

  onApplicationBootstrap(): void {
    const reglages = FOURNISSEURS.map((f) => reglageFournisseur(f)).filter((r) => r !== null);
    // Sans attendre : un Keycloak en train de démarrer ne doit pas retarder l'API.
    if (reglages.length > 0) void this.regler(reglages);
  }

  /** Fournisseurs réellement actifs chez Keycloak (boutons du site). */
  async disponibles(): Promise<Fournisseur[]> {
    if (this.cache && this.cache.expire > Date.now()) return this.cache.liste;
    let liste: Fournisseur[] = [];
    try {
      const r = await this.admin('GET', '/identity-provider/instances');
      const instances = (await r.json()) as { alias: string; enabled?: boolean }[];
      liste = FOURNISSEURS.filter((f) => instances.some((i) => i.alias === f && i.enabled));
    } catch (erreur) {
      this.journal.warn(`Liste des fournisseurs indisponible : ${String(erreur)}`);
    }
    this.cache = { liste, expire: Date.now() + DUREE_CACHE_MS };
    return liste;
  }

  private async regler(reglages: Record<string, unknown>[]): Promise<void> {
    for (let tentative = 1; tentative <= 5; tentative++) {
      try {
        await this.assurerParcoursCode();
        for (const reglage of reglages) {
          const chemin = `/identity-provider/instances/${String(reglage['alias'])}`;
          const existe = (await this.admin('GET', chemin, undefined, [404])).ok;
          if (existe) await this.admin('PUT', chemin, reglage);
          else await this.admin('POST', '/identity-provider/instances', reglage);
          this.journal.log(`Connexion par ${String(reglage['displayName'])} activée`);
        }
        this.cache = null;
        return;
      } catch (erreur) {
        this.journal.warn(`Réglage de Google/Microsoft impossible (essai ${tentative}) : ${String(erreur)}`);
        await new Promise((suite) => setTimeout(suite, tentative * 15_000).unref());
      }
    }
  }

  /**
   * SEC-01 : après Google ou Microsoft, Keycloak ne redemande pas le code à 6 chiffres. Ce parcours
   * le demande aux comptes qui en ont un ; sinon, passer par Google contournerait cette protection.
   */
  async assurerParcoursCode(): Promise<void> {
    const flux = (await (await this.admin('GET', '/authentication/flows')).json()) as {
      id: string;
      alias: string;
    }[];
    const existant = flux.find((f) => f.alias === PARCOURS_CODE);
    if (existant) {
      if (await this.parcoursComplet()) return;
      // Création interrompue : on repart de zéro plutôt que de laisser un contrôle inactif.
      await this.admin('DELETE', `/authentication/flows/${existant.id}`);
    }
    await this.admin('POST', '/authentication/flows', {
      alias: PARCOURS_CODE,
      description: 'Code à 6 chiffres après une connexion Google ou Microsoft',
      providerId: 'basic-flow',
      topLevel: true,
      builtIn: false,
    });
    // Sans cette étape, Keycloak refuse l'entrée à ceux qui n'ont pas de code (aucune étape réussie).
    await this.admin('POST', `/authentication/flows/${PARCOURS_CODE}/executions/execution`, {
      provider: 'allow-access-authenticator',
    });
    await this.admin('POST', `/authentication/flows/${PARCOURS_CODE}/executions/flow`, {
      alias: SOUS_PARCOURS_CODE,
      type: 'basic-flow',
      provider: 'registration-page-form',
      description: '',
    });
    for (const provider of ['conditional-user-configured', 'auth-otp-form']) {
      await this.admin('POST', `/authentication/flows/${SOUS_PARCOURS_CODE}/executions/execution`, {
        provider,
      });
    }
    for (const e of await this.etapes()) {
      await this.admin('PUT', `/authentication/flows/${PARCOURS_CODE}/executions`, {
        ...e,
        requirement: e.authenticationFlow ? 'CONDITIONAL' : 'REQUIRED',
      });
    }
    if (!(await this.parcoursComplet())) throw new Error('parcours du code à 6 chiffres incomplet');
  }

  private async etapes() {
    const r = await this.admin('GET', `/authentication/flows/${PARCOURS_CODE}/executions`);
    return (await r.json()) as { requirement: string; authenticationFlow?: boolean; providerId?: string }[];
  }

  private async parcoursComplet(): Promise<boolean> {
    const etapes = await this.etapes();
    return (
      etapes.some((e) => e.authenticationFlow && e.requirement === 'CONDITIONAL') &&
      ['allow-access-authenticator', 'conditional-user-configured', 'auth-otp-form'].every((p) =>
        etapes.some((e) => e.providerId === p && e.requirement === 'REQUIRED'),
      )
    );
  }

  private async admin(
    methode: string,
    chemin: string,
    corps?: unknown,
    statutsAcceptes: number[] = [],
  ): Promise<Response> {
    const { baseUrl, realm } = this.configuration.keycloakAdmin;
    const r = await fetch(`${baseUrl}/admin/realms/${realm}${chemin}`, {
      method: methode,
      headers: {
        authorization: `Bearer ${await this.keycloak.obtenirJeton()}`,
        'content-type': 'application/json',
      },
      ...(corps === undefined ? {} : { body: JSON.stringify(corps) }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!r.ok && !statutsAcceptes.includes(r.status)) {
      throw new Error(`Keycloak ${methode} ${chemin} : ${r.status} ${(await r.text()).slice(0, 150)}`);
    }
    return r;
  }
}
