-- US-016 : autoriser la modification du libellé des valeurs système (entite_id NULL).
-- Le code et le flag système restent protégés côté application ; INSERT/DELETE système restent refusés.

CREATE OR REPLACE FUNCTION socle.appliquer_securite()
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
    r            record;
    p            record;
    v_metier     text[] := ARRAY['identite', 'referentiel', 'patrimoine', 'acquisition', 'mouvement', 'inventaire',
                                 'comptabilite', 'sortie', 'workflow', 'document', 'notification', 'socle',
                                 'maintenance', 'exploitation'];
    v_rls        text[] := ARRAY['referentiel', 'patrimoine', 'acquisition', 'mouvement', 'inventaire',
                                 'comptabilite', 'sortie', 'workflow', 'document', 'notification', 'socle', 'audit',
                                 'maintenance', 'exploitation'];
    v_exemptees  text[] := ARRAY['socle.outbox_evenement', 'socle.cle_idempotence', 'socle.tache_asynchrone',
                                 'audit.tete_chaine', 'audit.journal_connexion', 'audit.journal_echange'];
    v_entites    constant text := $e$(string_to_array(current_setting('sigp.entites', true), ',')::uuid[])$e$;
    v_using      text;
    v_nom        text;
BEGIN
    EXECUTE 'GRANT USAGE ON SCHEMA ' || array_to_string(v_metier, ', ') || ', audit, reporting TO sigp_app';
    EXECUTE 'GRANT USAGE ON SCHEMA reporting TO sigp_lecture_bi';
    EXECUTE 'REVOKE ALL ON SCHEMA ' || array_to_string(v_metier, ', ') || ', audit FROM sigp_lecture_bi';

    FOR r IN
        SELECT n.nspname, c.relname, c.relkind, c.relispartition
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = ANY (v_metier || ARRAY['audit', 'reporting']) AND c.relkind IN ('r', 'p', 'v', 'm')
    LOOP
        v_nom := format('%I.%I', r.nspname, r.relname);
        EXECUTE format('REVOKE ALL ON %s FROM PUBLIC, sigp_app, sigp_lecture_bi', v_nom);
        IF r.relispartition THEN
            CONTINUE;
        ELSIF r.nspname = 'reporting' THEN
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
            CONTINUE;
        END IF;

        EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', v_nom);
        FOR p IN SELECT policyname FROM pg_policies
                 WHERE schemaname = r.nspname AND tablename = r.relname AND policyname LIKE 'rls\_%' LOOP
            EXECUTE format('DROP POLICY %I ON %s', p.policyname, v_nom);
        END LOOP;

        IF r.nspname = 'audit' THEN
            EXECUTE format('CREATE POLICY rls_entite_lecture ON %s FOR SELECT TO sigp_app USING (%s)', v_nom, v_using);
            EXECUTE format('CREATE POLICY rls_audit_insertion ON %s FOR INSERT TO sigp_app WITH CHECK (true)', v_nom);
        ELSIF v_nom = 'referentiel.valeur_referentiel' THEN
            -- Lecture : système + entité. Écriture tenant : lignes de l'entité.
            -- UPDATE système : libellé uniquement (Q-80 / US-016) — INSERT/DELETE système toujours refusés.
            EXECUTE format('CREATE POLICY rls_entite_lecture ON %s FOR SELECT TO sigp_app USING (%s)', v_nom, v_using);
            EXECUTE format('CREATE POLICY rls_entite ON %s FOR ALL TO sigp_app USING (entite_id = ANY %s) WITH CHECK (entite_id = ANY %s)',
                           v_nom, v_entites, v_entites);
            EXECUTE format(
                'CREATE POLICY rls_valeur_systeme_maj ON %s FOR UPDATE TO sigp_app USING (entite_id IS NULL) WITH CHECK (entite_id IS NULL)',
                v_nom
            );
        ELSE
            EXECUTE format('CREATE POLICY rls_entite ON %s FOR ALL TO sigp_app USING (%s) WITH CHECK (%s)', v_nom, v_using, v_using);
        END IF;
    END LOOP;
END $$;

SELECT socle.appliquer_securite();

COMMENT ON FUNCTION socle.appliquer_securite() IS
  'Applique privilèges et RLS ; valeurs référentiel système (entite_id NULL) : SELECT + UPDATE libellé, pas INSERT/DELETE (US-016).';
