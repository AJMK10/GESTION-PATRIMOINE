-- Supprime les structures e2e/orphelines ; conserve le socle seed + structures liées aux agents.
DO $purge$
DECLARE
  n int;
BEGIN
  LOOP
    DELETE FROM referentiel.structure s
    WHERE s.id NOT IN (
      SELECT id::uuid FROM (VALUES
        ('30000000-0000-0000-0000-000000000001'),
        ('30000000-0000-0000-0000-000000000002'),
        ('30000000-0000-0000-0000-000000000003'),
        ('30000000-0000-0000-0000-000000000004')
      ) v(id)
      UNION
      SELECT structure_id FROM referentiel.agent WHERE structure_id IS NOT NULL
    )
    AND NOT EXISTS (SELECT 1 FROM referentiel.structure e WHERE e.parent_id = s.id);
    GET DIAGNOSTICS n = ROW_COUNT;
    EXIT WHEN n = 0;
  END LOOP;
END
$purge$;

SELECT count(*) AS structures FROM referentiel.structure;
SELECT count(*) AS agents FROM referentiel.agent;
SELECT count(*) AS utilisateurs FROM identite.utilisateur;
