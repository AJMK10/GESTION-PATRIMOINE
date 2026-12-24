import { Inject, Injectable } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import type { PoolClient } from 'pg';

import { BaseDeDonnees } from '../base-de-donnees.service.js';

/** Événements admis par `audit.journal_connexion`. */
export type EvenementConnexion =
  | 'CONNEXION'
  | 'ECHEC_CONNEXION'
  | 'DECONNEXION'
  | 'VERROUILLAGE'
  | 'MFA_ECHEC'
  | 'CHANGEMENT_ENTITE'
  | 'EXPIRATION_SESSION';

export interface ContexteTrace {
  adresseIp: string | null;
  agentUtilisateur: string | null;
  correlationId: string | null;
  /** Clé d'accès qui a agi (logiciel tiers), inscrite dans la colonne « poste » de la piste d'audit. */
  cleApi?: string | null;
}

const ADRESSE_IP = /^(?:\d{1,3}\.){3}\d{1,3}$|^[0-9a-f:]+$/i;

/** Adresse, agent et corrélation de la requête, prêts pour les colonnes du journal. */
export function contexteTrace(requete: FastifyRequest): ContexteTrace {
  const brute = (requete.ip || requete.socket.remoteAddress || '').replace(/^::ffff:/, '');
  const agent = typeof requete.headers['user-agent'] === 'string' ? requete.headers['user-agent'] : null;
  // Appel par clé d'accès : la piste d'audit dit quelle clé a agi, au nom de qui.
  const cle = requete.acteur?.cleApi;
  const mention = cle ? `Clé d’accès « ${cle.libelle} » (sigp_${cle.prefixe})` : null;
  return {
    adresseIp: ADRESSE_IP.test(brute) ? brute : null,
    agentUtilisateur: (mention ? (agent ? `${mention} · ${agent}` : mention) : agent)?.slice(0, 500) ?? null,
    correlationId: /^[0-9a-f-]{36}$/i.test(requete.correlationId) ? requete.correlationId : null,
    cleApi: mention,
  };
}

/**
 * Écriture des journaux d'audit (RG-T03, EF-ADM-05).
 * `journal_connexion` reçoit les connexions ; `journal_audit` reçoit les modifications, chaînées par la base.
 */
@Injectable()
export class JournalService {
  constructor(@Inject(BaseDeDonnees) private readonly base: BaseDeDonnees) {}

  async tracerConnexion(
    evenement: EvenementConnexion,
    identifiant: string | null,
    utilisateurId: string | null,
    entiteId: string | null,
    contexte: ContexteTrace,
    horodaterConnexion = false,
    details: Record<string, unknown> = {},
  ): Promise<void> {
    await this.base.avecEntites([], (client) =>
      this.insererConnexion(
        client,
        evenement,
        identifiant,
        utilisateurId,
        entiteId,
        contexte,
        horodaterConnexion,
        details,
      ),
    );
  }

  async insererConnexion(
    client: PoolClient,
    evenement: EvenementConnexion,
    identifiant: string | null,
    utilisateurId: string | null,
    entiteId: string | null,
    contexte: ContexteTrace,
    horodaterConnexion = false,
    details: Record<string, unknown> = {},
  ): Promise<void> {
    const utilisateur = utilisateurId ?? (await this.identifiantVersUtilisateur(client, identifiant));
    await client.query(
      `INSERT INTO audit.journal_connexion
         (utilisateur_id, identifiant_saisi, evenement, entite_id, adresse_ip, agent_utilisateur, details)
       VALUES ($1, $2, $3, $4, $5::inet, $6, $7::jsonb)`,
      [
        utilisateur,
        identifiant,
        evenement,
        entiteId,
        contexte.adresseIp,
        contexte.agentUtilisateur,
        JSON.stringify({ ...details, correlationId: contexte.correlationId }),
      ],
    );
    if (horodaterConnexion && utilisateur) {
      await client.query(
        `UPDATE identite.utilisateur SET derniere_connexion_le = clock_timestamp() WHERE id = $1`,
        [utilisateur],
      );
    }
  }

  /** Modification d'un objet, chaînée par le déclencheur de la base (l'application ne calcule pas l'empreinte). */
  async insererModification(
    client: PoolClient,
    entiteId: string,
    utilisateurId: string,
    objetType: string,
    objetId: string,
    avant: unknown,
    apres: unknown,
    contexte: ContexteTrace,
    motif?: string | null,
  ): Promise<void> {
    await this.insererEvenement(
      client,
      entiteId,
      utilisateurId,
      'MODIFICATION',
      objetType,
      objetId,
      avant,
      apres,
      contexte,
      motif,
    );
  }

  async insererCreation(
    client: PoolClient,
    entiteId: string,
    utilisateurId: string,
    objetType: string,
    objetId: string,
    apres: unknown,
    contexte: ContexteTrace,
  ): Promise<void> {
    await this.insererEvenement(
      client,
      entiteId,
      utilisateurId,
      'CREATION',
      objetType,
      objetId,
      null,
      apres,
      contexte,
    );
  }

  private async insererEvenement(
    client: PoolClient,
    entiteId: string,
    utilisateurId: string,
    action: string,
    objetType: string,
    objetId: string,
    avant: unknown,
    apres: unknown,
    contexte: ContexteTrace,
    motif?: string | null,
  ): Promise<void> {
    await client.query(
      `INSERT INTO audit.journal_audit
         (entite_id, utilisateur_id, action, objet_type, objet_id, valeur_avant, valeur_apres, motif, adresse_ip, correlation_id,
          poste)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9::inet, $10::uuid, $11)`,
      [
        entiteId,
        utilisateurId,
        action,
        objetType,
        objetId,
        avant === null || avant === undefined ? null : JSON.stringify(avant),
        apres === null || apres === undefined ? null : JSON.stringify(apres),
        motif ?? null,
        contexte.adresseIp,
        contexte.correlationId,
        contexte.cleApi ?? null,
      ],
    );
  }

  private async identifiantVersUtilisateur(
    client: PoolClient,
    identifiant: string | null,
  ): Promise<string | null> {
    if (!identifiant) return null;
    const resultat = await client.query<{ id: string }>(
      `SELECT id FROM identite.utilisateur WHERE identifiant_externe = $1`,
      [identifiant],
    );
    return resultat.rows[0]?.id ?? null;
  }
}
