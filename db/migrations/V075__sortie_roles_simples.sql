-- =============================================================================
-- V075 — Sortie d'un bien possible avec les rôles simples.
--
-- Avant : seule la personne ayant le profil DIRECTEUR_FINANCIER pouvait valider une
-- exécution de sortie, et seul GESTIONNAIRE_PATRIMOINE pouvait l'exécuter. Aucun rôle
-- proposé à l'invitation (Administrateur, Gestionnaire, Comptable) ne donnait la
-- validation : dans un espace client, la sortie restait bloquée dès que la propriétaire
-- avait elle-même lancé l'exécution.
--
-- Après : le rôle Administrateur (profil DIRECTEUR_PATRIMOINE) peut exécuter et valider,
-- le rôle Comptable (profil COMPTABLE) peut valider. La séparation des tâches reste
-- appliquée par le service : celui qui lance l'exécution ne peut pas la valider (RG-DRT-01).
-- =============================================================================

INSERT INTO identite.profil_permission (profil_id, permission_id, qualificatif, note, cree_par)
SELECT pr.id, pe.id, NULL, NULL, '00000000-0000-0000-0000-000000000000'::uuid
FROM (VALUES
    ('DIRECTEUR_PATRIMOINE', 'sortie', 'executer'),
    ('DIRECTEUR_PATRIMOINE', 'sortie', 'valider'),
    ('COMPTABLE', 'sortie', 'valider')
) AS v(profil_code, objet, action)
JOIN identite.profil pr ON pr.code = v.profil_code
JOIN identite.permission pe ON pe.objet = v.objet AND pe.action = v.action
WHERE NOT EXISTS (
    SELECT 1 FROM identite.profil_permission pp WHERE pp.profil_id = pr.id AND pp.permission_id = pe.id
);
