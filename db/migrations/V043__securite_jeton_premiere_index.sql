-- =============================================================================
-- SIGP — V043 : index lookup jeton 1ʳᵉ connexion
-- Le jeton démo « SIGP-INIT-DEV » (hash V041) reste utilisable en dév.
-- En production, l'API refuse ce jeton (premiere-connexion.controller).
-- Pour purger manuellement une base : UPDATE … WHERE hash = '<hash V041>'.
-- =============================================================================

CREATE INDEX IF NOT EXISTS ix_utilisateur_jeton_premiere
  ON identite.utilisateur (jeton_premiere_connexion_hash)
  WHERE jeton_premiere_connexion_hash IS NOT NULL;

COMMENT ON INDEX identite.ix_utilisateur_jeton_premiere IS
  'Lookup invitation 1ʳᵉ connexion (V043, durcissement sécu).';

SELECT socle.transferer_propriete();
SELECT socle.appliquer_securite();
