-- =============================================================================
-- SIGP — V012 : rôles, privilèges et Row Level Security
-- Exigences : ENF-ARC-05, ENF-SEC-02, ENF-SEC-04 ; règles RG-T01, RG-DATA-01 ; décisions D-11, Q-80, Q-83
--
-- Rôles (NOLOGIN : les comptes de connexion sont créés au déploiement et reçoivent l'un d'eux) :
--   sigp_migration  propriétaire de tous les objets, exécute Flyway ; contourne la RLS (propriétaire, pas de FORCE)
--   sigp_app        API et workers : DML sur les tables métier, aucune modification de l'audit, soumis à la RLS
--   sigp_lecture_bi lecture du seul schéma reporting
--
-- Contexte de session posé par l'API à chaque transaction (SET LOCAL) :
--   sigp.entites      liste des entite_id autorisés, séparés par des virgules
-- Sans contexte, la RLS ne renvoie aucune ligne.
-- =============================================================================

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sigp_migration') THEN
        CREATE ROLE sigp_migration NOLOGIN;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sigp_app') THEN
        CREATE ROLE sigp_app NOLOGIN NOBYPASSRLS;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sigp_lecture_bi') THEN
        CREATE ROLE sigp_lecture_bi NOLOGIN NOBYPASSRLS;
    END IF;
END $$;

REVOKE CREATE ON SCHEMA public FROM PUBLIC;

-- -----------------------------------------------------------------------------
-- Transfert de propriété vers sigp_migration (si l'utilisateur Flyway en a le droit)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION socle.transferer_propriete()
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
    r        record;
    v_schemas text[] := ARRAY['socle', 'identite', 'referentiel', 'patrimoine', 'acquisition', 'mouvement', 'inventaire',
                              'comptabilite', 'sortie', 'workflow', 'document', 'audit', 'notification', 'reporting'];
BEGIN
    IF current_user = 'sigp_migration' OR NOT pg_has_role(current_user, 'sigp_migration', 'SET') THEN
        RETURN;
    END IF;
    FOR r IN SELECT nspname FROM pg_namespace WHERE nspname = ANY (v_schemas) LOOP
        EXECUTE format('ALTER SCHEMA %I OWNER TO sigp_migration', r.nspname);
    END LOOP;
    FOR r IN
        SELECT n.nspname, c.relname, c.relkind
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = ANY (v_schemas)
          AND c.relkind IN ('r', 'p', 'v', 'm', 'S')
          AND NOT EXISTS (SELECT 1 FROM pg_depend d                    -- séquences d'identité : suivent leur table
                          WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype IN ('a', 'i')
                            AND c.relkind = 'S')
    LOOP
        EXECUTE format('ALTER %s %I.%I OWNER TO sigp_migration',
                       CASE r.relkind WHEN 'v' THEN 'VIEW' WHEN 'm' THEN 'MATERIALIZED VIEW' WHEN 'S' THEN 'SEQUENCE' ELSE 'TABLE' END,
                       r.nspname, r.relname);
    END LOOP;
    FOR r IN
        SELECT p.oid::regprocedure AS signature
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = ANY (v_schemas)
    LOOP
        EXECUTE format('ALTER ROUTINE %s OWNER TO sigp_migration', r.signature);
    END LOOP;
    FOR r IN
        SELECT c.oid::regconfig AS cfg FROM pg_ts_config c JOIN pg_namespace n ON n.oid = c.cfgnamespace
        WHERE n.nspname = ANY (v_schemas)
    LOOP
        EXECUTE format('ALTER TEXT SEARCH CONFIGURATION %s OWNER TO sigp_migration', r.cfg);
    END LOOP;
END $$;
COMMENT ON FUNCTION socle.transferer_propriete() IS 'Rend sigp_migration propriétaire des schémas, tables, vues, séquences et fonctions du SIGP. Sans effet si Flyway s''exécute déjà sous sigp_migration.';

-- -----------------------------------------------------------------------------
-- Privilèges et RLS : fonction ré-exécutable, à rappeler en fin de toute migration créant des tables
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION socle.appliquer_securite()
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
    r            record;
    p            record;
    v_metier     text[] := ARRAY['identite', 'referentiel', 'patrimoine', 'acquisition', 'mouvement', 'inventaire',
                                 'comptabilite', 'sortie', 'workflow', 'document', 'notification', 'socle'];
    v_rls        text[] := ARRAY['referentiel', 'patrimoine', 'acquisition', 'mouvement', 'inventaire',
                                 'comptabilite', 'sortie', 'workflow', 'document', 'notification', 'socle', 'audit'];
    -- Tables techniques porteuses d'entite_id sans RLS : lues par les workers toutes entités confondues,
    -- ou journaux techniques à entite_id facultatif réservés à l'administration (contrôle applicatif)
    v_exemptees  text[] := ARRAY['socle.outbox_evenement', 'socle.cle_idempotence', 'socle.tache_asynchrone',
                                 'audit.tete_chaine', 'audit.journal_connexion', 'audit.journal_echange'];
    v_entites    constant text := $e$(string_to_array(current_setting('sigp.entites', true), ',')::uuid[])$e$;
    v_using      text;
    v_nom        text;
BEGIN
    -- Schémas
    EXECUTE 'GRANT USAGE ON SCHEMA ' || array_to_string(v_metier, ', ') || ', audit, reporting TO sigp_app';
    EXECUTE 'GRANT USAGE ON SCHEMA reporting TO sigp_lecture_bi';
    EXECUTE 'REVOKE ALL ON SCHEMA ' || array_to_string(v_metier, ', ') || ', audit FROM sigp_lecture_bi';

    -- Tables métier : DML (jamais TRUNCATE)
    FOR r IN
        SELECT n.nspname, c.relname, c.relkind, c.relispartition
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = ANY (v_metier || ARRAY['audit', 'reporting']) AND c.relkind IN ('r', 'p', 'v', 'm')
    LOOP
        v_nom := format('%I.%I', r.nspname, r.relname);
        EXECUTE format('REVOKE ALL ON %s FROM PUBLIC, sigp_app, sigp_lecture_bi', v_nom);
        IF r.relispartition THEN
            CONTINUE;  -- accès aux partitions uniquement via la table mère (la RLS de la mère ne s'applique pas aux partitions)
        ELSIF r.nspname = 'reporting' THEN
            -- Vues filtrées uniquement : les vues matérialisées, non soumises à la RLS, restent privées
            IF r.relkind = 'v' THEN
                EXECUTE format('GRANT SELECT ON %s TO sigp_app, sigp_lecture_bi', v_nom);
            END IF;
        ELSIF r.nspname = 'audit' THEN
            IF r.relname <> 'tete_chaine' THEN
                EXECUTE format('GRANT SELECT, INSERT ON %s TO sigp_app', v_nom);
            END IF;
        ELSE
            EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %s TO sigp_app', v_nom);
        END IF;
    END LOOP;

    EXECUTE 'GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA ' || array_to_string(v_metier, ', ') || ', audit TO sigp_app';

    -- Fonctions d'administration : réservées au propriétaire
    REVOKE EXECUTE ON FUNCTION socle.creer_partition_annuelle(regclass, integer) FROM PUBLIC;
    REVOKE EXECUTE ON FUNCTION socle.attacher_triggers_techniques(text) FROM PUBLIC;
    REVOKE EXECUTE ON FUNCTION socle.transferer_propriete() FROM PUBLIC;
    REVOKE EXECUTE ON FUNCTION socle.appliquer_securite() FROM PUBLIC;

    -- Row Level Security
    FOR r IN
        SELECT n.nspname, c.relname,
               EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'entite_id' AND NOT a.attisdropped) AS a_entite,
               EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'groupe_id' AND NOT a.attisdropped) AS a_groupe,
               EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'entite_destination_id' AND NOT a.attisdropped) AS a_destination
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = ANY (v_rls) AND c.relkind IN ('r', 'p') AND NOT c.relispartition
    LOOP
        v_nom := format('%I.%I', r.nspname, r.relname);
        CONTINUE WHEN v_nom = ANY (v_exemptees);

        IF v_nom = 'referentiel.entite' THEN
            v_using := 'id = ANY ' || v_entites;
        ELSIF v_nom = 'referentiel.groupe' THEN
            v_using := 'id IN (SELECT e.groupe_id FROM referentiel.entite e WHERE e.id = ANY ' || v_entites || ')';
        ELSIF v_nom = 'referentiel.valeur_referentiel' THEN
            v_using := 'entite_id IS NULL OR entite_id = ANY ' || v_entites;
        ELSIF r.a_destination THEN
            v_using := 'entite_id = ANY ' || v_entites || ' OR entite_destination_id = ANY ' || v_entites;
        ELSIF r.a_entite THEN
            v_using := 'entite_id = ANY ' || v_entites;
        ELSIF r.a_groupe THEN
            v_using := 'groupe_id IN (SELECT e.groupe_id FROM referentiel.entite e WHERE e.id = ANY ' || v_entites || ')';
        ELSE
            CONTINUE;  -- table sans donnée d'entité (devise, transitions, tête de chaîne, idempotence des consommateurs)
        END IF;

        EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', v_nom);
        FOR p IN SELECT policyname FROM pg_policies
                 WHERE schemaname = r.nspname AND tablename = r.relname AND policyname LIKE 'rls\_%' LOOP
            EXECUTE format('DROP POLICY %I ON %s', p.policyname, v_nom);
        END LOOP;

        IF r.nspname = 'audit' THEN
            -- Lecture cloisonnée ; insertion libre (événements plate-forme à entite_id nil), jamais de modification
            EXECUTE format('CREATE POLICY rls_entite_lecture ON %s FOR SELECT TO sigp_app USING (%s)', v_nom, v_using);
            EXECUTE format('CREATE POLICY rls_audit_insertion ON %s FOR INSERT TO sigp_app WITH CHECK (true)', v_nom);
        ELSIF v_nom = 'referentiel.valeur_referentiel' THEN
            -- Valeurs système (entite_id NULL) lisibles par tous, modifiables par personne via l'application
            EXECUTE format('CREATE POLICY rls_entite_lecture ON %s FOR SELECT TO sigp_app USING (%s)', v_nom, v_using);
            EXECUTE format('CREATE POLICY rls_entite ON %s FOR ALL TO sigp_app USING (entite_id = ANY %s) WITH CHECK (entite_id = ANY %s)',
                           v_nom, v_entites, v_entites);
        ELSE
            EXECUTE format('CREATE POLICY rls_entite ON %s FOR ALL TO sigp_app USING (%s) WITH CHECK (%s)', v_nom, v_using, v_using);
        END IF;
    END LOOP;
END $$;
COMMENT ON FUNCTION socle.appliquer_securite() IS 'Applique, de façon idempotente, les privilèges des rôles sigp_app / sigp_lecture_bi et les politiques RLS par entité (RG-T01, D-11, Q-80). À rappeler en fin de toute migration créant une table ; les partitions ne sont accessibles qu''à travers leur table mère.';

-- Interdiction explicite de modification de l'audit pour l'application (RG-DATA-01)
REVOKE UPDATE, DELETE, TRUNCATE ON ALL TABLES IN SCHEMA audit FROM PUBLIC;

SELECT socle.transferer_propriete();
SELECT socle.appliquer_securite();
REVOKE UPDATE, DELETE, TRUNCATE ON ALL TABLES IN SCHEMA audit FROM sigp_app;
