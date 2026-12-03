-- =============================================================================
-- SIGP — V007 : contexte comptabilite
-- Exigences : EF-CPT-01 à 10, EF-ENT-01/02 ; règles RG-CPT-01 à 09, RG-T05, RG-T06, RG-DATA-01,
-- RG-BIEN-04 ; décisions Q-03 à Q-06, Q-08, Q-37 à Q-39, Q-52, Q-53, Q-61 à Q-66, Q-83, Q-84
-- AUCUNE donnée comptable n'est insérée : ni compte, ni seuil, ni coefficient.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Exercices, périodes, clôtures (EF-CPT-06, Q-06)
-- -----------------------------------------------------------------------------
CREATE TABLE comptabilite.exercice (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id    uuid NOT NULL REFERENCES referentiel.entite (id),
    annee        integer NOT NULL CHECK (annee BETWEEN 1990 AND 2200),
    date_debut   date NOT NULL,
    date_fin     date NOT NULL,
    statut       text NOT NULL DEFAULT 'OUVERT' CHECK (statut IN ('OUVERT', 'EN_CLOTURE', 'CLOTURE')),
    cree_le      timestamptz NOT NULL DEFAULT now(),
    cree_par     uuid NOT NULL,
    modifie_le   timestamptz,
    modifie_par  uuid,
    version      integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_exercice_annee UNIQUE (entite_id, annee),
    CONSTRAINT ck_exercice_dates CHECK (date_fin > date_debut),
    CONSTRAINT ex_exercice_chevauchement EXCLUDE USING gist (entite_id WITH =, daterange(date_debut, date_fin, '[]') WITH &&)
);
COMMENT ON TABLE comptabilite.exercice IS 'Exercice comptable annuel d''une entité (EF-CPT-06, US-050) : Ouvert > En clôture > Clôturé ; clôture annuelle = gel des dotations (Q-06). Sans chevauchement.';

CREATE TABLE comptabilite.periode (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id    uuid NOT NULL REFERENCES referentiel.entite (id),
    exercice_id  uuid NOT NULL REFERENCES comptabilite.exercice (id),
    numero       smallint NOT NULL CHECK (numero BETWEEN 1 AND 13),
    date_debut   date NOT NULL,
    date_fin     date NOT NULL,
    statut       text NOT NULL DEFAULT 'OUVERTE' CHECK (statut IN ('OUVERTE', 'EN_CLOTURE', 'CLOTUREE')),
    cree_le      timestamptz NOT NULL DEFAULT now(),
    cree_par     uuid NOT NULL,
    modifie_le   timestamptz,
    modifie_par  uuid,
    version      integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_periode_numero UNIQUE (exercice_id, numero),
    CONSTRAINT ck_periode_dates CHECK (date_fin >= date_debut),
    CONSTRAINT ex_periode_chevauchement EXCLUDE USING gist (entite_id WITH =, daterange(date_debut, date_fin, '[]') WITH &&)
);
CREATE INDEX ix_periode_dates ON comptabilite.periode (entite_id, date_debut, date_fin);
COMMENT ON TABLE comptabilite.periode IS 'Période mensuelle (Q-06). Aucun mouvement à impact comptable daté dans une période clôturée (RG-T06, code PERIODE_CLOTUREE).';

CREATE TABLE comptabilite.evenement_cloture (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id      uuid NOT NULL REFERENCES referentiel.entite (id),
    type_evenement text NOT NULL CHECK (type_evenement IN ('CLOTURE_MENSUELLE', 'CLOTURE_ANNUELLE', 'REOUVERTURE_PERIODE', 'REOUVERTURE_EXERCICE')),
    exercice_id    uuid NOT NULL REFERENCES comptabilite.exercice (id),
    periode_id     uuid REFERENCES comptabilite.periode (id),
    motif          text,
    statut         text NOT NULL DEFAULT 'DEMANDE' CHECK (statut IN ('DEMANDE', 'VALIDE', 'REJETE')),
    initie_par     uuid NOT NULL,
    valide_par     uuid,
    valide_le      timestamptz,
    rapport        jsonb NOT NULL DEFAULT '{}'::jsonb,
    cree_le        timestamptz NOT NULL DEFAULT now(),
    cree_par       uuid NOT NULL,
    modifie_le     timestamptz,
    modifie_par    uuid,
    version        integer NOT NULL DEFAULT 0,
    CONSTRAINT ck_cloture_sod CHECK (valide_par IS NULL OR valide_par <> initie_par),
    CONSTRAINT ck_cloture_periode CHECK ((type_evenement IN ('CLOTURE_MENSUELLE', 'REOUVERTURE_PERIODE')) = (periode_id IS NOT NULL)),
    CONSTRAINT ck_reouverture_motif CHECK (type_evenement NOT LIKE 'REOUVERTURE%' OR motif IS NOT NULL)
);
CREATE TRIGGER tg_evenement_cloture_suppression
    BEFORE DELETE ON comptabilite.evenement_cloture
    FOR EACH ROW EXECUTE FUNCTION socle.tg_interdire_modification();
COMMENT ON TABLE comptabilite.evenement_cloture IS 'Journal des clôtures mensuelles / annuelles et des réouvertures exceptionnelles motivées et tracées (F-CPT-06, US-058). Aucune suppression.';

-- -----------------------------------------------------------------------------
-- Paramétrage : coefficients dégressifs (VIDE, Q-05), schéma comptable (VIDE, US-056)
-- -----------------------------------------------------------------------------
CREATE TABLE comptabilite.coefficient_degressif (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id         uuid NOT NULL REFERENCES referentiel.entite (id),
    type_plan         text NOT NULL CHECK (type_plan IN ('COMPTABLE', 'FISCAL', 'IFRS')),
    duree_min_mois    integer NOT NULL CHECK (duree_min_mois > 0),
    duree_max_mois    integer CHECK (duree_max_mois IS NULL OR duree_max_mois >= duree_min_mois),
    coefficient       numeric(9,6) NOT NULL CHECK (coefficient > 0),
    date_effet        date NOT NULL,
    statut            text NOT NULL DEFAULT 'BROUILLON' CHECK (statut IN ('BROUILLON', 'SOUMIS', 'VALIDE', 'REJETE', 'REMPLACE')),
    initie_par        uuid NOT NULL,
    valide_par        uuid,
    valide_le         timestamptz,
    cree_le           timestamptz NOT NULL DEFAULT now(),
    cree_par          uuid NOT NULL,
    modifie_le        timestamptz,
    modifie_par       uuid,
    version           integer NOT NULL DEFAULT 0,
    CONSTRAINT ck_coefficient_sod CHECK (valide_par IS NULL OR valide_par <> initie_par),
    CONSTRAINT ex_coefficient_tranches EXCLUDE USING gist (
        entite_id WITH =, type_plan WITH =, date_effet WITH =,
        int4range(duree_min_mois, duree_max_mois, '[]') WITH &&) WHERE (statut = 'VALIDE')
);
COMMENT ON TABLE comptabilite.coefficient_degressif IS 'Coefficients dégressifs par tranche de durée, entité et type de plan (F-CPT-02, Q-05). LIVRÉE VIDE : le dégressif est indisponible tant qu''aucune tranche n''est validée par la DAF / le fiscaliste. Tranches validées sans chevauchement.';

CREATE TABLE comptabilite.schema_comptable (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id    uuid NOT NULL REFERENCES referentiel.entite (id),
    code         text NOT NULL,
    libelle      text NOT NULL,
    date_effet   date NOT NULL,
    statut       text NOT NULL DEFAULT 'BROUILLON' CHECK (statut IN ('BROUILLON', 'SOUMIS', 'VALIDE', 'REJETE', 'REMPLACE')),
    initie_par   uuid NOT NULL,
    valide_par   uuid,
    valide_le    timestamptz,
    cree_le      timestamptz NOT NULL DEFAULT now(),
    cree_par     uuid NOT NULL,
    modifie_le   timestamptz,
    modifie_par  uuid,
    version      integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_schema_comptable_code UNIQUE (entite_id, code),
    CONSTRAINT ck_schema_sod CHECK (valide_par IS NULL OR valide_par <> initie_par)
);
CREATE UNIQUE INDEX ux_schema_comptable_effet ON comptabilite.schema_comptable (entite_id, date_effet) WHERE statut = 'VALIDE';
COMMENT ON TABLE comptabilite.schema_comptable IS 'Version datée du schéma comptable d''une entité (F-CPT-05, RG-CPT-09, US-056), validée par la DAF. Livré sans donnée.';

CREATE TABLE comptabilite.regle_schema_comptable (
    id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id            uuid NOT NULL REFERENCES referentiel.entite (id),
    schema_id            uuid NOT NULL REFERENCES comptabilite.schema_comptable (id),
    categorie_id         uuid REFERENCES referentiel.categorie (id),
    evenement_comptable  text NOT NULL CHECK (evenement_comptable IN (
                             'ACQUISITION', 'ENTREE_DON', 'ENTREE_APPORT', 'PRODUCTION_IMMOBILISEE', 'ENTREE_TRANSFERT',
                             'ENTREE_REGULARISATION', 'COUT_IMMOBILISATION_EN_COURS', 'MISE_EN_SERVICE_IEC', 'CORRECTION_ACQUISITION',
                             'DOTATION', 'DEPRECIATION', 'REPRISE_DEPRECIATION', 'REEVALUATION', 'DEPENSE_ULTERIEURE',
                             'VALORISATION_BIEN_ANCIEN', 'DOTATION_DEROGATOIRE', 'REPRISE_DEROGATOIRE', 'SORTIE',
                             'PRODUIT_CESSION', 'INDEMNITE_ASSURANCE', 'TRANSFERT_SORTANT')),
    sans_ecriture        boolean NOT NULL DEFAULT false,
    cree_le              timestamptz NOT NULL DEFAULT now(),
    cree_par             uuid NOT NULL,
    modifie_le           timestamptz,
    modifie_par          uuid,
    version              integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_regle_schema UNIQUE NULLS NOT DISTINCT (schema_id, categorie_id, evenement_comptable)
);
COMMENT ON TABLE comptabilite.regle_schema_comptable IS 'Règle événement x catégorie (ou famille, héritée par ses catégories et surchargeable) du schéma comptable (F-CPT-05, RG-CPT-09, US-056). categorie_id NULL = toute l''entité. sans_ecriture = événement déclaré explicitement « sans écriture » (ex. VALORISATION_BIEN_ANCIEN, Q-66). Un événement sans règle ni déclaration est incomplet (SCHEMA_COMPTABLE_INCOMPLET). LIVRÉE VIDE.';

CREATE TABLE comptabilite.ligne_regle_schema (
    id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id            uuid NOT NULL REFERENCES referentiel.entite (id),
    regle_id             uuid NOT NULL REFERENCES comptabilite.regle_schema_comptable (id),
    rang                 smallint NOT NULL CHECK (rang > 0),
    sens                 text NOT NULL CHECK (sens IN ('DEBIT', 'CREDIT')),
    variable_compte      text CHECK (variable_compte IN ('COMPTE_IMMOBILISATION', 'COMPTE_AMORTISSEMENT', 'COMPTE_DOTATION', 'COMPTE_DEPRECIATION')),
    compte_fixe          text CHECK (compte_fixe ~ '^[0-9A-Z]{1,20}$'),
    montant_source       text NOT NULL CHECK (montant_source IN ('VALEUR_ORIGINE', 'ECART_CORRECTION', 'CUMUL_REPRIS', 'DOTATION',
                                                                'MONTANT_OPERATION', 'ECART_REEVALUATION', 'VALEUR_RETENUE',
                                                                'MOUVEMENT_DEROGATOIRE', 'CUMUL_AMORTISSEMENTS', 'DEPRECIATIONS_CUMULEES',
                                                                'VNC', 'PRIX_CESSION', 'INDEMNITE')),
    analytique           text NOT NULL CHECK (analytique IN ('CENTRE_COUT_BIEN', 'AUCUN', 'FIXE')),
    centre_cout_fixe_id  uuid REFERENCES referentiel.centre_cout (id),
    code_tiers           text NOT NULL DEFAULT 'AUCUN' CHECK (code_tiers IN ('FOURNISSEUR', 'ACQUEREUR', 'AUCUN')),
    gabarit_libelle      text NOT NULL,
    cree_le              timestamptz NOT NULL DEFAULT now(),
    cree_par             uuid NOT NULL,
    modifie_le           timestamptz,
    modifie_par          uuid,
    version              integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_ligne_regle_rang UNIQUE (regle_id, rang),
    CONSTRAINT ck_ligne_regle_compte CHECK ((variable_compte IS NULL) <> (compte_fixe IS NULL)),
    CONSTRAINT ck_ligne_regle_analytique CHECK ((analytique = 'FIXE') = (centre_cout_fixe_id IS NOT NULL))
);
COMMENT ON TABLE comptabilite.ligne_regle_schema IS 'Ligne d''une règle du schéma comptable (US-056) : sens, compte (variable résolue sur la catégorie du bien ou compte fixe saisi par la DAF), montant source, analytique, code tiers, gabarit de libellé. Équilibre structurel débit = crédit contrôlé par l''application à la soumission. Exclusive de sans_ecriture (contrôle applicatif). LIVRÉE VIDE.';

-- -----------------------------------------------------------------------------
-- Plans et lignes d'amortissement (F-CPT-01/02, Q-08, RG-DATA-01)
-- -----------------------------------------------------------------------------
CREATE TABLE comptabilite.plan_amortissement (
    id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id             uuid NOT NULL REFERENCES referentiel.entite (id),
    bien_id               uuid NOT NULL REFERENCES patrimoine.bien (id),
    type_plan             text NOT NULL CHECK (type_plan IN ('COMPTABLE', 'FISCAL', 'IFRS')),
    numero_version        integer NOT NULL CHECK (numero_version > 0),
    courant               boolean NOT NULL DEFAULT true,
    plan_precedent_id     uuid REFERENCES comptabilite.plan_amortissement (id),
    origine               text NOT NULL CHECK (origine IN ('MISE_EN_SERVICE', 'REPRISE_INITIALE', 'TRANSFERT_ENTRANT', 'OPERATION_VALORISATION',
                                                           'ECLATEMENT', 'DECOMPOSITION', 'ACTIVATION_PLAN')),
    operation_valorisation_id uuid,
    methode               text NOT NULL CHECK (methode IN ('LINEAIRE', 'DEGRESSIF', 'UNITES_OEUVRE', 'NON_AMORTISSABLE')),
    duree_mois            integer CHECK (duree_mois IS NULL OR duree_mois > 0),
    coefficient_degressif numeric(9,6) CHECK (coefficient_degressif IS NULL OR coefficient_degressif > 0),
    unite_oeuvre_id       uuid REFERENCES referentiel.valeur_referentiel (id),
    unites_totales        numeric(18,3) CHECK (unites_totales IS NULL OR unites_totales > 0),
    base_amortissable     numeric(18,2) NOT NULL CHECK (base_amortissable >= 0),
    valeur_residuelle     numeric(18,2) NOT NULL DEFAULT 0 CHECK (valeur_residuelle >= 0),
    cumul_initial         numeric(18,2) NOT NULL DEFAULT 0 CHECK (cumul_initial >= 0),
    date_debut            date NOT NULL,
    date_fin_prevue       date,
    date_arret            date,
    convention_prorata    text CHECK (convention_prorata IN ('JOURS_REELS', 'TRENTE_360', 'MOIS_ENTIERS')),
    mode_arrondi          text CHECK (mode_arrondi IN ('DEMI_SUPERIEUR', 'DEMI_PAIR', 'INFERIEUR', 'SUPERIEUR')),
    statut                text NOT NULL DEFAULT 'ACTIF' CHECK (statut IN ('ACTIF', 'REMPLACE', 'SOLDE', 'ARRETE')),
    motif_version         text,
    cree_le               timestamptz NOT NULL DEFAULT now(),
    cree_par              uuid NOT NULL,
    modifie_le            timestamptz,
    modifie_par           uuid,
    version               integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_plan_version UNIQUE (bien_id, type_plan, numero_version),
    CONSTRAINT ck_plan_residuelle CHECK (valeur_residuelle + cumul_initial <= base_amortissable OR methode = 'NON_AMORTISSABLE'),
    CONSTRAINT ck_plan_duree CHECK (methode = 'NON_AMORTISSABLE' OR methode = 'UNITES_OEUVRE' OR duree_mois IS NOT NULL),
    CONSTRAINT ck_plan_degressif CHECK (methode <> 'DEGRESSIF' OR coefficient_degressif IS NOT NULL),
    CONSTRAINT ck_plan_uo CHECK (methode <> 'UNITES_OEUVRE' OR (unite_oeuvre_id IS NOT NULL AND unites_totales IS NOT NULL)),
    CONSTRAINT ck_plan_parametres CHECK (methode = 'NON_AMORTISSABLE' OR (convention_prorata IS NOT NULL AND mode_arrondi IS NOT NULL)),
    CONSTRAINT ck_plan_arret CHECK (date_arret IS NULL OR date_arret >= date_debut),
    CONSTRAINT ck_plan_version_precedente CHECK ((numero_version = 1) = (plan_precedent_id IS NULL))
);
CREATE UNIQUE INDEX ux_plan_courant ON comptabilite.plan_amortissement (bien_id, type_plan) WHERE courant;
CREATE INDEX ix_plan_entite ON comptabilite.plan_amortissement (entite_id, type_plan) WHERE courant AND statut = 'ACTIF';
COMMENT ON TABLE comptabilite.plan_amortissement IS 'Plan d''amortissement versionné par bien et type de plan COMPTABLE / FISCAL / IFRS (F-CPT-01, Q-08, CDC §16). Une révision crée une nouvelle version, jamais de modification rétroactive (RG-CPT-07, RG-DATA-01). Convention de prorata et arrondi copiés du paramètre d''entité validé à la création (Q-03, Q-04). Coefficient copié de comptabilite.coefficient_degressif (Q-05). Terrains et IEC : NON_AMORTISSABLE (RG-CPT-06).';
COMMENT ON COLUMN comptabilite.plan_amortissement.cumul_initial IS 'Cumul repris (reprise initiale US-031, transfert entrant Q-36, version issue d''une révision).';

CREATE TABLE comptabilite.traitement_dotation (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id         uuid NOT NULL REFERENCES referentiel.entite (id),
    numero            text,
    periodicite       text NOT NULL CHECK (periodicite IN ('MENSUEL', 'TRIMESTRIEL', 'ANNUEL')),
    mode              text NOT NULL CHECK (mode IN ('SIMULATION', 'DEFINITIF')),
    date_debut        date NOT NULL,
    date_fin          date NOT NULL,
    type_plan         text NOT NULL CHECK (type_plan IN ('COMPTABLE', 'FISCAL', 'IFRS')),
    statut            text NOT NULL DEFAULT 'EN_COURS' CHECK (statut IN ('EN_COURS', 'TERMINE', 'EN_ECHEC', 'ANNULE')),
    cle_idempotence   text NOT NULL,
    traitement_annule_id uuid REFERENCES comptabilite.traitement_dotation (id),
    complementaire    boolean NOT NULL DEFAULT false,
    lance_par         uuid NOT NULL,
    lance_le          timestamptz NOT NULL DEFAULT now(),
    termine_le        timestamptz,
    nb_biens_traites  integer NOT NULL DEFAULT 0 CHECK (nb_biens_traites >= 0),
    nb_anomalies      integer NOT NULL DEFAULT 0 CHECK (nb_anomalies >= 0),
    nb_exclus         integer NOT NULL DEFAULT 0 CHECK (nb_exclus >= 0),
    biens_exclus      jsonb NOT NULL DEFAULT '[]'::jsonb,
    total_dotations   numeric(18,2) NOT NULL DEFAULT 0,
    rapport           jsonb NOT NULL DEFAULT '{}'::jsonb,
    annule_par        uuid,
    annule_le         timestamptz,
    motif_annulation  text,
    cree_le           timestamptz NOT NULL DEFAULT now(),
    cree_par          uuid NOT NULL,
    modifie_le        timestamptz,
    modifie_par       uuid,
    version           integer NOT NULL DEFAULT 0,
    CONSTRAINT ck_traitement_dates CHECK (date_fin >= date_debut),
    CONSTRAINT ck_traitement_annulation CHECK (statut <> 'ANNULE' OR (annule_par IS NOT NULL AND motif_annulation IS NOT NULL)),
    CONSTRAINT ck_traitement_definitif_numero CHECK (mode = 'SIMULATION' OR statut = 'EN_ECHEC' OR numero IS NOT NULL),
    CONSTRAINT ux_traitement_cle UNIQUE (entite_id, cle_idempotence),
    CONSTRAINT ex_traitement_definitif EXCLUDE USING gist (
        entite_id WITH =, type_plan WITH =, daterange(date_debut, date_fin, '[]') WITH &&)
        WHERE (mode = 'DEFINITIF' AND statut IN ('EN_COURS', 'TERMINE') AND NOT complementaire)
);
CREATE UNIQUE INDEX ux_traitement_numero ON comptabilite.traitement_dotation (entite_id, numero) WHERE numero IS NOT NULL;
COMMENT ON TABLE comptabilite.traitement_dotation IS 'Traitement de dotation mensuel, trimestriel ou annuel, simulation puis définitif (F-CPT-04, EF-CPT-10, Q-06, US-053). RG-CPT-05 : un seul définitif actif par période et par type de plan (contrainte d''exclusion, TRAITEMENT_DEFINITIF_EXISTANT) ; relance après annulation complète tracée, par lignes d''extourne (Q-84, traitement_annule_id). Biens exclus pour anomalie bloquante repris par un traitement complémentaire (Q-63).';

-- Ligne d'amortissement : partitionnée par année, insertion seule une fois comptabilisée
CREATE TABLE comptabilite.ligne_amortissement (
    id                   uuid NOT NULL DEFAULT gen_random_uuid(),
    date_fin_periode     date NOT NULL,
    entite_id            uuid NOT NULL REFERENCES referentiel.entite (id),
    plan_id              uuid NOT NULL REFERENCES comptabilite.plan_amortissement (id),
    bien_id              uuid NOT NULL REFERENCES patrimoine.bien (id),
    type_plan            text NOT NULL CHECK (type_plan IN ('COMPTABLE', 'FISCAL', 'IFRS')),
    periode_id           uuid REFERENCES comptabilite.periode (id),
    date_debut_periode   date NOT NULL,
    nb_jours             integer NOT NULL CHECK (nb_jours >= 0),
    unites_consommees    numeric(18,3) CHECK (unites_consommees IS NULL OR unites_consommees >= 0),
    base                 numeric(18,2) NOT NULL,
    dotation             numeric(18,2) NOT NULL,
    cumul_debut          numeric(18,2) NOT NULL,
    cumul_fin            numeric(18,2) NOT NULL,
    vnc_fin              numeric(18,2) NOT NULL,
    type_ligne           text NOT NULL CHECK (type_ligne IN ('DOTATION', 'REPRISE_INITIALE', 'REGULARISATION', 'EXTOURNE')),
    statut               text NOT NULL CHECK (statut IN ('PREVISIONNELLE', 'SIMULEE', 'CALCULEE', 'COMPTABILISEE')),
    traitement_id        uuid REFERENCES comptabilite.traitement_dotation (id),
    operation_valorisation_id uuid,
    ligne_extournee_id   uuid,
    centre_cout_id       uuid REFERENCES referentiel.centre_cout (id),
    cree_le              timestamptz NOT NULL DEFAULT now(),
    cree_par             uuid NOT NULL,
    PRIMARY KEY (id, date_fin_periode),
    CONSTRAINT ck_ligne_amort_periode CHECK (date_fin_periode >= date_debut_periode),
    CONSTRAINT ck_ligne_amort_cumul CHECK (cumul_fin = cumul_debut + dotation),
    CONSTRAINT ck_ligne_amort_signe CHECK (type_ligne = 'REGULARISATION' OR (type_ligne = 'EXTOURNE') = (dotation < 0) OR dotation = 0),
    CONSTRAINT ck_ligne_amort_vnc CHECK (type_ligne = 'EXTOURNE' OR vnc_fin >= 0),
    CONSTRAINT ck_ligne_amort_extourne CHECK ((type_ligne = 'EXTOURNE') = (ligne_extournee_id IS NOT NULL)),
    CONSTRAINT ck_ligne_amort_regularisation CHECK ((type_ligne = 'REGULARISATION') = (operation_valorisation_id IS NOT NULL)),
    CONSTRAINT ck_ligne_amort_traitement CHECK (statut = 'PREVISIONNELLE' OR type_ligne IN ('REPRISE_INITIALE', 'REGULARISATION') OR traitement_id IS NOT NULL)
) PARTITION BY RANGE (date_fin_periode);

SELECT socle.creer_partition_annuelle('comptabilite.ligne_amortissement', 2026);
SELECT socle.creer_partition_annuelle('comptabilite.ligne_amortissement', 2027);
CREATE TABLE comptabilite.ligne_amortissement_defaut PARTITION OF comptabilite.ligne_amortissement DEFAULT;

CREATE INDEX ix_ligne_amort_plan ON comptabilite.ligne_amortissement (plan_id, date_fin_periode);
CREATE INDEX ix_ligne_amort_bien ON comptabilite.ligne_amortissement (bien_id, type_plan, date_fin_periode);
CREATE INDEX ix_ligne_amort_traitement ON comptabilite.ligne_amortissement (traitement_id) WHERE traitement_id IS NOT NULL;
CREATE INDEX ix_ligne_amort_periode ON comptabilite.ligne_amortissement (entite_id, periode_id, statut);
CREATE UNIQUE INDEX ux_ligne_amort_traitement ON comptabilite.ligne_amortissement (plan_id, traitement_id, type_ligne, date_fin_periode)
    WHERE statut = 'COMPTABILISEE' AND traitement_id IS NOT NULL;
COMMENT ON TABLE comptabilite.ligne_amortissement IS 'Dotation d''un plan sur une période avec cumul et VNC (CDC §16, F-CPT-02). Grain mensuel, arrondi cumulatif dans l''exercice (Q-62). Statuts PREVISIONNELLE / SIMULEE / CALCULEE (traitement définitif) / COMPTABILISEE ; type REGULARISATION = rattrapage d''une opération de valorisation (Q-65). RG-DATA-01 : une ligne COMPTABILISEE n''est ni modifiée ni supprimée (trigger, SQLSTATE SG003) ; l''annulation d''un traitement passe par des lignes d''EXTOURNE (Q-84). Partitionnée par année de fin de période (Q-83). Idempotence (période, plan, traitement).';

CREATE OR REPLACE FUNCTION comptabilite.tg_ligne_comptabilisee_immuable()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF OLD.statut = 'COMPTABILISEE' THEN
        RAISE EXCEPTION USING ERRCODE = 'SG003', MESSAGE = 'LIGNE_COMPTABILISEE_IMMUABLE',
            DETAIL = format('%s interdit sur une ligne comptabilisée de %I.%I (RG-DATA-01).', TG_OP, TG_TABLE_SCHEMA, TG_TABLE_NAME);
    END IF;
    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END $$;
COMMENT ON FUNCTION comptabilite.tg_ligne_comptabilisee_immuable() IS 'RG-DATA-01 : refuse UPDATE et DELETE d''une ligne au statut COMPTABILISEE (SQLSTATE SG003).';

CREATE TRIGGER tg_ligne_amortissement_immuable
    BEFORE UPDATE OR DELETE ON comptabilite.ligne_amortissement
    FOR EACH ROW EXECUTE FUNCTION comptabilite.tg_ligne_comptabilisee_immuable();

CREATE TABLE comptabilite.releve_unite_oeuvre (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id       uuid NOT NULL REFERENCES referentiel.entite (id),
    bien_id         uuid NOT NULL REFERENCES patrimoine.bien (id),
    date_releve     date NOT NULL,
    unites          numeric(18,3) NOT NULL CHECK (unites >= 0),
    source          text NOT NULL CHECK (source IN ('SAISIE', 'IMPORT', 'TELEMATIQUE')),
    cree_le         timestamptz NOT NULL DEFAULT now(),
    cree_par        uuid NOT NULL,
    modifie_le      timestamptz,
    modifie_par     uuid,
    version         integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_releve_uo UNIQUE (bien_id, date_releve)
);
COMMENT ON TABLE comptabilite.releve_unite_oeuvre IS 'Relevés d''unités d''œuvre (km, heures) pour la méthode par unités d''œuvre (F-CPT-02, RG-CPT-08).';

CREATE TABLE comptabilite.ligne_derogatoire (
    id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id             uuid NOT NULL REFERENCES referentiel.entite (id),
    bien_id               uuid NOT NULL REFERENCES patrimoine.bien (id),
    periode_id            uuid NOT NULL REFERENCES comptabilite.periode (id),
    traitement_id         uuid NOT NULL REFERENCES comptabilite.traitement_dotation (id),
    dotation_comptable    numeric(18,2) NOT NULL,
    dotation_fiscale      numeric(18,2) NOT NULL,
    dotation_derogatoire  numeric(18,2) NOT NULL DEFAULT 0 CHECK (dotation_derogatoire >= 0),
    reprise_derogatoire   numeric(18,2) NOT NULL DEFAULT 0 CHECK (reprise_derogatoire >= 0),
    cumul_derogatoire     numeric(18,2) NOT NULL CHECK (cumul_derogatoire >= 0),
    statut                text NOT NULL CHECK (statut IN ('SIMULEE', 'COMPTABILISEE', 'EXTOURNEE')),
    cree_le               timestamptz NOT NULL DEFAULT now(),
    cree_par              uuid NOT NULL,
    CONSTRAINT ux_ligne_derogatoire UNIQUE (bien_id, periode_id, traitement_id),
    CONSTRAINT ck_derogatoire_sens CHECK (dotation_derogatoire = 0 OR reprise_derogatoire = 0)
);
CREATE TRIGGER tg_ligne_derogatoire_immuable
    BEFORE UPDATE OR DELETE ON comptabilite.ligne_derogatoire
    FOR EACH ROW EXECUTE FUNCTION comptabilite.tg_ligne_comptabilisee_immuable();
COMMENT ON TABLE comptabilite.ligne_derogatoire IS 'Amortissement dérogatoire = écart plan fiscal - plan comptable (RG-CPT-04, EF-ENT-02, US-060) ; reprise dans la limite du cumul antérieur. Insertion seule une fois comptabilisée.';

-- -----------------------------------------------------------------------------
-- Opérations de valorisation (F-CPT-03, RG-CPT-07, RG-BIEN-04)
-- -----------------------------------------------------------------------------
CREATE TABLE comptabilite.operation_valorisation (
    id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id                uuid NOT NULL REFERENCES referentiel.entite (id),
    numero                   text,
    bien_id                  uuid NOT NULL REFERENCES patrimoine.bien (id),
    type_operation           text NOT NULL CHECK (type_operation IN ('REVISION_DUREE', 'DEPRECIATION', 'REPRISE_DEPRECIATION', 'REEVALUATION',
                                                                     'DEPENSE_ULTERIEURE', 'REVISION_BASE', 'VALORISATION_BIEN_ANCIEN')),
    types_plan               text[] NOT NULL CHECK (types_plan <@ ARRAY['COMPTABLE', 'FISCAL', 'IFRS']::text[]),
    date_effet               date NOT NULL,
    montant                  numeric(18,2) CHECK (montant IS NULL OR montant >= 0),
    valeur_recouvrable       numeric(18,2) CHECK (valeur_recouvrable IS NULL OR valeur_recouvrable >= 0),
    nouvelle_valeur          numeric(18,2) CHECK (nouvelle_valeur IS NULL OR nouvelle_valeur >= 0),
    nouvelle_duree_restante_mois integer CHECK (nouvelle_duree_restante_mois IS NULL OR nouvelle_duree_restante_mois > 0),
    methode_estimation_id    uuid REFERENCES referentiel.valeur_referentiel (id),
    composant_cree_id        uuid REFERENCES patrimoine.bien (id),
    motif                    text NOT NULL,
    statut                   text NOT NULL DEFAULT 'BROUILLON'
                             CHECK (statut IN ('BROUILLON', 'SOUMISE', 'EN_VALIDATION', 'VALIDEE', 'REJETEE', 'ANNULEE')),
    instance_circuit_id      uuid,
    initie_par               uuid NOT NULL,
    valide_par               uuid,
    valide_le                timestamptz,
    motif_rejet              text,
    cree_le                  timestamptz NOT NULL DEFAULT now(),
    cree_par                 uuid NOT NULL,
    modifie_le               timestamptz,
    modifie_par              uuid,
    version                  integer NOT NULL DEFAULT 0,
    CONSTRAINT ck_operation_sod CHECK (valide_par IS NULL OR valide_par <> initie_par),
    CONSTRAINT ck_operation_validee CHECK (statut <> 'VALIDEE' OR (numero IS NOT NULL AND valide_par IS NOT NULL)),
    CONSTRAINT ck_operation_rejet CHECK (statut <> 'REJETEE' OR motif_rejet IS NOT NULL),
    CONSTRAINT ck_operation_revision CHECK (type_operation <> 'REVISION_DUREE' OR nouvelle_duree_restante_mois IS NOT NULL)
);
CREATE UNIQUE INDEX ux_operation_numero ON comptabilite.operation_valorisation (entite_id, numero) WHERE numero IS NOT NULL;
CREATE INDEX ix_operation_bien ON comptabilite.operation_valorisation (bien_id, date_effet);
COMMENT ON TABLE comptabilite.operation_valorisation IS 'Révision de durée, dépréciation / reprise, réévaluation, dépense ultérieure, correction avant première dotation, valorisation d''un bien ancien (F-CPT-03, EF-CPT-08, US-054, US-055). Toujours validée par la DAF, valideur <> initiateur (RG-CPT-07, RG-DRT-01) ; crée une nouvelle version de plan.';

ALTER TABLE comptabilite.plan_amortissement
    ADD CONSTRAINT fk_plan_operation FOREIGN KEY (operation_valorisation_id) REFERENCES comptabilite.operation_valorisation (id);
ALTER TABLE comptabilite.ligne_amortissement
    ADD CONSTRAINT fk_ligne_amort_operation FOREIGN KEY (operation_valorisation_id) REFERENCES comptabilite.operation_valorisation (id);

-- -----------------------------------------------------------------------------
-- Écritures et export vers l'ERP (F-CPT-05, Q-16, RG-CPT-09)
-- -----------------------------------------------------------------------------
CREATE TABLE comptabilite.lot_export (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id           uuid NOT NULL REFERENCES referentiel.entite (id),
    numero              text NOT NULL,
    format              text NOT NULL DEFAULT 'CSV' CHECK (format IN ('CSV', 'XML', 'API')),
    cle_idempotence     text NOT NULL,
    statut              text NOT NULL DEFAULT 'GENERE' CHECK (statut IN ('GENERE', 'TRANSMIS', 'INTEGRE', 'REJETE')),
    nb_ecritures        integer NOT NULL DEFAULT 0 CHECK (nb_ecritures >= 0),
    total_debit         numeric(18,2) NOT NULL DEFAULT 0,
    total_credit        numeric(18,2) NOT NULL DEFAULT 0,
    document_id         uuid,
    empreinte_fichier   text,
    transmis_le         timestamptz,
    integre_le          timestamptz,
    motif_rejet         text,
    nb_transmissions    integer NOT NULL DEFAULT 0 CHECK (nb_transmissions >= 0),
    cree_le             timestamptz NOT NULL DEFAULT now(),
    cree_par            uuid NOT NULL,
    modifie_le          timestamptz,
    modifie_par         uuid,
    version             integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_lot_export_numero UNIQUE (entite_id, numero),
    CONSTRAINT ux_lot_export_cle UNIQUE (entite_id, cle_idempotence),
    CONSTRAINT ck_lot_export_equilibre CHECK (total_debit = total_credit),
    CONSTRAINT ck_lot_export_rejet CHECK (statut <> 'REJETE' OR motif_rejet IS NOT NULL)
);
COMMENT ON TABLE comptabilite.lot_export IS 'Lot d''écritures transmis à l''ERP : Généré > Transmis > Intégré / Rejeté (F-CPT-05, US-057, Q-16). Retransmission avec la même clé d''idempotence (RG-CPT-09).';

CREATE TABLE comptabilite.ecriture (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id         uuid NOT NULL REFERENCES referentiel.entite (id),
    numero            text NOT NULL,
    evenement_comptable text NOT NULL,
    date_comptable    date NOT NULL,
    periode_id        uuid NOT NULL REFERENCES comptabilite.periode (id),
    journal           text NOT NULL,
    libelle           text NOT NULL,
    devise            char(3) NOT NULL REFERENCES referentiel.devise (code),
    source_type       text NOT NULL,
    source_id         uuid NOT NULL,
    bien_id           uuid REFERENCES patrimoine.bien (id),
    schema_id         uuid NOT NULL REFERENCES comptabilite.schema_comptable (id),
    statut            text NOT NULL DEFAULT 'VALIDEE' CHECK (statut IN ('VALIDEE', 'EXTOURNEE')),
    ecriture_extournee_id uuid REFERENCES comptabilite.ecriture (id),
    lot_export_id     uuid REFERENCES comptabilite.lot_export (id),
    statut_integration text NOT NULL DEFAULT 'GENERE' CHECK (statut_integration IN ('GENERE', 'TRANSMIS', 'INTEGRE', 'REJETE')),
    cree_le           timestamptz NOT NULL DEFAULT now(),
    cree_par          uuid NOT NULL,
    modifie_le        timestamptz,
    modifie_par       uuid,
    version           integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_ecriture_numero UNIQUE (entite_id, numero),
    CONSTRAINT ck_ecriture_extourne CHECK (statut <> 'EXTOURNEE' OR ecriture_extournee_id IS NULL)
);
CREATE INDEX ix_ecriture_source ON comptabilite.ecriture (source_type, source_id);
CREATE INDEX ix_ecriture_periode ON comptabilite.ecriture (entite_id, periode_id);
CREATE INDEX ix_ecriture_bien ON comptabilite.ecriture (bien_id) WHERE bien_id IS NOT NULL;
CREATE INDEX ix_ecriture_lot ON comptabilite.ecriture (lot_export_id) WHERE lot_export_id IS NOT NULL;
CREATE INDEX ix_ecriture_a_exporter ON comptabilite.ecriture (entite_id) WHERE lot_export_id IS NULL;
COMMENT ON TABLE comptabilite.ecriture IS 'Écriture générée par un événement selon le schéma comptable paramétré (CDC §16, F-CPT-05, RG-CPT-09). Écriture d''acquisition à la validation de la pièce d''entrée (Q-38). Verrouillée : correction par extourne (RG-T04). Statut d''intégration ERP suivi.';

CREATE TABLE comptabilite.ligne_ecriture (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id       uuid NOT NULL REFERENCES referentiel.entite (id),
    ecriture_id     uuid NOT NULL REFERENCES comptabilite.ecriture (id),
    rang            smallint NOT NULL CHECK (rang > 0),
    compte          text NOT NULL,
    debit           numeric(18,2) NOT NULL DEFAULT 0 CHECK (debit >= 0),
    credit          numeric(18,2) NOT NULL DEFAULT 0 CHECK (credit >= 0),
    centre_cout_id  uuid REFERENCES referentiel.centre_cout (id),
    projet_id       uuid REFERENCES referentiel.projet (id),
    code_tiers      text,
    libelle         text,
    cree_le         timestamptz NOT NULL DEFAULT now(),
    cree_par        uuid NOT NULL,
    CONSTRAINT ux_ligne_ecriture UNIQUE (ecriture_id, rang),
    CONSTRAINT ck_ligne_ecriture_sens CHECK ((debit = 0) <> (credit = 0))
);
CREATE INDEX ix_ligne_ecriture_compte ON comptabilite.ligne_ecriture (entite_id, compte);
CREATE TRIGGER tg_ligne_ecriture_insertion_seule
    BEFORE UPDATE OR DELETE ON comptabilite.ligne_ecriture
    FOR EACH ROW EXECUTE FUNCTION socle.tg_interdire_modification();
COMMENT ON TABLE comptabilite.ligne_ecriture IS 'Ligne débit / crédit avec axe analytique (CDC §16). Insertion seule ; équilibre de l''écriture contrôlé en fin de transaction.';

CREATE OR REPLACE FUNCTION comptabilite.tg_ecriture_equilibree()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    v_debit  numeric(18,2);
    v_credit numeric(18,2);
BEGIN
    SELECT coalesce(sum(debit), 0), coalesce(sum(credit), 0) INTO v_debit, v_credit
    FROM comptabilite.ligne_ecriture WHERE ecriture_id = NEW.ecriture_id;
    IF v_debit <> v_credit THEN
        RAISE EXCEPTION USING ERRCODE = 'SG007', MESSAGE = 'ECRITURE_DESEQUILIBREE',
            DETAIL = format('Écriture %s : débit %s <> crédit %s.', NEW.ecriture_id, v_debit, v_credit);
    END IF;
    RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER tg_ecriture_equilibree
    AFTER INSERT ON comptabilite.ligne_ecriture
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION comptabilite.tg_ecriture_equilibree();

CREATE TABLE comptabilite.accuse_integration (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id        uuid NOT NULL REFERENCES referentiel.entite (id),
    lot_export_id    uuid NOT NULL REFERENCES comptabilite.lot_export (id),
    cle_idempotence  text NOT NULL,
    resultat         text NOT NULL CHECK (resultat IN ('INTEGRE', 'REJETE')),
    message          text,
    details          jsonb NOT NULL DEFAULT '{}'::jsonb,
    recu_le          timestamptz NOT NULL DEFAULT now(),
    cree_par         uuid NOT NULL,
    CONSTRAINT ux_accuse_cle UNIQUE (lot_export_id, cle_idempotence)
);
COMMENT ON TABLE comptabilite.accuse_integration IS 'Accusé d''intégration ou de rejet renvoyé par l''ERP (POST /exports-comptables/{id}/accuses, dossier d''architecture §6.4), idempotent.';

CREATE TABLE comptabilite.rapprochement_comptable (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id          uuid NOT NULL REFERENCES referentiel.entite (id),
    exercice_id        uuid NOT NULL REFERENCES comptabilite.exercice (id),
    date_arrete        date NOT NULL,
    import_lot_id      uuid,
    statut             text NOT NULL DEFAULT 'EN_COURS' CHECK (statut IN ('EN_COURS', 'ECARTS', 'CONCORDANT', 'VALIDE')),
    initie_par         uuid NOT NULL,
    valide_par         uuid,
    valide_le          timestamptz,
    cree_le            timestamptz NOT NULL DEFAULT now(),
    cree_par           uuid NOT NULL,
    modifie_le         timestamptz,
    modifie_par        uuid,
    version            integer NOT NULL DEFAULT 0,
    CONSTRAINT ck_rapprochement_sod CHECK (valide_par IS NULL OR valide_par <> initie_par)
);
COMMENT ON TABLE comptabilite.rapprochement_comptable IS 'Rapprochement par compte entre fichier des immobilisations et balance importée (F-CPT-07, EF-CPT-09, US-059) ; sert aussi au contrôle des totaux de la reprise (US-031).';

CREATE TABLE comptabilite.ligne_rapprochement (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id           uuid NOT NULL REFERENCES referentiel.entite (id),
    rapprochement_id    uuid NOT NULL REFERENCES comptabilite.rapprochement_comptable (id),
    compte              text NOT NULL,
    solde_sigp          numeric(18,2) NOT NULL,
    solde_balance       numeric(18,2) NOT NULL,
    ecart               numeric(18,2) GENERATED ALWAYS AS (solde_sigp - solde_balance) STORED,
    justification       text,
    cree_le             timestamptz NOT NULL DEFAULT now(),
    cree_par            uuid NOT NULL,
    modifie_le          timestamptz,
    modifie_par         uuid,
    version             integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_ligne_rapprochement UNIQUE (rapprochement_id, compte)
);
COMMENT ON TABLE comptabilite.ligne_rapprochement IS 'Écart par compte entre SIGP et balance (F-CPT-07).';

SELECT socle.attacher_triggers_techniques('comptabilite');
