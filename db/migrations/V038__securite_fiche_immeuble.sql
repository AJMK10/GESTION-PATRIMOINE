-- =============================================================================
-- SIGP — V038 : droits + RLS sur fiche_immeuble (et colonnes flotte V037)
-- V037 créait les objets sans rappeler socle.appliquer_securite() →
-- permission denied for table fiche_immeuble pour sigp_app.
-- =============================================================================

SELECT socle.transferer_propriete();
SELECT socle.appliquer_securite();
