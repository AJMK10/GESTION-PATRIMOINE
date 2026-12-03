import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';

/** Changement d'entité de travail mémorisé (US-007). Version de schéma : 1. */
export const EVENEMENT_ENTITE_RETENUE = 'EntiteDeTravailRetenue';

export interface EvenementADeposer {
  entiteId: string;
  typeEvenement: string;
  versionSchema?: number;
  agregatType: string;
  agregatId: string;
  chargeUtile: unknown;
  correlationId: string | null;
}

/**
 * Écrit un événement dans la même transaction que la modification métier (ADR-006, D-06).
 * Il n'existe que si cette transaction est validée. Le relais le publie ensuite.
 */
@Injectable()
export class OutboxService {
  async deposer(client: PoolClient, evenement: EvenementADeposer): Promise<void> {
    await client.query(
      `INSERT INTO socle.outbox_evenement
         (entite_id, type_evenement, version_schema, agregat_type, agregat_id, charge_utile, correlation_id)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
      [
        evenement.entiteId,
        evenement.typeEvenement,
        evenement.versionSchema ?? 1,
        evenement.agregatType,
        evenement.agregatId,
        JSON.stringify(evenement.chargeUtile),
        evenement.correlationId,
      ],
    );
  }
}
