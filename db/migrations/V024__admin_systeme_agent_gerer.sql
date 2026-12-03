-- =============================================================================
-- SIGP — V024 : ADMIN_SYSTEME peut gérer les agents (assistant création compte US-002)
-- Aligné sur le parcours AdminKit : créer agent (matricule) puis compte.
-- =============================================================================

INSERT INTO identite.profil_permission (profil_id, permission_id, qualificatif, note, cree_par)
SELECT pr.id, pe.id, NULL, NULL, '00000000-0000-0000-0000-000000000000'::uuid
FROM identite.profil pr
JOIN identite.permission pe ON pe.code = '035'
WHERE pr.code = 'ADMIN_SYSTEME'
  AND NOT EXISTS (
    SELECT 1 FROM identite.profil_permission pp
    WHERE pp.profil_id = pr.id AND pp.permission_id = pe.id
  );
