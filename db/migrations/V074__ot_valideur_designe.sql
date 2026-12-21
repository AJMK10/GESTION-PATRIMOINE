-- =============================================================================
-- SIGP — V074 : interventions (OT) — valideur désigné et validation simple
-- =============================================================================
-- En validation « Contrôlée », l'auteur choisit nommément la personne qui validera
-- l'intervention (elle reçoit une notification). En validation « Simple » (V066),
-- l'auteur peut valider lui-même : auto_valide le trace et lève la séparation des tâches.

ALTER TABLE maintenance.ordre_travail
    ADD COLUMN IF NOT EXISTS valideur_designe_id uuid REFERENCES identite.utilisateur (id),
    ADD COLUMN IF NOT EXISTS auto_valide boolean NOT NULL DEFAULT false;

ALTER TABLE maintenance.ordre_travail DROP CONSTRAINT IF EXISTS ck_ot_sod;
ALTER TABLE maintenance.ordre_travail
    ADD CONSTRAINT ck_ot_sod CHECK (valide_par IS NULL OR valide_par <> initie_par OR auto_valide);
