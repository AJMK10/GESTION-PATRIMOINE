import { Inject, Injectable } from '@nestjs/common';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import type { Acteur } from '../identite/acteur.js';
import { type ContexteTrace, JournalService } from '../audit/journal.service.js';
import { OutboxService } from '../outbox/outbox.service.js';

const AUCUNE_CONDITION = '{}';

export interface DemandeCircuit {
  entiteId: string;
  typeObjet: string;
  objetId: string;
  initiateurId: string;
  /** Montant de référence pour les seuils d'étape. Aucun seuil n'est livré : null les ignore. */
  montant: string | null;
  contexte: ContexteTrace;
}

interface Etape {
  id: string;
  rang: number;
  profil_id: string;
  delai_heures: number | null;
}

interface TacheCourante {
  id: string;
  statut: string;
  instance_id: string;
  circuit_id: string;
  rang: number;
  profil_code: string;
  assigne_a: string | null;
  initiateur_id: string;
  entite_id: string;
  objet_type: string;
  objet_id: string;
  montant: string | null;
}

export type Decision = 'APPROUVER' | 'REJETER' | 'RENVOYER';

/**
 * Moteur minimal des circuits (US-091, RG-DRT-01) : démarrer, approuver, rejeter, renvoyer.
 * La prise en charge, l'avis, la délégation de tâche et l'escalade restent à brancher avec la corbeille.
 * Les conditions de déclenchement d'un circuit (US-090) ne sont pas évaluées : seul un circuit valide sans condition est retenu.
 */
@Injectable()
export class WorkflowService {
  constructor(
    @Inject(JournalService) private readonly journal: JournalService,
    @Inject(OutboxService) private readonly outbox: OutboxService,
  ) {}

  async demarrer(
    client: PoolClient,
    demande: DemandeCircuit,
  ): Promise<{ instanceId: string; statut: 'EN_COURS' | 'APPROUVEE' }> {
    const circuit = await client.query<{ id: string }>(
      `SELECT id FROM workflow.definition_circuit
       WHERE entite_id = $1 AND type_objet = $2 AND statut = 'VALIDE' AND conditions = $3::jsonb AND date_effet <= current_date
       ORDER BY date_effet DESC, numero_version DESC
       LIMIT 1`,
      [demande.entiteId, demande.typeObjet, AUCUNE_CONDITION],
    );
    const circuitId = circuit.rows[0]?.id;
    if (!circuitId) {
      throw new ErreurMetier('CIRCUIT_ABSENT', 'Aucun circuit de validation en vigueur pour cet objet.', {
        regle: 'RG-DRT-01',
      });
    }

    const premiere = await this.etapeSuivante(client, circuitId, 0, demande.montant);
    const instance = await this.creerInstance(client, demande, circuitId, premiere);
    if (!premiere) {
      await this.clore(client, instance, 'APPROUVEE', demande.initiateurId, demande);
      return { instanceId: instance, statut: 'APPROUVEE' };
    }
    await this.ouvrirTache(client, demande.entiteId, instance, premiere, demande.initiateurId);
    return { instanceId: instance, statut: 'EN_COURS' };
  }

  async prendreEnCharge(client: PoolClient, tacheId: string, acteur: Acteur): Promise<void> {
    const tache = await this.verrouiller(client, tacheId);
    if (tache.statut !== 'A_TRAITER') {
      throw new ErreurMetier('TACHE_DEJA_TRAITEE', 'Cette tâche a déjà été traitée.');
    }
    if (tache.assigne_a && tache.assigne_a !== acteur.utilisateurId) {
      throw new ErreurMetier('TACHE_DEJA_TRAITEE', 'Cette tâche est prise en charge par un autre valideur.');
    }
    if (acteur.utilisateurId === tache.initiateur_id) {
      throw new ErreurMetier('SEPARATION_DES_TACHES', "L'initiateur ne peut pas traiter sa propre pièce.", {
        regle: 'RG-DRT-01',
      });
    }
    if (!acteur.profils.includes(tache.profil_code)) {
      throw new ErreurMetier('ACCES_REFUSE', "Le profil de l'étape n'est pas attribué à cet utilisateur.");
    }
    await client.query(
      `UPDATE workflow.tache
       SET assigne_a = $2, modifie_le = clock_timestamp(), modifie_par = $2, version = version + 1
       WHERE id = $1`,
      [tache.id, acteur.utilisateurId],
    );
  }

  async decider(
    client: PoolClient,
    tacheId: string,
    acteur: Acteur,
    decision: Decision,
    motif: string | null,
    contexte: ContexteTrace,
  ): Promise<{ statutInstance: string }> {
    if ((decision === 'REJETER' || decision === 'RENVOYER') && !motif?.trim()) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Le motif est obligatoire.');
    }
    const tache = await this.verrouiller(client, tacheId);
    this.controlerActeur(tache, acteur);
    await this.controlerEtapeUnique(client, tache, acteur.utilisateurId);

    const statutTache =
      decision === 'APPROUVER' ? 'APPROUVEE' : decision === 'REJETER' ? 'REJETEE' : 'RETOURNEE';
    await client.query(
      `UPDATE workflow.tache
       SET statut = $2, traite_par = $3, traite_le = clock_timestamp(), commentaire = $4,
           modifie_le = clock_timestamp(), modifie_par = $3, version = version + 1
       WHERE id = $1`,
      [tache.id, statutTache, acteur.utilisateurId, motif?.trim() || null],
    );

    if (decision === 'APPROUVER') {
      const suivante = await this.etapeSuivante(client, tache.circuit_id, tache.rang, tache.montant);
      if (suivante) {
        await client.query(
          `UPDATE workflow.instance_circuit
           SET etape_courante = $2, modifie_le = clock_timestamp(), modifie_par = $3, version = version + 1
           WHERE id = $1`,
          [tache.instance_id, suivante.rang, acteur.utilisateurId],
        );
        await this.ouvrirTache(client, tache.entite_id, tache.instance_id, suivante, tache.initiateur_id);
        return { statutInstance: 'EN_COURS' };
      }
    }

    const statutInstance =
      decision === 'APPROUVER' ? 'APPROUVEE' : decision === 'REJETER' ? 'REJETEE' : 'RETOURNEE';
    await this.clore(client, tache.instance_id, statutInstance, acteur.utilisateurId, {
      entiteId: tache.entite_id,
      typeObjet: tache.objet_type,
      objetId: tache.objet_id,
      initiateurId: tache.initiateur_id,
      montant: tache.montant,
      contexte,
    });
    return { statutInstance };
  }

  private controlerActeur(tache: TacheCourante, acteur: Acteur): void {
    if (tache.statut !== 'A_TRAITER') {
      throw new ErreurMetier('TACHE_DEJA_TRAITEE', 'Cette tâche a déjà été traitée.');
    }
    if (tache.assigne_a && tache.assigne_a !== acteur.utilisateurId) {
      throw new ErreurMetier('TACHE_DEJA_TRAITEE', 'Cette tâche est prise en charge par un autre valideur.');
    }
    if (acteur.utilisateurId === tache.initiateur_id) {
      throw new ErreurMetier('SEPARATION_DES_TACHES', "L'initiateur ne peut pas valider sa propre pièce.", {
        regle: 'RG-DRT-01',
      });
    }
    if (!acteur.profils.includes(tache.profil_code)) {
      throw new ErreurMetier('ACCES_REFUSE', "Le profil de l'étape n'est pas attribué à cet utilisateur.");
    }
  }

  private async controlerEtapeUnique(
    client: PoolClient,
    tache: TacheCourante,
    utilisateurId: string,
  ): Promise<void> {
    const deja = await client.query(
      `SELECT 1 FROM workflow.tache
       WHERE instance_id = $1 AND traite_par = $2 AND statut = 'APPROUVEE' AND id <> $3`,
      [tache.instance_id, utilisateurId, tache.id],
    );
    if (deja.rowCount) {
      throw new ErreurMetier(
        'SEPARATION_DES_TACHES',
        'Une même personne ne peut approuver qu’une étape de cette pièce.',
        {
          regle: 'RG-DRT-01',
        },
      );
    }
  }

  private async creerInstance(
    client: PoolClient,
    demande: DemandeCircuit,
    circuitId: string,
    premiere: Etape | undefined,
  ): Promise<string> {
    try {
      const creee = await client.query<{ id: string }>(
        `INSERT INTO workflow.instance_circuit
           (entite_id, circuit_id, objet_type, objet_id, montant, initiateur_id, statut, etape_courante, cree_par)
         VALUES ($1, $2, $3, $4, $5, $6, 'EN_COURS', $7, $6)
         RETURNING id`,
        [
          demande.entiteId,
          circuitId,
          demande.typeObjet,
          demande.objetId,
          demande.montant,
          demande.initiateurId,
          premiere?.rang ?? null,
        ],
      );
      return creee.rows[0]!.id;
    } catch (erreur) {
      if (erreur instanceof Error && 'code' in erreur && erreur.code === '23505') {
        throw new ErreurMetier('DOUBLON', 'Une validation est déjà en cours pour cet objet.');
      }
      throw erreur;
    }
  }

  private async ouvrirTache(
    client: PoolClient,
    entiteId: string,
    instanceId: string,
    etape: Etape,
    initiateurId: string,
  ): Promise<void> {
    await client.query(
      `INSERT INTO workflow.tache
         (entite_id, instance_id, etape_id, rang, profil_id, initiateur_id, echeance, cree_par)
       VALUES ($1, $2, $3, $4, $5, $6,
               CASE WHEN $7::int IS NULL THEN NULL ELSE clock_timestamp() + make_interval(hours => $7) END,
               $6)`,
      [entiteId, instanceId, etape.id, etape.rang, etape.profil_id, initiateurId, etape.delai_heures],
    );
  }

  private async etapeSuivante(
    client: PoolClient,
    circuitId: string,
    rang: number,
    montant: string | null,
  ): Promise<Etape | undefined> {
    const etapes = await client.query<Etape>(
      `SELECT id, rang, profil_id, delai_heures
       FROM workflow.etape_circuit
       WHERE circuit_id = $1 AND rang > $2
         AND (
           ($3::numeric IS NULL AND seuil_min IS NULL AND seuil_max IS NULL)
           OR ($3::numeric IS NOT NULL AND (seuil_min IS NULL OR seuil_min <= $3) AND (seuil_max IS NULL OR seuil_max >= $3))
         )
       ORDER BY rang
       LIMIT 1`,
      [circuitId, rang, montant],
    );
    return etapes.rows[0];
  }

  private async verrouiller(client: PoolClient, tacheId: string): Promise<TacheCourante> {
    const lignes = await client.query<TacheCourante>(
      `SELECT t.id, t.statut, t.instance_id, i.circuit_id, t.rang, pr.code AS profil_code, t.assigne_a, t.initiateur_id,
              t.entite_id, i.objet_type, i.objet_id, i.montant::text AS montant
       FROM workflow.tache t
       JOIN workflow.instance_circuit i ON i.id = t.instance_id
       JOIN identite.profil pr ON pr.id = t.profil_id
       WHERE t.id = $1
       FOR UPDATE OF t, i`,
      [tacheId],
    );
    const tache = lignes.rows[0];
    if (!tache) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Tâche introuvable.');
    return tache;
  }

  private async clore(
    client: PoolClient,
    instanceId: string,
    statut: 'APPROUVEE' | 'REJETEE' | 'RETOURNEE',
    acteurId: string,
    demande: DemandeCircuit,
  ): Promise<void> {
    await client.query(
      `UPDATE workflow.instance_circuit
       SET statut = $2, termine_le = clock_timestamp(), modifie_le = clock_timestamp(), modifie_par = $3, version = version + 1
       WHERE id = $1`,
      [instanceId, statut, acteurId],
    );
    const typeEvenement =
      statut === 'APPROUVEE' ? 'PieceValidee' : statut === 'REJETEE' ? 'PieceRejetee' : 'PieceRenvoyee';
    await this.outbox.deposer(client, {
      entiteId: demande.entiteId,
      typeEvenement,
      agregatType: demande.typeObjet,
      agregatId: demande.objetId,
      chargeUtile: { instanceId, statut },
      correlationId: demande.contexte.correlationId,
    });
    await this.journal.insererModification(
      client,
      demande.entiteId,
      acteurId,
      'instance_circuit',
      instanceId,
      { statut: 'EN_COURS' },
      { statut },
      demande.contexte,
    );
  }
}
