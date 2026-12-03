-- SIGP — V028 : attestation de non-détention — brouillon / signature (US-042 quitus)

ALTER TABLE mouvement.attestation_non_detention
    ALTER COLUMN signataire_id DROP NOT NULL;

ALTER TABLE mouvement.attestation_non_detention
    DROP CONSTRAINT IF EXISTS ck_attestation_sod;

ALTER TABLE mouvement.attestation_non_detention
    DROP CONSTRAINT IF EXISTS attestation_non_detention_statut_check;

ALTER TABLE mouvement.attestation_non_detention
    ADD CONSTRAINT attestation_non_detention_statut_check
        CHECK (statut IN ('BROUILLON', 'SOUMIS', 'DELIVREE', 'ANNULEE'));

ALTER TABLE mouvement.attestation_non_detention
    ALTER COLUMN statut SET DEFAULT 'BROUILLON';

ALTER TABLE mouvement.attestation_non_detention
    ADD CONSTRAINT ck_attestation_sod
        CHECK (signataire_id IS NULL OR signataire_id <> demande_par);

COMMENT ON COLUMN mouvement.attestation_non_detention.statut IS
    'BROUILLON (demande), DELIVREE (signée), ANNULEE ; SOUMIS réservé.';
