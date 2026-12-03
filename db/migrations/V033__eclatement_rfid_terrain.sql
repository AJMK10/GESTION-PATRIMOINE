-- =============================================================================
-- SIGP — V033 : éclatement lot + RFID/NFC + photos terrain OT + rapprochement
-- =============================================================================

-- RFID / NFC sur le bien (Q-14 L2)
ALTER TABLE patrimoine.bien
    ADD COLUMN IF NOT EXISTS identifiant_rfid text;
ALTER TABLE patrimoine.bien
    ADD COLUMN IF NOT EXISTS support_etiquette text
        CHECK (support_etiquette IS NULL OR support_etiquette IN (
            'CODE_128', 'QR', 'LES_DEUX', 'RFID', 'NFC', 'RFID_QR'
        ));
CREATE UNIQUE INDEX IF NOT EXISTS ux_bien_rfid
    ON patrimoine.bien (entite_id, identifiant_rfid)
    WHERE identifiant_rfid IS NOT NULL;
COMMENT ON COLUMN patrimoine.bien.identifiant_rfid IS 'Identifiant RFID/NFC physique (Vague 1 extras, Q-14).';
COMMENT ON COLUMN patrimoine.bien.support_etiquette IS 'Support d''étiquette effectif du bien (QR/CB/RFID/NFC).';

-- Élargir type étiquette catégorie (référentiel)
DO $$
DECLARE
  nom text;
BEGIN
  SELECT conname INTO nom
  FROM pg_constraint
  WHERE conrelid = 'referentiel.categorie'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) ILIKE '%type_etiquette%';
  IF nom IS NOT NULL THEN
    EXECUTE format('ALTER TABLE referentiel.categorie DROP CONSTRAINT %I', nom);
  END IF;
END $$;
ALTER TABLE referentiel.categorie
    ADD CONSTRAINT categorie_type_etiquette_check
    CHECK (type_etiquette IN (
        'CODE_128', 'QR', 'LES_DEUX', 'AUCUNE', 'RFID', 'NFC', 'RFID_QR'
    ));

-- Photos avant/après sur compte-rendu OT (terrain)
ALTER TABLE maintenance.compte_rendu
    ADD COLUMN IF NOT EXISTS photo_avant_document_id uuid REFERENCES document.document (id);
ALTER TABLE maintenance.compte_rendu
    ADD COLUMN IF NOT EXISTS photo_apres_document_id uuid REFERENCES document.document (id);
ALTER TABLE maintenance.compte_rendu
    ADD COLUMN IF NOT EXISTS signature_base64 text;

-- Quantité sur ligne pièce (éclatement multi-unités)
ALTER TABLE patrimoine.ligne_piece_patrimoine
    ADD COLUMN IF NOT EXISTS quantite integer NOT NULL DEFAULT 1 CHECK (quantite > 0);

-- Lien rapprochement comptable ↔ campagne inventaire (physique ↔ comptable)
ALTER TABLE comptabilite.rapprochement_comptable
    ADD COLUMN IF NOT EXISTS campagne_inventaire_id uuid REFERENCES inventaire.campagne (id);
ALTER TABLE comptabilite.rapprochement_comptable
    ADD COLUMN IF NOT EXISTS nb_ecarts_physiques integer NOT NULL DEFAULT 0;
COMMENT ON COLUMN comptabilite.rapprochement_comptable.campagne_inventaire_id IS
    'Campagne inventaire croisée pour rapprochement physique↔comptable renforcé.';
