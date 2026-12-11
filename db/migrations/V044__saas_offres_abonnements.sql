-- =============================================================================
-- SIGP — V044 : SaaS — offres tarifaires, abonnements, inscriptions en libre-service
--
-- Modèle : un client abonné = un referentiel.groupe (et ses entités), isolé par la RLS
-- existante (ADR-011). Plateforme mutualisée ; instance dédiée sur devis (offre SUR_DEVIS).
-- Tarification par paliers de biens, prix HT en FCFA (XOF). Annuel = 10 × mensuel.
-- Les montants sont des propositions commerciales : modifiables en base sans déploiement.
-- =============================================================================

CREATE SCHEMA IF NOT EXISTS saas;
COMMENT ON SCHEMA saas IS 'Commercialisation SaaS : offres, abonnements, inscriptions, demandes de démo.';

-- -----------------------------------------------------------------------------
-- Offres (catalogue public, lu par le site vitrine)
-- -----------------------------------------------------------------------------
CREATE TABLE saas.offre (
    code                 text PRIMARY KEY CHECK (code ~ '^[A-Z_]{2,30}$'),
    libelle              text NOT NULL,
    accroche             text NOT NULL,
    prix_mensuel_xof     numeric(14,0) CHECK (prix_mensuel_xof IS NULL OR prix_mensuel_xof >= 0),
    prix_annuel_xof      numeric(14,0) CHECK (prix_annuel_xof IS NULL OR prix_annuel_xof >= 0),
    plafond_biens        integer CHECK (plafond_biens IS NULL OR plafond_biens > 0),
    plafond_utilisateurs integer CHECK (plafond_utilisateurs IS NULL OR plafond_utilisateurs > 0),
    plafond_entites      integer CHECK (plafond_entites IS NULL OR plafond_entites > 0),
    modules              text[] NOT NULL DEFAULT '{}',
    avantages            text[] NOT NULL DEFAULT '{}',
    sur_devis            boolean NOT NULL DEFAULT false,
    mise_en_avant        boolean NOT NULL DEFAULT false,
    publique             boolean NOT NULL DEFAULT true,
    ordre                smallint NOT NULL DEFAULT 0,
    cree_le              timestamptz NOT NULL DEFAULT now(),
    modifie_le           timestamptz,
    CONSTRAINT ck_offre_prix CHECK (sur_devis OR (prix_mensuel_xof IS NOT NULL AND prix_annuel_xof IS NOT NULL))
);
COMMENT ON TABLE saas.offre IS 'Offres SaaS par paliers de biens. plafond_* NULL = illimité. sur_devis : pas d''inscription en libre-service (contact commercial).';

INSERT INTO saas.offre (code, libelle, accroche, prix_mensuel_xof, prix_annuel_xof, plafond_biens,
                        plafond_utilisateurs, plafond_entites, modules, avantages, sur_devis, mise_en_avant, ordre)
VALUES
  ('ESSENTIEL', 'Essentiel', 'Pour structurer un premier registre fiable des biens.',
   49000, 490000, 1000, 5, 1,
   ARRAY['REFERENTIEL', 'PATRIMOINE', 'ACQUISITION', 'MOUVEMENT', 'INVENTAIRE', 'REPORTING'],
   ARRAY['Jusqu''à 1 000 biens', '5 utilisateurs', 'Étiquettes QR / codes-barres',
         'Inventaire mobile hors connexion', 'Affectations et PV signés', 'États standards et exports CSV / Excel'],
   false, false, 10),
  ('PROFESSIONNEL', 'Professionnel', 'La gestion patrimoniale et comptable complète des PME et ETI.',
   149000, 1490000, 10000, 25, 3,
   ARRAY['REFERENTIEL', 'PATRIMOINE', 'ACQUISITION', 'MOUVEMENT', 'INVENTAIRE', 'REPORTING',
         'COMPTABILITE', 'SORTIE', 'MAINTENANCE'],
   ARRAY['Jusqu''à 10 000 biens', '25 utilisateurs, 3 entités', 'Amortissements SYSCOHADA (comptable et fiscal)',
         'Liasse fiscale : notes 3A, 3C, 3D', 'Export comptable FEC (Sage) et CSV', 'Réforme, cessions et plus-values',
         'Maintenance (GMAO) et TCO'],
   false, true, 20),
  ('ENTREPRISE', 'Entreprise', 'Pour les groupes multi-sites et multi-sociétés.',
   390000, 3900000, 100000, NULL, NULL,
   ARRAY['REFERENTIEL', 'PATRIMOINE', 'ACQUISITION', 'MOUVEMENT', 'INVENTAIRE', 'REPORTING',
         'COMPTABILITE', 'SORTIE', 'MAINTENANCE', 'FLOTTE', 'IMMOBILIER', 'ASSURANCE', 'CONSOLIDATION', 'API_BI'],
   ARRAY['Jusqu''à 100 000 biens', 'Utilisateurs et entités illimités', 'Flotte automobile et immobilier',
         'Assurances et sinistres', 'Consolidation de groupe', 'API, connecteur BI, authentification unique (SSO)',
         'Support prioritaire'],
   false, false, 30),
  ('SUR_DEVIS', 'Secteur public & grands comptes', 'Comptabilité-matières, hébergement dédié ou souverain.',
   NULL, NULL, NULL, NULL, NULL,
   ARRAY['REFERENTIEL', 'PATRIMOINE', 'ACQUISITION', 'MOUVEMENT', 'INVENTAIRE', 'REPORTING',
         'COMPTABILITE', 'SORTIE', 'MAINTENANCE', 'FLOTTE', 'IMMOBILIER', 'ASSURANCE', 'CONSOLIDATION', 'API_BI',
         'COMPTABILITE_MATIERES'],
   ARRAY['Au-delà de 100 000 biens', 'Comptabilité-matières (directive UEMOA)', 'Instance dédiée ou hébergement national',
         'Reprise de données et formation sur site', 'Engagement de service (SLA) contractuel'],
   true, false, 40);

-- -----------------------------------------------------------------------------
-- Abonnement : un par client (groupe)
-- -----------------------------------------------------------------------------
CREATE TABLE saas.abonnement (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    groupe_id           uuid NOT NULL REFERENCES referentiel.groupe (id),
    offre_code          text NOT NULL REFERENCES saas.offre (code),
    periodicite         text NOT NULL DEFAULT 'MENSUELLE' CHECK (periodicite IN ('MENSUELLE', 'ANNUELLE')),
    statut              text NOT NULL DEFAULT 'ESSAI'
                        CHECK (statut IN ('ESSAI', 'ACTIF', 'IMPAYE', 'SUSPENDU', 'RESILIE')),
    debut_le            timestamptz NOT NULL DEFAULT now(),
    fin_essai_le        timestamptz,
    prochaine_echeance  date,
    resilie_le          timestamptz,
    cree_le             timestamptz NOT NULL DEFAULT now(),
    modifie_le          timestamptz,
    version             integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_abonnement_groupe UNIQUE (groupe_id),
    CONSTRAINT ck_abonnement_essai CHECK (statut <> 'ESSAI' OR fin_essai_le IS NOT NULL)
);
COMMENT ON TABLE saas.abonnement IS 'Abonnement d''un client (groupe). ESSAI : 14 jours à l''inscription ; quotas de l''offre appliqués par l''API.';

ALTER TABLE saas.abonnement ENABLE ROW LEVEL SECURITY;
-- Même règle que referentiel.groupe : visible si une entité du groupe est dans le périmètre.
CREATE POLICY rls_entite ON saas.abonnement
    USING (groupe_id IN (SELECT e.groupe_id FROM referentiel.entite e
                         WHERE e.id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[])))
    WITH CHECK (groupe_id IN (SELECT e.groupe_id FROM referentiel.entite e
                              WHERE e.id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[])));

-- -----------------------------------------------------------------------------
-- Journal des inscriptions et demandes de démo (suivi commercial de la plateforme)
-- Données personnelles : minimisées, accès réservé à l'exploitation (pas de RLS client).
-- -----------------------------------------------------------------------------
CREATE TABLE saas.inscription (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organisation      text NOT NULL CHECK (char_length(organisation) BETWEEN 2 AND 150),
    type_organisation text NOT NULL CHECK (type_organisation IN ('PRIVE', 'PUBLIC')),
    pays              char(2) NOT NULL CHECK (pays ~ '^[A-Z]{2}$'),
    email             text NOT NULL CHECK (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
    telephone         text CHECK (telephone IS NULL OR char_length(telephone) <= 30),
    offre_code        text NOT NULL REFERENCES saas.offre (code),
    groupe_id         uuid REFERENCES referentiel.groupe (id),
    entite_id         uuid REFERENCES referentiel.entite (id),
    cree_le           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_inscription_email ON saas.inscription (lower(email));
COMMENT ON TABLE saas.inscription IS 'Inscription en libre-service ayant créé un espace client (essai gratuit).';

CREATE TABLE saas.demande_demo (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    nom           text NOT NULL CHECK (char_length(nom) BETWEEN 2 AND 150),
    organisation  text NOT NULL CHECK (char_length(organisation) BETWEEN 2 AND 150),
    email         text NOT NULL CHECK (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
    telephone     text CHECK (telephone IS NULL OR char_length(telephone) <= 30),
    pays          char(2) CHECK (pays IS NULL OR pays ~ '^[A-Z]{2}$'),
    nombre_biens  text CHECK (nombre_biens IS NULL OR char_length(nombre_biens) <= 30),
    message       text CHECK (message IS NULL OR char_length(message) <= 2000),
    offre_code    text REFERENCES saas.offre (code),
    statut        text NOT NULL DEFAULT 'NOUVELLE' CHECK (statut IN ('NOUVELLE', 'CONTACTEE', 'GAGNEE', 'PERDUE')),
    cree_le       timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE saas.demande_demo IS 'Demande de démonstration / devis déposée sur le site vitrine.';

-- -----------------------------------------------------------------------------
-- Création d'un espace client : groupe + entité + structure racine.
-- SECURITY DEFINER : la RLS de referentiel.groupe exige une entité déjà visible
-- (impossible pour un groupe neuf). Fonction volontairement étroite : elle n'insère
-- que ces trois lignes, avec des identifiants fournis par l'appelant.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION saas.creer_espace_client(
    p_groupe_id         uuid,
    p_entite_id         uuid,
    p_structure_id      uuid,
    p_code              text,
    p_raison_sociale    text,
    p_type_organisation text,
    p_devise            char(3),
    p_debut_exercice    date,
    p_acteur            uuid
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
    INSERT INTO referentiel.groupe (id, code, libelle, cree_par)
    VALUES (p_groupe_id, p_code, p_raison_sociale, p_acteur);

    INSERT INTO referentiel.entite (id, groupe_id, code, raison_sociale, type_organisation, devise_tenue,
                                    date_debut_premier_exercice, cree_par)
    VALUES (p_entite_id, p_groupe_id, p_code, p_raison_sociale, p_type_organisation, p_devise,
            p_debut_exercice, p_acteur);

    INSERT INTO referentiel.structure (id, entite_id, parent_id, code, libelle, niveau, cree_par)
    VALUES (p_structure_id, p_entite_id, NULL, p_code, left(p_raison_sociale, 150), 'ENTITE', p_acteur);
END;
$$;
COMMENT ON FUNCTION saas.creer_espace_client(uuid, uuid, uuid, text, text, text, char, date, uuid) IS
    'Inscription SaaS : crée groupe, entité et structure racine d''un nouveau client (contourne la RLS du groupe, voir V044).';

SELECT socle.transferer_propriete();
SELECT socle.appliquer_securite();

-- Droits du schéma saas (hors du périmètre d'appliquer_securite)
GRANT USAGE ON SCHEMA saas TO sigp_app;
GRANT SELECT ON saas.offre TO sigp_app;
GRANT SELECT, INSERT, UPDATE ON saas.abonnement TO sigp_app;
GRANT INSERT ON saas.inscription, saas.demande_demo TO sigp_app;
GRANT SELECT ON saas.inscription TO sigp_app;
REVOKE ALL ON FUNCTION saas.creer_espace_client(uuid, uuid, uuid, text, text, text, char, date, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION saas.creer_espace_client(uuid, uuid, uuid, text, text, text, char, date, uuid) TO sigp_app;
