-- =============================================================================
-- SIGP — V004 : contexte patrimoine (fiche bien, cycle de vie, codification, IEC)
-- Exigences : EF-ACQ-04/06/07, EF-BIEN-01 à 03, EF-MVT-06 ; règles RG-CYC-01, RG-ADM-04,
-- RG-BIEN-01 à 07, RG-SOR-03, RG-T02 ; décisions Q-10, Q-11, Q-33 à Q-36, Q-41, Q-47, Q-48, Q-55
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Machine à états du bien (modele-domaine.md §2.1) — défense en profondeur
-- -----------------------------------------------------------------------------
CREATE TABLE patrimoine.transition_statut (
    code                text PRIMARY KEY CHECK (code ~ '^T[0-9]{2}$'),
    statut_de           text CHECK (statut_de IN ('RECEPTIONNE', 'EN_STOCK', 'EN_SERVICE', 'EN_TRANSIT', 'EN_PRET',
                                                  'EN_MAINTENANCE', 'MANQUANT', 'PROPOSE_REFORME', 'REFORME', 'SORTI')),
    statut_vers         text NOT NULL CHECK (statut_vers IN ('RECEPTIONNE', 'EN_STOCK', 'EN_SERVICE', 'EN_TRANSIT', 'EN_PRET',
                                                             'EN_MAINTENANCE', 'MANQUANT', 'PROPOSE_REFORME', 'REFORME', 'SORTI')),
    declencheur         text NOT NULL,
    lot                 text NOT NULL CHECK (lot IN ('L1', 'L2')),
    mode_sortie_requis  text,
    source              text NOT NULL,
    actif               boolean NOT NULL,
    CONSTRAINT ux_transition_statut UNIQUE NULLS NOT DISTINCT (statut_de, statut_vers)
);
COMMENT ON TABLE patrimoine.transition_statut IS 'Transitions autorisées du statut d''un bien (modele-domaine.md §2.1, CDC p. 16, RG-CYC-01). Toute autre transition lève BIEN_TRANSITION_INTERDITE (SQLSTATE SG001). Transitions L2 inactives en L1. T22 ajoutée pour Q-47 / Q-36 (décision Q-82).';

INSERT INTO patrimoine.transition_statut (code, statut_de, statut_vers, declencheur, lot, mode_sortie_requis, source, actif) VALUES
    ('T01', NULL,              'RECEPTIONNE',     'PV de réception ou autre pièce d''entrée validé',                         'L1', NULL, 'modele-domaine §2.1', true),
    ('T02', 'RECEPTIONNE',     'EN_STOCK',        'Étiquetage confirmé par scan',                                            'L1', NULL, 'modele-domaine §2.1', true),
    ('T03', 'EN_STOCK',        'EN_SERVICE',      'PV de prise en charge validé',                                            'L1', NULL, 'modele-domaine §2.1', true),
    ('T04', 'EN_SERVICE',      'EN_STOCK',        'PV de décharge validé',                                                   'L1', NULL, 'modele-domaine §2.1', true),
    ('T05', 'EN_SERVICE',      'EN_TRANSIT',      'Bordereau inter-sites expédié',                                           'L1', NULL, 'modele-domaine §2.1', true),
    ('T06', 'EN_TRANSIT',      'EN_SERVICE',      'Bordereau réceptionné',                                                   'L1', NULL, 'modele-domaine §2.1', true),
    ('T07', 'EN_SERVICE',      'EN_PRET',         'Fiche de prêt validée',                                                   'L2', NULL, 'modele-domaine §2.1', false),
    ('T08', 'EN_PRET',         'EN_SERVICE',      'Retour de prêt constaté',                                                 'L2', NULL, 'modele-domaine §2.1', false),
    ('T09', 'EN_SERVICE',      'EN_MAINTENANCE',  'Ordre de travail ouvert',                                                 'L2', NULL, 'modele-domaine §2.1', false),
    ('T10', 'EN_MAINTENANCE',  'EN_SERVICE',      'Ordre de travail clôturé',                                                'L2', NULL, 'modele-domaine §2.1', false),
    ('T11', 'EN_SERVICE',      'MANQUANT',        'Écart manquant validé / déclaration de perte ou vol qualifiée',          'L1', NULL, 'modele-domaine §2.1', true),
    ('T12', 'MANQUANT',        'EN_SERVICE',      'Bien retrouvé',                                                           'L1', NULL, 'modele-domaine §2.1', true),
    ('T13', 'EN_SERVICE',      'PROPOSE_REFORME', 'Proposition de sortie',                                                   'L1', NULL, 'modele-domaine §2.1', true),
    ('T14', 'EN_MAINTENANCE',  'PROPOSE_REFORME', 'Proposition de sortie (bien en maintenance)',                             'L2', NULL, 'modele-domaine §2.1', false),
    ('T15', 'PROPOSE_REFORME', 'EN_SERVICE',      'Rejet ou avis « réaffecter » (Q-11)',                                     'L1', NULL, 'modele-domaine §2.1', true),
    ('T16', 'PROPOSE_REFORME', 'EN_MAINTENANCE',  'Avis « réparer »',                                                        'L2', NULL, 'modele-domaine §2.1', false),
    ('T17', 'PROPOSE_REFORME', 'REFORME',         'PV de réforme approuvé',                                                  'L1', NULL, 'modele-domaine §2.1', true),
    ('T18', 'REFORME',         'SORTI',           'Exécution de la sortie validée',                                          'L1', NULL, 'modele-domaine §2.1', true),
    ('T19', 'MANQUANT',        'SORTI',           'Dossier de perte / vol validé',                                           'L1', NULL, 'modele-domaine §2.1', true),
    ('T20', 'EN_STOCK',        'EN_TRANSIT',      'Bordereau inter-sites expédié (stock, Q-33)',                             'L1', NULL, 'modele-domaine §2.1', true),
    ('T21', 'EN_TRANSIT',      'EN_STOCK',        'Bordereau réceptionné (stock, Q-33)',                                     'L1', NULL, 'modele-domaine §2.1', true),
    ('T22', 'EN_TRANSIT',      'SORTI',           'Réception validée chez le receveur d''un transfert inter-entités (Q-36)', 'L1', 'TRANSFERT_SORTANT', 'Q-47 hypothèse MOE, décision Q-82', true);

CREATE TABLE patrimoine.creation_autorisee (
    origine_creation  text NOT NULL CHECK (origine_creation IN ('PIECE_ENTREE', 'REPRISE_INITIALE', 'IMMOBILISATION_EN_COURS', 'ECLATEMENT', 'DECOMPOSITION')),
    statut_initial    text NOT NULL,
    source            text NOT NULL,
    PRIMARY KEY (origine_creation, statut_initial)
);
COMMENT ON TABLE patrimoine.creation_autorisee IS 'Statuts autorisés à la création d''un bien selon son origine (T01 et cas particuliers de modele-domaine.md §2.2, Q-10, RG-BIEN-06, US-025) — décision Q-82.';

INSERT INTO patrimoine.creation_autorisee (origine_creation, statut_initial, source) VALUES
    ('PIECE_ENTREE',            'RECEPTIONNE', 'T01, RG-ACQ-03'),
    ('REPRISE_INITIALE',        'EN_SERVICE',  'modele-domaine §2.2, US-031'),
    ('REPRISE_INITIALE',        'EN_STOCK',    'modele-domaine §2.2, US-031'),
    ('IMMOBILISATION_EN_COURS', 'EN_STOCK',    'Q-10, US-024'),
    ('IMMOBILISATION_EN_COURS', 'EN_SERVICE',  'Q-10, US-024'),
    ('ECLATEMENT',              'RECEPTIONNE', 'RG-BIEN-06, US-030 (statut du lot)'),
    ('ECLATEMENT',              'EN_STOCK',    'RG-BIEN-06, US-030 (statut du lot)'),
    ('ECLATEMENT',              'EN_SERVICE',  'RG-BIEN-06, US-030 (statut du lot)'),
    ('DECOMPOSITION',           'RECEPTIONNE', 'US-025 (statut du parent)'),
    ('DECOMPOSITION',           'EN_STOCK',    'US-025 (statut du parent)'),
    ('DECOMPOSITION',           'EN_SERVICE',  'US-025 (statut du parent)');

-- -----------------------------------------------------------------------------
-- Immobilisations en cours (Q-10, F-ACQ-06, US-024)
-- -----------------------------------------------------------------------------
CREATE TABLE patrimoine.immobilisation_en_cours (
    id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id               uuid NOT NULL REFERENCES referentiel.entite (id),
    numero                  text NOT NULL,
    libelle                 text NOT NULL,
    nature                  text NOT NULL CHECK (nature IN ('TRAVAUX', 'DEVELOPPEMENT_LOGICIEL', 'AUTRE')),
    categorie_cible_id      uuid REFERENCES referentiel.categorie (id),
    mode_entree_fiches      text NOT NULL CHECK (mode_entree_fiches IN ('PRODUCTION_IMMOBILISEE', 'ACHAT')),
    date_ouverture          date NOT NULL,
    budget_previsionnel     numeric(18,2) CHECK (budget_previsionnel IS NULL OR budget_previsionnel >= 0),
    cumul_couts_valides     numeric(18,2) NOT NULL DEFAULT 0 CHECK (cumul_couts_valides >= 0),
    montant_mis_en_service  numeric(18,2) NOT NULL DEFAULT 0 CHECK (montant_mis_en_service >= 0),
    statut                  text NOT NULL DEFAULT 'OUVERT'
                            CHECK (statut IN ('OUVERT', 'PARTIELLEMENT_MIS_EN_SERVICE', 'MIS_EN_SERVICE', 'CLOTURE')),
    motif_cloture           text,
    cree_le                 timestamptz NOT NULL DEFAULT now(),
    cree_par                uuid NOT NULL,
    modifie_le              timestamptz,
    modifie_par             uuid,
    version                 integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_iec_numero UNIQUE (entite_id, numero),
    CONSTRAINT ck_iec_solde CHECK (montant_mis_en_service <= cumul_couts_valides)
);
COMMENT ON TABLE patrimoine.immobilisation_en_cours IS 'Agrégat ImmobilisationEnCours distinct du bien (Q-10, F-ACQ-06, US-024) : cumul des décomptes validés, mise en service totale ou partielle vers des fiches biens. Non amorti (RG-CPT-06). Solde = cumul - mis en service >= 0. Numéro IEC- attribué à l''ouverture (RG-T07).';

CREATE TABLE patrimoine.decompte_immobilisation_en_cours (
    id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id             uuid NOT NULL REFERENCES referentiel.entite (id),
    immobilisation_en_cours_id uuid NOT NULL REFERENCES patrimoine.immobilisation_en_cours (id),
    numero                text,
    date_decompte         date NOT NULL,
    fournisseur_id        uuid REFERENCES referentiel.fournisseur (id),
    reference_facture     text,
    montant_ht            numeric(18,2) NOT NULL CHECK (montant_ht >= 0),
    frais_accessoires     numeric(18,2) NOT NULL DEFAULT 0 CHECK (frais_accessoires >= 0),
    devise_origine        char(3) REFERENCES referentiel.devise (code),
    montant_devise_origine numeric(18,2),
    taux_change           numeric(18,8) CHECK (taux_change IS NULL OR taux_change > 0),
    statut                text NOT NULL DEFAULT 'BROUILLON'
                          CHECK (statut IN ('BROUILLON', 'SOUMIS', 'EN_VALIDATION', 'VALIDE', 'REJETE', 'ANNULE')),
    initie_par            uuid NOT NULL,
    valide_par            uuid,
    valide_le             timestamptz,
    motif_rejet           text,
    cree_le               timestamptz NOT NULL DEFAULT now(),
    cree_par              uuid NOT NULL,
    modifie_le            timestamptz,
    modifie_par           uuid,
    version               integer NOT NULL DEFAULT 0,
    CONSTRAINT ck_dic_sod CHECK (valide_par IS NULL OR valide_par <> initie_par),
    CONSTRAINT ck_dic_numero CHECK (statut <> 'VALIDE' OR (numero IS NOT NULL AND valide_par IS NOT NULL)),
    CONSTRAINT ck_dic_devise CHECK ((devise_origine IS NULL) = (montant_devise_origine IS NULL) AND (devise_origine IS NULL) = (taux_change IS NULL))
);
CREATE UNIQUE INDEX ux_dic_numero ON patrimoine.decompte_immobilisation_en_cours (entite_id, numero) WHERE numero IS NOT NULL;
COMMENT ON TABLE patrimoine.decompte_immobilisation_en_cours IS 'Décompte ou facture cumulé dans une immobilisation en cours, pièce DIC- validée par la DAF (US-024, Q-52), valideur <> initiateur (RG-DRT-01).';

-- -----------------------------------------------------------------------------
-- Bien : cœur du modèle (CDC §16)
-- -----------------------------------------------------------------------------
CREATE TABLE patrimoine.bien (
    id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id                 uuid NOT NULL REFERENCES referentiel.entite (id),
    code_bien                 text NOT NULL,
    ancien_code               text,
    identifiant_etiquette     text,
    statut_etiquetage         text NOT NULL DEFAULT 'NON_IMPRIMEE'
                              CHECK (statut_etiquetage IN ('NON_IMPRIMEE', 'IMPRIMEE', 'CONFIRMEE', 'SANS_ETIQUETTE')),
    libelle                   text NOT NULL CHECK (char_length(libelle) <= 150),
    description               text,
    categorie_id              uuid NOT NULL REFERENCES referentiel.categorie (id),
    nature                    text NOT NULL CHECK (nature IN ('IMMOBILISATION', 'FAIBLE_VALEUR', 'CONSOMMABLE')),
    marque_id                 uuid REFERENCES referentiel.marque (id),
    modele_id                 uuid REFERENCES referentiel.modele (id),
    numero_serie              text,
    quantite                  integer NOT NULL DEFAULT 1,
    unite                     text NOT NULL DEFAULT 'UNITE',
    bien_parent_id            uuid REFERENCES patrimoine.bien (id),
    type_lien_parent          text CHECK (type_lien_parent IN ('COMPOSANT', 'ACCESSOIRE')),
    bien_origine_id           uuid REFERENCES patrimoine.bien (id),
    origine_creation          text NOT NULL CHECK (origine_creation IN ('PIECE_ENTREE', 'REPRISE_INITIALE', 'IMMOBILISATION_EN_COURS', 'ECLATEMENT', 'DECOMPOSITION')),
    mode_entree               text NOT NULL CHECK (mode_entree IN ('ACHAT', 'PRODUCTION_IMMOBILISEE', 'DON', 'LEGS', 'TRANSFERT_ENTRANT', 'APPORT',
                                                                   'CREDIT_BAIL', 'MISE_A_DISPOSITION', 'REGULARISATION_INVENTAIRE', 'REPRISE_INITIALE')),
    piece_entree_id           uuid,
    immobilisation_en_cours_id uuid REFERENCES patrimoine.immobilisation_en_cours (id),
    statut                    text NOT NULL CHECK (statut IN ('RECEPTIONNE', 'EN_STOCK', 'EN_SERVICE', 'EN_TRANSIT', 'EN_PRET',
                                                              'EN_MAINTENANCE', 'MANQUANT', 'PROPOSE_REFORME', 'REFORME', 'SORTI')),
    statut_avant_proposition  text CHECK (statut_avant_proposition IN ('EN_SERVICE', 'EN_MAINTENANCE')),
    engagement_piece_type     text,
    engagement_piece_id       uuid,
    date_acquisition          date NOT NULL,
    date_mise_en_service      date,
    fournisseur_id            uuid REFERENCES referentiel.fournisseur (id),
    numero_commande           text,
    numero_facture            text,
    valeur_acquisition_ht     numeric(18,2) NOT NULL DEFAULT 0 CHECK (valeur_acquisition_ht >= 0),
    tva                       numeric(18,2) CHECK (tva IS NULL OR tva >= 0),
    frais_accessoires         numeric(18,2) NOT NULL DEFAULT 0 CHECK (frais_accessoires >= 0),
    valeur_origine            numeric(18,2) NOT NULL CHECK (valeur_origine >= 0),
    devise_origine            char(3) REFERENCES referentiel.devise (code),
    montant_devise_origine    numeric(18,2),
    taux_change               numeric(18,8) CHECK (taux_change IS NULL OR taux_change > 0),
    a_valoriser               boolean NOT NULL DEFAULT false,
    methode_estimation_id     uuid REFERENCES referentiel.valeur_referentiel (id),
    source_financement_id     uuid REFERENCES referentiel.valeur_referentiel (id),
    bailleur_id               uuid REFERENCES referentiel.valeur_referentiel (id),
    projet_id                 uuid REFERENCES referentiel.projet (id),
    centre_cout_id            uuid REFERENCES referentiel.centre_cout (id),
    etat_physique_id          uuid REFERENCES referentiel.valeur_referentiel (id),
    site_id                   uuid REFERENCES referentiel.localisation (id),
    localisation_id           uuid REFERENCES referentiel.localisation (id),
    structure_id              uuid REFERENCES referentiel.structure (id),
    detenteur_agent_id        uuid REFERENCES referentiel.agent (id),
    detenteur_structure_id    uuid REFERENCES referentiel.structure (id),
    type_affectation          text CHECK (type_affectation IN ('INDIVIDUELLE', 'COLLECTIVE', 'POOL')),
    verrou_comptable          boolean NOT NULL DEFAULT false,
    mode_sortie               text CHECK (mode_sortie IN ('CESSION', 'ENCHERES', 'DON', 'DESTRUCTION', 'MISE_AU_REBUT',
                                                          'VOL', 'PERTE', 'RESTITUTION', 'TRANSFERT_SORTANT')),
    date_sortie               date,
    attributs                 jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(attributs) = 'object'),
    recherche                 tsvector GENERATED ALWAYS AS (
                                  setweight(to_tsvector('socle.francais_sans_accent', coalesce(code_bien, '')), 'A') ||
                                  setweight(to_tsvector('socle.francais_sans_accent', coalesce(ancien_code, '')), 'A') ||
                                  setweight(to_tsvector('socle.francais_sans_accent', coalesce(numero_serie, '')), 'A') ||
                                  setweight(to_tsvector('socle.francais_sans_accent', coalesce(libelle, '')), 'B') ||
                                  setweight(to_tsvector('socle.francais_sans_accent', coalesce(description, '')), 'C')) STORED,
    cree_le                   timestamptz NOT NULL DEFAULT now(),
    cree_par                  uuid NOT NULL,
    modifie_le                timestamptz,
    modifie_par               uuid,
    version                   integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_bien_code UNIQUE (entite_id, code_bien),
    CONSTRAINT ck_bien_quantite CHECK (quantite > 0),
    CONSTRAINT ck_bien_mise_en_service CHECK (date_mise_en_service IS NULL OR date_mise_en_service >= date_acquisition),
    CONSTRAINT ck_bien_parent CHECK ((bien_parent_id IS NULL) = (type_lien_parent IS NULL) AND (bien_parent_id IS NULL OR bien_parent_id <> id)),
    CONSTRAINT ck_bien_detenteur CHECK (detenteur_agent_id IS NULL OR detenteur_structure_id IS NULL),
    CONSTRAINT ck_bien_engagement CHECK ((engagement_piece_id IS NULL) = (engagement_piece_type IS NULL)),
    CONSTRAINT ck_bien_proposition CHECK (statut <> 'PROPOSE_REFORME' OR statut_avant_proposition IS NOT NULL),
    CONSTRAINT ck_bien_sortie CHECK (statut <> 'SORTI' OR (mode_sortie IS NOT NULL AND date_sortie IS NOT NULL)),
    CONSTRAINT ck_bien_date_sortie CHECK (date_sortie IS NULL OR date_sortie >= date_acquisition),
    CONSTRAINT ck_bien_devise CHECK ((devise_origine IS NULL) = (montant_devise_origine IS NULL) AND (devise_origine IS NULL) = (taux_change IS NULL)),
    CONSTRAINT ck_bien_en_service CHECK (statut NOT IN ('EN_SERVICE', 'EN_PRET') OR date_mise_en_service IS NOT NULL),
    CONSTRAINT ck_bien_origine_iec CHECK ((origine_creation = 'IMMOBILISATION_EN_COURS') = (immobilisation_en_cours_id IS NOT NULL))
);
CREATE UNIQUE INDEX ux_bien_etiquette ON patrimoine.bien (entite_id, identifiant_etiquette) WHERE identifiant_etiquette IS NOT NULL;
CREATE UNIQUE INDEX ux_bien_numero_serie ON patrimoine.bien (entite_id, categorie_id, upper(numero_serie))
    WHERE numero_serie IS NOT NULL AND statut <> 'SORTI';
CREATE INDEX ix_bien_statut ON patrimoine.bien (entite_id, statut);
CREATE INDEX ix_bien_categorie ON patrimoine.bien (entite_id, categorie_id);
CREATE INDEX ix_bien_site ON patrimoine.bien (entite_id, site_id, statut);
CREATE INDEX ix_bien_localisation ON patrimoine.bien (localisation_id);
CREATE INDEX ix_bien_structure ON patrimoine.bien (structure_id);
CREATE INDEX ix_bien_detenteur_agent ON patrimoine.bien (detenteur_agent_id) WHERE detenteur_agent_id IS NOT NULL;
CREATE INDEX ix_bien_detenteur_structure ON patrimoine.bien (detenteur_structure_id) WHERE detenteur_structure_id IS NOT NULL;
CREATE INDEX ix_bien_parent ON patrimoine.bien (bien_parent_id) WHERE bien_parent_id IS NOT NULL;
CREATE INDEX ix_bien_origine ON patrimoine.bien (bien_origine_id) WHERE bien_origine_id IS NOT NULL;
CREATE INDEX ix_bien_engagement ON patrimoine.bien (engagement_piece_id) WHERE engagement_piece_id IS NOT NULL;
CREATE INDEX ix_bien_acquisition ON patrimoine.bien (entite_id, date_acquisition);
CREATE INDEX ix_bien_piece_entree ON patrimoine.bien (piece_entree_id) WHERE piece_entree_id IS NOT NULL;
CREATE INDEX ix_bien_ancien_code ON patrimoine.bien (entite_id, ancien_code) WHERE ancien_code IS NOT NULL;
CREATE INDEX ix_bien_recherche_ft ON patrimoine.bien USING gin (recherche);
CREATE INDEX ix_bien_code_trgm ON patrimoine.bien USING gin (code_bien gin_trgm_ops);
CREATE INDEX ix_bien_serie_trgm ON patrimoine.bien USING gin (upper(numero_serie) gin_trgm_ops) WHERE numero_serie IS NOT NULL;
CREATE INDEX ix_bien_ancien_code_trgm ON patrimoine.bien USING gin (ancien_code gin_trgm_ops) WHERE ancien_code IS NOT NULL;
CREATE INDEX ix_bien_libelle_trgm ON patrimoine.bien USING gin (socle.f_sans_accent(libelle) gin_trgm_ops);
CREATE INDEX ix_bien_attributs ON patrimoine.bien USING gin (attributs jsonb_path_ops);

COMMENT ON TABLE patrimoine.bien IS 'Fiche bien (CDC §16, F-BIEN-02 à 05). Code unique par entité, immuable, jamais réattribué (RG-ADM-04). Statut jamais saisi : transitions contrôlées par trigger (RG-CYC-01, table transition_statut). RG-BIEN-02 (mise en service >= acquisition), RG-BIEN-03 (situation courante dénormalisée, historique dans mouvement.affectation), RG-BIEN-07 (n° de série unique par catégorie), RG-SOR-03 (lecture seule si SORTI), RG-T02 (aucune suppression).';
COMMENT ON COLUMN patrimoine.bien.nature IS 'Calculée à la création (RG-BIEN-01) selon le seuil validé de la catégorie ; reprise du fichier pour la reprise initiale (US-031).';
COMMENT ON COLUMN patrimoine.bien.quantite IS 'Entier > 0 ; > 1 uniquement pour un bien géré en lot (RG-BIEN-06) ; mouvement partiel interdit (Q-41).';
COMMENT ON COLUMN patrimoine.bien.valeur_origine IS 'Valeur brute en devise de tenue = valeur HT + frais accessoires (F-BIEN-03, Q-51) ; 0 si « à valoriser » (US-031, EF-CPT-08).';
COMMENT ON COLUMN patrimoine.bien.statut_avant_proposition IS 'Statut mémorisé avant PROPOSE_REFORME, restauré en cas de rejet ou d''avis réaffecter / réparer (Q-11).';
COMMENT ON COLUMN patrimoine.bien.engagement_piece_id IS 'Pièce non terminée qui engage le bien (RG-MVT-01) : au plus une à la fois (BIEN_DEJA_ENGAGE).';
COMMENT ON COLUMN patrimoine.bien.verrou_comptable IS 'Vrai dès la première dotation comptabilisée : valeur d''origine et date de mise en service modifiables uniquement par opération de valorisation (RG-BIEN-04).';
COMMENT ON COLUMN patrimoine.bien.attributs IS 'Attributs dynamiques validés par le JSON Schema de la catégorie (D-04, F-ADM-06), index GIN jsonb_path_ops.';
COMMENT ON COLUMN patrimoine.bien.recherche IS 'Vecteur plein texte français sans accents pour la recherche globale (ENF-ERG-04, D-09), complété par les index trigrammes.';
COMMENT ON COLUMN patrimoine.bien.site_id IS 'Site courant dénormalisé (filtres et périmètre par site, RG-T01).';

CREATE OR REPLACE FUNCTION patrimoine.tg_bien_controle_statut()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NOT EXISTS (SELECT 1 FROM patrimoine.creation_autorisee c
                       WHERE c.origine_creation = NEW.origine_creation AND c.statut_initial = NEW.statut) THEN
            RAISE EXCEPTION USING ERRCODE = 'SG001', MESSAGE = 'BIEN_TRANSITION_INTERDITE',
                DETAIL = format('Création au statut %s interdite pour l''origine %s (RG-CYC-01).', NEW.statut, NEW.origine_creation);
        END IF;
        RETURN NEW;
    END IF;

    IF OLD.statut = 'SORTI' THEN
        RAISE EXCEPTION USING ERRCODE = 'SG004', MESSAGE = 'BIEN_SORTI_LECTURE_SEULE',
            DETAIL = format('Le bien %s est sorti de l''actif : fiche en lecture seule (RG-SOR-03).', OLD.code_bien);
    END IF;

    IF NEW.code_bien IS DISTINCT FROM OLD.code_bien OR NEW.entite_id IS DISTINCT FROM OLD.entite_id THEN
        RAISE EXCEPTION USING ERRCODE = 'SG006', MESSAGE = 'CODE_BIEN_IMMUABLE',
            DETAIL = 'Le code bien et l''entité d''un bien ne sont jamais modifiés (RG-ADM-04, Q-36).';
    END IF;

    IF NEW.statut IS DISTINCT FROM OLD.statut
       AND NOT EXISTS (SELECT 1 FROM patrimoine.transition_statut t
                       WHERE t.statut_de = OLD.statut AND t.statut_vers = NEW.statut AND t.actif
                         AND (t.mode_sortie_requis IS NULL OR t.mode_sortie_requis = NEW.mode_sortie)) THEN
        RAISE EXCEPTION USING ERRCODE = 'SG001', MESSAGE = 'BIEN_TRANSITION_INTERDITE',
            DETAIL = format('Transition %s -> %s interdite pour le bien %s (RG-CYC-01).', OLD.statut, NEW.statut, OLD.code_bien);
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER tg_bien_controle_statut
    BEFORE INSERT OR UPDATE ON patrimoine.bien
    FOR EACH ROW EXECUTE FUNCTION patrimoine.tg_bien_controle_statut();

CREATE OR REPLACE FUNCTION patrimoine.tg_bien_suppression_interdite()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION USING ERRCODE = 'SG005', MESSAGE = 'SUPPRESSION_INTERDITE',
        DETAIL = 'Un bien est toujours issu d''une pièce validée : aucune suppression physique (RG-T02).';
END $$;

CREATE TRIGGER tg_bien_suppression_interdite
    BEFORE DELETE ON patrimoine.bien
    FOR EACH ROW EXECUTE FUNCTION patrimoine.tg_bien_suppression_interdite();

-- Unicité des attributs dynamiques déclarés uniques (ex. n° de châssis, US-013)
CREATE TABLE patrimoine.valeur_attribut_unique (
    entite_id               uuid NOT NULL REFERENCES referentiel.entite (id),
    definition_attribut_id  uuid NOT NULL REFERENCES referentiel.definition_attribut (id),
    valeur_normalisee       text NOT NULL,
    bien_id                 uuid NOT NULL REFERENCES patrimoine.bien (id),
    cree_le                 timestamptz NOT NULL DEFAULT now(),
    cree_par                uuid NOT NULL,
    PRIMARY KEY (definition_attribut_id, valeur_normalisee),
    CONSTRAINT ux_valeur_attribut_bien UNIQUE (definition_attribut_id, bien_id)
);
COMMENT ON TABLE patrimoine.valeur_attribut_unique IS 'Index d''unicité des attributs dynamiques marqués « unique dans la catégorie » (US-013, F-ADM-06), maintenu avec bien.attributs dans la même transaction.';

-- Contrats et garanties rattachés aux biens (US-015)
CREATE TABLE patrimoine.contrat_bien (
    entite_id   uuid NOT NULL REFERENCES referentiel.entite (id),
    contrat_id  uuid NOT NULL REFERENCES referentiel.contrat (id),
    bien_id     uuid NOT NULL REFERENCES patrimoine.bien (id),
    cree_le     timestamptz NOT NULL DEFAULT now(),
    cree_par    uuid NOT NULL,
    PRIMARY KEY (contrat_id, bien_id)
);
CREATE INDEX ix_contrat_bien_bien ON patrimoine.contrat_bien (bien_id);
COMMENT ON TABLE patrimoine.contrat_bien IS 'Biens couverts par un contrat (n-n, CDC §16, US-015).';

CREATE TABLE patrimoine.garantie (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id       uuid NOT NULL REFERENCES referentiel.entite (id),
    bien_id         uuid NOT NULL REFERENCES patrimoine.bien (id),
    date_fin        date NOT NULL,
    conditions      text,
    fournisseur_id  uuid REFERENCES referentiel.fournisseur (id),
    cree_le         timestamptz NOT NULL DEFAULT now(),
    cree_par        uuid NOT NULL,
    modifie_le      timestamptz,
    modifie_par     uuid,
    version         integer NOT NULL DEFAULT 0
);
CREATE INDEX ix_garantie_bien ON patrimoine.garantie (bien_id);
CREATE INDEX ix_garantie_echeance ON patrimoine.garantie (entite_id, date_fin);
COMMENT ON TABLE patrimoine.garantie IS 'Garantie constructeur d''un bien (F-BIEN-03, US-015) ; filtre « garantie échue » (F-BIEN-01), RG-MNT-03 en L2.';

-- Lignes de mise en service d'une immobilisation en cours (créent les biens)
CREATE TABLE patrimoine.mise_en_service_iec (
    id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id                  uuid NOT NULL REFERENCES referentiel.entite (id),
    immobilisation_en_cours_id uuid NOT NULL REFERENCES patrimoine.immobilisation_en_cours (id),
    numero                     text,
    date_effective             date NOT NULL,
    montant                    numeric(18,2) NOT NULL CHECK (montant > 0),
    statut                     text NOT NULL DEFAULT 'BROUILLON'
                               CHECK (statut IN ('BROUILLON', 'SOUMIS', 'EN_VALIDATION', 'VALIDE', 'REJETE', 'ANNULE')),
    initie_par                 uuid NOT NULL,
    valide_par                 uuid,
    valide_le                  timestamptz,
    motif_rejet                text,
    cree_le                    timestamptz NOT NULL DEFAULT now(),
    cree_par                   uuid NOT NULL,
    modifie_le                 timestamptz,
    modifie_par                uuid,
    version                    integer NOT NULL DEFAULT 0,
    CONSTRAINT ck_pms_sod CHECK (valide_par IS NULL OR valide_par <> initie_par),
    CONSTRAINT ck_pms_numero CHECK (statut <> 'VALIDE' OR (numero IS NOT NULL AND valide_par IS NOT NULL))
);
CREATE UNIQUE INDEX ux_pms_numero ON patrimoine.mise_en_service_iec (entite_id, numero) WHERE numero IS NOT NULL;
COMMENT ON TABLE patrimoine.mise_en_service_iec IS 'PV de mise en service (PMS-) totale ou partielle d''une immobilisation en cours (F-ACQ-06, US-024, Q-10) ; valideur <> initiateur.';

CREATE TABLE patrimoine.ligne_mise_en_service_iec (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id           uuid NOT NULL REFERENCES referentiel.entite (id),
    mise_en_service_id  uuid NOT NULL REFERENCES patrimoine.mise_en_service_iec (id),
    categorie_id        uuid NOT NULL REFERENCES referentiel.categorie (id),
    libelle             text NOT NULL,
    quantite            integer NOT NULL CHECK (quantite > 0),
    part_montant        numeric(18,2) NOT NULL CHECK (part_montant >= 0),
    localisation_id     uuid NOT NULL REFERENCES referentiel.localisation (id),
    bien_cree_id        uuid REFERENCES patrimoine.bien (id),
    cree_le             timestamptz NOT NULL DEFAULT now(),
    cree_par            uuid NOT NULL,
    modifie_le          timestamptz,
    modifie_par         uuid,
    version             integer NOT NULL DEFAULT 0
);
CREATE INDEX ix_ligne_pms_piece ON patrimoine.ligne_mise_en_service_iec (mise_en_service_id);
COMMENT ON TABLE patrimoine.ligne_mise_en_service_iec IS 'Ligne de mise en service d''une IEC : Σ des parts = montant transféré (US-024).';

-- Pièces propres au patrimoine : décomposition, éclatement (US-025, US-030)
CREATE TABLE patrimoine.piece_patrimoine (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id           uuid NOT NULL REFERENCES referentiel.entite (id),
    type_piece          text NOT NULL CHECK (type_piece IN ('PIECE_DECOMPOSITION', 'PIECE_ECLATEMENT', 'PIECE_REGROUPEMENT', 'CORRECTION_FICHE')),
    numero              text,
    bien_id             uuid NOT NULL REFERENCES patrimoine.bien (id),
    motif               text NOT NULL,
    donnees             jsonb NOT NULL DEFAULT '{}'::jsonb,
    statut              text NOT NULL DEFAULT 'BROUILLON'
                        CHECK (statut IN ('BROUILLON', 'SOUMIS', 'EN_VALIDATION', 'VALIDE', 'REJETE', 'ANNULE')),
    instance_circuit_id uuid,
    initie_par          uuid NOT NULL,
    valide_par          uuid,
    valide_le           timestamptz,
    motif_rejet         text,
    cree_le             timestamptz NOT NULL DEFAULT now(),
    cree_par            uuid NOT NULL,
    modifie_le          timestamptz,
    modifie_par         uuid,
    version             integer NOT NULL DEFAULT 0,
    CONSTRAINT ck_piece_patrimoine_sod CHECK (valide_par IS NULL OR valide_par <> initie_par),
    CONSTRAINT ck_piece_patrimoine_numero CHECK (statut <> 'VALIDE' OR (numero IS NOT NULL AND valide_par IS NOT NULL)),
    CONSTRAINT ck_piece_patrimoine_rejet CHECK (statut <> 'REJETE' OR motif_rejet IS NOT NULL)
);
CREATE UNIQUE INDEX ux_piece_patrimoine_numero ON patrimoine.piece_patrimoine (entite_id, numero) WHERE numero IS NOT NULL;
CREATE INDEX ix_piece_patrimoine_bien ON patrimoine.piece_patrimoine (bien_id);
COMMENT ON TABLE patrimoine.piece_patrimoine IS 'Pièces DCP- (décomposition, US-025) et ECL- (éclatement de lot, RG-BIEN-06, US-030, Q-31) ; correction de fiche avant la première dotation (US-029). Regroupement réservé (Q-47). Valideur <> initiateur (RG-DRT-01).';

CREATE TABLE patrimoine.ligne_piece_patrimoine (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id          uuid NOT NULL REFERENCES referentiel.entite (id),
    piece_id           uuid NOT NULL REFERENCES patrimoine.piece_patrimoine (id),
    rang               integer NOT NULL CHECK (rang > 0),
    categorie_id       uuid REFERENCES referentiel.categorie (id),
    libelle            text,
    valeur_origine     numeric(18,2) NOT NULL CHECK (valeur_origine >= 0),
    cumuls_par_plan    jsonb NOT NULL DEFAULT '{}'::jsonb,
    duree_mois         integer CHECK (duree_mois IS NULL OR duree_mois > 0),
    numero_serie       text,
    bien_cree_id       uuid REFERENCES patrimoine.bien (id),
    cree_le            timestamptz NOT NULL DEFAULT now(),
    cree_par           uuid NOT NULL,
    modifie_le         timestamptz,
    modifie_par        uuid,
    version            integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_ligne_piece_patrimoine UNIQUE (piece_id, rang)
);
COMMENT ON TABLE patrimoine.ligne_piece_patrimoine IS 'Unités ou composants issus d''une pièce patrimoine, avec répartition de la valeur et des cumuls par plan (Σ conservée, écart d''arrondi sur la dernière unité : Q-31).';

-- Impressions d'étiquettes (US-023)
CREATE TABLE patrimoine.impression_etiquette (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id           uuid NOT NULL REFERENCES referentiel.entite (id),
    bien_id             uuid NOT NULL REFERENCES patrimoine.bien (id),
    modele_etiquette_id uuid NOT NULL REFERENCES referentiel.modele_etiquette (id),
    reimpression        boolean NOT NULL DEFAULT false,
    motif_reimpression  text,
    imprimante          text,
    document_id         uuid,
    cree_le             timestamptz NOT NULL DEFAULT now(),
    cree_par            uuid NOT NULL,
    CONSTRAINT ck_impression_motif CHECK (NOT reimpression OR motif_reimpression IS NOT NULL)
);
CREATE INDEX ix_impression_bien ON patrimoine.impression_etiquette (bien_id);
COMMENT ON TABLE patrimoine.impression_etiquette IS 'Historique des impressions et réimpressions motivées d''étiquettes (F-ACQ-04, US-023).';

-- Fil chronologique du bien (US-044, F-BIEN-06), en insertion seule
CREATE TABLE patrimoine.evenement_bien (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id        uuid NOT NULL REFERENCES referentiel.entite (id),
    bien_id          uuid NOT NULL REFERENCES patrimoine.bien (id),
    type_evenement   text NOT NULL,
    date_effet       date NOT NULL,
    horodatage       timestamptz NOT NULL DEFAULT now(),
    statut_avant     text,
    statut_apres     text,
    piece_type       text,
    piece_id         uuid,
    piece_numero     text,
    resume           text,
    donnees          jsonb NOT NULL DEFAULT '{}'::jsonb,
    acteur_id        uuid NOT NULL
);
CREATE INDEX ix_evenement_bien ON patrimoine.evenement_bien (bien_id, horodatage DESC);
CREATE INDEX ix_evenement_bien_piece ON patrimoine.evenement_bien (piece_id) WHERE piece_id IS NOT NULL;
CREATE TRIGGER tg_evenement_bien_insertion_seule
    BEFORE UPDATE OR DELETE ON patrimoine.evenement_bien
    FOR EACH ROW EXECUTE FUNCTION socle.tg_interdire_modification();
COMMENT ON TABLE patrimoine.evenement_bien IS 'Historique complet et non modifiable de chaque bien : création, mouvements, inventaires, valorisations, sortie (EF-MVT-06, F-BIEN-06, US-044). Insertion seule.';

-- Incident minimal L1 (Q-55 : RG-MVT-03, RG-MVT-04, US-083)
CREATE TABLE patrimoine.incident (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id        uuid NOT NULL REFERENCES referentiel.entite (id),
    bien_id          uuid NOT NULL REFERENCES patrimoine.bien (id),
    origine          text NOT NULL CHECK (origine IN ('RECEPTION_TRANSFERT', 'RESTITUTION', 'DECLARATION_DETENTEUR', 'INVENTAIRE')),
    piece_type       text,
    piece_id         uuid,
    type_panne_id    uuid REFERENCES referentiel.valeur_referentiel (id),
    description      text NOT NULL,
    urgence          text CHECK (urgence IN ('BASSE', 'NORMALE', 'HAUTE')),
    statut           text NOT NULL DEFAULT 'DECLARE' CHECK (statut IN ('DECLARE', 'QUALIFIE', 'CLOS', 'REJETE')),
    declare_par      uuid NOT NULL,
    declare_le       timestamptz NOT NULL DEFAULT now(),
    clos_le          timestamptz,
    cree_le          timestamptz NOT NULL DEFAULT now(),
    cree_par         uuid NOT NULL,
    modifie_le       timestamptz,
    modifie_par      uuid,
    version          integer NOT NULL DEFAULT 0
);
CREATE INDEX ix_incident_bien ON patrimoine.incident (bien_id);
COMMENT ON TABLE patrimoine.incident IS 'Incident minimal du lot 1 (Q-55) : écart à la réception d''un transfert (RG-MVT-03), restitution endommagée, déclaration du détenteur. Enrichi par le module maintenance en L2 (F-MNT-01).';

SELECT socle.attacher_triggers_techniques('patrimoine');
