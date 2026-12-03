-- =============================================================================
-- SIGP — V041 : durcissement sécurité (1ʳᵉ connexion + documents)
-- - Jeton one-shot pour définir le mot de passe (anti prise de compte)
-- =============================================================================

ALTER TABLE identite.utilisateur
  ADD COLUMN IF NOT EXISTS jeton_premiere_connexion_hash text,
  ADD COLUMN IF NOT EXISTS jeton_premiere_connexion_expire_le timestamptz;

COMMENT ON COLUMN identite.utilisateur.jeton_premiere_connexion_hash IS
  'Empreinte SHA-256 du jeton d''invitation one-shot pour la 1ʳᵉ connexion mobile.';
COMMENT ON COLUMN identite.utilisateur.jeton_premiere_connexion_expire_le IS
  'Expiration du jeton de 1ʳᵉ connexion (TTL).';

-- Comptes déjà en attente de MDP : jeton démo « SIGP-INIT-DEV » (dev uniquement).
-- SHA-256 hex de « SIGP-INIT-DEV » (utf8).
UPDATE identite.utilisateur
SET
  jeton_premiere_connexion_hash = '4157416f89e4b98ca9b8bb6b4d924a0c3cd3f7d8e147ff3cd87a5f6e471b906a',
  jeton_premiere_connexion_expire_le = now() + interval '90 days'
WHERE mot_de_passe_a_definir = true
  AND jeton_premiere_connexion_hash IS NULL;

SELECT socle.transferer_propriete();
SELECT socle.appliquer_securite();
