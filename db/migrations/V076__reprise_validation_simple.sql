-- =============================================================================
-- SIGP — V076 : import des biens (reprise) en validation « Simple »
-- =============================================================================
-- La reprise exigeait trois personnes distinctes (déposant, valideur métier, valideur
-- comptable). Un client en validation « Simple » (V066) importe seul ses propres biens :
-- auto_valide le trace sur le lot et lève la séparation des tâches, comme V074 pour les OT.
-- En validation « Contrôlée », les trois personnes restent exigées.

ALTER TABLE socle.import_lot
    ADD COLUMN IF NOT EXISTS auto_valide boolean NOT NULL DEFAULT false;

ALTER TABLE socle.import_lot DROP CONSTRAINT IF EXISTS ck_import_sod_comptable;
ALTER TABLE socle.import_lot DROP CONSTRAINT IF EXISTS ck_import_sod_metier;
ALTER TABLE socle.import_lot DROP CONSTRAINT IF EXISTS ck_import_double_validation;

ALTER TABLE socle.import_lot
    ADD CONSTRAINT ck_import_sod_comptable
        CHECK (valide_comptable_par IS NULL OR valide_comptable_par <> initie_par OR auto_valide),
    ADD CONSTRAINT ck_import_sod_metier
        CHECK (valide_metier_par IS NULL OR valide_metier_par <> initie_par OR auto_valide),
    ADD CONSTRAINT ck_import_double_validation
        CHECK (statut NOT IN ('VALIDE', 'INTEGRE') OR type_import <> 'BIEN_REPRISE' OR auto_valide
               OR (valide_comptable_par IS NOT NULL AND valide_metier_par IS NOT NULL
                   AND valide_comptable_par <> valide_metier_par));

COMMENT ON COLUMN socle.import_lot.auto_valide IS
    'Validation « Simple » : une seule personne a déposé, validé et chargé la reprise (V076).';
