-- =============================================================================
-- SIGP — V037 : L2 Partie II — flotte (carburant/missions), fiches immeuble
-- CDC F-AUTO-02/03/04, F-IMMO-01
-- =============================================================================

ALTER TABLE exploitation.evenement_vehicule
    ADD COLUMN IF NOT EXISTS litres numeric(18, 3),
    ADD COLUMN IF NOT EXISTS litres_aux_100 numeric(18, 3),
    ADD COLUMN IF NOT EXISTS alerte_consommation boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS destination text,
    ADD COLUMN IF NOT EXISTS motif_mission text;

ALTER TABLE exploitation.fiche_vehicule
    ADD COLUMN IF NOT EXISTS vin text,
    ADD COLUMN IF NOT EXISTS energie text,
    ADD COLUMN IF NOT EXISTS categorie_usage text
        CHECK (categorie_usage IS NULL OR categorie_usage IN ('SERVICE', 'FONCTION', 'POOL', 'ENGIN', 'AUTRE')),
    ADD COLUMN IF NOT EXISTS puissance_fiscale numeric(18, 2);

CREATE TABLE IF NOT EXISTS exploitation.fiche_immeuble (
    id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id             uuid NOT NULL REFERENCES referentiel.entite (id),
    bien_id               uuid NOT NULL UNIQUE REFERENCES patrimoine.bien (id),
    localisation_id       uuid REFERENCES referentiel.localisation (id),
    type_immeuble         text NOT NULL DEFAULT 'BUREAU'
                          CHECK (type_immeuble IN (
                            'TERRAIN_NU', 'BATI', 'LOGEMENT', 'BUREAU', 'ENTREPOT', 'AUTRE'
                          )),
    adresse               text,
    superficie_terrain_m2 numeric(18, 2),
    superficie_batie_m2   numeric(18, 2),
    titre_foncier         text,
    acd_reference         text,
    lot                   text,
    ilot                  text,
    statut_juridique      text NOT NULL DEFAULT 'PROPRIETE'
                          CHECK (statut_juridique IN (
                            'PROPRIETE', 'BAIL_EMPHYTEOTIQUE', 'LOCATION',
                            'AFFECTATION_ADMINISTRATIVE', 'LITIGE', 'AUTRE'
                          )),
    domaine               text CHECK (domaine IS NULL OR domaine IN ('PUBLIC', 'PRIVE')),
    annee_construction    integer,
    nb_niveaux            integer,
    valeur_venale         numeric(18, 2),
    date_expertise        date,
    latitude              numeric(10, 7),
    longitude             numeric(10, 7),
    cree_le               timestamptz NOT NULL DEFAULT now(),
    cree_par              uuid NOT NULL,
    modifie_le            timestamptz,
    modifie_par           uuid,
    version               integer NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS ix_fiche_immeuble_entite
    ON exploitation.fiche_immeuble (entite_id);

COMMENT ON TABLE exploitation.fiche_immeuble IS
  'Fiche terrain/immeuble (CDC F-IMMO-01) rattachée à un bien patrimoine.';

SELECT socle.attacher_triggers_techniques('exploitation');
