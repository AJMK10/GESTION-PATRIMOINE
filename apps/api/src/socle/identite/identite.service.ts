import { Inject, Injectable } from '@nestjs/common';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { type ContexteTrace, JournalService } from '../audit/journal.service.js';
import { BaseDeDonnees } from '../base-de-donnees.service.js';
import { filtrerParOffre, type ModulesParEntite } from '../modules-offre.js';
import { acteurPlateforme, identifiantPlateforme } from '../plateforme.js';
import { EVENEMENT_ENTITE_RETENUE, OutboxService } from '../outbox/outbox.service.js';
import { type Acteur, type EntiteDeLActeur, type PermissionBrute } from './acteur.js';

interface LigneIdentite {
  utilisateur_id: string;
  agent_id: string;
  identifiant: string;
  email: string;
  nom_complet: string;
  derniere_entite_id: string | null;
  mfa_force: boolean;
}

/**
 * Résout l'acteur à partir de son identifiant de connexion (preferred_username du jeton).
 * Les lectures du référentiel (agent, entité) passent par la RLS : le contexte est d'abord
 * calculé depuis les attributions (schéma identite, sans RLS), puis posé pour la transaction.
 */
@Injectable()
export class IdentiteService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
    @Inject(OutboxService) private readonly outbox: OutboxService,
  ) {}

  /**
   * `emailVerifie` (adresse prouvée par le fournisseur d'identité) sert quand l'identifiant de
   * connexion est inconnu de SIGP : compte créé chez le fournisseur sous un autre nom.
   */
  async resoudre(identifiantPresente: string, emailVerifie?: string | null): Promise<Acteur> {
    const exploitant = identifiantPlateforme(identifiantPresente, emailVerifie);
    if (exploitant) return acteurPlateforme(exploitant);
    return this.base.avecEntites([], async (client) => {
      const identifiant = await this.identifiantConnu(client, identifiantPresente, emailVerifie);
      const entiteIds = await this.entitesAutorisees(client, identifiant);
      await client.query(`SELECT set_config('sigp.entites', $1, true)`, [
        entiteIds.join(',') || '00000000-0000-0000-0000-000000000000',
      ]);

      const identite = await client.query<LigneIdentite>(
        `SELECT u.id AS utilisateur_id, u.agent_id, u.identifiant_externe AS identifiant, u.email,
                a.prenoms || ' ' || a.nom AS nom_complet, u.derniere_entite_id, u.mfa_force
         FROM identite.utilisateur u
         JOIN referentiel.agent a ON a.id = u.agent_id
         WHERE u.identifiant_externe = $1 AND u.statut = 'ACTIF'`,
        [identifiant],
      );
      const ligne = identite.rows[0];
      if (!ligne) {
        const suspendu = await client.query<{ statut: string }>(
          `SELECT statut FROM identite.utilisateur WHERE identifiant_externe = $1 AND statut = 'SUSPENDU'`,
          [identifiant],
        );
        if (suspendu.rows[0]) {
          throw new ErreurMetier(
            'NON_AUTHENTIFIE',
            'Votre compte est suspendu : contactez l’administrateur de votre espace ou l’équipe SIGP.',
            { complements: { compteSuspendu: true } },
          );
        }
        throw new ErreurMetier(
          'NON_AUTHENTIFIE',
          `Aucun compte actif pour l'identifiant « ${identifiant} », ou aucun profil validé : contactez votre administrateur.`,
          {
            regle: 'RG-ADM-01',
          },
        );
      }

      const entites = await client.query<EntiteDeLActeur & { raison_sociale: string }>(
        `SELECT id, code, raison_sociale, type_organisation AS "typeOrganisation"
         FROM referentiel.entite WHERE id = ANY ($1::uuid[]) ORDER BY code`,
        [entiteIds],
      );
      // Offre SaaS : les droits des modules non souscrits sont retirés (API et interface).
      const offres = await client.query<{
        id: string;
        modules: string[] | null;
        code: string | null;
        libelle: string | null;
      }>(
        `SELECT e.id, o.modules, o.code, o.libelle
         FROM referentiel.entite e
         LEFT JOIN saas.abonnement a ON a.groupe_id = e.groupe_id
         LEFT JOIN saas.offre o ON o.code = a.offre_code
         WHERE e.id = ANY ($1::uuid[])`,
        [entiteIds],
      );
      const modules: ModulesParEntite = new Map(
        offres.rows.map((r) => [r.id, r.modules ? new Set(r.modules) : null] as const),
      );
      const permissions = filtrerParOffre(await this.permissions(client, ligne.utilisateur_id), modules);
      const profils = await client.query<{ code: string; sensible: boolean }>(
        `SELECT DISTINCT pr.code, pr.sensible
         FROM identite.attribution_profil ap
         JOIN identite.profil pr ON pr.id = ap.profil_id
         WHERE ap.utilisateur_id = $1 AND ap.statut = 'ACTIVE'
           AND (ap.date_fin IS NULL OR ap.date_fin >= current_date)
         ORDER BY pr.code`,
        [ligne.utilisateur_id],
      );

      return {
        utilisateurId: ligne.utilisateur_id,
        agentId: ligne.agent_id,
        identifiant: ligne.identifiant,
        nomComplet: ligne.nom_complet,
        email: ligne.email,
        profils: profils.rows.map((p) => p.code),
        mfaExigee: ligne.mfa_force || profils.rows.some((p) => p.sensible),
        entites: entites.rows.map((e) => ({
          id: e.id,
          code: e.code,
          raisonSociale: e.raison_sociale,
          typeOrganisation: e.typeOrganisation,
        })),
        derniereEntiteId: entiteIds.includes(ligne.derniere_entite_id ?? '')
          ? ligne.derniere_entite_id
          : null,
        permissions,
        modulesParEntite: Object.fromEntries(offres.rows.map((r) => [r.id, r.modules])),
        offreParEntite: Object.fromEntries(
          offres.rows.map((r) => [r.id, r.code && r.libelle ? { code: r.code, libelle: r.libelle } : null]),
        ),
      };
    });
  }

  /** Mémorise l'entité de travail et trace le changement (US-007, RG-T03). Sans effet si elle est déjà retenue. */
  async memoriserEntite(acteur: Acteur, entiteId: string, contexte: ContexteTrace): Promise<void> {
    await this.base.avecEntites([entiteId], async (client) => {
      const actuel = await client.query<{ derniere_entite_id: string | null }>(
        `SELECT derniere_entite_id FROM identite.utilisateur WHERE id = $1`,
        [acteur.utilisateurId],
      );
      const avant = actuel.rows[0]?.derniere_entite_id ?? null;
      if (avant === entiteId) return;
      await client.query(
        `UPDATE identite.utilisateur
         SET derniere_entite_id = $2, modifie_le = clock_timestamp(), modifie_par = $1, version = version + 1
         WHERE id = $1`,
        [acteur.utilisateurId, entiteId],
      );
      await this.journal.insererModification(
        client,
        entiteId,
        acteur.utilisateurId,
        'utilisateur',
        acteur.utilisateurId,
        { derniereEntiteId: avant },
        { derniereEntiteId: entiteId },
        contexte,
      );
      await this.journal.insererConnexion(
        client,
        'CHANGEMENT_ENTITE',
        acteur.identifiant,
        acteur.utilisateurId,
        entiteId,
        contexte,
      );
      await this.outbox.deposer(client, {
        entiteId,
        typeEvenement: EVENEMENT_ENTITE_RETENUE,
        agregatType: 'utilisateur',
        agregatId: acteur.utilisateurId,
        chargeUtile: { precedenteEntiteId: avant, derniereEntiteId: entiteId },
        correlationId: contexte.correlationId,
      });
    });
  }

  private async identifiantConnu(
    client: PoolClient,
    identifiant: string,
    emailVerifie?: string | null,
  ): Promise<string> {
    if (!emailVerifie) return identifiant;
    const r = await client.query<{ identifiant_externe: string }>(
      `SELECT identifiant_externe FROM identite.utilisateur
       WHERE identifiant_externe IS NOT NULL AND (identifiant_externe = $1 OR lower(email) = lower($2))
       ORDER BY (identifiant_externe = $1) DESC LIMIT 1`,
      [identifiant, emailVerifie],
    );
    return r.rows[0]?.identifiant_externe ?? identifiant;
  }

  private async entitesAutorisees(client: PoolClient, identifiant: string): Promise<string[]> {
    const resultat = await client.query<{ entite_id: string }>(
      `SELECT DISTINCT pa.element_id AS entite_id
       FROM identite.utilisateur u
       JOIN identite.attribution_profil ap ON ap.utilisateur_id = u.id AND ap.statut = 'ACTIVE'
            AND (ap.date_fin IS NULL OR ap.date_fin >= current_date)
       JOIN identite.perimetre_attribution pa ON pa.attribution_id = ap.id AND pa.type_element = 'ENTITE'
       WHERE u.identifiant_externe = $1 AND u.statut = 'ACTIF'`,
      [identifiant],
    );
    return resultat.rows.map((l) => l.entite_id);
  }

  private async permissions(client: PoolClient, utilisateurId: string): Promise<PermissionBrute[]> {
    const resultat = await client.query<PermissionBrute>(
      `SELECT pe.code AS permission, pa.element_id AS "entiteId", 'PROFIL' AS origine, NULL AS "delegationId"
       FROM identite.attribution_profil ap
       JOIN identite.profil_permission pp ON pp.profil_id = ap.profil_id
       JOIN identite.permission pe ON pe.id = pp.permission_id
       JOIN identite.perimetre_attribution pa ON pa.attribution_id = ap.id AND pa.type_element = 'ENTITE'
       WHERE ap.utilisateur_id = $1 AND ap.statut = 'ACTIVE' AND (ap.date_fin IS NULL OR ap.date_fin >= current_date)
       UNION ALL
       SELECT pe.code, pa.element_id, 'DELEGATION', d.id
       FROM identite.delegation d
       JOIN identite.attribution_profil ap ON ap.utilisateur_id = d.delegant_id AND ap.statut = 'ACTIVE'
            AND (ap.date_fin IS NULL OR ap.date_fin >= current_date)
            AND (d.profil_id IS NULL OR d.profil_id = ap.profil_id)
       JOIN identite.profil_permission pp ON pp.profil_id = ap.profil_id
       JOIN identite.permission pe ON pe.id = pp.permission_id AND pe.delegable
       JOIN identite.perimetre_attribution pa ON pa.attribution_id = ap.id AND pa.type_element = 'ENTITE'
       WHERE d.delegataire_id = $1 AND d.statut = 'ACTIVE' AND now() BETWEEN d.date_debut AND d.date_fin`,
      [utilisateurId],
    );
    return resultat.rows.map((l) => ({
      permission: l.permission,
      entiteId: l.entiteId,
      origine: l.origine,
      delegationId: l.delegationId,
    }));
  }
}
