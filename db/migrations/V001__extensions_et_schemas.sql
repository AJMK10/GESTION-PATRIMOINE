-- =============================================================================
-- SIGP — V001 : extensions, schémas et fonctions communes du socle
-- Référence : docs/05-donnees/modele-donnees.md §1 à §3
-- PostgreSQL 16 + PostGIS 3.4
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;
CREATE EXTENSION IF NOT EXISTS postgis;

-- Un schéma par contexte délimité (modele-domaine.md §1) + socle technique
CREATE SCHEMA IF NOT EXISTS socle;
CREATE SCHEMA IF NOT EXISTS identite;
CREATE SCHEMA IF NOT EXISTS referentiel;
CREATE SCHEMA IF NOT EXISTS patrimoine;
CREATE SCHEMA IF NOT EXISTS acquisition;
CREATE SCHEMA IF NOT EXISTS mouvement;
CREATE SCHEMA IF NOT EXISTS inventaire;
CREATE SCHEMA IF NOT EXISTS comptabilite;
CREATE SCHEMA IF NOT EXISTS sortie;
CREATE SCHEMA IF NOT EXISTS workflow;
CREATE SCHEMA IF NOT EXISTS document;
CREATE SCHEMA IF NOT EXISTS audit;
CREATE SCHEMA IF NOT EXISTS notification;
CREATE SCHEMA IF NOT EXISTS reporting;

COMMENT ON SCHEMA socle        IS 'Socle technique : numérotation sans trou (RG-T07), outbox (D-06), idempotence, imports et reprise (US-019, US-031), fonctions communes.';
COMMENT ON SCHEMA identite     IS 'Contexte identite : utilisateurs, profils, droits, périmètres, délégations (EF-ADM-01/02).';
COMMENT ON SCHEMA referentiel  IS 'Contexte referentiel : entités, structures, localisations, agents, nomenclature, attributs, fournisseurs, référentiels secondaires, paramètres (EF-REF-01 à 07, EF-ADM-03/04).';
COMMENT ON SCHEMA patrimoine   IS 'Contexte patrimoine : fiche bien, statuts, codification, étiquetage, composants, lots, immobilisations en cours (EF-ACQ-04/06/07, EF-BIEN-01 à 03).';
COMMENT ON SCHEMA acquisition  IS 'Contexte acquisition : commandes, PV de réception, pièces d''entrée hors achat (EF-ACQ-02/03/05).';
COMMENT ON SCHEMA mouvement    IS 'Contexte mouvement : pièces et lignes de mouvement, affectations, panier, quitus (EF-MVT-01 à 07).';
COMMENT ON SCHEMA inventaire   IS 'Contexte inventaire : campagnes, zones, photographie théorique, constats, rapprochement, écarts (EF-INV-01 à 07).';
COMMENT ON SCHEMA comptabilite IS 'Contexte comptabilite : exercices, périodes, plans et lignes d''amortissement, valorisation, dotations, schéma comptable, écritures, export (EF-CPT-01 à 10, EF-ENT-01/02).';
COMMENT ON SCHEMA sortie       IS 'Contexte sortie : commissions de réforme, dossiers de sortie, exécution (EF-SOR-01 à 05).';
COMMENT ON SCHEMA workflow     IS 'Contexte workflow : définitions et instances de circuits, tâches (EF-WKF-01, D-12). Générique, sans règle métier.';
COMMENT ON SCHEMA document     IS 'Contexte document : GED versionnée, modèles, signatures simples (EF-WKF-02 à 04, EF-ACQ-08).';
COMMENT ON SCHEMA audit        IS 'Contexte audit : piste d''audit chaînée en insertion seule, journaux de connexion, traitements, échanges (ENF-SEC-04, EF-ADM-05, RG-DATA-01).';
COMMENT ON SCHEMA notification IS 'Contexte notification : notifications in-app, e-mail, SMS et préférences (EF-PIL-04).';
COMMENT ON SCHEMA reporting    IS 'Vues et vues matérialisées en lecture seule pour les états E01-E18 et la BI (EF-PIL-01 à 06, dossier d''architecture §6.6).';

-- -----------------------------------------------------------------------------
-- Recherche : configuration plein texte française insensible aux accents (D-09)
-- -----------------------------------------------------------------------------
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_ts_config c JOIN pg_namespace n ON n.oid = c.cfgnamespace
                   WHERE n.nspname = 'socle' AND c.cfgname = 'francais_sans_accent') THEN
        CREATE TEXT SEARCH CONFIGURATION socle.francais_sans_accent (COPY = pg_catalog.french);
        ALTER TEXT SEARCH CONFIGURATION socle.francais_sans_accent
            ALTER MAPPING FOR hword, hword_part, word WITH public.unaccent, pg_catalog.french_stem;
    END IF;
END $$;

-- unaccent() est STABLE : enveloppe IMMUTABLE pour les index d'expression (trigrammes)
CREATE OR REPLACE FUNCTION socle.f_sans_accent(p_texte text)
RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
AS $$ SELECT lower(public.unaccent('public.unaccent'::regdictionary, p_texte)) $$;

COMMENT ON FUNCTION socle.f_sans_accent(text) IS 'Minuscules sans accents, immuable, pour les index trigrammes de la recherche globale (ENF-ERG-04, D-09).';

-- -----------------------------------------------------------------------------
-- Colonnes techniques : horodatage de modification et verrouillage optimiste
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION socle.tg_colonnes_techniques()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.cree_le    := OLD.cree_le;
    NEW.cree_par   := OLD.cree_par;
    NEW.modifie_le := now();
    NEW.version    := OLD.version + 1;
    RETURN NEW;
END $$;

COMMENT ON FUNCTION socle.tg_colonnes_techniques() IS 'Fige cree_le / cree_par, horodate modifie_le et incrémente version (ETag / If-Match, dossier d''architecture §6.1).';

-- Attache le déclencheur technique à toute table du schéma portant version et modifie_le
CREATE OR REPLACE FUNCTION socle.attacher_triggers_techniques(p_schema text)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
    r record;
BEGIN
    FOR r IN
        SELECT c.relname
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = p_schema
          AND c.relkind IN ('r', 'p')
          AND NOT c.relispartition
          AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'version' AND NOT a.attisdropped)
          AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'modifie_le' AND NOT a.attisdropped)
          AND NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = c.oid AND t.tgname = 'tg_colonnes_techniques')
    LOOP
        EXECUTE format('CREATE TRIGGER tg_colonnes_techniques BEFORE UPDATE ON %I.%I FOR EACH ROW EXECUTE FUNCTION socle.tg_colonnes_techniques()',
                       p_schema, r.relname);
    END LOOP;
END $$;

-- -----------------------------------------------------------------------------
-- Insertion seule (RG-DATA-01, RG-INV-01)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION socle.tg_interdire_modification()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION USING
        ERRCODE = 'SG002',
        MESSAGE = 'INSERTION_SEULE',
        DETAIL  = format('La table %I.%I est en insertion seule : %s interdit (RG-DATA-01).', TG_TABLE_SCHEMA, TG_TABLE_NAME, TG_OP);
END $$;

COMMENT ON FUNCTION socle.tg_interdire_modification() IS 'Refuse UPDATE, DELETE et TRUNCATE sur les tables en insertion seule (RG-DATA-01). Code SQLSTATE SG002.';

-- -----------------------------------------------------------------------------
-- Partitionnement annuel (dossier d'architecture §6.1, §7)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION socle.creer_partition_annuelle(p_table regclass, p_annee integer)
RETURNS text
LANGUAGE plpgsql
AS $$
DECLARE
    v_schema text;
    v_table  text;
    v_nom    text;
BEGIN
    SELECT n.nspname, c.relname INTO v_schema, v_table
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.oid = p_table;

    v_nom := format('%s_%s', v_table, p_annee);
    IF NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                   WHERE n.nspname = v_schema AND c.relname = v_nom) THEN
        EXECUTE format('CREATE TABLE %I.%I PARTITION OF %I.%I FOR VALUES FROM (%L) TO (%L)',
                       v_schema, v_nom, v_schema, v_table,
                       format('%s-01-01 00:00:00+00', p_annee),
                       format('%s-01-01 00:00:00+00', p_annee + 1));
    END IF;
    RETURN v_schema || '.' || v_nom;
END $$;

COMMENT ON FUNCTION socle.creer_partition_annuelle(regclass, integer) IS 'Crée la partition annuelle [1er janvier, 1er janvier suivant[ d''une table partitionnée par intervalle. À exécuter avant le début de chaque année (la partition par défaut doit rester vide).';
