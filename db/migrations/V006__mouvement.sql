-- =============================================================================
-- SIGP — V006 : contexte mouvement (pièces, lignes, affectations, panier, quitus)
-- Exigences : EF-MVT-01 à 07, EF-PORT-01 ; règles RG-MVT-01 à 04, RG-BIEN-03, RG-T04,
-- RG-T06, RG-T07, RG-DRT-01 ; décisions Q-33, Q-36, Q-41, Q-47, Q-54, Q-55, Q-83
-- =============================================================================

CREATE TABLE mouvement.piece_mouvement (
    id                          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id                   uuid NOT NULL REFERENCES referentiel.entite (id),
    entite_destination_id       uuid REFERENCES referentiel.entite (id),
    type_piece                  text NOT NULL CHECK (type_piece IN ('PV_PRISE_EN_CHARGE', 'BORDEREAU_TRANSFERT', 'PV_DECHARGE',
                                                                    'FICHE_PRET', 'PIECE_ANNULATION')),
    type_transfert              text CHECK (type_transfert IN ('CHANGEMENT_LOCAL', 'INTER_SERVICES', 'INTER_SITES', 'INTER_ENTITES')),
    numero                      text,
    statut                      text NOT NULL DEFAULT 'BROUILLON'
                                CHECK (statut IN ('BROUILLON', 'SOUMIS', 'EN_VALIDATION', 'VALIDE', 'EXPEDIE', 'RECEPTIONNE',
                                                  'CLOTURE', 'REJETE', 'ANNULE')),
    type_affectation            text CHECK (type_affectation IN ('INDIVIDUELLE', 'COLLECTIVE', 'POOL')),
    date_effet                  date NOT NULL,
    date_expedition_prevue      date,
    date_expedition             date,
    date_reception              date,
    date_retour_prevue          date,
    motif_id                    uuid REFERENCES referentiel.valeur_referentiel (id),
    motif                       text,
    observations                text,
    site_destination_id         uuid REFERENCES referentiel.localisation (id),
    structure_destination_id    uuid REFERENCES referentiel.structure (id),
    localisation_destination_id uuid REFERENCES referentiel.localisation (id),
    detenteur_agent_id          uuid REFERENCES referentiel.agent (id),
    detenteur_structure_id      uuid REFERENCES referentiel.structure (id),
    projet_id                   uuid REFERENCES referentiel.projet (id),
    restituant_agent_id         uuid REFERENCES referentiel.agent (id),
    restituant_structure_id     uuid REFERENCES referentiel.structure (id),
    agent_absent                boolean NOT NULL DEFAULT false,
    transporteur                text,
    reference_transport         text,
    mode_signature              text CHECK (mode_signature IN ('PORTAIL', 'TABLETTE', 'PAPIER_SCANNE')),
    signataire_agent_id         uuid REFERENCES referentiel.agent (id),
    signe_le                    timestamptz,
    motif_refus_signature       text,
    piece_annulee_id            uuid REFERENCES mouvement.piece_mouvement (id),
    instance_circuit_id         uuid,
    initie_par                  uuid NOT NULL,
    soumis_le                   timestamptz,
    valide_par                  uuid,
    valide_le                   timestamptz,
    receptionne_par             uuid,
    receptionne_le              timestamptz,
    motif_rejet                 text,
    motif_annulation            text,
    cree_le                     timestamptz NOT NULL DEFAULT now(),
    cree_par                    uuid NOT NULL,
    modifie_le                  timestamptz,
    modifie_par                 uuid,
    version                     integer NOT NULL DEFAULT 0,
    CONSTRAINT ck_piece_mvt_sod CHECK (valide_par IS NULL OR valide_par <> initie_par),
    CONSTRAINT ck_piece_mvt_sod_reception CHECK (receptionne_par IS NULL OR receptionne_par <> initie_par),
    CONSTRAINT ck_piece_mvt_validee CHECK (statut NOT IN ('VALIDE', 'EXPEDIE', 'RECEPTIONNE', 'CLOTURE')
                                           OR (numero IS NOT NULL AND valide_par IS NOT NULL AND valide_le IS NOT NULL)),
    CONSTRAINT ck_piece_mvt_rejet CHECK (statut <> 'REJETE' OR motif_rejet IS NOT NULL),
    CONSTRAINT ck_piece_mvt_transfert CHECK ((type_piece = 'BORDEREAU_TRANSFERT') = (type_transfert IS NOT NULL)),
    CONSTRAINT ck_piece_mvt_inter_entites CHECK ((type_transfert = 'INTER_ENTITES') = (entite_destination_id IS NOT NULL)
                                                 AND (entite_destination_id IS NULL OR entite_destination_id <> entite_id)),
    CONSTRAINT ck_piece_mvt_annulation CHECK ((type_piece = 'PIECE_ANNULATION') = (piece_annulee_id IS NOT NULL)),
    CONSTRAINT ck_piece_mvt_detenteur CHECK (detenteur_agent_id IS NULL OR detenteur_structure_id IS NULL),
    CONSTRAINT ck_piece_mvt_restituant CHECK (restituant_agent_id IS NULL OR restituant_structure_id IS NULL),
    CONSTRAINT ck_piece_mvt_affectation CHECK (type_piece <> 'PV_PRISE_EN_CHARGE' OR statut IN ('BROUILLON', 'ANNULE')
                                               OR (type_affectation IS NOT NULL AND localisation_destination_id IS NOT NULL
                                                   AND (detenteur_agent_id IS NOT NULL OR detenteur_structure_id IS NOT NULL))),
    CONSTRAINT ck_piece_mvt_reception CHECK (date_reception IS NULL OR date_expedition IS NULL OR date_reception >= date_expedition),
    CONSTRAINT ck_piece_mvt_signature_refus CHECK (motif_refus_signature IS NULL OR statut IN ('REJETE', 'ANNULE'))
);
CREATE UNIQUE INDEX ux_piece_mvt_numero ON mouvement.piece_mouvement (entite_id, numero) WHERE numero IS NOT NULL;
CREATE INDEX ix_piece_mvt_statut ON mouvement.piece_mouvement (entite_id, statut, type_piece);
CREATE INDEX ix_piece_mvt_destination ON mouvement.piece_mouvement (entite_destination_id) WHERE entite_destination_id IS NOT NULL;
CREATE INDEX ix_piece_mvt_detenteur ON mouvement.piece_mouvement (detenteur_agent_id) WHERE detenteur_agent_id IS NOT NULL;
CREATE INDEX ix_piece_mvt_restituant ON mouvement.piece_mouvement (restituant_agent_id) WHERE restituant_agent_id IS NOT NULL;
CREATE INDEX ix_piece_mvt_annulee ON mouvement.piece_mouvement (piece_annulee_id) WHERE piece_annulee_id IS NOT NULL;
COMMENT ON TABLE mouvement.piece_mouvement IS 'Pièce de mouvement multi-biens (CDC §16, F-MVT-01 à 04) : PV de prise en charge PPC-, bordereau de transfert BTR-, PV de décharge PVD-, contre-pièce ANN- (US-046). Statuts F-MVT-02. Numéro sans trou à la validation (RG-T07). Validée = verrouillée (RG-T04). Valideur et réceptionnaire <> initiateur (RG-DRT-01). Inter-entités : visible des deux entités (RLS sur entite_destination_id, Q-80).';

-- Ligne de mouvement : partitionnée par année de date d'effet (Q-83)
CREATE TABLE mouvement.ligne_mouvement (
    id                              uuid NOT NULL DEFAULT gen_random_uuid(),
    date_effet                      date NOT NULL,
    entite_id                       uuid NOT NULL REFERENCES referentiel.entite (id),
    entite_destination_id           uuid REFERENCES referentiel.entite (id),
    piece_id                        uuid NOT NULL REFERENCES mouvement.piece_mouvement (id),
    rang                            integer NOT NULL CHECK (rang > 0),
    bien_id                         uuid NOT NULL REFERENCES patrimoine.bien (id),
    statut_bien_avant               text,
    statut_bien_apres               text,
    origine_localisation_id         uuid REFERENCES referentiel.localisation (id),
    origine_structure_id            uuid REFERENCES referentiel.structure (id),
    origine_detenteur_agent_id      uuid REFERENCES referentiel.agent (id),
    origine_detenteur_structure_id  uuid REFERENCES referentiel.structure (id),
    destination_localisation_id     uuid REFERENCES referentiel.localisation (id),
    destination_structure_id        uuid REFERENCES referentiel.structure (id),
    destination_detenteur_agent_id  uuid REFERENCES referentiel.agent (id),
    destination_detenteur_structure_id uuid REFERENCES referentiel.structure (id),
    etat_depart_id                  uuid REFERENCES referentiel.valeur_referentiel (id),
    etat_reception_id               uuid REFERENCES referentiel.valeur_referentiel (id),
    constat_reception               text CHECK (constat_reception IN ('RECU', 'ENDOMMAGE', 'NON_RECU')),
    constat_restitution             text CHECK (constat_restitution IN ('RESTITUE', 'ENDOMMAGE', 'MANQUANT')),
    description_constat             text,
    date_mise_en_service            date,
    ligne_annulee_id                uuid,
    incident_id                     uuid REFERENCES patrimoine.incident (id),
    cree_le                         timestamptz NOT NULL DEFAULT now(),
    cree_par                        uuid NOT NULL,
    modifie_le                      timestamptz,
    modifie_par                     uuid,
    version                         integer NOT NULL DEFAULT 0,
    PRIMARY KEY (id, date_effet),
    CONSTRAINT ux_ligne_mouvement_bien UNIQUE (piece_id, bien_id, date_effet),
    CONSTRAINT ck_ligne_mvt_origine CHECK (origine_detenteur_agent_id IS NULL OR origine_detenteur_structure_id IS NULL),
    CONSTRAINT ck_ligne_mvt_destination CHECK (destination_detenteur_agent_id IS NULL OR destination_detenteur_structure_id IS NULL)
) PARTITION BY RANGE (date_effet);

SELECT socle.creer_partition_annuelle('mouvement.ligne_mouvement', 2026);
SELECT socle.creer_partition_annuelle('mouvement.ligne_mouvement', 2027);
CREATE TABLE mouvement.ligne_mouvement_defaut PARTITION OF mouvement.ligne_mouvement DEFAULT;

CREATE INDEX ix_ligne_mvt_bien ON mouvement.ligne_mouvement (bien_id, date_effet DESC);
CREATE INDEX ix_ligne_mvt_piece ON mouvement.ligne_mouvement (piece_id);
CREATE INDEX ix_ligne_mvt_detenteur_origine ON mouvement.ligne_mouvement (origine_detenteur_agent_id) WHERE origine_detenteur_agent_id IS NOT NULL;
CREATE INDEX ix_ligne_mvt_detenteur_destination ON mouvement.ligne_mouvement (destination_detenteur_agent_id) WHERE destination_detenteur_agent_id IS NOT NULL;
COMMENT ON TABLE mouvement.ligne_mouvement IS 'Bien concerné par une pièce, avec origine, destination et état constaté (CDC §16, F-MVT-01 à 04, RG-MVT-03, RG-MVT-04). Partitionnée par année de date d''effet (copiée de la pièce) ; clé primaire (id, date_effet) ; ligne_annulee_id sans clé étrangère (Q-83).';

-- Affectations historisées par intervalles (RG-BIEN-03, dossier d'architecture §6.1)
CREATE TABLE mouvement.affectation (
    id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id               uuid NOT NULL REFERENCES referentiel.entite (id),
    bien_id                 uuid NOT NULL REFERENCES patrimoine.bien (id),
    piece_type              text NOT NULL,
    piece_id                uuid NOT NULL,
    type_affectation        text NOT NULL CHECK (type_affectation IN ('INDIVIDUELLE', 'COLLECTIVE', 'POOL')),
    detenteur_agent_id      uuid REFERENCES referentiel.agent (id),
    detenteur_structure_id  uuid REFERENCES referentiel.structure (id),
    structure_id            uuid NOT NULL REFERENCES referentiel.structure (id),
    localisation_id         uuid NOT NULL REFERENCES referentiel.localisation (id),
    projet_id               uuid REFERENCES referentiel.projet (id),
    centre_cout_id          uuid REFERENCES referentiel.centre_cout (id),
    date_debut              date NOT NULL,
    date_fin                date,
    piece_fin_type          text,
    piece_fin_id            uuid,
    cree_le                 timestamptz NOT NULL DEFAULT now(),
    cree_par                uuid NOT NULL,
    modifie_le              timestamptz,
    modifie_par             uuid,
    version                 integer NOT NULL DEFAULT 0,
    CONSTRAINT ck_affectation_detenteur CHECK ((detenteur_agent_id IS NULL) <> (detenteur_structure_id IS NULL)),
    CONSTRAINT ck_affectation_individuelle CHECK (type_affectation <> 'INDIVIDUELLE' OR detenteur_agent_id IS NOT NULL),
    CONSTRAINT ck_affectation_dates CHECK (date_fin IS NULL OR date_fin >= date_debut),
    CONSTRAINT ex_affectation_chevauchement EXCLUDE USING gist (
        bien_id WITH =,
        daterange(date_debut, date_fin, '[]') WITH &&)
);
CREATE INDEX ix_affectation_detenteur ON mouvement.affectation (detenteur_agent_id, date_fin) WHERE detenteur_agent_id IS NOT NULL;
CREATE INDEX ix_affectation_structure ON mouvement.affectation (detenteur_structure_id, date_fin) WHERE detenteur_structure_id IS NOT NULL;
CREATE UNIQUE INDEX ux_affectation_active ON mouvement.affectation (bien_id) WHERE date_fin IS NULL;
COMMENT ON TABLE mouvement.affectation IS 'Rattachement daté d''un bien à un détenteur (agent ou structure), une structure et un local (F-MVT-01). RG-BIEN-03 : une seule affectation à un instant donné, garantie par contrainte d''exclusion gist sur [date_debut, date_fin] ; la précédente se termine la veille de la nouvelle.';

CREATE TABLE mouvement.historique_localisation (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id        uuid NOT NULL REFERENCES referentiel.entite (id),
    bien_id          uuid NOT NULL REFERENCES patrimoine.bien (id),
    localisation_id  uuid NOT NULL REFERENCES referentiel.localisation (id),
    site_id          uuid REFERENCES referentiel.localisation (id),
    structure_id     uuid REFERENCES referentiel.structure (id),
    piece_type       text NOT NULL,
    piece_id         uuid NOT NULL,
    date_debut       date NOT NULL,
    date_fin         date,
    cree_le          timestamptz NOT NULL DEFAULT now(),
    cree_par         uuid NOT NULL,
    modifie_le       timestamptz,
    modifie_par      uuid,
    version          integer NOT NULL DEFAULT 0,
    CONSTRAINT ck_historique_localisation_dates CHECK (date_fin IS NULL OR date_fin >= date_debut),
    CONSTRAINT ex_historique_localisation EXCLUDE USING gist (
        bien_id WITH =,
        daterange(date_debut, date_fin, '[]') WITH &&)
);
CREATE INDEX ix_historique_localisation_local ON mouvement.historique_localisation (localisation_id, date_fin);
COMMENT ON TABLE mouvement.historique_localisation IS 'Localisation datée de tout bien, y compris en stock ou en transit (RG-BIEN-03 « une seule localisation à la fois », F-BIEN-04 historique non modifiable, E07).';

CREATE TABLE mouvement.panier (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id       uuid NOT NULL REFERENCES referentiel.entite (id),
    utilisateur_id  uuid NOT NULL REFERENCES identite.utilisateur (id),
    cree_le         timestamptz NOT NULL DEFAULT now(),
    cree_par        uuid NOT NULL,
    modifie_le      timestamptz,
    modifie_par     uuid,
    version         integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_panier_utilisateur UNIQUE (entite_id, utilisateur_id)
);
COMMENT ON TABLE mouvement.panier IS 'Panier de mouvements d''un utilisateur, alimenté par scan (F-MVT-05, US-045). Sélection temporaire, sans effet sur les biens.';

CREATE TABLE mouvement.ligne_panier (
    panier_id   uuid NOT NULL REFERENCES mouvement.panier (id) ON DELETE CASCADE,
    bien_id     uuid NOT NULL REFERENCES patrimoine.bien (id),
    entite_id   uuid NOT NULL REFERENCES referentiel.entite (id),
    ajoute_le   timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (panier_id, bien_id)
);
COMMENT ON TABLE mouvement.ligne_panier IS 'Bien du panier (US-045) ; suppression physique autorisée (donnée temporaire, non validée).';

CREATE TABLE mouvement.attestation_non_detention (
    id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id                 uuid NOT NULL REFERENCES referentiel.entite (id),
    numero                    text NOT NULL,
    agent_id                  uuid NOT NULL REFERENCES referentiel.agent (id),
    date_attestation          date NOT NULL,
    piece_decharge_id         uuid REFERENCES mouvement.piece_mouvement (id),
    demande_par               uuid NOT NULL,
    signataire_id             uuid NOT NULL,
    jeton_verification        text NOT NULL,
    document_id               uuid,
    statut                    text NOT NULL DEFAULT 'DELIVREE' CHECK (statut IN ('DELIVREE', 'ANNULEE')),
    motif_annulation          text,
    cree_le                   timestamptz NOT NULL DEFAULT now(),
    cree_par                  uuid NOT NULL,
    modifie_le                timestamptz,
    modifie_par               uuid,
    version                   integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_attestation_numero UNIQUE (entite_id, numero),
    CONSTRAINT ux_attestation_jeton UNIQUE (jeton_verification),
    CONSTRAINT ck_attestation_sod CHECK (signataire_id <> demande_par)
);
CREATE INDEX ix_attestation_agent ON mouvement.attestation_non_detention (agent_id);
COMMENT ON TABLE mouvement.attestation_non_detention IS 'Attestation de non-détention (quitus, ATT-) délivrée quand l''agent ne détient plus aucun bien et n''a aucun dossier de perte ouvert (F-MVT-04, RG-MVT-04, US-042). Signataire <> demandeur.';

SELECT socle.attacher_triggers_techniques('mouvement');
