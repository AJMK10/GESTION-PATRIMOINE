-- =============================================================================
-- SIGP — V039 : L2 priorités — flotte pool/infractions, loyers/occupations, SLA OT
-- =============================================================================

-- SLA heures selon priorité (paramètre simple sur OT déjà présent date_limite_sla)
ALTER TABLE maintenance.ordre_travail
    ADD COLUMN IF NOT EXISTS demarre_le timestamptz,
    ADD COLUMN IF NOT EXISTS cloture_le timestamptz,
    ADD COLUMN IF NOT EXISTS heures_sla integer;

-- Réservation / ordre de mission pool (F-AUTO-03)
CREATE TABLE IF NOT EXISTS exploitation.reservation_vehicule (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id           uuid NOT NULL REFERENCES referentiel.entite (id),
    numero              text,
    fiche_vehicule_id   uuid REFERENCES exploitation.fiche_vehicule (id),
    demandeur_id        uuid NOT NULL,
    chauffeur_agent_id  uuid,
    date_debut          timestamptz NOT NULL,
    date_fin            timestamptz NOT NULL,
    destination         text NOT NULL,
    motif               text,
    nb_passagers        integer NOT NULL DEFAULT 1 CHECK (nb_passagers >= 1),
    km_depart           numeric(18, 2),
    km_retour           numeric(18, 2),
    statut              text NOT NULL DEFAULT 'DEMANDEE'
                        CHECK (statut IN (
                          'DEMANDEE', 'VALIDEE', 'ATTRIBUEE', 'EN_COURS',
                          'TERMINEE', 'REJETEE', 'ANNULEE'
                        )),
    valide_par          uuid,
    motif_rejet         text,
    cree_le             timestamptz NOT NULL DEFAULT now(),
    cree_par            uuid NOT NULL,
    modifie_le          timestamptz,
    modifie_par         uuid,
    version             integer NOT NULL DEFAULT 0,
    CONSTRAINT ck_resa_dates CHECK (date_fin > date_debut)
);
CREATE INDEX IF NOT EXISTS ix_resa_vehicule_entite
    ON exploitation.reservation_vehicule (entite_id, statut, date_debut);

-- Infractions (F-AUTO-04)
CREATE TABLE IF NOT EXISTS exploitation.infraction_vehicule (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id         uuid NOT NULL REFERENCES referentiel.entite (id),
    fiche_vehicule_id uuid NOT NULL REFERENCES exploitation.fiche_vehicule (id),
    agent_id          uuid,
    date_infraction   date NOT NULL,
    libelle           text NOT NULL,
    montant_amende    numeric(18, 2),
    imputee           boolean NOT NULL DEFAULT false,
    statut            text NOT NULL DEFAULT 'DECLAREE'
                      CHECK (statut IN ('DECLAREE', 'IMPUTEE', 'REGLEE', 'CONTESTEE')),
    cree_le           timestamptz NOT NULL DEFAULT now(),
    cree_par          uuid NOT NULL,
    modifie_le        timestamptz,
    modifie_par       uuid,
    version           integer NOT NULL DEFAULT 0
);

-- Occupations immobilières (F-IMMO-03)
CREATE TABLE IF NOT EXISTS exploitation.occupation_immeuble (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id         uuid NOT NULL REFERENCES referentiel.entite (id),
    fiche_immeuble_id uuid NOT NULL REFERENCES exploitation.fiche_immeuble (id),
    occupant_libelle  text NOT NULL,
    type_occupant     text NOT NULL DEFAULT 'SERVICE'
                      CHECK (type_occupant IN ('SERVICE', 'AGENT', 'LOCATAIRE', 'AUTRE')),
    surface_m2        numeric(18, 2),
    date_debut        date NOT NULL,
    date_fin          date,
    actif             boolean NOT NULL DEFAULT true,
    cree_le           timestamptz NOT NULL DEFAULT now(),
    cree_par          uuid NOT NULL,
    modifie_le        timestamptz,
    modifie_par       uuid,
    version           integer NOT NULL DEFAULT 0
);

-- Appels de loyers (F-IMMO-03)
CREATE TABLE IF NOT EXISTS exploitation.appel_loyer (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id       uuid NOT NULL REFERENCES referentiel.entite (id),
    bail_id         uuid NOT NULL REFERENCES exploitation.bail (id),
    periode_debut   date NOT NULL,
    periode_fin     date NOT NULL,
    montant_du      numeric(18, 2) NOT NULL CHECK (montant_du >= 0),
    montant_paye    numeric(18, 2) NOT NULL DEFAULT 0 CHECK (montant_paye >= 0),
    date_echeance   date NOT NULL,
    date_paiement   date,
    statut          text NOT NULL DEFAULT 'EMIS'
                    CHECK (statut IN ('EMIS', 'PARTIEL', 'PAYE', 'IMPAYE', 'ANNULE')),
    cree_le         timestamptz NOT NULL DEFAULT now(),
    cree_par        uuid NOT NULL,
    modifie_le      timestamptz,
    modifie_par     uuid,
    version         integer NOT NULL DEFAULT 0,
    CONSTRAINT ck_appel_periode CHECK (periode_fin >= periode_debut)
);
CREATE INDEX IF NOT EXISTS ix_appel_loyer_bail ON exploitation.appel_loyer (bail_id, date_echeance);

-- Contentieux foncier léger (F-IMMO-04)
CREATE TABLE IF NOT EXISTS exploitation.contentieux_foncier (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id         uuid NOT NULL REFERENCES referentiel.entite (id),
    fiche_immeuble_id uuid REFERENCES exploitation.fiche_immeuble (id),
    libelle           text NOT NULL,
    parties           text,
    juridiction       text,
    etape             text NOT NULL DEFAULT 'OUVERT'
                      CHECK (etape IN ('OUVERT', 'INSTRUCTION', 'AUDIENCE', 'JUGEMENT', 'CLOS')),
    date_ouverture    date NOT NULL DEFAULT CURRENT_DATE,
    decision          text,
    cree_le           timestamptz NOT NULL DEFAULT now(),
    cree_par          uuid NOT NULL,
    modifie_le        timestamptz,
    modifie_par       uuid,
    version           integer NOT NULL DEFAULT 0
);

SELECT socle.attacher_triggers_techniques('exploitation');
SELECT socle.attacher_triggers_techniques('maintenance');
SELECT socle.transferer_propriete();
SELECT socle.appliquer_securite();
