-- =============================================================================
-- SIGP — V005 : contexte acquisition (commandes, PV de réception, pièces d'entrée)
-- Exigences : EF-ACQ-02, EF-ACQ-03, EF-ACQ-05 ; règles RG-ACQ-02, RG-ACQ-03, RG-T04, RG-T06,
-- RG-T07, RG-DRT-01, RG-BIEN-07 ; décisions Q-24, Q-36, Q-38, Q-50
-- =============================================================================

CREATE TABLE acquisition.commande (
    id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id              uuid NOT NULL REFERENCES referentiel.entite (id),
    type_engagement_id     uuid NOT NULL REFERENCES referentiel.valeur_referentiel (id),
    numero                 text NOT NULL CHECK (char_length(numero) <= 40),
    date_commande          date NOT NULL,
    fournisseur_id         uuid NOT NULL REFERENCES referentiel.fournisseur (id),
    devise                 char(3) NOT NULL REFERENCES referentiel.devise (code),
    centre_cout_id         uuid REFERENCES referentiel.centre_cout (id),
    projet_id              uuid REFERENCES referentiel.projet (id),
    source_financement_id  uuid REFERENCES referentiel.valeur_referentiel (id),
    origine                text NOT NULL DEFAULT 'SAISIE' CHECK (origine IN ('SAISIE', 'IMPORT', 'ERP')),
    statut                 text NOT NULL DEFAULT 'BROUILLON'
                           CHECK (statut IN ('BROUILLON', 'OUVERTE', 'PARTIELLEMENT_RECEPTIONNEE', 'SOLDEE', 'ANNULEE', 'CLOTUREE')),
    motif_statut           text,
    cree_le                timestamptz NOT NULL DEFAULT now(),
    cree_par               uuid NOT NULL,
    modifie_le             timestamptz,
    modifie_par            uuid,
    version                integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_commande_numero UNIQUE (entite_id, fournisseur_id, numero)
);
COMMENT ON TABLE acquisition.commande IS 'Commande, marché ou contrat d''origine (F-ACQ-02, EF-ACQ-02, US-020). N° unique par entité et fournisseur.';

CREATE TABLE acquisition.ligne_commande (
    id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id             uuid NOT NULL REFERENCES referentiel.entite (id),
    commande_id           uuid NOT NULL REFERENCES acquisition.commande (id),
    rang                  integer NOT NULL CHECK (rang > 0),
    designation           text NOT NULL CHECK (char_length(designation) <= 150),
    categorie_id          uuid NOT NULL REFERENCES referentiel.categorie (id),
    quantite_commandee    numeric(18,3) NOT NULL CHECK (quantite_commandee > 0),
    prix_unitaire_ht      numeric(18,2) NOT NULL CHECK (prix_unitaire_ht >= 0),
    quantite_acceptee     numeric(18,3) NOT NULL DEFAULT 0 CHECK (quantite_acceptee >= 0),
    cree_le               timestamptz NOT NULL DEFAULT now(),
    cree_par              uuid NOT NULL,
    modifie_le            timestamptz,
    modifie_par           uuid,
    version               integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_ligne_commande UNIQUE (commande_id, rang),
    CONSTRAINT ck_ligne_commande_reliquat CHECK (quantite_acceptee <= quantite_commandee)
);
COMMENT ON TABLE acquisition.ligne_commande IS 'Ligne de commande. RG-ACQ-02 : la quantité acceptée cumulée par les PV validés ne dépasse jamais la quantité commandée (RECEPTION_SUPERIEURE_A_COMMANDE).';

CREATE TABLE acquisition.piece_entree (
    id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id               uuid NOT NULL REFERENCES referentiel.entite (id),
    type_piece              text NOT NULL CHECK (type_piece IN ('PV_RECEPTION', 'PV_ACCEPTATION_DON', 'ACTE_APPORT', 'FICHE_PRODUCTION',
                                                                'BORDEREAU_TRANSFERT_ENTRANT', 'CONTRAT_CREDIT_BAIL',
                                                                'CONVENTION_MISE_A_DISPOSITION', 'PV_REGULARISATION')),
    mode_entree             text NOT NULL CHECK (mode_entree IN ('ACHAT', 'PRODUCTION_IMMOBILISEE', 'DON', 'LEGS', 'TRANSFERT_ENTRANT', 'APPORT',
                                                                 'CREDIT_BAIL', 'MISE_A_DISPOSITION', 'REGULARISATION_INVENTAIRE')),
    numero                  text,
    numero_ordre_entree     text,
    statut                  text NOT NULL DEFAULT 'BROUILLON'
                            CHECK (statut IN ('BROUILLON', 'SOUMISE', 'EN_VALIDATION', 'VALIDEE', 'REJETEE', 'ANNULEE')),
    commande_id             uuid REFERENCES acquisition.commande (id),
    fournisseur_id          uuid REFERENCES referentiel.fournisseur (id),
    entite_cedante_id       uuid REFERENCES referentiel.entite (id),
    numero_facture          text,
    date_facture            date,
    date_reception          date,
    date_acquisition        date NOT NULL,
    reference_acte          text,
    date_acte               date,
    methode_estimation_id   uuid REFERENCES referentiel.valeur_referentiel (id),
    piece_mouvement_origine_id uuid,
    ecart_inventaire_id     uuid,
    localisation_id         uuid NOT NULL REFERENCES referentiel.localisation (id),
    devise                  char(3) NOT NULL REFERENCES referentiel.devise (code),
    taux_change             numeric(18,8) NOT NULL DEFAULT 1 CHECK (taux_change > 0),
    observations            text,
    instance_circuit_id     uuid,
    initie_par              uuid NOT NULL,
    soumis_le               timestamptz,
    valide_par              uuid,
    valide_le               timestamptz,
    motif_rejet             text,
    motif_annulation        text,
    cree_le                 timestamptz NOT NULL DEFAULT now(),
    cree_par                uuid NOT NULL,
    modifie_le              timestamptz,
    modifie_par             uuid,
    version                 integer NOT NULL DEFAULT 0,
    CONSTRAINT ck_piece_entree_sod CHECK (valide_par IS NULL OR valide_par <> initie_par),
    CONSTRAINT ck_piece_entree_validee CHECK (statut <> 'VALIDEE' OR (numero IS NOT NULL AND valide_par IS NOT NULL AND valide_le IS NOT NULL)),
    CONSTRAINT ck_piece_entree_rejet CHECK (statut <> 'REJETEE' OR motif_rejet IS NOT NULL),
    CONSTRAINT ck_piece_entree_mode CHECK ((type_piece = 'PV_RECEPTION') = (mode_entree = 'ACHAT')),
    -- Contrôles de complétude applicables dès la soumission (un brouillon peut être incomplet)
    CONSTRAINT ck_piece_entree_reception CHECK (statut IN ('BROUILLON', 'ANNULEE') OR type_piece <> 'PV_RECEPTION'
                                                OR (date_reception IS NOT NULL AND fournisseur_id IS NOT NULL)),
    CONSTRAINT ck_piece_entree_facture CHECK (statut IN ('BROUILLON', 'ANNULEE') OR type_piece <> 'PV_RECEPTION'
                                              OR commande_id IS NOT NULL OR (numero_facture IS NOT NULL AND date_facture IS NOT NULL)),
    CONSTRAINT ck_piece_entree_acte CHECK (statut IN ('BROUILLON', 'ANNULEE') OR mode_entree IN ('ACHAT', 'REGULARISATION_INVENTAIRE')
                                           OR reference_acte IS NOT NULL)
);
CREATE UNIQUE INDEX ux_piece_entree_numero ON acquisition.piece_entree (entite_id, numero) WHERE numero IS NOT NULL;
CREATE UNIQUE INDEX ux_piece_entree_oen ON acquisition.piece_entree (entite_id, numero_ordre_entree) WHERE numero_ordre_entree IS NOT NULL;
CREATE INDEX ix_piece_entree_statut ON acquisition.piece_entree (entite_id, statut);
CREATE INDEX ix_piece_entree_commande ON acquisition.piece_entree (commande_id) WHERE commande_id IS NOT NULL;
COMMENT ON TABLE acquisition.piece_entree IS 'PV de réception (PVR-) et pièces d''entrée hors achat (PEN-) (F-ACQ-03, F-ACQ-05, US-021, US-022). Numéro et ordre d''entrée (OEN-) attribués à la validation, sans trou (RG-T07). Validée = verrouillée (RG-T04). Valideur <> initiateur (RG-DRT-01). La validation crée les biens RECEPTIONNE (T01, RG-ACQ-03) et l''écriture d''acquisition (Q-38).';
COMMENT ON COLUMN acquisition.piece_entree.taux_change IS 'Taux copié dans la pièce (Q-24) : 1 si devise = devise de tenue ; parité EUR/XOF et autres taux issus de referentiel.taux_change.';

CREATE TABLE acquisition.ligne_piece_entree (
    id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id                uuid NOT NULL REFERENCES referentiel.entite (id),
    piece_entree_id          uuid NOT NULL REFERENCES acquisition.piece_entree (id),
    rang                     integer NOT NULL CHECK (rang > 0),
    ligne_commande_id        uuid REFERENCES acquisition.ligne_commande (id),
    categorie_id             uuid NOT NULL REFERENCES referentiel.categorie (id),
    libelle                  text NOT NULL CHECK (char_length(libelle) <= 150),
    quantite_recue           numeric(18,3) NOT NULL CHECK (quantite_recue > 0),
    quantite_conforme        numeric(18,3) NOT NULL CHECK (quantite_conforme >= 0),
    quantite_non_conforme    numeric(18,3) GENERATED ALWAYS AS (quantite_recue - quantite_conforme) STORED,
    motif_non_conformite     text,
    prix_unitaire_ht         numeric(18,2) NOT NULL CHECK (prix_unitaire_ht >= 0),
    tva                      numeric(18,2) CHECK (tva IS NULL OR tva >= 0),
    frais_accessoires        numeric(18,2) NOT NULL DEFAULT 0 CHECK (frais_accessoires >= 0),
    valeur_origine           numeric(18,2) NOT NULL CHECK (valeur_origine >= 0),
    marque_id                uuid REFERENCES referentiel.marque (id),
    modele_id                uuid REFERENCES referentiel.modele (id),
    garantie_date_fin        date,
    garantie_conditions      text,
    source_financement_id    uuid REFERENCES referentiel.valeur_referentiel (id),
    centre_cout_id           uuid REFERENCES referentiel.centre_cout (id),
    projet_id                uuid REFERENCES referentiel.projet (id),
    nature_calculee          text CHECK (nature_calculee IN ('IMMOBILISATION', 'FAIBLE_VALEUR', 'CONSOMMABLE')),
    attributs                jsonb NOT NULL DEFAULT '{}'::jsonb,
    cree_le                  timestamptz NOT NULL DEFAULT now(),
    cree_par                 uuid NOT NULL,
    modifie_le               timestamptz,
    modifie_par              uuid,
    version                  integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_ligne_piece_entree UNIQUE (piece_entree_id, rang),
    CONSTRAINT ck_ligne_entree_conforme CHECK (quantite_conforme <= quantite_recue),
    CONSTRAINT ck_ligne_entree_motif CHECK (quantite_conforme = quantite_recue OR motif_non_conformite IS NOT NULL)
);
CREATE INDEX ix_ligne_piece_entree_commande ON acquisition.ligne_piece_entree (ligne_commande_id) WHERE ligne_commande_id IS NOT NULL;
COMMENT ON TABLE acquisition.ligne_piece_entree IS 'Ligne de PV de réception / pièce d''entrée : quantités reçue, conforme, non conforme (motif obligatoire), valeur d''origine = HT + frais en devise de tenue (F-ACQ-03, F-BIEN-03, Q-51).';

CREATE TABLE acquisition.unite_ligne_entree (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id          uuid NOT NULL REFERENCES referentiel.entite (id),
    ligne_id           uuid NOT NULL REFERENCES acquisition.ligne_piece_entree (id),
    rang               integer NOT NULL CHECK (rang > 0),
    numero_serie       text,
    attributs          jsonb NOT NULL DEFAULT '{}'::jsonb,
    bien_origine_id    uuid REFERENCES patrimoine.bien (id),
    bien_cree_id       uuid REFERENCES patrimoine.bien (id),
    cree_le            timestamptz NOT NULL DEFAULT now(),
    cree_par           uuid NOT NULL,
    modifie_le         timestamptz,
    modifie_par        uuid,
    version            integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_unite_ligne_entree UNIQUE (ligne_id, rang)
);
COMMENT ON TABLE acquisition.unite_ligne_entree IS 'Unité à créer (une fiche par unité, ou une seule pour un lot, RG-ACQ-03) : n° de série saisi en masse par scan (F-ACQ-04, RG-BIEN-07), bien d''origine du transfert entrant (Q-36).';

CREATE TABLE acquisition.reprise_plan_entree (
    id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id            uuid NOT NULL REFERENCES referentiel.entite (id),
    ligne_id             uuid NOT NULL REFERENCES acquisition.ligne_piece_entree (id),
    type_plan            text NOT NULL CHECK (type_plan IN ('COMPTABLE', 'FISCAL', 'IFRS')),
    cumul_repris         numeric(18,2) NOT NULL CHECK (cumul_repris >= 0),
    duree_restante_mois  integer NOT NULL CHECK (duree_restante_mois >= 0),
    cree_le              timestamptz NOT NULL DEFAULT now(),
    cree_par             uuid NOT NULL,
    modifie_le           timestamptz,
    modifie_par          uuid,
    version              integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_reprise_plan_entree UNIQUE (ligne_id, type_plan)
);
COMMENT ON TABLE acquisition.reprise_plan_entree IS 'Cumul des amortissements et durée restante repris par plan pour un transfert entrant (F-ACQ-05, Q-36, US-022) ; cumul <= valeur d''origine contrôlé par l''application.';

CREATE TABLE acquisition.membre_commission_reception (
    piece_entree_id  uuid NOT NULL REFERENCES acquisition.piece_entree (id),
    agent_id         uuid NOT NULL REFERENCES referentiel.agent (id),
    entite_id        uuid NOT NULL REFERENCES referentiel.entite (id),
    role             text,
    cree_le          timestamptz NOT NULL DEFAULT now(),
    cree_par         uuid NOT NULL,
    PRIMARY KEY (piece_entree_id, agent_id)
);
COMMENT ON TABLE acquisition.membre_commission_reception IS 'Membres de la commission de réception (F-ACQ-03), selon le circuit.';

-- Clé étrangère différée depuis patrimoine (V004)
ALTER TABLE patrimoine.bien
    ADD CONSTRAINT fk_bien_piece_entree FOREIGN KEY (piece_entree_id) REFERENCES acquisition.piece_entree (id);

SELECT socle.attacher_triggers_techniques('acquisition');
