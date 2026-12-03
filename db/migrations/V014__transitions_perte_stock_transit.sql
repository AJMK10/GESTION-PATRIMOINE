-- =============================================================================
-- SIGP — V014 : perte / vol d'un bien en stock ou en transit
-- Décision R-01 (registre des décisions, revue de cohérence du 30/11/2026),
-- répond à Q-54, Q-69, Q-71. Q-35 reste applicable : un écart d'inventaire seul
-- ne change pas le statut ; seule une déclaration de perte / vol qualifiée le fait.
-- =============================================================================

INSERT INTO patrimoine.transition_statut (code, statut_de, statut_vers, declencheur, lot, mode_sortie_requis, source, actif) VALUES
    ('T23', 'EN_STOCK',   'MANQUANT', 'Déclaration de perte / vol qualifiée (bien en stock)',                          'L1', NULL, 'R-01 (Q-69, Q-71)', true),
    ('T24', 'EN_TRANSIT', 'MANQUANT', 'Non-réception confirmée ou déclaration de perte / vol qualifiée (bien en transit)', 'L1', NULL, 'R-01 (Q-54, Q-69)', true),
    ('T25', 'MANQUANT',   'EN_STOCK', 'Bien retrouvé dont le statut antérieur était En stock ou En transit',           'L1', NULL, 'R-01', true);
