-- V080 — Fin du comptage pour les rôles simples.
-- Valider un lieu compté (« J'ai fini ce lieu ») et clôturer un inventaire en un clic exigent
-- synchronisation:arbitrer, réservé à SUPERVISEUR_INVENTAIRE, profil que ni le mode simple ni l'offre
-- Particulier ne permettent d'attribuer : le bouton « Clôturer » n'apparaissait pour personne.
-- Comme V078 pour le comptage, Gestionnaire et Directeur patrimoine (rôle Administrateur) le reçoivent.

INSERT INTO identite.profil_permission (profil_id, permission_id, qualificatif, note, cree_par)
SELECT pr.id, pe.id, 'Z', NULL, '00000000-0000-0000-0000-000000000000'::uuid
FROM (VALUES
    ('GESTIONNAIRE_PATRIMOINE', '112'),
    ('DIRECTEUR_PATRIMOINE', '112')
) AS v (profil, numero)
JOIN identite.profil pr ON pr.code = v.profil
JOIN identite.permission pe ON pe.numero = v.numero
WHERE NOT EXISTS (
    SELECT 1 FROM identite.profil_permission x WHERE x.profil_id = pr.id AND x.permission_id = pe.id
);
