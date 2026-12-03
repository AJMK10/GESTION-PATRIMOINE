-- =============================================================================
-- SIGP — V036 : réactiver les transitions L2 (prêt / maintenance)
-- V031 / V032 avaient posé actif=true, mais un rejeu partiel / seed pouvait
-- laisser T07–T10 inactifs → BIEN_TRANSITION_INTERDITE en « Erreur interne ».
-- =============================================================================

UPDATE patrimoine.transition_statut
SET actif = true
WHERE code IN ('T07', 'T08', 'T09', 'T10');
