import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

import { Body, Controller, HttpCode, Inject, Post } from '@nestjs/common';
import { ErreurMetier } from '@sigp/shared-kernel';

import { BaseDeDonnees } from '../base-de-donnees.service.js';
import { KeycloakAdminService } from './keycloak-admin.service.js';

type StatutPremiereConnexion = {
  identifiant: string;
  /** Toujours indiquer une suite possible sans exposer le détail d'existence PII. */
  doitDefinirMotDePasse: boolean;
};

/** Hash SHA-256 hex du jeton démo « SIGP-INIT-DEV » (seed V041 — interdit en production). */
export const HASH_JETON_DEMO_SIGP_INIT = '4157416f89e4b98ca9b8bb6b4d924a0c3cd3f7d8e147ff3cd87a5f6e471b906a';

/** Première connexion mobile / terrain : statut + définition du mot de passe (jeton one-shot). */
@Controller('api/v1/auth-mobile')
export class PremiereConnexionController {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(KeycloakAdminService) private readonly keycloak: KeycloakAdminService,
  ) {}

  @Post('statut-premiere-connexion')
  @HttpCode(200)
  async statut(@Body() corps: unknown): Promise<StatutPremiereConnexion> {
    const identifiant = texte(corps, 'identifiant').toLowerCase();
    return this.base.avecEntites([], async (client) => {
      const r = await client.query<{
        identifiant_externe: string;
        mot_de_passe_a_definir: boolean;
        statut: string;
        jeton_premiere_connexion_hash: string | null;
        jeton_premiere_connexion_expire_le: Date | null;
      }>(
        `SELECT identifiant_externe, mot_de_passe_a_definir, statut,
                jeton_premiere_connexion_hash, jeton_premiere_connexion_expire_le
         FROM identite.utilisateur
         WHERE lower(identifiant_externe) = $1`,
        [identifiant],
      );
      const ligne = r.rows[0];
      const doit =
        Boolean(ligne) &&
        ligne!.statut === 'ACTIF' &&
        ligne!.mot_de_passe_a_definir === true &&
        Boolean(ligne!.jeton_premiere_connexion_hash) &&
        (ligne!.jeton_premiere_connexion_expire_le == null ||
          ligne!.jeton_premiere_connexion_expire_le.getTime() > Date.now());
      // Réponse uniforme : pas de nomComplet, pas d'existe (anti-énumération / PII).
      return {
        identifiant: ligne?.identifiant_externe ?? identifiant,
        doitDefinirMotDePasse: doit,
      };
    });
  }

  @Post('definir-mot-de-passe')
  @HttpCode(200)
  async definir(@Body() corps: unknown): Promise<{ ok: true; identifiant: string }> {
    const identifiant = texte(corps, 'identifiant').toLowerCase();
    const jeton = texte(corps, 'jeton');
    const motDePasse = texte(corps, 'motDePasse');
    const confirmation = texte(corps, 'confirmation');
    if (motDePasse !== confirmation) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'La confirmation ne correspond pas au mot de passe.');
    }
    validerMotDePasse(motDePasse);
    const empreinte = empreinteJeton(jeton);
    if (jetonDemoInterditEnProduction(jeton, empreinte)) {
      throw new ErreurMetier(
        'REQUETE_INVALIDE',
        'Invitation invalide ou expirée. Contactez votre administrateur.',
      );
    }

    const utilisateur = await this.base.avecEntites([], async (client) => {
      const r = await client.query<{
        id: string;
        identifiant_externe: string;
        email: string;
        mot_de_passe_a_definir: boolean;
        statut: string;
        entite_rattachement_id: string;
        agent_id: string;
        jeton_premiere_connexion_hash: string | null;
        jeton_premiere_connexion_expire_le: Date | null;
      }>(
        `SELECT id, identifiant_externe, email, mot_de_passe_a_definir, statut,
                entite_rattachement_id, agent_id,
                jeton_premiere_connexion_hash, jeton_premiere_connexion_expire_le
         FROM identite.utilisateur
         WHERE lower(identifiant_externe) = $1
         FOR UPDATE`,
        [identifiant],
      );
      const ligne = r.rows[0];
      // Message unique pour ne pas aider l'attaquant.
      const refus = () =>
        new ErreurMetier(
          'REQUETE_INVALIDE',
          'Invitation invalide ou expirée. Contactez votre administrateur.',
        );
      if (!ligne || ligne.statut !== 'ACTIF' || !ligne.mot_de_passe_a_definir) {
        throw refus();
      }
      if (!ligne.jeton_premiere_connexion_hash) {
        throw refus();
      }
      if (
        ligne.jeton_premiere_connexion_expire_le &&
        ligne.jeton_premiere_connexion_expire_le.getTime() <= Date.now()
      ) {
        throw refus();
      }
      if (!empreintesEgales(ligne.jeton_premiere_connexion_hash, empreinte)) {
        throw refus();
      }
      await client.query(`SELECT set_config('sigp.entites', $1, true)`, [ligne.entite_rattachement_id]);
      const agent = await client.query<{ nom: string; prenoms: string }>(
        `SELECT nom, prenoms FROM referentiel.agent WHERE id = $1`,
        [ligne.agent_id],
      );
      return {
        ...ligne,
        nom: agent.rows[0]?.nom ?? '',
        prenoms: agent.rows[0]?.prenoms ?? '',
      };
    });

    await this.keycloak.assurerUtilisateur({
      identifiant: utilisateur.identifiant_externe,
      email: utilisateur.email,
      prenom: utilisateur.prenoms,
      nom: utilisateur.nom,
    });
    await this.keycloak.definirMotDePasse(utilisateur.identifiant_externe, motDePasse);

    await this.base.avecEntites([utilisateur.entite_rattachement_id], async (client) => {
      await client.query(
        `UPDATE identite.utilisateur
         SET mot_de_passe_a_definir = false,
             jeton_premiere_connexion_hash = NULL,
             jeton_premiere_connexion_expire_le = NULL,
             modifie_le = now(),
             version = version + 1
         WHERE id = $1`,
        [utilisateur.id],
      );
    });

    return { ok: true, identifiant: utilisateur.identifiant_externe };
  }
}

export function genererJetonPremiereConnexion(): { jeton: string; hash: string; expireLe: Date } {
  const jeton = randomBytes(24).toString('base64url');
  return {
    jeton,
    hash: empreinteJeton(jeton),
    expireLe: new Date(Date.now() + 90 * 24 * 60 * 60_000),
  };
}

export function empreinteJeton(jeton: string): string {
  return createHash('sha256').update(jeton, 'utf8').digest('hex');
}

/** Refuse le jeton de démonstration figé hors environnement de développement. */
export function jetonDemoInterditEnProduction(jeton: string, empreinte: string): boolean {
  if (process.env['NODE_ENV'] !== 'production') return false;
  if (process.env['SIGP_AUTORISER_JETON_DEMO'] === 'true') return false;
  return jeton === 'SIGP-INIT-DEV' || empreinte === HASH_JETON_DEMO_SIGP_INIT;
}

function empreintesEgales(stockee: string, candidate: string): boolean {
  try {
    const a = Buffer.from(stockee, 'utf8');
    const b = Buffer.from(candidate, 'utf8');
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

function texte(corps: unknown, cle: string): string {
  if (typeof corps !== 'object' || corps === null || !(cle in corps)) {
    throw new ErreurMetier('REQUETE_INVALIDE', `Champ « ${cle} » obligatoire.`);
  }
  const valeur = (corps as Record<string, unknown>)[cle];
  if (typeof valeur !== 'string' || !valeur.trim()) {
    throw new ErreurMetier('REQUETE_INVALIDE', `Champ « ${cle} » obligatoire.`);
  }
  return valeur.trim();
}

/** Politique de mot de passe SIGP (première connexion, inscription SaaS). */
export function validerMotDePasse(motDePasse: string): void {
  if (motDePasse.length < 12) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'Le mot de passe doit contenir au moins 12 caractères.');
  }
  if (!/[A-Za-z]/.test(motDePasse) || !/[0-9]/.test(motDePasse)) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'Le mot de passe doit contenir des lettres et des chiffres.');
  }
}
