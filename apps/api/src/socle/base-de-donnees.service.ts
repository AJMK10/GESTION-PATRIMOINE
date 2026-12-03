import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { Pool, type PoolClient } from 'pg';

import { JETON_CONFIGURATION, type Configuration } from './configuration.js';

/** Entité qui ne correspond à rien : contexte RLS vide sans erreur de conversion uuid. */
const AUCUNE_ENTITE = '00000000-0000-0000-0000-000000000000';

/**
 * Accès PostgreSQL sous le rôle sigp_api (soumis à la RLS, D-11).
 * Chaque opération fixe `sigp.entites` pour la durée de sa transaction (SET LOCAL via set_config).
 */
@Injectable()
export class BaseDeDonnees implements OnModuleDestroy {
  private readonly pool: Pool;

  constructor(@Inject(JETON_CONFIGURATION) configuration: Configuration) {
    this.pool = new Pool({ connectionString: configuration.baseDeDonnees, max: 10 });
  }

  async avecEntites<T>(
    entiteIds: readonly string[],
    operation: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('sigp.entites', $1, true)`, [
        entiteIds.join(',') || AUCUNE_ENTITE,
      ]);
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
