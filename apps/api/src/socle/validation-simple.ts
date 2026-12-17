import type { PoolClient } from 'pg';

/**
 * L'entité a-t-elle choisi la validation simple (V066) ? Alors l'auteur d'un mouvement interne ou d'un
 * inventaire peut le valider lui-même. Sinon la séparation des tâches s'applique (RG-DRT-01).
 */
export async function estEnValidationSimple(client: PoolClient, entiteId: string): Promise<boolean> {
  const r = await client.query<{ validation_simple: boolean }>(
    `SELECT validation_simple FROM referentiel.entite WHERE id = $1`,
    [entiteId],
  );
  return r.rows[0]?.validation_simple === true;
}
