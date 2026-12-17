-- =============================================================================
-- V068 : la personne qui a inscrit l'organisation accède à toutes les fonctions. Les espaces déjà
-- créés reçoivent les profils que l'inscription donne désormais ; les règles à deux personnes
-- restent contrôlées action par action.
-- =============================================================================
WITH proprietaires AS (
    SELECT DISTINCT ON (a.utilisateur_id) a.id, a.utilisateur_id, a.demande_par, a.approuve_par,
           a.motif, a.cree_par
    FROM identite.attribution_profil a
    JOIN identite.profil p ON p.id = a.profil_id AND p.code = 'ADMIN_SYSTEME'
    WHERE a.motif = 'Inscription SaaS (propriétaire de l''espace)'
      AND a.statut = 'ACTIVE'
      AND a.date_fin IS NULL
    ORDER BY a.utilisateur_id, a.cree_le
), ajouts AS (
    INSERT INTO identite.attribution_profil
        (utilisateur_id, profil_id, statut, demande_par, approuve_par, approuve_le, motif, cree_par)
    SELECT o.utilisateur_id, p.id, 'ACTIVE', o.demande_par, o.approuve_par, now(), o.motif, o.cree_par
    FROM proprietaires o
    CROSS JOIN identite.profil p
    WHERE p.code IN ('COMPTABLE', 'DIRECTEUR_FINANCIER', 'RESPONSABLE_MAINTENANCE',
                     'GESTIONNAIRE_PARC_AUTO', 'MEMBRE_COMMISSION')
      AND NOT EXISTS (SELECT 1 FROM identite.attribution_profil d
                      WHERE d.utilisateur_id = o.utilisateur_id AND d.profil_id = p.id
                        AND d.statut IN ('ACTIVE', 'EN_ATTENTE_APPROBATION'))
    RETURNING id, utilisateur_id
)
INSERT INTO identite.perimetre_attribution (attribution_id, type_element, element_id, entite_id, cree_par)
SELECT n.id, pa.type_element, pa.element_id, pa.entite_id, pa.cree_par
FROM ajouts n
JOIN proprietaires o ON o.utilisateur_id = n.utilisateur_id
JOIN identite.perimetre_attribution pa ON pa.attribution_id = o.id;
