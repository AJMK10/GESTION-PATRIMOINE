import { randomUUID } from 'node:crypto';

import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { Redis } from 'ioredis';

import { JETON_CONFIGURATION, type Configuration } from '../configuration.js';

const DUREE_SESSION_SECONDES = 30 * 60;
const DUREE_DEFI_SECONDES = 15 * 60;

const DUREE_INSCRIPTION_SECONDES = 30 * 60;

/** Compte de connexion prouvé (Google, Microsoft ou mot de passe) mais encore sans espace SIGP. */
export interface CompteSansEspace {
  email: string;
  prenom: string;
  nom: string;
}

interface Session {
  identifiant: string;
}

/**
 * Sessions du BFF dans Valkey (ADR-005, D-15) : le navigateur ne détient qu'un cookie opaque.
 * Le défi PKCE est conservé le temps du aller-retour vers le fournisseur d'identité.
 */
@Injectable()
export class SessionService implements OnModuleDestroy {
  private readonly redis: Redis;

  constructor(@Inject(JETON_CONFIGURATION) configuration: Configuration) {
    this.redis = new Redis(configuration.valkey, { maxRetriesPerRequest: 2 });
  }

  async memoriserDefi(state: string, verificateur: string): Promise<void> {
    await this.redis.set(`defi:${state}`, verificateur, 'EX', DUREE_DEFI_SECONDES);
  }

  /** Consomme le défi (usage unique). */
  async consommerDefi(state: string): Promise<string | null> {
    const cle = `defi:${state}`;
    const valeur = await this.redis.get(cle);
    if (valeur) await this.redis.del(cle);
    return valeur;
  }

  /** Garde le compte prouvé le temps de remplir l'inscription. Rend un jeton à usage unique. */
  async memoriserCompte(compte: CompteSansEspace): Promise<string> {
    const jeton = randomUUID();
    await this.redis.set(`inscription:${jeton}`, JSON.stringify(compte), 'EX', DUREE_INSCRIPTION_SECONDES);
    return jeton;
  }

  async lireCompte(jeton: unknown): Promise<CompteSansEspace | null> {
    if (typeof jeton !== 'string' || !/^[0-9a-f-]{36}$/.test(jeton)) return null;
    const valeur = await this.redis.get(`inscription:${jeton}`);
    return valeur ? (JSON.parse(valeur) as CompteSansEspace) : null;
  }

  async oublierCompte(jeton: string): Promise<void> {
    await this.redis.del(`inscription:${jeton}`);
  }

  async ouvrir(identifiant: string): Promise<string> {
    const id = randomUUID();
    await this.redis.set(
      `session:${id}`,
      JSON.stringify({ identifiant } satisfies Session),
      'EX',
      DUREE_SESSION_SECONDES,
    );
    return id;
  }

  /** Prolonge la session à chaque requête (expiration glissante). */
  async lire(id: string): Promise<Session | null> {
    const cle = `session:${id}`;
    const valeur = await this.redis.get(cle);
    if (!valeur) return null;
    await this.redis.expire(cle, DUREE_SESSION_SECONDES);
    return JSON.parse(valeur) as Session;
  }

  async fermer(id: string): Promise<void> {
    await this.redis.del(`session:${id}`);
  }

  /** Ferme les sessions web d'une personne (compte suspendu, « déconnecter partout »). Rend leur nombre. */
  async fermerToutes(identifiant: string): Promise<number> {
    const cible = identifiant.toLowerCase();
    let curseur = '0';
    let fermees = 0;
    do {
      const [suivant, cles] = await this.redis.scan(curseur, 'MATCH', 'session:*', 'COUNT', 500);
      curseur = suivant;
      if (cles.length === 0) continue;
      const valeurs = await this.redis.mget(...cles);
      const aFermer = cles.filter((_, i) => {
        const v = valeurs[i];
        return v ? (JSON.parse(v) as Session).identifiant.toLowerCase() === cible : false;
      });
      if (aFermer.length > 0) fermees += await this.redis.del(...aFermer);
    } while (curseur !== '0');
    return fermees;
  }

  /** Vrai une seule fois pour cette clé, pendant la durée indiquée. Sert à ne tracer qu'une connexion par jeton. */
  async reserver(cle: string, dureeSecondes: number): Promise<boolean> {
    const resultat = await this.redis.set(`trace:${cle}`, '1', 'EX', dureeSecondes, 'NX');
    return resultat === 'OK';
  }

  async onModuleDestroy(): Promise<void> {
    await this.redis.quit();
  }
}
