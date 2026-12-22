-- V078 — Comptage d'inventaire pour les rôles simples.
-- Les rôles proposés à l'écran (Gestionnaire, Administrateur) ne donnaient pas le droit de télécharger
-- une zone ni de saisir les comptages (réservés à AGENT_INVENTAIRE / SUPERVISEUR_INVENTAIRE, que ni le
-- mode simple ni l'offre Particulier ne permettent d'attribuer) : l'application mobile refusait alors
-- de compter (« Permission zone:telecharger absente »). Gestionnaire (« fait les inventaires ») et
-- Directeur patrimoine (compris dans le rôle Administrateur) reçoivent ces deux droits, limités comme
-- pour les agents d'inventaire aux zones de la campagne (qualificatif Z).

INSERT INTO identite.profil_permission (profil_id, permission_id, qualificatif, note, cree_par)
SELECT pr.id, pe.id, 'Z', NULL, '00000000-0000-0000-0000-000000000000'::uuid
FROM (VALUES
    ('GESTIONNAIRE_PATRIMOINE', '110'),
    ('GESTIONNAIRE_PATRIMOINE', '111'),
    ('DIRECTEUR_PATRIMOINE', '110'),
    ('DIRECTEUR_PATRIMOINE', '111')
) AS v (profil, numero)
JOIN identite.profil pr ON pr.code = v.profil
JOIN identite.permission pe ON pe.numero = v.numero
WHERE NOT EXISTS (
    SELECT 1 FROM identite.profil_permission x WHERE x.profil_id = pr.id AND x.permission_id = pe.id
);
