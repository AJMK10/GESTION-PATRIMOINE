import { Inject, Injectable } from '@nestjs/common';
import { ErreurMetier } from '@sigp/shared-kernel';

import { JETON_CONFIGURATION, type Configuration } from '../configuration.js';

type JetonAdmin = { access_token: string; expires_at: number };

/** Ce que le support doit savoir d'un compte de connexion. */
export interface EtatCompteConnexion {
  id: string;
  emailVerifie: boolean;
  motDePasse: boolean;
  doubleAuthentification: boolean;
  /** Bloqué après trop de mots de passe faux, ou désactivé chez Keycloak. */
  bloque: boolean;
}

/** Administration Keycloak (dev) : créer un compte et poser le mot de passe à la première connexion. */
@Injectable()
export class KeycloakAdminService {
  private jeton: JetonAdmin | null = null;

  constructor(@Inject(JETON_CONFIGURATION) private readonly configuration: Configuration) {}

  async assurerUtilisateur(params: {
    identifiant: string;
    email: string;
    prenom?: string;
    nom?: string;
    /** false : Keycloak exige la vérification de l'adresse à la première connexion (inscription SaaS). */
    emailVerifie?: boolean;
  }): Promise<string> {
    const existant = await this.retrouver(params);
    if (existant) return existant;
    const jeton = await this.obtenirJeton();
    const { baseUrl, realm } = this.configuration.keycloakAdmin;
    const reponse = await fetch(`${baseUrl}/admin/realms/${realm}/users`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${jeton}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        username: params.identifiant,
        email: params.email,
        enabled: true,
        emailVerified: params.emailVerifie ?? true,
        firstName: params.prenom ?? '',
        lastName: params.nom ?? '',
        requiredActions: [],
      }),
    });
    if (reponse.status === 201 || reponse.status === 204) {
      const id = await this.trouverParIdentifiant(params.identifiant);
      if (!id) throw new ErreurMetier('ERREUR_INTERNE', 'Compte Keycloak créé mais introuvable.');
      return id;
    }
    if (reponse.status === 409) {
      const id = await this.retrouver(params);
      if (id) return id;
    }
    const detail = await reponse.text();
    throw new ErreurMetier(
      'ERREUR_INTERNE',
      `Impossible de créer le compte d’authentification (${reponse.status}). ${detail.slice(0, 200)}`,
    );
  }

  /** Compte prêt pour la 1ʳᵉ connexion : existe dans Keycloak sans mot de passe utilisable. */
  async preparerPremiereConnexion(params: {
    identifiant: string;
    email: string;
    prenom?: string;
    nom?: string;
  }): Promise<void> {
    const id = await this.assurerUtilisateur(params);
    const jeton = await this.obtenirJeton();
    const { baseUrl, realm } = this.configuration.keycloakAdmin;
    const creds = await fetch(`${baseUrl}/admin/realms/${realm}/users/${id}/credentials`, {
      headers: { authorization: `Bearer ${jeton}` },
    });
    if (!creds.ok) return;
    const liste = (await creds.json()) as { id?: string; type?: string }[];
    for (const cred of liste) {
      if (!cred.id || cred.type !== 'password') continue;
      await fetch(`${baseUrl}/admin/realms/${realm}/users/${id}/credentials/${cred.id}`, {
        method: 'DELETE',
        headers: { authorization: `Bearer ${jeton}` },
      });
    }
  }

  /** Inscription SaaS : compte créé (ou retrouvé) avec ses noms, puis mot de passe définitif. */
  async creerCompteAvecMotDePasse(params: {
    identifiant: string;
    email: string;
    prenom: string;
    nom: string;
    motDePasse: string;
  }): Promise<void> {
    // Adresse non vérifiée : le lien de vérification est envoyé par Keycloak à la 1ʳᵉ connexion.
    // Un compte déjà présent (sans espace SIGP) est repris, mais doit prouver à nouveau son adresse :
    // sinon une inscription suffirait à prendre le compte d'un autre.
    const id = await this.assurerUtilisateur({ ...params, emailVerifie: false });
    await this.exigerVerificationEmail(id);
    await this.poserMotDePasse(id, params.motDePasse);
  }

  async definirMotDePasse(id: string, motDePasse: string): Promise<void> {
    await this.poserMotDePasse(id, motDePasse);
  }

  private async exigerVerificationEmail(id: string): Promise<void> {
    const jeton = await this.obtenirJeton();
    const { baseUrl, realm } = this.configuration.keycloakAdmin;
    const url = `${baseUrl}/admin/realms/${realm}/users/${id}`;
    const r = await fetch(url, { headers: { authorization: `Bearer ${jeton}` } });
    const compte = r.ok ? ((await r.json()) as { emailVerified?: boolean }) : null;
    if (compte?.emailVerified === false) return;
    const maj = compte
      ? await fetch(url, {
          method: 'PUT',
          headers: { authorization: `Bearer ${jeton}`, 'content-type': 'application/json' },
          body: JSON.stringify({ ...compte, emailVerified: false }),
        })
      : r;
    if (!maj.ok) {
      throw new ErreurMetier('ERREUR_INTERNE', 'Impossible de préparer le compte de connexion. Réessayez.');
    }
  }

  /**
   * Compte déjà présent chez Keycloak, par identifiant puis par e-mail (compte créé sous un autre
   * nom). Un identifiant pris par une autre personne est refusé, jamais repris.
   */
  private async retrouver(params: { identifiant: string; email: string }): Promise<string | null> {
    const email = params.email.toLowerCase();
    const parIdentifiant = await this.chercher('username', params.identifiant);
    if (parIdentifiant) {
      if (parIdentifiant.email && parIdentifiant.email.toLowerCase() !== email) {
        throw new ErreurMetier(
          'DOUBLON',
          'Cet identifiant de connexion est déjà utilisé par une autre personne.',
        );
      }
      return parIdentifiant.id;
    }
    return (await this.chercher('email', email))?.id ?? null;
  }

  private async poserMotDePasse(id: string, motDePasse: string): Promise<void> {
    const jeton = await this.obtenirJeton();
    const { baseUrl, realm } = this.configuration.keycloakAdmin;
    const reponse = await fetch(`${baseUrl}/admin/realms/${realm}/users/${id}/reset-password`, {
      method: 'PUT',
      headers: {
        authorization: `Bearer ${jeton}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        type: 'password',
        value: motDePasse,
        temporary: false,
      }),
    });
    if (!reponse.ok) {
      const detail = await reponse.text();
      throw new ErreurMetier(
        'REQUETE_INVALIDE',
        `Impossible d’enregistrer le mot de passe (${reponse.status}). ${detail.slice(0, 200)}`,
      );
    }
  }

  /** Le compte a-t-il un second facteur TOTP enregistré (SEC-01) ? */
  async aOtpConfigure(identifiant: string): Promise<boolean> {
    const id = await this.trouverParIdentifiant(identifiant);
    if (!id) return false;
    const jeton = await this.obtenirJeton();
    const { baseUrl, realm } = this.configuration.keycloakAdmin;
    const r = await fetch(`${baseUrl}/admin/realms/${realm}/users/${id}/credentials`, {
      headers: { authorization: `Bearer ${jeton}` },
    });
    if (!r.ok) return false;
    const credentials = (await r.json()) as Array<{ type?: string }>;
    return credentials.some((c) => c.type === 'otp');
  }

  /** Impose l'enrôlement TOTP à la prochaine connexion (action requise Keycloak CONFIGURE_TOTP). */
  async exigerConfigurationOtp(identifiant: string): Promise<void> {
    const id = await this.trouverParIdentifiant(identifiant);
    if (!id) return;
    const jeton = await this.obtenirJeton();
    const { baseUrl, realm } = this.configuration.keycloakAdmin;
    const url = `${baseUrl}/admin/realms/${realm}/users/${id}`;
    const r = await fetch(url, { headers: { authorization: `Bearer ${jeton}` } });
    if (!r.ok) return;
    const compte = (await r.json()) as { requiredActions?: string[] };
    const actions = new Set(compte.requiredActions ?? []);
    if (actions.has('CONFIGURE_TOTP')) return;
    actions.add('CONFIGURE_TOTP');
    await fetch(url, {
      method: 'PUT',
      headers: { authorization: `Bearer ${jeton}`, 'content-type': 'application/json' },
      body: JSON.stringify({ requiredActions: [...actions] }),
    });
  }

  /**
   * Compte de connexion d'une personne pour la console : état utile au support, sans aucun secret.
   * null si la personne n'a pas encore de compte de connexion (invitation non ouverte).
   */
  async etatCompte(identifiant: string | null, email: string): Promise<EtatCompteConnexion | null> {
    const id = await this.idDuCompte(identifiant, email);
    if (!id) return null;
    const url = this.urlCompte(id);
    const jeton = await this.obtenirJeton();
    const entete = { authorization: `Bearer ${jeton}` };
    const [compte, secrets, blocage] = await Promise.all([
      fetch(url, { headers: entete }),
      fetch(`${url}/credentials`, { headers: entete }),
      fetch(
        `${this.configuration.keycloakAdmin.baseUrl}/admin/realms/${this.configuration.keycloakAdmin.realm}/attack-detection/brute-force/users/${id}`,
        { headers: entete },
      ),
    ]);
    if (!compte.ok) return null;
    const c = (await compte.json()) as { emailVerified?: boolean; enabled?: boolean };
    const types = secrets.ok ? ((await secrets.json()) as { type?: string }[]).map((x) => x.type) : [];
    const b = blocage.ok ? ((await blocage.json()) as { disabled?: boolean }) : {};
    return {
      id,
      emailVerifie: c.emailVerified === true,
      motDePasse: types.includes('password'),
      doubleAuthentification: types.includes('otp'),
      bloque: b.disabled === true || c.enabled === false,
    };
  }

  /** Corrige le nom et l'adresse. Une nouvelle adresse doit être confirmée par la personne. */
  async modifierCompte(id: string, d: { prenom: string; nom: string; email: string }): Promise<void> {
    const jeton = await this.obtenirJeton();
    const url = this.urlCompte(id);
    const r = await fetch(url, { headers: { authorization: `Bearer ${jeton}` } });
    if (!r.ok) throw new ErreurMetier('ERREUR_INTERNE', 'Compte de connexion introuvable.');
    const compte = (await r.json()) as Record<string, unknown>;
    const nouvelleAdresse = String(compte['email'] ?? '').toLowerCase() !== d.email.toLowerCase();
    const maj = await fetch(url, {
      method: 'PUT',
      headers: { authorization: `Bearer ${jeton}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        ...compte,
        firstName: d.prenom,
        lastName: d.nom,
        email: d.email,
        ...(nouvelleAdresse ? { emailVerified: false } : {}),
      }),
    });
    if (maj.status === 409) {
      throw new ErreurMetier('DOUBLON', 'Cette adresse est déjà celle d’un autre compte de connexion.');
    }
    if (!maj.ok) {
      throw new ErreurMetier('ERREUR_INTERNE', `Compte de connexion non modifié (${maj.status}).`);
    }
  }

  /**
   * Envoie un e-mail de Keycloak : choisir un nouveau mot de passe, ou confirmer l'adresse.
   * Le lien vaut 24 heures. Un compte bloqué après trop d'essais est débloqué en même temps.
   */
  async envoyerLien(id: string, action: 'MOT_DE_PASSE' | 'CONFIRMER_EMAIL'): Promise<void> {
    const jeton = await this.obtenirJeton();
    const entete = { authorization: `Bearer ${jeton}`, 'content-type': 'application/json' };
    const url = this.urlCompte(id);
    const r =
      action === 'MOT_DE_PASSE'
        ? await fetch(`${url}/execute-actions-email?lifespan=86400`, {
            method: 'PUT',
            headers: entete,
            body: JSON.stringify(['UPDATE_PASSWORD']),
          })
        : await fetch(`${url}/send-verify-email`, { method: 'PUT', headers: entete });
    if (!r.ok) {
      throw new ErreurMetier(
        'ERREUR_INTERNE',
        'L’e-mail n’est pas parti : le service d’envoi ne répond pas. Réessayez dans un instant.',
      );
    }
    if (action === 'MOT_DE_PASSE') await this.debloquer(id);
  }

  /** Lève le blocage posé après trop de mots de passe faux. */
  async debloquer(id: string): Promise<void> {
    const jeton = await this.obtenirJeton();
    const { baseUrl, realm } = this.configuration.keycloakAdmin;
    await fetch(`${baseUrl}/admin/realms/${realm}/attack-detection/brute-force/users/${id}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${jeton}` },
    });
  }

  /** Ferme toutes les connexions ouvertes chez Keycloak (navigateurs et téléphone). */
  async deconnecterPartout(id: string): Promise<void> {
    const jeton = await this.obtenirJeton();
    const r = await fetch(`${this.urlCompte(id)}/logout`, {
      method: 'POST',
      headers: { authorization: `Bearer ${jeton}` },
    });
    if (!r.ok) throw new ErreurMetier('ERREUR_INTERNE', `Déconnexion impossible (${r.status}).`);
  }

  /** Supprime le compte de connexion (il ne peut plus jamais servir). */
  async supprimerCompte(id: string): Promise<void> {
    const jeton = await this.obtenirJeton();
    const r = await fetch(this.urlCompte(id), {
      method: 'DELETE',
      headers: { authorization: `Bearer ${jeton}` },
    });
    if (!r.ok && r.status !== 404) {
      throw new ErreurMetier(
        'ERREUR_INTERNE',
        `Suppression du compte de connexion impossible (${r.status}).`,
      );
    }
  }

  /** Retire le code à 6 chiffres (téléphone perdu) ; il sera redemandé à la prochaine connexion si exigé. */
  async retirerDoubleAuthentification(id: string): Promise<number> {
    const jeton = await this.obtenirJeton();
    const url = this.urlCompte(id);
    const r = await fetch(`${url}/credentials`, { headers: { authorization: `Bearer ${jeton}` } });
    if (!r.ok) throw new ErreurMetier('ERREUR_INTERNE', 'Compte de connexion introuvable.');
    const codes = ((await r.json()) as { id: string; type?: string }[]).filter((c) => c.type === 'otp');
    for (const c of codes) {
      await fetch(`${url}/credentials/${c.id}`, {
        method: 'DELETE',
        headers: { authorization: `Bearer ${jeton}` },
      });
    }
    return codes.length;
  }

  /** Compte de connexion par identifiant, sinon par e-mail (mais jamais celui d'une autre personne). */
  async idDuCompte(identifiant: string | null, email: string): Promise<string | null> {
    if (identifiant) {
      const parIdentifiant = await this.chercher('username', identifiant);
      if (parIdentifiant) return parIdentifiant.id;
    }
    return (await this.chercher('email', email))?.id ?? null;
  }

  private urlCompte(id: string): string {
    const { baseUrl, realm } = this.configuration.keycloakAdmin;
    return `${baseUrl}/admin/realms/${realm}/users/${encodeURIComponent(id)}`;
  }

  private async trouverParIdentifiant(identifiant: string): Promise<string | null> {
    const trouve =
      (await this.chercher('username', identifiant)) ??
      (identifiant.includes('@') ? await this.chercher('email', identifiant) : null);
    return trouve?.id ?? null;
  }

  private async chercher(
    champ: 'username' | 'email',
    valeur: string,
  ): Promise<{ id: string; email?: string } | null> {
    const jeton = await this.obtenirJeton();
    const { baseUrl, realm } = this.configuration.keycloakAdmin;
    const url = new URL(`${baseUrl}/admin/realms/${realm}/users`);
    url.searchParams.set(champ, valeur);
    url.searchParams.set('exact', 'true');
    const reponse = await fetch(url, { headers: { authorization: `Bearer ${jeton}` } });
    if (!reponse.ok) return null;
    const liste = (await reponse.json()) as { id: string; username?: string; email?: string }[];
    // Keycloak enregistre les identifiants en minuscules.
    return liste.find((u) => u[champ]?.toLowerCase() === valeur.toLowerCase()) ?? null;
  }

  async obtenirJeton(): Promise<string> {
    const maintenant = Date.now();
    if (this.jeton && this.jeton.expires_at > maintenant + 15_000) {
      return this.jeton.access_token;
    }
    const { baseUrl, username, password } = this.configuration.keycloakAdmin;
    const corps = new URLSearchParams({
      grant_type: 'password',
      client_id: 'admin-cli',
      username,
      password,
    });
    const reponse = await fetch(`${baseUrl}/realms/master/protocol/openid-connect/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: corps,
    });
    if (!reponse.ok) {
      throw new ErreurMetier('ERREUR_INTERNE', 'Administration Keycloak indisponible.');
    }
    const data = (await reponse.json()) as { access_token: string; expires_in?: number };
    this.jeton = {
      access_token: data.access_token,
      expires_at: maintenant + (data.expires_in ?? 60) * 1000,
    };
    return data.access_token;
  }
}
