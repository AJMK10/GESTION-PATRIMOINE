-- =============================================================================
-- SIGP — V003 : contexte referentiel
-- Exigences : EF-REF-01 à 07, EF-ADM-03/04, EF-ENT-01 ; règles RG-T01, RG-T05, RG-T10,
-- RG-ADM-01, RG-ADM-03, RG-ADM-04, RG-REF-01 (Q-42) ; décisions Q-03, Q-04, Q-21, Q-24, Q-43, Q-50
-- Aucune donnée comptable livrée (seuils, comptes, conventions) : registre §0.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Données de référence système (sans entite_id, Q-80)
-- -----------------------------------------------------------------------------
CREATE TABLE referentiel.devise (
    code        char(3) PRIMARY KEY CHECK (code ~ '^[A-Z]{3}$'),
    libelle     text NOT NULL,
    decimales   smallint NOT NULL CHECK (decimales BETWEEN 0 AND 4),
    actif       boolean NOT NULL DEFAULT true,
    cree_le     timestamptz NOT NULL DEFAULT now(),
    cree_par    uuid NOT NULL,
    modifie_le  timestamptz,
    modifie_par uuid,
    version     integer NOT NULL DEFAULT 0
);
COMMENT ON TABLE referentiel.devise IS 'Devises ISO 4217 et nombre de décimales d''arrondi (RG-T05, Q-03, Q-24) : 0 pour XOF, 2 sinon.';

INSERT INTO referentiel.devise (code, libelle, decimales, cree_par) VALUES
    ('XOF', 'Franc CFA (BCEAO)', 0, '00000000-0000-0000-0000-000000000000'),
    ('EUR', 'Euro',              2, '00000000-0000-0000-0000-000000000000'),
    ('USD', 'Dollar des États-Unis', 2, '00000000-0000-0000-0000-000000000000');

-- -----------------------------------------------------------------------------
-- Groupe et entité
-- -----------------------------------------------------------------------------
CREATE TABLE referentiel.groupe (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code        text NOT NULL,
    libelle     text NOT NULL,
    statut      text NOT NULL DEFAULT 'ACTIF' CHECK (statut IN ('ACTIF', 'INACTIF')),
    cree_le     timestamptz NOT NULL DEFAULT now(),
    cree_par    uuid NOT NULL,
    modifie_le  timestamptz,
    modifie_par uuid,
    version     integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_groupe_code UNIQUE (code)
);
COMMENT ON TABLE referentiel.groupe IS 'Niveau de consolidation de plusieurs entités (F-ADM-03, ENT-01). Porte les référentiels partagés : fournisseurs, marques, modèles (Q-43).';

CREATE TABLE referentiel.entite (
    id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    groupe_id                  uuid NOT NULL REFERENCES referentiel.groupe (id),
    code                       text NOT NULL CHECK (code ~ '^[A-Z0-9]{2,10}$'),
    raison_sociale             text NOT NULL,
    type_organisation          text NOT NULL DEFAULT 'PRIVE' CHECK (type_organisation IN ('PRIVE', 'PUBLIC')),
    devise_tenue               char(3) NOT NULL REFERENCES referentiel.devise (code),
    referentiel_comptable      text NOT NULL DEFAULT 'SYSCOHADA_REVISE'
                               CHECK (referentiel_comptable IN ('SYSCOHADA_REVISE', 'IFRS', 'PLAN_COMPTABLE_ETAT')),
    date_debut_premier_exercice date,
    logo_document_id           uuid,
    charte                     jsonb NOT NULL DEFAULT '{}'::jsonb,
    mentions_legales           text,
    reprise_cloturee_le        timestamptz,
    reprise_cloturee_par       uuid,
    statut                     text NOT NULL DEFAULT 'ACTIF' CHECK (statut IN ('ACTIF', 'INACTIF')),
    cree_le                    timestamptz NOT NULL DEFAULT now(),
    cree_par                   uuid NOT NULL,
    modifie_le                 timestamptz,
    modifie_par                uuid,
    version                    integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_entite_code UNIQUE (code)
);
CREATE INDEX ix_entite_groupe ON referentiel.entite (groupe_id);
COMMENT ON TABLE referentiel.entite IS 'Entité juridique : unité de cloisonnement (RG-T01, D-11), de devise, d''exercice et de séquence (RG-T07). Son code alimente le segment {ENTITE} du masque (RG-ADM-04).';
COMMENT ON COLUMN referentiel.entite.devise_tenue IS 'Devise de tenue (RG-T05) ; non modifiable après la première pièce validée (US-005).';
COMMENT ON COLUMN referentiel.entite.reprise_cloturee_le IS 'Clôture de la reprise par la DAF : le mode REPRISE_INITIALE n''est plus utilisable ensuite (US-031, F-ACQ-05).';

-- Paramètres d'entité versionnés, sans valeur comptable par défaut (Q-03, Q-04, Q-42, Q-50, Q-86)
CREATE TABLE referentiel.parametre_entite (
    id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id                  uuid NOT NULL REFERENCES referentiel.entite (id),
    date_effet                 date NOT NULL,
    plans_actifs               text[] NOT NULL DEFAULT ARRAY['COMPTABLE']::text[]
                               CHECK (plans_actifs <@ ARRAY['COMPTABLE', 'FISCAL', 'IFRS']::text[]
                                      AND 'COMPTABLE' = ANY (plans_actifs)),
    convention_prorata         text CHECK (convention_prorata IN ('JOURS_REELS', 'TRENTE_360', 'MOIS_ENTIERS')),
    convention_prorata_fiscal  text CHECK (convention_prorata_fiscal IN ('JOURS_REELS', 'TRENTE_360', 'MOIS_ENTIERS')),
    journal_immobilisations    text,
    mode_arrondi               text CHECK (mode_arrondi IN ('DEMI_SUPERIEUR', 'DEMI_PAIR', 'INFERIEUR', 'SUPERIEUR')),
    traitement_credit_bail     text CHECK (traitement_credit_bail IN ('AU_BILAN', 'HORS_BILAN')),
    ventilation_analytique     text CHECK (ventilation_analytique IN ('PRORATA_AFFECTATION', 'SITUATION_FIN_PERIODE')),
    seuil_alerte_maintenance_pct numeric(9,6) CHECK (seuil_alerte_maintenance_pct IS NULL OR seuil_alerte_maintenance_pct > 0),
    delai_escalade_heures      integer CHECK (delai_escalade_heures IS NULL OR delai_escalade_heures > 0),
    delais_relance             jsonb NOT NULL DEFAULT '{}'::jsonb,
    duree_inactivite_session_min integer CHECK (duree_inactivite_session_min IS NULL OR duree_inactivite_session_min > 0),
    politique_mot_de_passe     jsonb NOT NULL DEFAULT '{}'::jsonb,
    mfa_par_profil             jsonb NOT NULL DEFAULT '{}'::jsonb,
    expediteur_email           text,
    taille_max_piece_jointe_mo integer CHECK (taille_max_piece_jointe_mo IS NULL OR taille_max_piece_jointe_mo > 0),
    statut                     text NOT NULL DEFAULT 'BROUILLON'
                               CHECK (statut IN ('BROUILLON', 'SOUMIS', 'VALIDE', 'REJETE', 'REMPLACE')),
    initie_par                 uuid NOT NULL,
    valide_par                 uuid,
    valide_le                  timestamptz,
    motif                      text,
    cree_le                    timestamptz NOT NULL DEFAULT now(),
    cree_par                   uuid NOT NULL,
    modifie_le                 timestamptz,
    modifie_par                uuid,
    version                    integer NOT NULL DEFAULT 0,
    CONSTRAINT ck_parametre_entite_sod CHECK (valide_par IS NULL OR valide_par <> initie_par),
    CONSTRAINT ck_parametre_entite_valide CHECK (statut NOT IN ('VALIDE', 'REMPLACE') OR (valide_par IS NOT NULL AND valide_le IS NOT NULL))
);
CREATE UNIQUE INDEX ux_parametre_entite_effet ON referentiel.parametre_entite (entite_id, date_effet) WHERE statut = 'VALIDE';
COMMENT ON TABLE referentiel.parametre_entite IS 'Paramètres d''entité versionnés par date d''effet, sans effet rétroactif (RG-REF-01, Q-42), validés par la DAF (valideur <> initiateur, RG-DRT-01). Aucune valeur comptable par défaut : convention de prorata (Q-04), arrondi (Q-03), crédit-bail (Q-50) obligatoires avant le premier traitement de dotation (US-005).';
COMMENT ON COLUMN referentiel.parametre_entite.convention_prorata IS 'JOURS_REELS (formule CDC F-CPT-02), TRENTE_360, MOIS_ENTIERS (Q-04). NULL tant que la DAF n''a pas validé : le traitement de dotation est alors bloqué.';
COMMENT ON COLUMN referentiel.parametre_entite.convention_prorata_fiscal IS 'Convention du plan fiscal (Q-61) ; NULL = convention du plan comptable.';
COMMENT ON COLUMN referentiel.parametre_entite.journal_immobilisations IS 'Code du journal ERP des écritures d''immobilisations (US-057). Aucune valeur livrée.';
COMMENT ON COLUMN referentiel.parametre_entite.mode_arrondi IS 'Mode d''arrondi à chaque ligne d''amortissement, au nombre de décimales de la devise (Q-03, RG-CPT-02). NULL tant que non validé.';

-- -----------------------------------------------------------------------------
-- Référentiels secondaires (RG-T10) : valeurs système (entite_id NULL) + valeurs d'entité
-- -----------------------------------------------------------------------------
CREATE TABLE referentiel.valeur_referentiel (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id         uuid REFERENCES referentiel.entite (id),
    type_referentiel  text NOT NULL CHECK (type_referentiel IN (
                          'MODE_ENTREE', 'MODE_SORTIE', 'TYPE_PIECE', 'ETAT_PHYSIQUE',
                          'MOTIF_MOUVEMENT', 'MOTIF_TRANSFERT', 'MOTIF_RESTITUTION', 'MOTIF_REFORME', 'MOTIF_ECART',
                          'SOURCE_FINANCEMENT', 'BAILLEUR', 'UNITE', 'UNITE_OEUVRE', 'TYPE_LOCALISATION',
                          'TYPE_DOCUMENT', 'TYPE_ENGAGEMENT', 'METHODE_ESTIMATION', 'TYPE_PANNE')),
    code              text NOT NULL CHECK (code ~ '^[A-Z0-9_]{1,60}$'),
    libelle           text NOT NULL,
    systeme           boolean NOT NULL DEFAULT false,
    ordre             integer NOT NULL DEFAULT 0,
    attributs         jsonb NOT NULL DEFAULT '{}'::jsonb,
    actif             boolean NOT NULL DEFAULT true,
    cree_le           timestamptz NOT NULL DEFAULT now(),
    cree_par          uuid NOT NULL,
    modifie_le        timestamptz,
    modifie_par       uuid,
    version           integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_valeur_referentiel UNIQUE NULLS NOT DISTINCT (entite_id, type_referentiel, code),
    CONSTRAINT ck_valeur_systeme CHECK (NOT systeme OR (entite_id IS NULL AND actif))
);
CREATE INDEX ix_valeur_referentiel_type ON referentiel.valeur_referentiel (type_referentiel, entite_id) WHERE actif;
COMMENT ON TABLE referentiel.valeur_referentiel IS 'Listes de valeurs paramétrables (RG-T10, F-ADM-07, US-016). entite_id NULL = valeur système commune, code verrouillé, non désactivable (Q-80). Les valeurs d''entité s''ajoutent sans développement.';

-- Valeurs système autorisées par la consigne : modes d'entrée, modes de sortie, types de pièce, états physiques
INSERT INTO referentiel.valeur_referentiel (type_referentiel, code, libelle, systeme, ordre, attributs, cree_par)
SELECT t.type_referentiel, t.code, t.libelle, true, t.ordre, t.attributs::jsonb, '00000000-0000-0000-0000-000000000000'
FROM (VALUES
    ('MODE_ENTREE', 'ACHAT',                     'Achat',                              1, '{"typePiece":"PV_RECEPTION"}'),
    ('MODE_ENTREE', 'PRODUCTION_IMMOBILISEE',    'Production immobilisée',             2, '{"typePiece":"FICHE_PRODUCTION"}'),
    ('MODE_ENTREE', 'DON',                       'Don',                                3, '{"typePiece":"PV_ACCEPTATION_DON"}'),
    ('MODE_ENTREE', 'LEGS',                      'Legs',                               4, '{"typePiece":"PV_ACCEPTATION_DON"}'),
    ('MODE_ENTREE', 'TRANSFERT_ENTRANT',         'Transfert entrant',                  5, '{"typePiece":"BORDEREAU_TRANSFERT_ENTRANT"}'),
    ('MODE_ENTREE', 'APPORT',                    'Apport',                             6, '{"typePiece":"ACTE_APPORT"}'),
    ('MODE_ENTREE', 'CREDIT_BAIL',               'Crédit-bail / location',             7, '{"typePiece":"CONTRAT_CREDIT_BAIL"}'),
    ('MODE_ENTREE', 'MISE_A_DISPOSITION',        'Mise à disposition',                 8, '{"typePiece":"CONVENTION_MISE_A_DISPOSITION","inscritActif":false}'),
    ('MODE_ENTREE', 'REGULARISATION_INVENTAIRE', 'Régularisation d''inventaire',       9, '{"typePiece":"PV_REGULARISATION"}'),
    ('MODE_ENTREE', 'REPRISE_INITIALE',          'Reprise initiale',                  10, '{"typePiece":"RAPPORT_REPRISE"}'),

    ('MODE_SORTIE', 'CESSION',                   'Cession / vente',                    1, '{}'),
    ('MODE_SORTIE', 'ENCHERES',                  'Vente aux enchères',                 2, '{}'),
    ('MODE_SORTIE', 'DON',                       'Don',                                3, '{}'),
    ('MODE_SORTIE', 'DESTRUCTION',               'Destruction',                        4, '{}'),
    ('MODE_SORTIE', 'MISE_AU_REBUT',             'Mise au rebut',                      5, '{}'),
    ('MODE_SORTIE', 'VOL',                       'Vol',                                6, '{}'),
    ('MODE_SORTIE', 'PERTE',                     'Perte',                              7, '{}'),
    ('MODE_SORTIE', 'RESTITUTION',               'Restitution (bailleur, loueur)',     8, '{}'),
    ('MODE_SORTIE', 'TRANSFERT_SORTANT',         'Transfert sortant (inter-entités)',  9, '{}'),

    ('ETAT_PHYSIQUE', 'NEUF',                    'Neuf',                               1, '{}'),
    ('ETAT_PHYSIQUE', 'BON',                     'Bon',                                2, '{}'),
    ('ETAT_PHYSIQUE', 'MOYEN',                   'Moyen',                              3, '{}'),
    ('ETAT_PHYSIQUE', 'MAUVAIS',                 'Mauvais',                            4, '{}'),
    ('ETAT_PHYSIQUE', 'HORS_SERVICE',            'Hors service',                       5, '{}'),

    ('TYPE_PIECE', 'PV_RECEPTION',                     'PV de réception',                        1, '{"prefixe":"PVR","module":"acquisition"}'),
    ('TYPE_PIECE', 'ORDRE_ENTREE',                     'Ordre d''entrée',                        2, '{"prefixe":"OEN","module":"acquisition"}'),
    ('TYPE_PIECE', 'PV_ACCEPTATION_DON',               'PV d''acceptation de don',               3, '{"prefixe":"PEN","module":"acquisition"}'),
    ('TYPE_PIECE', 'ACTE_APPORT',                      'Acte d''apport',                         4, '{"prefixe":"PEN","module":"acquisition"}'),
    ('TYPE_PIECE', 'FICHE_PRODUCTION',                 'Fiche de production',                    5, '{"prefixe":"PEN","module":"acquisition"}'),
    ('TYPE_PIECE', 'BORDEREAU_TRANSFERT_ENTRANT',      'Bordereau de transfert entrant',         6, '{"prefixe":"PEN","module":"acquisition"}'),
    ('TYPE_PIECE', 'CONTRAT_CREDIT_BAIL',              'Contrat de crédit-bail',                 7, '{"prefixe":"PEN","module":"acquisition"}'),
    ('TYPE_PIECE', 'CONVENTION_MISE_A_DISPOSITION',    'Convention de mise à disposition',       8, '{"prefixe":"PEN","module":"acquisition"}'),
    ('TYPE_PIECE', 'PV_REGULARISATION',                'PV de régularisation',                   9, '{"prefixe":"PEN","module":"acquisition"}'),
    ('TYPE_PIECE', 'DOSSIER_IMMOBILISATION_EN_COURS',  'Dossier d''immobilisation en cours',    10, '{"prefixe":"IEC","module":"patrimoine"}'),
    ('TYPE_PIECE', 'DECOMPTE_IMMOBILISATION_EN_COURS', 'Décompte d''immobilisation en cours',   11, '{"prefixe":"DIC","module":"patrimoine"}'),
    ('TYPE_PIECE', 'PV_MISE_EN_SERVICE_IEC',           'PV de mise en service (IEC)',           12, '{"prefixe":"PMS","module":"patrimoine"}'),
    ('TYPE_PIECE', 'PIECE_DECOMPOSITION',              'Pièce de décomposition',                13, '{"prefixe":"DCP","module":"patrimoine"}'),
    ('TYPE_PIECE', 'PIECE_ECLATEMENT',                 'Pièce d''éclatement de lot',            14, '{"prefixe":"ECL","module":"patrimoine"}'),
    ('TYPE_PIECE', 'RAPPORT_REPRISE',                  'Rapport de reprise',                    15, '{"prefixe":"REP","module":"patrimoine"}'),
    ('TYPE_PIECE', 'PV_PRISE_EN_CHARGE',               'PV de prise en charge',                 16, '{"prefixe":"PPC","module":"mouvement"}'),
    ('TYPE_PIECE', 'BORDEREAU_TRANSFERT',              'Bordereau de transfert',                17, '{"prefixe":"BTR","module":"mouvement"}'),
    ('TYPE_PIECE', 'PV_DECHARGE',                      'PV de décharge',                        18, '{"prefixe":"PVD","module":"mouvement"}'),
    ('TYPE_PIECE', 'ATTESTATION_NON_DETENTION',        'Attestation de non-détention',          19, '{"prefixe":"ATT","module":"mouvement"}'),
    ('TYPE_PIECE', 'PIECE_ANNULATION',                 'Contre-pièce d''annulation',            20, '{"prefixe":"ANN","module":"mouvement"}'),
    ('TYPE_PIECE', 'FICHE_PRET',                       'Fiche de prêt (L2)',                    21, '{"module":"mouvement"}'),
    ('TYPE_PIECE', 'DOSSIER_SORTIE',                   'Dossier de sortie',                     22, '{"module":"sortie"}'),
    ('TYPE_PIECE', 'PV_REFORME',                       'PV de réforme',                         23, '{"module":"sortie"}'),
    ('TYPE_PIECE', 'ORDRE_SORTIE',                     'Ordre de sortie',                       24, '{"module":"sortie"}'),
    ('TYPE_PIECE', 'PV_INVENTAIRE',                    'PV d''inventaire',                      25, '{"module":"inventaire"}'),
    ('TYPE_PIECE', 'OPERATION_VALORISATION',           'Opération de valorisation',             26, '{"module":"comptabilite"}'),
    ('TYPE_PIECE', 'ECRITURE',                         'Écriture comptable',                    27, '{"module":"comptabilite"}'),
    ('TYPE_PIECE', 'LOT_EXPORT',                       'Lot d''export comptable',               28, '{"module":"comptabilite"}')
) AS t (type_referentiel, code, libelle, ordre, attributs);

-- -----------------------------------------------------------------------------
-- Organisation : centres de coût, projets, structures
-- -----------------------------------------------------------------------------
CREATE TABLE referentiel.centre_cout (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id   uuid NOT NULL REFERENCES referentiel.entite (id),
    code        text NOT NULL,
    libelle     text NOT NULL,
    actif       boolean NOT NULL DEFAULT true,
    cree_le     timestamptz NOT NULL DEFAULT now(),
    cree_par    uuid NOT NULL,
    modifie_le  timestamptz,
    modifie_par uuid,
    version     integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_centre_cout_code UNIQUE (entite_id, code)
);
COMMENT ON TABLE referentiel.centre_cout IS 'Axe analytique porté par une structure (F-ADM-03) ; repris dans les écritures analytiques et la ventilation des dotations.';

CREATE TABLE referentiel.projet (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id   uuid NOT NULL REFERENCES referentiel.entite (id),
    code        text NOT NULL,
    libelle     text NOT NULL,
    date_debut  date,
    date_fin    date,
    actif       boolean NOT NULL DEFAULT true,
    cree_le     timestamptz NOT NULL DEFAULT now(),
    cree_par    uuid NOT NULL,
    modifie_le  timestamptz,
    modifie_par uuid,
    version     integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_projet_code UNIQUE (entite_id, code),
    CONSTRAINT ck_projet_dates CHECK (date_fin IS NULL OR date_debut IS NULL OR date_fin >= date_debut)
);
COMMENT ON TABLE referentiel.projet IS 'Projet : axe d''affectation possible d''un bien (MVT-01, CDC §4.3).';

CREATE TABLE referentiel.structure (
    id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id                uuid NOT NULL REFERENCES referentiel.entite (id),
    parent_id                uuid REFERENCES referentiel.structure (id),
    code                     text NOT NULL CHECK (char_length(code) <= 20),
    libelle                  text NOT NULL CHECK (char_length(libelle) <= 150),
    niveau                   text NOT NULL CHECK (niveau IN ('ENTITE', 'DIRECTION', 'SERVICE', 'SOUS_SERVICE')),
    responsable_agent_id     uuid,
    centre_cout_id           uuid REFERENCES referentiel.centre_cout (id),
    programme_budgetaire     text,
    adresse                  text,
    date_debut_validite      date NOT NULL DEFAULT current_date,
    date_fin_validite        date,
    structure_remplacante_id uuid REFERENCES referentiel.structure (id),
    statut                   text NOT NULL DEFAULT 'ACTIF' CHECK (statut IN ('ACTIF', 'INACTIF')),
    cree_le                  timestamptz NOT NULL DEFAULT now(),
    cree_par                 uuid NOT NULL,
    modifie_le               timestamptz,
    modifie_par              uuid,
    version                  integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_structure_code UNIQUE (entite_id, code),
    CONSTRAINT ck_structure_parent CHECK ((niveau = 'ENTITE') = (parent_id IS NULL)),
    CONSTRAINT ck_structure_validite CHECK (date_fin_validite IS NULL OR date_fin_validite >= date_debut_validite),
    CONSTRAINT ck_structure_inactive CHECK (statut = 'ACTIF' OR date_fin_validite IS NOT NULL)
);
CREATE INDEX ix_structure_parent ON referentiel.structure (parent_id);
COMMENT ON TABLE referentiel.structure IS 'Arborescence organisationnelle entité > direction > service > sous-service (F-ADM-03, US-010). Réorganisation historisée par dates de validité ; les biens restent rattachés jusqu''à transfert explicite (RG-ADM-03).';

-- -----------------------------------------------------------------------------
-- Localisations (PostGIS)
-- -----------------------------------------------------------------------------
CREATE TABLE referentiel.localisation (
    id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id             uuid NOT NULL REFERENCES referentiel.entite (id),
    parent_id             uuid REFERENCES referentiel.localisation (id),
    site_id               uuid REFERENCES referentiel.localisation (id),
    code                  text NOT NULL CHECK (char_length(code) <= 30),
    libelle               text NOT NULL CHECK (char_length(libelle) <= 150),
    niveau                text NOT NULL CHECK (niveau IN ('PAYS', 'REGION', 'VILLE', 'SITE', 'BATIMENT', 'ETAGE', 'LOCAL')),
    type_localisation_id  uuid REFERENCES referentiel.valeur_referentiel (id),
    adresse               text,
    latitude              numeric(9,6) CHECK (latitude BETWEEN -90 AND 90),
    longitude             numeric(9,6) CHECK (longitude BETWEEN -180 AND 180),
    position              geography(Point, 4326) GENERATED ALWAYS AS (
                              CASE WHEN latitude IS NOT NULL AND longitude IS NOT NULL
                                   THEN ST_SetSRID(ST_MakePoint(longitude::double precision, latitude::double precision), 4326)::geography
                              END) STORED,
    superficie_m2         numeric(12,2) CHECK (superficie_m2 IS NULL OR superficie_m2 >= 0),
    responsable_agent_id  uuid,
    identifiant_qr        text,
    statut                text NOT NULL DEFAULT 'ACTIF' CHECK (statut IN ('ACTIF', 'INACTIF')),
    cree_le               timestamptz NOT NULL DEFAULT now(),
    cree_par              uuid NOT NULL,
    modifie_le            timestamptz,
    modifie_par           uuid,
    version               integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_localisation_code UNIQUE (entite_id, code),
    CONSTRAINT ck_localisation_parent CHECK ((niveau = 'PAYS') = (parent_id IS NULL)),
    CONSTRAINT ck_localisation_qr CHECK (identifiant_qr IS NULL OR niveau = 'LOCAL'),
    CONSTRAINT ck_localisation_type_site CHECK (niveau <> 'SITE' OR type_localisation_id IS NOT NULL)
);
CREATE UNIQUE INDEX ux_localisation_qr ON referentiel.localisation (identifiant_qr) WHERE identifiant_qr IS NOT NULL;
CREATE INDEX ix_localisation_parent ON referentiel.localisation (parent_id);
CREATE INDEX ix_localisation_site ON referentiel.localisation (site_id);
CREATE INDEX ix_localisation_position ON referentiel.localisation USING gist (position);
CREATE INDEX ix_localisation_recherche ON referentiel.localisation USING gin (socle.f_sans_accent(code || ' ' || libelle) gin_trgm_ops);
COMMENT ON TABLE referentiel.localisation IS 'Arborescence géographique pays > région > ville > site > bâtiment > étage > local (F-ADM-04, US-011), coordonnées GPS (PostGIS), QR de local unique. site_id = ancêtre de niveau SITE, dénormalisé pour le périmètre.';

-- -----------------------------------------------------------------------------
-- Agents (référentiel du personnel)
-- -----------------------------------------------------------------------------
CREATE TABLE referentiel.agent (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id          uuid NOT NULL REFERENCES referentiel.entite (id),
    matricule          text NOT NULL,
    nom                text NOT NULL,
    prenoms            text NOT NULL,
    structure_id       uuid NOT NULL REFERENCES referentiel.structure (id),
    fonction           text,
    email_professionnel text CHECK (email_professionnel IS NULL OR email_professionnel ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
    telephone_professionnel text,
    statut             text NOT NULL DEFAULT 'ACTIF' CHECK (statut IN ('ACTIF', 'EN_MISSION', 'PARTI')),
    date_depart        date,
    anonymise_le       timestamptz,
    cree_le            timestamptz NOT NULL DEFAULT now(),
    cree_par           uuid NOT NULL,
    modifie_le         timestamptz,
    modifie_par        uuid,
    version            integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_agent_matricule UNIQUE (entite_id, matricule),
    CONSTRAINT ck_agent_depart CHECK (statut <> 'PARTI' OR date_depart IS NOT NULL)
);
CREATE INDEX ix_agent_structure ON referentiel.agent (structure_id);
CREATE INDEX ix_agent_recherche ON referentiel.agent USING gin (socle.f_sans_accent(matricule || ' ' || nom || ' ' || prenoms) gin_trgm_ops);
COMMENT ON TABLE referentiel.agent IS 'Agent du référentiel du personnel ; peut être détenteur sans compte utilisateur (RG-ADM-01, US-017). Données personnelles conservées tant qu''un bien ou une pièce le cite, puis anonymisées 5 ans après le départ (Q-26).';

ALTER TABLE referentiel.structure
    ADD CONSTRAINT fk_structure_responsable FOREIGN KEY (responsable_agent_id) REFERENCES referentiel.agent (id);
ALTER TABLE referentiel.localisation
    ADD CONSTRAINT fk_localisation_responsable FOREIGN KEY (responsable_agent_id) REFERENCES referentiel.agent (id);

-- Clés étrangères différées depuis identite (V002)
ALTER TABLE identite.utilisateur
    ADD CONSTRAINT fk_utilisateur_agent FOREIGN KEY (agent_id) REFERENCES referentiel.agent (id),
    ADD CONSTRAINT fk_utilisateur_entite FOREIGN KEY (entite_rattachement_id) REFERENCES referentiel.entite (id),
    ADD CONSTRAINT fk_utilisateur_derniere_entite FOREIGN KEY (derniere_entite_id) REFERENCES referentiel.entite (id);
ALTER TABLE identite.perimetre_attribution
    ADD CONSTRAINT fk_perimetre_entite FOREIGN KEY (entite_id) REFERENCES referentiel.entite (id);

-- -----------------------------------------------------------------------------
-- Nomenclature des biens et paramètres comptables par catégorie
-- -----------------------------------------------------------------------------
CREATE TABLE referentiel.categorie (
    id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id             uuid NOT NULL REFERENCES referentiel.entite (id),
    parent_id             uuid REFERENCES referentiel.categorie (id),
    code                  text NOT NULL CHECK (code ~ '^[A-Z0-9]{1,10}$'),
    libelle               text NOT NULL CHECK (char_length(libelle) <= 150),
    niveau                text NOT NULL CHECK (niveau IN ('FAMILLE', 'SOUS_FAMILLE', 'CATEGORIE')),
    type_bien             text NOT NULL CHECK (type_bien IN ('IMMOBILIER', 'MOBILIER', 'VEHICULE', 'INFORMATIQUE', 'TECHNIQUE', 'INCORPOREL')),
    nature_defaut         text NOT NULL CHECK (nature_defaut IN ('IMMOBILISATION', 'FAIBLE_VALEUR', 'CONSOMMABLE')),
    mode_gestion          text NOT NULL DEFAULT 'UNITE' CHECK (mode_gestion IN ('UNITE', 'LOT')),
    unite                 text NOT NULL DEFAULT 'UNITE',
    type_etiquette        text NOT NULL DEFAULT 'QR' CHECK (type_etiquette IN ('CODE_128', 'QR', 'LES_DEUX', 'AUCUNE')),
    code_nomenclature_cmat text,
    modele_etiquette_id   uuid,
    schema_attributs      jsonb NOT NULL DEFAULT '{}'::jsonb,
    actif                 boolean NOT NULL DEFAULT true,
    cree_le               timestamptz NOT NULL DEFAULT now(),
    cree_par              uuid NOT NULL,
    modifie_le            timestamptz,
    modifie_par           uuid,
    version               integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_categorie_code UNIQUE (entite_id, code),
    CONSTRAINT ck_categorie_parent CHECK ((niveau = 'FAMILLE') = (parent_id IS NULL))
);
CREATE INDEX ix_categorie_parent ON referentiel.categorie (parent_id);
COMMENT ON TABLE referentiel.categorie IS 'Nomenclature famille > sous-famille > catégorie (F-ADM-05, EF-REF-01, US-012). Le code alimente {CATEGORIE} du masque. Comptes, seuils et durées portés par referentiel.parametre_comptable_categorie (versionnés, validés DAF), hérités du parent si non renseignés. type_etiquette AUCUNE : incorporels (Q-48).';
COMMENT ON COLUMN referentiel.categorie.schema_attributs IS 'JSON Schema généré depuis definition_attribut, utilisé pour valider bien.attributs (D-04).';

CREATE TABLE referentiel.parametre_comptable_categorie (
    id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id             uuid NOT NULL REFERENCES referentiel.entite (id),
    categorie_id          uuid NOT NULL REFERENCES referentiel.categorie (id),
    date_effet            date NOT NULL,
    seuil_immobilisation  numeric(18,2) CHECK (seuil_immobilisation IS NULL OR seuil_immobilisation >= 0),
    compte_immobilisation text CHECK (compte_immobilisation ~ '^2[0-9A-Z]{0,19}$'),
    compte_amortissement  text CHECK (compte_amortissement ~ '^28[0-9A-Z]{0,18}$'),
    compte_dotation       text CHECK (compte_dotation ~ '^[0-9A-Z]{1,20}$'),
    compte_depreciation   text CHECK (compte_depreciation ~ '^29[0-9A-Z]{0,18}$'),
    statut                text NOT NULL DEFAULT 'BROUILLON' CHECK (statut IN ('BROUILLON', 'SOUMIS', 'VALIDE', 'REJETE', 'REMPLACE')),
    initie_par            uuid NOT NULL,
    valide_par            uuid,
    valide_le             timestamptz,
    motif                 text,
    cree_le               timestamptz NOT NULL DEFAULT now(),
    cree_par              uuid NOT NULL,
    modifie_le            timestamptz,
    modifie_par           uuid,
    version               integer NOT NULL DEFAULT 0,
    CONSTRAINT ck_param_categorie_sod CHECK (valide_par IS NULL OR valide_par <> initie_par),
    CONSTRAINT ck_param_categorie_valide CHECK (statut NOT IN ('VALIDE', 'REMPLACE') OR (valide_par IS NOT NULL AND seuil_immobilisation IS NOT NULL))
);
CREATE UNIQUE INDEX ux_param_categorie_effet ON referentiel.parametre_comptable_categorie (categorie_id, date_effet) WHERE statut = 'VALIDE';
COMMENT ON TABLE referentiel.parametre_comptable_categorie IS 'Paramètres comptables d''une catégorie, versionnés par date d''effet et validés par la DAF (RG-REF-01, Q-42, US-012). Seuil d''immobilisation et comptes saisis par la DAF, aucune valeur livrée (Q-21, RG-BIEN-01, RG-CPT-09). Les comptes alimentent les variables {compteImmobilisation}, {compteAmortissement}, {compteDotation}, {compteDepreciation} du schéma comptable (US-056) ; une valeur NULL est héritée du nœud parent de la nomenclature.';
COMMENT ON COLUMN referentiel.parametre_comptable_categorie.compte_immobilisation IS 'Classe 2 (US-012). Contrôle de forme seulement : le plan de comptes de l''entité n''est pas livré.';

CREATE TABLE referentiel.parametre_plan_categorie (
    id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id                  uuid NOT NULL REFERENCES referentiel.entite (id),
    parametre_categorie_id     uuid NOT NULL REFERENCES referentiel.parametre_comptable_categorie (id),
    type_plan                  text NOT NULL CHECK (type_plan IN ('COMPTABLE', 'FISCAL', 'IFRS')),
    methode                    text NOT NULL CHECK (methode IN ('LINEAIRE', 'DEGRESSIF', 'UNITES_OEUVRE', 'NON_AMORTISSABLE')),
    duree_mois                 integer CHECK (duree_mois IS NULL OR duree_mois > 0),
    unite_oeuvre_id            uuid REFERENCES referentiel.valeur_referentiel (id),
    cree_le                    timestamptz NOT NULL DEFAULT now(),
    cree_par                   uuid NOT NULL,
    modifie_le                 timestamptz,
    modifie_par                uuid,
    version                    integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_param_plan_categorie UNIQUE (parametre_categorie_id, type_plan),
    CONSTRAINT ck_param_plan_duree CHECK (methode = 'NON_AMORTISSABLE' OR duree_mois IS NOT NULL),
    CONSTRAINT ck_param_plan_uo CHECK (methode <> 'UNITES_OEUVRE' OR unite_oeuvre_id IS NOT NULL)
);
COMMENT ON TABLE referentiel.parametre_plan_categorie IS 'Méthode et durée d''utilité par type de plan pour une catégorie (F-ADM-05, US-012, Q-08, Q-21). Le coefficient dégressif n''est pas porté ici : table comptabilite.coefficient_degressif (Q-05).';

CREATE TABLE referentiel.definition_attribut (
    id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id             uuid NOT NULL REFERENCES referentiel.entite (id),
    categorie_id          uuid NOT NULL REFERENCES referentiel.categorie (id),
    libelle               text NOT NULL CHECK (char_length(libelle) <= 80),
    nom_technique         text NOT NULL CHECK (nom_technique ~ '^[a-z][a-zA-Z0-9]{0,62}$'),
    type_attribut         text NOT NULL CHECK (type_attribut IN ('TEXTE', 'NOMBRE', 'DATE', 'LISTE', 'BOOLEEN', 'FICHIER')),
    valeurs_possibles     jsonb,
    obligatoire           boolean NOT NULL DEFAULT false,
    valeur_defaut         jsonb,
    format_regex          text,
    message_format        text,
    unique_dans_categorie boolean NOT NULL DEFAULT false,
    ordre                 integer NOT NULL DEFAULT 0,
    filtrable             boolean NOT NULL DEFAULT true,
    exportable            boolean NOT NULL DEFAULT true,
    premiere_utilisation_le timestamptz,
    actif                 boolean NOT NULL DEFAULT true,
    cree_le               timestamptz NOT NULL DEFAULT now(),
    cree_par              uuid NOT NULL,
    modifie_le            timestamptz,
    modifie_par           uuid,
    version               integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_definition_attribut UNIQUE (categorie_id, nom_technique),
    CONSTRAINT ck_definition_attribut_liste CHECK (type_attribut <> 'LISTE' OR jsonb_typeof(valeurs_possibles) = 'array')
);
COMMENT ON TABLE referentiel.definition_attribut IS 'Attribut dynamique par catégorie (F-ADM-06, EF-REF-05, US-013). Valeurs stockées dans patrimoine.bien.attributs (JSONB, index GIN, D-04) ; unicité gérée par patrimoine.valeur_attribut_unique.';

-- -----------------------------------------------------------------------------
-- Fournisseurs, marques, modèles : partagés au niveau du groupe (Q-43, Q-80)
-- -----------------------------------------------------------------------------
CREATE TABLE referentiel.fournisseur (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    groupe_id          uuid NOT NULL REFERENCES referentiel.groupe (id),
    code               text NOT NULL,
    raison_sociale     text NOT NULL,
    identifiant_fiscal text,
    rccm               text,
    adresse            text,
    telephone          text,
    email              text,
    contact            text,
    code_tiers_erp     text,
    statut             text NOT NULL DEFAULT 'ACTIF' CHECK (statut IN ('ACTIF', 'INACTIF')),
    cree_le            timestamptz NOT NULL DEFAULT now(),
    cree_par           uuid NOT NULL,
    modifie_le         timestamptz,
    modifie_par        uuid,
    version            integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_fournisseur_code UNIQUE (groupe_id, code)
);
CREATE UNIQUE INDEX ux_fournisseur_nif ON referentiel.fournisseur (groupe_id, identifiant_fiscal) WHERE identifiant_fiscal IS NOT NULL;
CREATE INDEX ix_fournisseur_recherche ON referentiel.fournisseur USING gin (socle.f_sans_accent(raison_sociale) gin_trgm_ops);
COMMENT ON TABLE referentiel.fournisseur IS 'Tiers fournisseur partagé au niveau du groupe (Q-43, F-ADM-07, US-014). Doublon bloquant sur l''identifiant fiscal, avertissement sur raison sociale proche (trigrammes). Sert aussi de tiers des entrées hors achat (donateur, apporteur, bailleur).';

CREATE TABLE referentiel.marque (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    groupe_id   uuid NOT NULL REFERENCES referentiel.groupe (id),
    libelle     text NOT NULL,
    pays        text,
    statut      text NOT NULL DEFAULT 'ACTIF' CHECK (statut IN ('ACTIF', 'INACTIF')),
    cree_le     timestamptz NOT NULL DEFAULT now(),
    cree_par    uuid NOT NULL,
    modifie_le  timestamptz,
    modifie_par uuid,
    version     integer NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX ux_marque_libelle ON referentiel.marque (groupe_id, socle.f_sans_accent(libelle));
COMMENT ON TABLE referentiel.marque IS 'Fabricant / marque partagé au niveau du groupe (Q-43, US-014).';

CREATE TABLE referentiel.modele (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    groupe_id        uuid NOT NULL REFERENCES referentiel.groupe (id),
    marque_id        uuid NOT NULL REFERENCES referentiel.marque (id),
    libelle          text NOT NULL,
    caracteristiques jsonb NOT NULL DEFAULT '{}'::jsonb,
    statut           text NOT NULL DEFAULT 'ACTIF' CHECK (statut IN ('ACTIF', 'INACTIF')),
    cree_le          timestamptz NOT NULL DEFAULT now(),
    cree_par         uuid NOT NULL,
    modifie_le       timestamptz,
    modifie_par      uuid,
    version          integer NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX ux_modele_libelle ON referentiel.modele (marque_id, socle.f_sans_accent(libelle));
COMMENT ON TABLE referentiel.modele IS 'Modèle d''une marque, partagé au niveau du groupe (Q-43, US-014).';

CREATE TABLE referentiel.modele_categorie (
    entite_id     uuid NOT NULL REFERENCES referentiel.entite (id),
    modele_id     uuid NOT NULL REFERENCES referentiel.modele (id),
    categorie_id  uuid NOT NULL REFERENCES referentiel.categorie (id),
    cree_le       timestamptz NOT NULL DEFAULT now(),
    cree_par      uuid NOT NULL,
    PRIMARY KEY (modele_id, categorie_id)
);
COMMENT ON TABLE referentiel.modele_categorie IS 'Catégories admises pour un modèle, par entité (US-014) : restreint le choix du modèle à la saisie.';

-- -----------------------------------------------------------------------------
-- Contrats (US-015) ; le rattachement aux biens est créé en V004
-- -----------------------------------------------------------------------------
CREATE TABLE referentiel.contrat (
    id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id            uuid NOT NULL REFERENCES referentiel.entite (id),
    numero               text NOT NULL,
    type_contrat         text NOT NULL CHECK (type_contrat IN ('MAINTENANCE', 'ASSURANCE', 'LOCATION', 'AUTRE')),
    fournisseur_id       uuid NOT NULL REFERENCES referentiel.fournisseur (id),
    objet                text,
    date_debut           date NOT NULL,
    date_fin             date NOT NULL,
    montant              numeric(18,2) CHECK (montant IS NULL OR montant >= 0),
    devise               char(3) REFERENCES referentiel.devise (code),
    periodicite          text CHECK (periodicite IN ('MENSUELLE', 'TRIMESTRIELLE', 'SEMESTRIELLE', 'ANNUELLE', 'UNIQUE')),
    niveaux_service      text,
    preavis_jours        integer CHECK (preavis_jours IS NULL OR preavis_jours >= 0),
    date_resiliation     date,
    cree_le              timestamptz NOT NULL DEFAULT now(),
    cree_par             uuid NOT NULL,
    modifie_le           timestamptz,
    modifie_par          uuid,
    version              integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_contrat_numero UNIQUE (entite_id, numero),
    CONSTRAINT ck_contrat_dates CHECK (date_fin >= date_debut),
    CONSTRAINT ck_contrat_resiliation CHECK (date_resiliation IS NULL OR date_resiliation >= date_debut)
);
CREATE INDEX ix_contrat_echeance ON referentiel.contrat (entite_id, date_fin);
COMMENT ON TABLE referentiel.contrat IS 'Contrat de maintenance, assurance, location (F-MNT-04, EF-REF-04, US-015). Statut calculé (en vigueur / échu / résilié) dans reporting ; alertes J-90, J-30, J-7.';

-- -----------------------------------------------------------------------------
-- Devises : taux de change par date (Q-24)
-- -----------------------------------------------------------------------------
CREATE TABLE referentiel.taux_change (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id      uuid NOT NULL REFERENCES referentiel.entite (id),
    devise_source  char(3) NOT NULL REFERENCES referentiel.devise (code),
    devise_cible   char(3) NOT NULL REFERENCES referentiel.devise (code),
    date_taux      date NOT NULL,
    taux           numeric(18,8) NOT NULL CHECK (taux > 0),
    origine        text NOT NULL CHECK (origine IN ('SAISIE', 'IMPORT', 'PARITE_FIXE')),
    cree_le        timestamptz NOT NULL DEFAULT now(),
    cree_par       uuid NOT NULL,
    modifie_le     timestamptz,
    modifie_par    uuid,
    version        integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_taux_change UNIQUE (entite_id, devise_source, devise_cible, date_taux),
    CONSTRAINT ck_taux_devises CHECK (devise_source <> devise_cible)
);
COMMENT ON TABLE referentiel.taux_change IS 'Taux de change saisis ou importés par date (Q-24, EF-ENT-01). Le taux utilisé est copié dans la pièce : modifier la table ne modifie aucune pièce (US-016). Aucun taux livré.';

CREATE TABLE referentiel.jour_ferie (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id   uuid NOT NULL REFERENCES referentiel.entite (id),
    date_jour   date NOT NULL,
    libelle     text NOT NULL,
    cree_le     timestamptz NOT NULL DEFAULT now(),
    cree_par    uuid NOT NULL,
    modifie_le  timestamptz,
    modifie_par uuid,
    version     integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_jour_ferie UNIQUE (entite_id, date_jour)
);
COMMENT ON TABLE referentiel.jour_ferie IS 'Jours fériés (F-ADM-07) : calcul des délais de circuit et d''escalade.';

-- -----------------------------------------------------------------------------
-- Masque de code et modèles d'étiquettes (RG-ADM-04, US-018)
-- -----------------------------------------------------------------------------
CREATE TABLE referentiel.masque_code (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id   uuid NOT NULL REFERENCES referentiel.entite (id),
    masque      text NOT NULL CHECK (masque ~ '\{SEQ:[1-9][0-9]?\}'),
    date_effet  date NOT NULL,
    statut      text NOT NULL DEFAULT 'BROUILLON' CHECK (statut IN ('BROUILLON', 'SOUMIS', 'VALIDE', 'REJETE', 'REMPLACE')),
    initie_par  uuid NOT NULL,
    valide_par  uuid,
    valide_le   timestamptz,
    cree_le     timestamptz NOT NULL DEFAULT now(),
    cree_par    uuid NOT NULL,
    modifie_le  timestamptz,
    modifie_par uuid,
    version     integer NOT NULL DEFAULT 0,
    CONSTRAINT ck_masque_sod CHECK (valide_par IS NULL OR valide_par <> initie_par)
);
CREATE UNIQUE INDEX ux_masque_effet ON referentiel.masque_code (entite_id, date_effet) WHERE statut = 'VALIDE';
COMMENT ON TABLE referentiel.masque_code IS 'Masque de génération du code bien, ex. {ENTITE}-{CATEGORIE}-{ANNEE}-{SEQ:6} (F-ADM-08, RG-ADM-04). Doit contenir {SEQ:n}. Validé par le directeur du patrimoine (Q-42) ; sans effet sur les codes existants.';

CREATE TABLE referentiel.modele_etiquette (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id         uuid NOT NULL REFERENCES referentiel.entite (id),
    nom               text NOT NULL,
    usage             text NOT NULL CHECK (usage IN ('BIEN', 'LOCAL')),
    largeur_mm        numeric(6,2) NOT NULL CHECK (largeur_mm > 0),
    hauteur_mm        numeric(6,2) NOT NULL CHECK (hauteur_mm > 0),
    symbologie        text NOT NULL CHECK (symbologie IN ('CODE_128', 'QR', 'LES_DEUX')),
    logo_document_id  uuid,
    champs_imprimes   jsonb NOT NULL DEFAULT '["codeBien"]'::jsonb,
    police            text,
    marges            jsonb NOT NULL DEFAULT '{}'::jsonb,
    imprimante_cible  text,
    actif             boolean NOT NULL DEFAULT true,
    cree_le           timestamptz NOT NULL DEFAULT now(),
    cree_par          uuid NOT NULL,
    modifie_le        timestamptz,
    modifie_par       uuid,
    version           integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_modele_etiquette_nom UNIQUE (entite_id, nom),
    CONSTRAINT ck_modele_etiquette_code CHECK (champs_imprimes ? 'codeBien')
);
COMMENT ON TABLE referentiel.modele_etiquette IS 'Modèle d''étiquette de bien ou de local (F-ADM-08, US-018) ; le code bien est toujours imprimé. RFID UHF en L2 (Q-14).';

ALTER TABLE referentiel.categorie
    ADD CONSTRAINT fk_categorie_modele_etiquette FOREIGN KEY (modele_etiquette_id) REFERENCES referentiel.modele_etiquette (id);

SELECT socle.attacher_triggers_techniques('referentiel');
