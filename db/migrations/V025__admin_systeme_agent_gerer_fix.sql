-- =============================================================================
-- SIGP — V025 : correction grant agent:gerer à ADMIN_SYSTEME (code ≠ numero)
-- =============================================================================

INSERT INTO identite.profil_permission (profil_id, permission_id, qualificatif, note, cree_par)
SELECT pr.id, pe.id, NULL, NULL, '00000000-0000-0000-0000-000000000000'::uuid
FROM identite.profil pr
JOIN identite.permission pe ON pe.objet = 'agent' AND pe.action = 'gerer'
WHERE pr.code = 'ADMIN_SYSTEME'
  AND NOT EXISTS (
    SELECT 1 FROM identite.profil_permission pp
    WHERE pp.profil_id = pr.id AND pp.permission_id = pe.id
  );
