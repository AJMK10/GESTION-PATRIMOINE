-- =============================================================================
-- SIGP — V042 : permissions assurance:* + clarification flotte (hors V015)
-- Polices / sinistres sortent d'immobilier / exploitation-vehicule.
-- =============================================================================

INSERT INTO identite.permission (numero, objet, action, libelle, portee, sensibilite, lot, cree_par)
VALUES
    ('149', 'assurance', 'lire', 'Polices et sinistres (lecture)', 'E, S', ARRAY[]::text[], 'L2', '00000000-0000-0000-0000-000000000000'),
    ('150', 'assurance', 'gerer', 'Saisir / modifier polices et sinistres', 'E, S', ARRAY[]::text[], 'L2', '00000000-0000-0000-0000-000000000000'),
    ('151', 'assurance', 'valider', 'Valider sinistres et avenants sensibles', 'E, S', ARRAY['S1']::text[], 'L2', '00000000-0000-0000-0000-000000000000')
ON CONFLICT (objet, action) DO NOTHING;

-- Attributions : DPAT + gestionnaire patrimoine + DAF (lecture) + parc auto + auditeur
INSERT INTO identite.profil_permission (profil_id, permission_id, qualificatif, note, cree_par)
SELECT pr.id, pe.id, v.qualificatif, NULL, '00000000-0000-0000-0000-000000000000'::uuid
FROM (VALUES
    ('DIRECTEUR_PATRIMOINE', 'assurance', 'lire', NULL::text),
    ('DIRECTEUR_PATRIMOINE', 'assurance', 'gerer', NULL::text),
    ('DIRECTEUR_PATRIMOINE', 'assurance', 'valider', NULL::text),
    ('GESTIONNAIRE_PATRIMOINE', 'assurance', 'lire', NULL::text),
    ('GESTIONNAIRE_PATRIMOINE', 'assurance', 'gerer', NULL::text),
    ('DIRECTEUR_FINANCIER', 'assurance', 'lire', NULL::text),
    ('GESTIONNAIRE_PARC_AUTO', 'assurance', 'lire', 'v'),
    ('GESTIONNAIRE_PARC_AUTO', 'assurance', 'gerer', 'v'),
    ('RESPONSABLE_MAINTENANCE', 'assurance', 'lire', NULL::text),
    ('AUDITEUR', 'assurance', 'lire', NULL::text)
) AS v(profil_code, objet, action, qualificatif)
JOIN identite.profil pr ON pr.code = v.profil_code
JOIN identite.permission pe ON pe.objet = v.objet AND pe.action = v.action
WHERE NOT EXISTS (
    SELECT 1 FROM identite.profil_permission pp
    WHERE pp.profil_id = pr.id AND pp.permission_id = pe.id
);
