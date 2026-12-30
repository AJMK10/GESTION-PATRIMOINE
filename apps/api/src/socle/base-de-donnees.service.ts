import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { Pool, type PoolClient } from 'pg';

import { JETON_CONFIGURATION, type Configuration } from './configuration.js';

/** Entité qui ne correspond à rien : contexte RLS vide sans erreur de conversion uuid. */
const AUCUNE_ENTITE = '00000000-0000-0000-0000-000000000000';

/**
 * Accès PostgreSQL sous un rôle soumis à la RLS (D-11) : sigp_api en local, ou le rôle
 * SIGP_ROLE_BASE (sigp_app) endossé à chaque transaction quand la connexion se fait avec le
 * propriétaire des tables (Render). Chaque opération fixe `sigp.entites` et ce rôle pour la durée
 * de sa transaction (SET LOCAL via set_config) : une connexion rendue au pool n'en garde rien.
 */
@Injectable()
export class BaseDeDonnees implements OnModuleDestroy {
  private readonly pool: Pool;
  private readonly role: string | null;

  constructor(@Inject(JETON_CONFIGURATION) configuration: Configuration) {
    this.pool = new Pool({ connectionString: configuration.baseDeDonnees, max: 10 });
    this.role = configuration.roleBase ?? null;
  }

  async avecEntites<T>(
    entiteIds: readonly string[],
    operation: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const entites = entiteIds.join(',') || AUCUNE_ENTITE;
      if (this.role) {
        // Refus du rôle = erreur : jamais de repli silencieux sur le propriétaire des tables.
        await client.query(`SELECT set_config('sigp.entites', $1, true), set_config('role', $2, true)`, [
          entites,
          this.role,
        ]);
      } else {
        await client.query(`SELECT set_config('sigp.entites', $1, true)`, [entites]);
      }
      const resultat = await operation(client);
      await client.query('COMMIT');
      return resultat;
    } catch (erreur) {
      await client.query('ROLLBACK');
      throw erreur;
    } finally {
      client.release();
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }
}
