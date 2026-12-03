-- Réinitialise l'organigramme PILOTE : garde uniquement la racine ENTITE,
-- libère les codes (DAF, DPAT, etc.) pour réutilisation.

BEGIN;

UPDATE referentiel.agent a
SET structure_id = '30000000-0000-0000-0000-000000000001',
    modifie_le = now()
WHERE a.entite_id = '20000000-0000-0000-0000-000000000001'
  AND a.structure_id IS DISTINCT FROM '30000000-0000-0000-0000-000000000001';

DO $reset$
DECLARE
  n int;
BEGIN
  LOOP
    DELETE FROM referentiel.structure s
    WHERE s.entite_id = '20000000-0000-0000-0000-000000000001'
      AND s.id <> '30000000-0000-0000-0000-000000000001'
      AND NOT EXISTS (SELECT 1 FROM referentiel.structure e WHERE e.parent_id = s.id);
    GET DIAGNOSTICS n = ROW_COUNT;
    EXIT WHEN n = 0;
  END LOOP;
END
$reset$;

COMMIT;

SELECT code, libelle, niveau, statut
FROM referentiel.structure
WHERE entite_id = '20000000-0000-0000-0000-000000000001'
ORDER BY code;

SELECT a.matricule, s.code AS structure
FROM referentiel.agent a
JOIN referentiel.structure s ON s.id = a.structure_id
WHERE a.entite_id = '20000000-0000-0000-0000-000000000001'
ORDER BY a.matricule;
