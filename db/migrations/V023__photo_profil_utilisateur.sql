-- =============================================================================
-- SIGP — V023 : photo de profil utilisateur (extension US-002 / UX AdminKit)
-- Distincte de signature_document_id (signature scannée pour PV, US-093).
-- =============================================================================

ALTER TABLE identite.utilisateur
    ADD COLUMN IF NOT EXISTS photo_profil_document_id uuid;

ALTER TABLE identite.utilisateur
    DROP CONSTRAINT IF EXISTS fk_utilisateur_photo_profil;

ALTER TABLE identite.utilisateur
    ADD CONSTRAINT fk_utilisateur_photo_profil
    FOREIGN KEY (photo_profil_document_id) REFERENCES document.document (id);

COMMENT ON COLUMN identite.utilisateur.photo_profil_document_id IS
  'Photo de profil affichée dans l''UI (AdminKit) ; distincte de la signature scannée.';
