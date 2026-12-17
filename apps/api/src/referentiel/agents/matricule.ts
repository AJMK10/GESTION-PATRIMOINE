import type { PoolClient } from 'pg';

/**
 * Prochain matricule de l'entité : M0001, M0002… Les matricules d'une autre forme (logiciel de paie,
 * import) sont ignorés. Le verrou tient jusqu'à la fin de la transaction : deux créations simultanées
 * ne reçoivent jamais le même numéro.
 */
export async function prochainMatricule(client: PoolClient, entiteId: string): Promise<string> {
  await client.query(`SELECT pg_advisory_xact_lock(hashtext('matricule_agent:' || $1))`, [entiteId]);
  const r = await client.query<{ suivant: string }>(
    `SELECT (coalesce(max(substr(matricule, 2)::int), 0) + 1)::text AS suivant
     FROM referentiel.agent WHERE entite_id = $1 AND matricule ~ '^M[0-9]{4,6}$'`,
    [entiteId],
  );
  return `M${r.rows[0]!.suivant.padStart(4, '0')}`;
}
