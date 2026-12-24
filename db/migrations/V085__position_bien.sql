-- V085 — Position GPS propre à chaque bien, relevée par le téléphone à chaque scan d'inventaire.
-- Une ligne par bien : la dernière position assez précise. Elle ne vaut que pour le lieu où le bien
-- se trouvait ce jour-là : s'il change de lieu ensuite, la carte reprend la position de son lieu.
-- Table neuve seulement : pas de balayage des autres tables (application en marche en ligne).

CREATE TABLE patrimoine.position_bien (
    bien_id          uuid          PRIMARY KEY REFERENCES patrimoine.bien (id),
    entite_id        uuid          NOT NULL REFERENCES referentiel.entite (id),
    latitude         numeric(9,6)  NOT NULL CHECK (latitude BETWEEN -90 AND 90),
    longitude        numeric(9,6)  NOT NULL CHECK (longitude BETWEEN -180 AND 180),
    precision_m      numeric(9,2)  CHECK (precision_m IS NULL OR precision_m >= 0),
    localisation_id  uuid          REFERENCES referentiel.localisation (id),
    source           text          NOT NULL CHECK (source IN ('INVENTAIRE')),
    constat_id       uuid,
    releve_le        timestamptz   NOT NULL,
    releve_par       uuid          NOT NULL,
    modifie_le       timestamptz   NOT NULL DEFAULT now()
);
CREATE INDEX ix_position_bien_entite ON patrimoine.position_bien (entite_id);
COMMENT ON TABLE patrimoine.position_bien IS
    'Dernière position GPS d''un bien relevée au scan d''inventaire (matrice n° 26), avec le lieu du bien ce jour-là.';

REVOKE ALL ON patrimoine.position_bien FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON patrimoine.position_bien TO sigp_app;
ALTER TABLE patrimoine.position_bien ENABLE ROW LEVEL SECURITY;
CREATE POLICY rls_entite ON patrimoine.position_bien FOR ALL TO sigp_app
    USING (entite_id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[]))
    WITH CHECK (entite_id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[]));

DO $$
BEGIN
    IF current_user <> 'sigp_migration' AND pg_has_role(current_user, 'sigp_migration', 'SET') THEN
        ALTER TABLE patrimoine.position_bien OWNER TO sigp_migration;
    END IF;
END $$;
