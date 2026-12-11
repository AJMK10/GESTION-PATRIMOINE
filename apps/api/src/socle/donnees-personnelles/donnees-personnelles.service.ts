import { createHash } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { type ContexteTrace, JournalService } from '../audit/journal.service.js';
import { BaseDeDonnees } from '../base-de-donnees.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';

export const TYPES_DROITS = ['ACCES', 'RECTIFICATION', 'EFFACEMENT', 'OPPOSITION', 'LIMITATION'] as const;
export type TypeDroit = (typeof TYPES_DROITS)[number];

export interface DemandeDroit {
  id: string;
  typeDroit: TypeDroit;
  message: string;
  statut: 'RECUE' | 'EN_COURS' | 'TRAITEE' | 'REJETEE';
  echeance: string;
  enRetard: boolean;
  reponse: string | null;
  demandeur: { utilisateurId: string; nom: string | null; email: string | null };
  agentId: string | null;
  traiteParNom: string | null;
  traiteLe: string | null;
  creeLe: string;
  version: number;
}

export interface AgentAAnonymiser {
  agentId: string;
  matricule: string;
  nomComplet: string;
  dateDepart: string;
  finConservation: string;
  blocages: string[];
}

interface LigneDemande {
  id: string;
  type_droit: TypeDroit;
  message: string;
  statut: DemandeDroit['statut'];
  echeance: string;
  reponse: string | null;
  demandeur_utilisateur_id: string;
  demandeur_nom: string | null;
  demandeur_email: string | null;
  agent_id: string | null;
  traite_par_nom: string | null;
  traite_le: Date | null;
  cree_le: Date;
  version: number;
}

const SELECT_DEMANDE = `
  SELECT d.id, d.type_droit, d.message, d.statut, d.echeance::text, d.reponse, d.demandeur_utilisateur_id,
         nullif(trim(coalesce(a.prenoms, '') || ' ' || coalesce(a.nom, '')), '') AS demandeur_nom,
         u.email AS demandeur_email, d.agent_id,
         nullif(trim(coalesce(at.prenoms, '') || ' ' || coalesce(at.nom, '')), '') AS traite_par_nom,
         d.traite_le, d.cree_le, d.version
  FROM identite.demande_droit_personne d
  JOIN identite.utilisateur u ON u.id = d.demandeur_utilisateur_id
  LEFT JOIN referentiel.agent a ON a.id = u.agent_id
  LEFT JOIN identite.utilisateur ut ON ut.id = d.traite_par
  LEFT JOIN referentiel.agent at ON at.id = ut.agent_id`;

function versDemande(r: LigneDemande): DemandeDroit {
  const aujourdhui = new Date().toISOString().slice(0, 10);
  return {
    id: r.id,
    typeDroit: r.type_droit,
    message: r.message,
    statut: r.statut,
    echeance: r.echeance,
    enRetard: (r.statut === 'RECUE' || r.statut === 'EN_COURS') && r.echeance < aujourdhui,
    reponse: r.reponse,
    demandeur: { utilisateurId: r.demandeur_utilisateur_id, nom: r.demandeur_nom, email: r.demandeur_email },
    agentId: r.agent_id,
    traiteParNom: r.traite_par_nom,
    traiteLe: r.traite_le?.toISOString() ?? null,
    creeLe: r.cree_le.toISOString(),
    version: r.version,
  };
}

const LIBELLES_DROITS: Record<TypeDroit, string> = {
  ACCES: 'accès',
  RECTIFICATION: 'rectification',
  EFFACEMENT: 'effacement',
  OPPOSITION: 'opposition',
  LIMITATION: 'limitation',
};

/**
 * Données personnelles (SEC-07, ARTCI) : droit d'accès (export), demandes d'exercice des droits
 * (rectification, effacement, opposition, limitation), durée de conservation et anonymisation des
 * agents partis. Le journal d'audit (chaîné) et les documents signés sont conservés au titre des
 * obligations légales de traçabilité : l'anonymisation porte sur les référentiels.
 */
@Injectable()
export class DonneesPersonnellesService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  // ---------------------------------------------------------------- droit d'accès (export)

  async exporterPersonne(
    entiteId: string,
    cible: { utilisateurId?: string | null; agentId?: string | null },
  ): Promise<Record<string, unknown>> {
    return this.base.avecEntites([entiteId], (client) => this.export(client, entiteId, cible));
  }

  private async export(
    client: PoolClient,
    entiteId: string,
    cible: { utilisateurId?: string | null; agentId?: string | null },
  ): Promise<Record<string, unknown>> {
    let utilisateurId = cible.utilisateurId ?? null;
    let agentId = cible.agentId ?? null;
    if (utilisateurId && !agentId) {
      const u = await client.query<{ agent_id: string | null }>(
        `SELECT agent_id FROM identite.utilisateur WHERE id = $1`,
        [utilisateurId],
      );
      agentId = u.rows[0]?.agent_id ?? null;
    }
    if (agentId && !utilisateurId) {
      const u = await client.query<{ id: string }>(
        `SELECT id FROM identite.utilisateur WHERE agent_id = $1 LIMIT 1`,
        [agentId],
      );
      utilisateurId = u.rows[0]?.id ?? null;
    }
    const entite = await client.query<{ raison_sociale: string; conservation_agents_mois: number }>(
      `SELECT raison_sociale, conservation_agents_mois FROM referentiel.entite WHERE id = $1`,
      [entiteId],
    );
    const agent = agentId
      ? ((
          await client.query(
            `SELECT a.matricule, a.nom, a.prenoms, a.fonction, a.email_professionnel, a.telephone_professionnel,
                    a.statut, a.date_depart::text, a.anonymise_le, s.libelle AS structure
             FROM referentiel.agent a LEFT JOIN referentiel.structure s ON s.id = a.structure_id
             WHERE a.entite_id = $1 AND a.id = $2`,
            [entiteId, agentId],
          )
        ).rows[0] ?? null)
      : null;
    if (agentId && !agent)
      throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Agent introuvable dans cette organisation.');
    const compte = utilisateurId
      ? ((
          await client.query(
            `SELECT email, telephone, statut, mfa_force, derniere_connexion_le, cree_le, anonymise_le
             FROM identite.utilisateur WHERE id = $1`,
            [utilisateurId],
          )
        ).rows[0] ?? null)
      : null;
    const profils = utilisateurId
      ? (
          await client.query(
            `SELECT p.code, p.libelle, ap.statut, ap.date_debut::text, ap.date_fin::text
             FROM identite.attribution_profil ap JOIN identite.profil p ON p.id = ap.profil_id
             WHERE ap.utilisateur_id = $1 ORDER BY ap.date_debut DESC`,
            [utilisateurId],
          )
        ).rows
      : [];
    const biensDetenus = agentId
      ? (
          await client.query(
            `SELECT code_bien, libelle, statut FROM patrimoine.bien
             WHERE entite_id = $1 AND detenteur_agent_id = $2 AND statut <> 'SORTI' ORDER BY code_bien`,
            [entiteId, agentId],
          )
        ).rows
      : [];
    const affectations = agentId
      ? (
          await client.query(
            `SELECT b.code_bien, b.libelle, af.type_affectation, af.date_debut::text, af.date_fin::text
             FROM mouvement.affectation af JOIN patrimoine.bien b ON b.id = af.bien_id
             WHERE af.entite_id = $1 AND af.detenteur_agent_id = $2
             ORDER BY af.date_debut DESC LIMIT 500`,
            [entiteId, agentId],
          )
        ).rows
      : [];
    const signatures =
      agentId || utilisateurId
        ? (
            await client.query(
              `SELECT objet_type, qualite, mode_signature, signe_le, empreinte_signee
               FROM document.signature
               WHERE entite_id = $1 AND (signataire_agent_id = $2 OR signataire_utilisateur_id = $3)
               ORDER BY signe_le DESC LIMIT 500`,
              [entiteId, agentId, utilisateurId],
            )
          ).rows
        : [];
    const preferences = utilisateurId
      ? (
          await client.query(
            `SELECT type_evenement, canal, actif FROM notification.preference_notification
             WHERE entite_id = $1 AND utilisateur_id = $2 ORDER BY type_evenement, canal`,
            [entiteId, utilisateurId],
          )
        ).rows
      : [];
    const activite = utilisateurId
      ? await client.query<{ n: string }>(
          `SELECT count(*)::text AS n FROM audit.journal_audit WHERE entite_id = $1 AND utilisateur_id = $2`,
          [entiteId, utilisateurId],
        )
      : null;
    const dernieresActions = utilisateurId
      ? (
          await client.query(
            `SELECT horodatage, action, objet_type, adresse_ip FROM audit.journal_audit
             WHERE entite_id = $1 AND utilisateur_id = $2 ORDER BY horodatage DESC LIMIT 50`,
            [entiteId, utilisateurId],
          )
        ).rows
      : [];
    const demandes = utilisateurId
      ? (
          await client.query(
            `SELECT type_droit, statut, message, reponse, cree_le, traite_le
             FROM identite.demande_droit_personne WHERE entite_id = $1 AND demandeur_utilisateur_id = $2
             ORDER BY cree_le DESC`,
            [entiteId, utilisateurId],
          )
        ).rows
      : [];
    return {
      genereLe: new Date().toISOString(),
      responsableDuTraitement: entite.rows[0]?.raison_sociale ?? null,
      finalites: [
        'Gestion et traçabilité du patrimoine (détention, mouvements, inventaires des biens)',
        'Gestion des habilitations et de la sécurité des accès',
        'Journal d’audit réglementaire',
      ],
      conservation: {
        donneesAgentApresDepartMois: entite.rows[0]?.conservation_agents_mois ?? 60,
        journalAudit:
          'Conservé au titre des obligations de traçabilité (journal chaîné, non modifiable) ; non anonymisable.',
        documentsSignes: 'Conservés avec les pièces justificatives (obligations comptables).',
      },
      agent,
      compte,
      profils,
      biensDetenus,
      historiqueAffectations: affectations,
      signatures,
      preferencesNotification: preferences,
      activite: { nombreActionsJournalisees: Number(activite?.rows[0]?.n ?? 0), dernieresActions },
      demandesDroits: demandes,
    };
  }

  // ---------------------------------------------------------------- demandes des personnes

  async deposerDemande(
    entiteId: string,
    acteur: { utilisateurId: string; agentId: string | null },
    demande: { typeDroit: TypeDroit; message: string },
    contexte: ContexteTrace,
  ): Promise<DemandeDroit> {
    return this.base.avecEntites([entiteId], async (client) => {
      const ouvertes = await client.query(
        `SELECT 1 FROM identite.demande_droit_personne
         WHERE entite_id = $1 AND demandeur_utilisateur_id = $2 AND type_droit = $3 AND statut IN ('RECUE', 'EN_COURS')`,
        [entiteId, acteur.utilisateurId, demande.typeDroit],
      );
      if (ouvertes.rows[0]) {
        throw new ErreurMetier('DOUBLON', 'Une demande de même nature est déjà en cours de traitement.');
      }
      const r = await client.query<{ id: string }>(
        `INSERT INTO identite.demande_droit_personne
           (entite_id, demandeur_utilisateur_id, agent_id, type_droit, message, echeance, cree_par)
         SELECT $1, $2, $3, $4, $5, current_date + e.delai_reponse_droits_jours, $2
         FROM referentiel.entite e WHERE e.id = $1
         RETURNING id`,
        [entiteId, acteur.utilisateurId, acteur.agentId, demande.typeDroit, demande.message],
      );
      const id = r.rows[0]!.id;
      await this.journal.insererModification(
        client,
        entiteId,
        acteur.utilisateurId,
        'demande_droit_personne',
        id,
        null,
        { typeDroit: demande.typeDroit, statut: 'RECUE' },
        contexte,
        `Demande de ${LIBELLES_DROITS[demande.typeDroit]} (données personnelles)`,
      );
      const responsables = await client.query<{ id: string }>(
        `SELECT DISTINCT u.id
         FROM identite.utilisateur u
         JOIN identite.attribution_profil ap ON ap.utilisateur_id = u.id AND ap.statut = 'ACTIVE'
         JOIN identite.profil_permission pp ON pp.profil_id = ap.profil_id
         JOIN identite.permission pe ON pe.id = pp.permission_id
         WHERE pe.objet = 'donnees-personnelles' AND pe.action = 'gerer'
           AND u.statut = 'ACTIF' AND u.entite_rattachement_id = $1 AND u.id <> $2`,
        [entiteId, acteur.utilisateurId],
      );
      for (const resp of responsables.rows) {
        await this.notifications.emettreInApp(client, {
          entiteId,
          destinataireId: resp.id,
          typeEvenement: 'TACHE_A_TRAITER',
          titre: 'Demande relative aux données personnelles',
          message: `Nouvelle demande de ${LIBELLES_DROITS[demande.typeDroit]} à traiter (Administration › Données personnelles).`,
          objetType: 'demande_droit_personne',
          objetId: id,
          priorite: 'HAUTE',
          creePar: acteur.utilisateurId,
          evenementId: id,
        });
      }
      return this.lireDemande(client, entiteId, id);
    });
  }

  async mesDemandes(entiteId: string, utilisateurId: string): Promise<DemandeDroit[]> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query<LigneDemande>(
        `${SELECT_DEMANDE} WHERE d.entite_id = $1 AND d.demandeur_utilisateur_id = $2 ORDER BY d.cree_le DESC`,
        [entiteId, utilisateurId],
      );
      return r.rows.map(versDemande);
    });
  }

  async demandes(entiteId: string, ouvertesSeulement: boolean): Promise<DemandeDroit[]> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query<LigneDemande>(
        `${SELECT_DEMANDE} WHERE d.entite_id = $1 ${ouvertesSeulement ? "AND d.statut IN ('RECUE','EN_COURS')" : ''}
         ORDER BY (d.statut IN ('RECUE','EN_COURS')) DESC, d.echeance, d.cree_le DESC LIMIT 500`,
        [entiteId],
      );
      return r.rows.map(versDemande);
    });
  }

  private async lireDemande(client: PoolClient, entiteId: string, id: string): Promise<DemandeDroit> {
    const r = await client.query<LigneDemande>(`${SELECT_DEMANDE} WHERE d.entite_id = $1 AND d.id = $2`, [
      entiteId,
      id,
    ]);
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Demande introuvable.');
    return versDemande(r.rows[0]);
  }

  async traiterDemande(
    entiteId: string,
    id: string,
    version: number,
    utilisateurId: string,
    decision: { statut: 'EN_COURS' | 'TRAITEE' | 'REJETEE'; reponse: string | null },
    contexte: ContexteTrace,
  ): Promise<DemandeDroit> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await client.query<{
        statut: string;
        version: number;
        demandeur_utilisateur_id: string;
        type_droit: TypeDroit;
      }>(
        `SELECT statut, version, demandeur_utilisateur_id, type_droit FROM identite.demande_droit_personne
         WHERE entite_id = $1 AND id = $2 FOR UPDATE`,
        [entiteId, id],
      );
      const d = avant.rows[0];
      if (!d) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Demande introuvable.');
      if (d.version !== version)
        throw new ErreurMetier('VERSION_PERIMEE', 'La demande a été modifiée entre-temps.');
      if (d.statut === 'TRAITEE' || d.statut === 'REJETEE') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Cette demande est déjà close.');
      }
      if (d.demandeur_utilisateur_id === utilisateurId) {
        throw new ErreurMetier('SEPARATION_DES_TACHES', 'Une personne ne traite pas sa propre demande.');
      }
      if (decision.statut !== 'EN_COURS' && (!decision.reponse || decision.reponse.trim().length < 3)) {
        throw new ErreurMetier(
          'REQUETE_INVALIDE',
          'Une réponse motivée est obligatoire pour clore la demande.',
        );
      }
      const close = decision.statut !== 'EN_COURS';
      await client.query(
        `UPDATE identite.demande_droit_personne
         SET statut = $3, reponse = coalesce($4, reponse),
             traite_par = CASE WHEN $5::boolean THEN $6::uuid ELSE traite_par END,
             traite_le = CASE WHEN $5::boolean THEN now() ELSE traite_le END,
             modifie_par = $6
         WHERE entite_id = $1 AND id = $2`,
        [entiteId, id, decision.statut, decision.reponse?.trim() || null, close, utilisateurId],
      );
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'demande_droit_personne',
        id,
        { statut: d.statut },
        { statut: decision.statut },
        contexte,
        decision.reponse ?? 'Prise en charge de la demande',
      );
      if (close) {
        await this.notifications.emettreInApp(client, {
          entiteId,
          destinataireId: d.demandeur_utilisateur_id,
          typeEvenement: 'TRAITEMENT_TERMINE',
          titre: `Votre demande de ${LIBELLES_DROITS[d.type_droit]} a reçu une réponse`,
          message: `${decision.statut === 'TRAITEE' ? 'Demande traitée' : 'Demande rejetée'} : ${decision.reponse}`,
          objetType: 'demande_droit_personne',
          objetId: id,
          creePar: utilisateurId,
          evenementId: createUuidDepuis(`droit:${id}:${decision.statut}`),
        });
      }
      return this.lireDemande(client, entiteId, id);
    });
  }

  // ---------------------------------------------------------------- conservation et anonymisation

  async politique(
    entiteId: string,
  ): Promise<{ conservationAgentsMois: number; delaiReponseDroitsJours: number }> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query<{ conservation_agents_mois: number; delai_reponse_droits_jours: number }>(
        `SELECT conservation_agents_mois, delai_reponse_droits_jours FROM referentiel.entite WHERE id = $1`,
        [entiteId],
      );
      return {
        conservationAgentsMois: r.rows[0]!.conservation_agents_mois,
        delaiReponseDroitsJours: r.rows[0]!.delai_reponse_droits_jours,
      };
    });
  }

  async modifierPolitique(
    entiteId: string,
    utilisateurId: string,
    p: { conservationAgentsMois: number; delaiReponseDroitsJours: number },
    contexte: ContexteTrace,
  ): Promise<{ conservationAgentsMois: number; delaiReponseDroitsJours: number }> {
    if (p.conservationAgentsMois < 12 || p.conservationAgentsMois > 240) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Durée de conservation : entre 12 et 240 mois.');
    }
    if (p.delaiReponseDroitsJours < 1 || p.delaiReponseDroitsJours > 90) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Délai de réponse : entre 1 et 90 jours.');
    }
    await this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.politiqueAvec(client, entiteId);
      await client.query(
        `UPDATE referentiel.entite SET conservation_agents_mois = $2, delai_reponse_droits_jours = $3, modifie_par = $4
         WHERE id = $1`,
        [entiteId, p.conservationAgentsMois, p.delaiReponseDroitsJours, utilisateurId],
      );
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'entite',
        entiteId,
        avant,
        p,
        contexte,
        'Politique de conservation des données personnelles',
      );
    });
    return p;
  }

  private async politiqueAvec(client: PoolClient, entiteId: string) {
    const r = await client.query<{ conservation_agents_mois: number; delai_reponse_droits_jours: number }>(
      `SELECT conservation_agents_mois, delai_reponse_droits_jours FROM referentiel.entite WHERE id = $1`,
      [entiteId],
    );
    return {
      conservationAgentsMois: r.rows[0]!.conservation_agents_mois,
      delaiReponseDroitsJours: r.rows[0]!.delai_reponse_droits_jours,
    };
  }

  /** Agents partis dont la durée de conservation est échue et non encore anonymisés. */
  async echeances(entiteId: string): Promise<AgentAAnonymiser[]> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query<{
        id: string;
        matricule: string;
        nom: string;
        prenoms: string;
        date_depart: string;
        fin: string;
      }>(
        `SELECT a.id, a.matricule, a.nom, a.prenoms, a.date_depart::text,
                (a.date_depart + make_interval(months => e.conservation_agents_mois))::date::text AS fin
         FROM referentiel.agent a JOIN referentiel.entite e ON e.id = a.entite_id
         WHERE a.entite_id = $1 AND a.statut = 'PARTI' AND a.anonymise_le IS NULL
           AND a.date_depart + make_interval(months => e.conservation_agents_mois) <= current_date
         ORDER BY a.date_depart`,
        [entiteId],
      );
      const liste: AgentAAnonymiser[] = [];
      for (const a of r.rows) {
        liste.push({
          agentId: a.id,
          matricule: a.matricule,
          nomComplet: `${a.prenoms} ${a.nom}`,
          dateDepart: a.date_depart,
          finConservation: a.fin,
          blocages: await this.blocages(client, entiteId, a.id),
        });
      }
      return liste;
    });
  }

  private async blocages(client: PoolClient, entiteId: string, agentId: string): Promise<string[]> {
    const r = await client.query<{ biens: string; pieces: string; compte_actif: boolean }>(
      `SELECT
         (SELECT count(*)::text FROM patrimoine.bien WHERE entite_id = $1 AND detenteur_agent_id = $2 AND statut <> 'SORTI') AS biens,
         (SELECT count(*)::text FROM mouvement.piece_mouvement
            WHERE entite_id = $1 AND (detenteur_agent_id = $2 OR restituant_agent_id = $2)
              AND statut NOT IN ('CLOTURE', 'RECEPTIONNE', 'REJETE', 'ANNULE')) AS pieces,
         EXISTS (SELECT 1 FROM identite.utilisateur WHERE agent_id = $2 AND statut = 'ACTIF') AS compte_actif`,
      [entiteId, agentId],
    );
    const b = r.rows[0]!;
    const blocages: string[] = [];
    if (Number(b.biens) > 0) blocages.push(`${b.biens} bien(s) encore détenu(s) : restitution préalable`);
    if (Number(b.pieces) > 0) blocages.push(`${b.pieces} pièce(s) de mouvement en cours`);
    if (b.compte_actif) blocages.push('compte de connexion encore actif : le suspendre d’abord');
    return blocages;
  }

  /**
   * Anonymisation d'un agent parti (droit à l'effacement / fin de conservation) : identité,
   * coordonnées et compte associé sont remplacés ; l'historique des biens reste exploitable.
   */
  async anonymiserAgent(
    entiteId: string,
    agentId: string,
    utilisateurId: string,
    motif: string,
    contexte: ContexteTrace,
  ): Promise<{ agentId: string; matricule: string; anonymiseLe: string }> {
    return this.base.avecEntites([entiteId], async (client) => {
      const a = await client.query<{ statut: string; anonymise_le: Date | null }>(
        `SELECT statut, anonymise_le FROM referentiel.agent WHERE entite_id = $1 AND id = $2 FOR UPDATE`,
        [entiteId, agentId],
      );
      const agent = a.rows[0];
      if (!agent) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Agent introuvable.');
      if (agent.anonymise_le) throw new ErreurMetier('TRANSITION_INTERDITE', 'Cet agent est déjà anonymisé.');
      if (agent.statut !== 'PARTI') {
        throw new ErreurMetier(
          'TRANSITION_INTERDITE',
          'Seul un agent parti peut être anonymisé (enregistrer son départ).',
        );
      }
      const blocages = await this.blocages(client, entiteId, agentId);
      if (blocages.length > 0) {
        throw new ErreurMetier(
          'TRANSITION_INTERDITE',
          `Anonymisation impossible : ${blocages.join(' ; ')}.`,
          {
            complements: { blocages },
          },
        );
      }
      const jeton = createHash('sha256').update(agentId).digest('hex').slice(0, 10).toUpperCase();
      const matricule = `ANON-${jeton}`;
      await client.query(
        `UPDATE referentiel.agent
         SET matricule = $3, nom = 'ANONYMISÉ', prenoms = 'Agent', fonction = NULL,
             email_professionnel = NULL, telephone_professionnel = NULL, anonymise_le = now(), modifie_par = $4
         WHERE entite_id = $1 AND id = $2`,
        [entiteId, agentId, matricule, utilisateurId],
      );
      await client.query(
        `UPDATE identite.utilisateur
         SET email = 'anonyme-' || lower($2) || '@anonyme.invalid', telephone = NULL,
             photo_profil_document_id = NULL, signature_document_id = NULL,
             jeton_premiere_connexion_hash = NULL, jeton_premiere_connexion_expire_le = NULL,
             anonymise_le = now(), modifie_par = $3
         WHERE agent_id = $1 AND anonymise_le IS NULL`,
        [agentId, jeton, utilisateurId],
      );
      await client.query(
        `DELETE FROM notification.preference_notification
         WHERE utilisateur_id IN (SELECT id FROM identite.utilisateur WHERE agent_id = $1)`,
        [agentId],
      );
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'agent',
        agentId,
        { anonymise: false },
        { anonymise: true, matricule },
        contexte,
        motif,
      );
      return { agentId, matricule, anonymiseLe: new Date().toISOString() };
    });
  }
}

/** UUID v5-like déterministe (idempotence des notifications). */
function createUuidDepuis(cle: string): string {
  const h = createHash('sha256').update(cle).digest();
  const b = Buffer.from(h.subarray(0, 16));
  b[6] = (b[6]! & 0x0f) | 0x50;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const hex = b.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
