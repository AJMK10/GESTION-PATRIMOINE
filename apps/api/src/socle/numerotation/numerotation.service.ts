import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';

/**
 * Numérotation sans trou (RG-T07). Le numéro n'est consommé que si la transaction
 * appelante est validée : un annulation le restitue.
 */
@Injectable()
export class NumerotationService {
  async prochain(client: PoolClient, entiteId: string, type: string, periode = ''): Promise<string> {
    const resultat = await client.query<{ numero: string }>(
      `SELECT socle.prochain_numero($1::uuid, $2, $3)::text AS numero`,
      [entiteId, type, periode],
    );
    const numero = resultat.rows[0]?.numero;
    if (!numero) throw new Error(`Numéro non attribué pour ${type}.`);
    return numero;
  }
}
