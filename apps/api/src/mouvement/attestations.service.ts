import { createHash, randomBytes, randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import type {
  AttestationNonDetention,
  CreationAttestationNonDetention,
  DemandeSignature,
} from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { type ContexteTrace, JournalService } from '../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';
import { NumerotationService } from '../socle/numerotation/numerotation.service.js';

/** Attestations de non-détention / quitus (US-042). */
@Injectable()
export class AttestationsService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
    @Inject(NumerotationService) private readonly numeros: NumerotationService,
  ) {}

  async lire(entiteId: string, id: string): Promise<AttestationNonDetention> {
    return this.base.avecEntites([entiteId], async (client) => this.vue(client, entiteId, id));
  }

  async demander(
    entiteId: string,
    agentId: string,
    utilisateurId: string,
    corps: CreationAttestationNonDetention,
    cleIdempotence: string,
    contexte: ContexteTrace,
  ): Promise<{ attestation: AttestationNonDetention; rejouee: boolean }> {
    const empreinte = createHash('sha256')
      .update(JSON.stringify({ agentId, ...corps }))
      .digest('hex');
    return this.base.avecEntites([entiteId], async (client) => {
      const existante = await client.query<{
        empreinte_requete: string;
        statut: string;
        reponse: unknown;
      }>(
        `SELECT empreinte_requete, statut, reponse FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`,
        [utilisateurId, cleIdempotence],
      );
      if (existante.rows[0]) {
        const ligne = existante.rows[0]!;
        if (ligne.empreinte_requete !== empreinte) {
          throw new ErreurMetier('CLE_IDEMPOTENCE_REUTILISEE', 'Clé d’idempotence déjà utilisée.');
        }
        if (ligne.statut === 'EN_COURS') {
          throw new ErreurMetier('REQUETE_IDEMPOTENTE_EN_COURS', 'Requête idempotente en cours.');
        }
        return { attestation: ligne.reponse as AttestationNonDetention, rejouee: true };
      }
      await client.query(
        `INSERT INTO socle.cle_idempotence (cle, utilisateur_id, entite_id, methode, route, empreinte_requete)
         VALUES ($1,$2,$3,'POST',$4,$5)`,
        [
          cleIdempotence,
          utilisateurId,
          entiteId,
          `POST /api/v1/agents/${agentId}/attestations-non-detention`,
          empreinte,
        ],
      );
      try {
        const agent = await client.query(`SELECT 1 FROM referentiel.agent WHERE entite_id = $1 AND id = $2`, [
          entiteId,
          agentId,
        ]);
        if (!agent.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Agent introuvable.');

        const actifs = await client.query<{ n: string }>(
          `SELECT count(*)::text AS n FROM patrimoine.bien
           WHERE entite_id = $1 AND detenteur_agent_id = $2 AND statut = 'EN_SERVICE'`,
          [entiteId, agentId],
        );
        if (Number(actifs.rows[0]!.n) > 0) {
          throw new ErreurMetier(
            'TRANSITION_INTERDITE',
            'L’agent détient encore des biens : restitution préalable obligatoire.',
            { regle: 'RG-MVT-04' },
          );
        }
        const engages = await client.query<{ n: string }>(
          `SELECT count(*)::text AS n FROM patrimoine.bien b
           WHERE b.entite_id = $1 AND b.detenteur_agent_id = $2 AND b.engagement_piece_id IS NOT NULL`,
          [entiteId, agentId],
        );
        if (Number(engages.rows[0]!.n) > 0) {
          throw new ErreurMetier(
            'BIEN_DEJA_ENGAGE',
            'Des biens de l’agent sont encore engagés dans une pièce.',
          );
        }
        const pieces = await client.query<{ n: string }>(
          `SELECT count(*)::text AS n FROM mouvement.piece_mouvement
           WHERE entite_id = $1 AND detenteur_agent_id = $2
             AND statut IN ('BROUILLON', 'SOUMIS', 'EN_VALIDATION', 'VALIDE')`,
          [entiteId, agentId],
        );
        if (Number(pieces.rows[0]!.n) > 0) {
          throw new ErreurMetier(
            'TRANSITION_INTERDITE',
            'Des pièces de mouvement sont encore ouvertes pour cet agent.',
          );
        }

        const id = randomUUID();
        const jeton = randomBytes(16).toString('hex');
        const date = new Date().toISOString().slice(0, 10);
        const entite = await client.query<{ code: string }>(
          `SELECT code FROM referentiel.entite WHERE id = $1`,
          [entiteId],
        );
        const annee = date.slice(0, 4);
        const seq = await this.numeros.prochain(client, entiteId, 'ATT', annee);
        const numero = `ATT-${entite.rows[0]!.code}-${annee}-${seq.padStart(6, '0')}`;

        await client.query(
          `INSERT INTO mouvement.attestation_non_detention
             (id, entite_id, numero, agent_id, date_attestation, demande_par, jeton_verification,
              statut, cree_par, version)
           VALUES ($1,$2,$3,$4,$5::date,$6,$7,'BROUILLON',$6,1)`,
          [id, entiteId, numero, agentId, date, utilisateurId, jeton],
        );
        void corps;
        const vue = await this.vue(client, entiteId, id);
        await client.query(
          `UPDATE socle.cle_idempotence SET statut = 'TERMINE', code_http = 201, reponse = $3::jsonb
           WHERE utilisateur_id = $1 AND cle = $2`,
          [utilisateurId, cleIdempotence, JSON.stringify(vue)],
        );
        await this.journal.insererCreation(
          client,
          entiteId,
          utilisateurId,
          'attestation_non_detention',
          id,
          { agentId, numero },
          contexte,
        );
        return { attestation: vue, rejouee: false };
      } catch (erreur) {
        await client.query(`DELETE FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`, [
          utilisateurId,
          cleIdempotence,
        ]);
        throw erreur;
      }
    });
  }

  async signer(
    entiteId: string,
    id: string,
    utilisateurId: string,
    demande: DemandeSignature,
    cleIdempotence: string,
    contexte: ContexteTrace,
  ): Promise<{ attestation: AttestationNonDetention; rejouee: boolean }> {
    const empreinte = createHash('sha256')
      .update(JSON.stringify({ id, ...demande }))
      .digest('hex');
    return this.base.avecEntites([entiteId], async (client) => {
      const existante = await client.query<{
        empreinte_requete: string;
        statut: string;
        reponse: unknown;
      }>(
        `SELECT empreinte_requete, statut, reponse FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`,
        [utilisateurId, cleIdempotence],
      );
      if (existante.rows[0]) {
        const ligne = existante.rows[0]!;
        if (ligne.empreinte_requete !== empreinte) {
          throw new ErreurMetier('CLE_IDEMPOTENCE_REUTILISEE', 'Clé d’idempotence déjà utilisée.');
        }
        if (ligne.statut === 'EN_COURS') {
          throw new ErreurMetier('REQUETE_IDEMPOTENTE_EN_COURS', 'Requête idempotente en cours.');
        }
        return { attestation: ligne.reponse as AttestationNonDetention, rejouee: true };
      }
      await client.query(
        `INSERT INTO socle.cle_idempotence (cle, utilisateur_id, entite_id, methode, route, empreinte_requete)
         VALUES ($1,$2,$3,'POST',$4,$5)`,
        [
          cleIdempotence,
          utilisateurId,
          entiteId,
          `POST /api/v1/attestations-non-detention/${id}/signature`,
          empreinte,
        ],
      );
      try {
        const avant = await client.query<{
          id: string;
          statut: string;
          demande_par: string;
          version: number;
        }>(
          `SELECT id, statut, demande_par, version FROM mouvement.attestation_non_detention
           WHERE entite_id = $1 AND id = $2 FOR UPDATE`,
          [entiteId, id],
        );
        if (!avant.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Attestation introuvable.');
        const a = avant.rows[0]!;
        if (a.statut !== 'BROUILLON' && a.statut !== 'SOUMIS') {
          throw new ErreurMetier('TRANSITION_INTERDITE', 'Cette attestation n’est plus signable.');
        }
        if (a.demande_par === utilisateurId) {
          throw new ErreurMetier('SEPARATION_DES_TACHES', 'Le demandeur ne peut pas signer l’attestation.', {
            regle: 'RG-DRT-01',
          });
        }
        if (demande.decision === 'REFUSER') {
          if (!demande.motif || demande.motif.trim().length < 3) {
            throw new ErreurMetier('REQUETE_INVALIDE', 'Motif obligatoire en cas de refus.');
          }
          await client.query(
            `UPDATE mouvement.attestation_non_detention
             SET statut = 'ANNULEE', motif_annulation = $2, signataire_id = $3,
                 modifie_par = $3, modifie_le = now(), version = version + 1
             WHERE id = $1`,
            [id, demande.motif.trim(), utilisateurId],
          );
        } else {
          await client.query(
            `UPDATE mouvement.attestation_non_detention
             SET statut = 'DELIVREE', signataire_id = $2,
                 modifie_par = $2, modifie_le = now(), version = version + 1
             WHERE id = $1`,
            [id, utilisateurId],
          );
        }
        const vue = await this.vue(client, entiteId, id);
        await client.query(
          `UPDATE socle.cle_idempotence SET statut = 'TERMINE', code_http = 200, reponse = $3::jsonb
           WHERE utilisateur_id = $1 AND cle = $2`,
          [utilisateurId, cleIdempotence, JSON.stringify(vue)],
        );
        await this.journal.insererModification(
          client,
          entiteId,
          utilisateurId,
          'attestation_non_detention',
          id,
          { statut: a.statut },
          { statut: vue.statut, decision: demande.decision },
          contexte,
          demande.decision === 'SIGNER' ? 'Signature attestation' : demande.motif,
        );
        return { attestation: vue, rejouee: false };
      } catch (erreur) {
        await client.query(`DELETE FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`, [
          utilisateurId,
          cleIdempotence,
        ]);
        throw erreur;
      }
    });
  }

  private async vue(client: PoolClient, entiteId: string, id: string): Promise<AttestationNonDetention> {
    const r = await client.query<{
      id: string;
      entite_id: string;
      numero: string;
      agent_id: string;
      date_attestation: string;
      statut: string;
      demande_par: string;
      jeton_verification: string;
      document_id: string | null;
      version: number;
      cree_le: Date;
      motif_annulation: string | null;
    }>(
      `SELECT id, entite_id, numero, agent_id, date_attestation::text, statut, demande_par,
              jeton_verification, document_id, version, cree_le, motif_annulation
       FROM mouvement.attestation_non_detention
       WHERE entite_id = $1 AND id = $2`,
      [entiteId, id],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Attestation introuvable.');
    return mapAttestation(r.rows[0]!);
  }
}

function mapAttestation(r: {
  id: string;
  entite_id: string;
  numero: string;
  agent_id: string;
  date_attestation: string;
  statut: string;
  demande_par: string;
  jeton_verification: string;
  document_id: string | null;
  version: number;
  cree_le: Date;
  motif_annulation: string | null;
}): AttestationNonDetention {
  const statutApi =
    r.statut === 'BROUILLON'
      ? 'BROUILLON'
      : r.statut === 'SOUMIS'
        ? 'SOUMISE'
        : r.statut === 'ANNULEE'
          ? 'ANNULEE'
          : 'CLOTUREE';
  return {
    id: r.id,
    entiteId: r.entite_id,
    numero: r.numero,
    statut: statutApi,
    initiateurId: r.demande_par,
    agentId: r.agent_id,
    dateEmission: r.date_attestation,
    jetonVerification: r.jeton_verification,
    ...(r.document_id ? { documentId: r.document_id } : {}),
    ...(r.motif_annulation ? { motif: r.motif_annulation } : {}),
    version: r.version,
    creeLe: r.cree_le.toISOString(),
  };
}
