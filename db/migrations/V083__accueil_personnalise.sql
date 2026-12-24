-- V083 — Accueil personnalisé : chaque personne choisit, pour chaque entité, les blocs de son
-- tableau de bord (ordre, taille, masqués) et les chiffres affichés en haut.
-- Table neuve seulement : pas de balayage des autres tables (application en marche en ligne).

CREATE TABLE identite.disposition_accueil (
    utilisateur_id uuid        NOT NULL REFERENCES identite.utilisateur (id) ON DELETE CASCADE,
    entite_id      uuid        NOT NULL REFERENCES referentiel.entite (id),
    disposition    jsonb       NOT NULL CHECK (jsonb_typeof(disposition) = 'object' AND pg_column_size(disposition) <= 8192),
    modifie_le     timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (utilisateur_id, entite_id)
);
COMMENT ON TABLE identite.disposition_accueil IS
    'Disposition du tableau de bord choisie par une personne pour une entité (blocs, tailles, chiffres).';

REVOKE ALL ON identite.disposition_accueil FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON identite.disposition_accueil TO sigp_app;
ALTER TABLE identite.disposition_accueil ENABLE ROW LEVEL SECURITY;
CREATE POLICY rls_entite ON identite.disposition_accueil FOR ALL TO sigp_app
    USING (entite_id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[]))
    WITH CHECK (entite_id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[]));

DO $$
BEGIN
    IF current_user <> 'sigp_migration' AND pg_has_role(current_user, 'sigp_migration', 'SET') THEN
        ALTER TABLE identite.disposition_accueil OWNER TO sigp_migration;
    END IF;
END $$;
