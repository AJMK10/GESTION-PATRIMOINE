-- =============================================================================
-- SIGP — V031 : GMAO facilities légère + conformité CI (Vague 2 / L2)
-- Permissions déjà catalogue : ordre-travail:*, plan-maintenance:gerer
-- Transitions T09 / T10 activées (EN_SERVICE ↔ EN_MAINTENANCE)
-- =============================================================================

CREATE SCHEMA IF NOT EXISTS maintenance;
COMMENT ON SCHEMA maintenance IS 'GMAO facilities : DI, OT, plans préventifs, conformité CI paramétrable (L2).';

-- Criticité sur le bien
ALTER TABLE patrimoine.bien
    ADD COLUMN IF NOT EXISTS criticite text
        CHECK (criticite IS NULL OR criticite IN ('A', 'B', 'C'));
COMMENT ON COLUMN patrimoine.bien.criticite IS 'Criticité A/B/C pour priorisation OT (Vague 2).';

-- Enrichir origines incident
ALTER TABLE patrimoine.incident DROP CONSTRAINT IF EXISTS incident_origine_check;
ALTER TABLE patrimoine.incident
    ADD CONSTRAINT incident_origine_check
    CHECK (origine IN (
        'RECEPTION_TRANSFERT', 'RESTITUTION', 'DECLARATION_DETENTEUR', 'INVENTAIRE',
        'MAINTENANCE', 'PORTAIL', 'PREVENTIF'
    ));

-- Activer T09 / T10 (pas T14/T16 — avis réparer / réforme hors scope Vague 2)
UPDATE patrimoine.transition_statut
SET actif = true
WHERE code IN ('T09', 'T10');

-- -----------------------------------------------------------------------------
-- Demande d'intervention (DI)
-- -----------------------------------------------------------------------------
CREATE TABLE maintenance.demande_intervention (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id        uuid NOT NULL REFERENCES referentiel.entite (id),
    numero           text,
    bien_id          uuid NOT NULL REFERENCES patrimoine.bien (id),
    incident_id      uuid REFERENCES patrimoine.incident (id),
    libelle          text NOT NULL CHECK (char_length(libelle) <= 200),
    description      text,
    urgence          text NOT NULL DEFAULT 'NORMALE'
                     CHECK (urgence IN ('BASSE', 'NORMALE', 'HAUTE', 'CRITIQUE')),
    statut           text NOT NULL DEFAULT 'OUVERTE'
                     CHECK (statut IN ('OUVERTE', 'CONVERTIE', 'REJETEE', 'ANNULEE')),
    demandeur_id     uuid NOT NULL,
    rejete_par       uuid,
    motif_rejet      text,
    ordre_travail_id uuid,
    cree_le          timestamptz NOT NULL DEFAULT now(),
    cree_par         uuid NOT NULL,
    modifie_le       timestamptz,
    modifie_par      uuid,
    version          integer NOT NULL DEFAULT 0
);
CREATE INDEX ix_di_entite_statut ON maintenance.demande_intervention (entite_id, statut);
CREATE INDEX ix_di_bien ON maintenance.demande_intervention (bien_id);

-- -----------------------------------------------------------------------------
-- Ordre de travail (OT)
-- -----------------------------------------------------------------------------
CREATE TABLE maintenance.ordre_travail (
    id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id              uuid NOT NULL REFERENCES referentiel.entite (id),
    numero                 text,
    bien_id                uuid NOT NULL REFERENCES patrimoine.bien (id),
    demande_intervention_id uuid REFERENCES maintenance.demande_intervention (id),
    plan_occurrence_id     uuid,
    contrat_id             uuid REFERENCES referentiel.contrat (id),
    type_ot                text NOT NULL DEFAULT 'CORRECTIF'
                           CHECK (type_ot IN ('CORRECTIF', 'PREVENTIF', 'CONFORMITE', 'AMELIORATION')),
    libelle                text NOT NULL CHECK (char_length(libelle) <= 200),
    description            text,
    priorite               text NOT NULL DEFAULT 'NORMALE'
                           CHECK (priorite IN ('BASSE', 'NORMALE', 'HAUTE', 'CRITIQUE')),
    criticite_bien         text CHECK (criticite_bien IS NULL OR criticite_bien IN ('A', 'B', 'C')),
    statut                 text NOT NULL DEFAULT 'BROUILLON'
                           CHECK (statut IN (
                               'BROUILLON', 'SOUMIS', 'VALIDE', 'EN_COURS',
                               'CLOTURE', 'REJETE', 'ANNULE'
                           )),
    date_planifiee         date,
    date_limite_sla        timestamptz,
    initie_par             uuid NOT NULL,
    valide_par             uuid,
    valide_le              timestamptz,
    motif_rejet            text,
    assigne_a              uuid,
    prestataire_id         uuid REFERENCES referentiel.fournisseur (id),
    checklist              jsonb NOT NULL DEFAULT '[]'::jsonb,
    cout_main_oeuvre       numeric(18, 2) NOT NULL DEFAULT 0 CHECK (cout_main_oeuvre >= 0),
    cout_pieces            numeric(18, 2) NOT NULL DEFAULT 0 CHECK (cout_pieces >= 0),
    cout_externe           numeric(18, 2) NOT NULL DEFAULT 0 CHECK (cout_externe >= 0),
    cree_le                timestamptz NOT NULL DEFAULT now(),
    cree_par               uuid NOT NULL,
    modifie_le             timestamptz,
    modifie_par            uuid,
    version                integer NOT NULL DEFAULT 0,
    CONSTRAINT ck_ot_sod CHECK (valide_par IS NULL OR valide_par <> initie_par)
);
CREATE UNIQUE INDEX ux_ot_numero ON maintenance.ordre_travail (entite_id, numero) WHERE numero IS NOT NULL;
CREATE INDEX ix_ot_entite_statut ON maintenance.ordre_travail (entite_id, statut);
CREATE INDEX ix_ot_bien ON maintenance.ordre_travail (bien_id);

ALTER TABLE maintenance.demande_intervention
    ADD CONSTRAINT fk_di_ot FOREIGN KEY (ordre_travail_id)
    REFERENCES maintenance.ordre_travail (id);

-- -----------------------------------------------------------------------------
-- Temps / coûts + compte-rendu
-- -----------------------------------------------------------------------------
CREATE TABLE maintenance.ligne_temps_cout (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id        uuid NOT NULL REFERENCES referentiel.entite (id),
    ordre_travail_id uuid NOT NULL REFERENCES maintenance.ordre_travail (id) ON DELETE CASCADE,
    nature           text NOT NULL CHECK (nature IN ('TEMPS', 'PIECE', 'EXTERNE')),
    libelle          text NOT NULL,
    quantite         numeric(18, 4) NOT NULL DEFAULT 1 CHECK (quantite > 0),
    cout_unitaire    numeric(18, 2) NOT NULL DEFAULT 0 CHECK (cout_unitaire >= 0),
    unite            text,
    intervenant_id   uuid,
    cree_le          timestamptz NOT NULL DEFAULT now(),
    cree_par         uuid NOT NULL,
    modifie_le       timestamptz,
    modifie_par      uuid,
    version          integer NOT NULL DEFAULT 0
);
CREATE INDEX ix_ltc_ot ON maintenance.ligne_temps_cout (ordre_travail_id);

CREATE TABLE maintenance.compte_rendu (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id        uuid NOT NULL REFERENCES referentiel.entite (id),
    ordre_travail_id uuid NOT NULL UNIQUE REFERENCES maintenance.ordre_travail (id),
    resume           text NOT NULL,
    travaux_realises text,
    checklist_resultat jsonb NOT NULL DEFAULT '[]'::jsonb,
    compteur_releve  numeric(18, 2),
    document_id      uuid REFERENCES document.document (id),
    signe_par        uuid,
    signe_le         timestamptz,
    cree_le          timestamptz NOT NULL DEFAULT now(),
    cree_par         uuid NOT NULL,
    modifie_le       timestamptz,
    modifie_par      uuid,
    version          integer NOT NULL DEFAULT 0
);

-- -----------------------------------------------------------------------------
-- Plans préventifs
-- -----------------------------------------------------------------------------
CREATE TABLE maintenance.plan_maintenance (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id          uuid NOT NULL REFERENCES referentiel.entite (id),
    code               text NOT NULL,
    libelle            text NOT NULL CHECK (char_length(libelle) <= 150),
    bien_id            uuid REFERENCES patrimoine.bien (id),
    categorie_id       uuid REFERENCES referentiel.categorie (id),
    contrat_id         uuid REFERENCES referentiel.contrat (id),
    type_declencheur   text NOT NULL CHECK (type_declencheur IN ('CALENDAIRE', 'COMPTEUR', 'MIXTE')),
    periodicite_jours  integer CHECK (periodicite_jours IS NULL OR periodicite_jours > 0),
    seuil_compteur     numeric(18, 2) CHECK (seuil_compteur IS NULL OR seuil_compteur > 0),
    unite_compteur     text CHECK (unite_compteur IS NULL OR unite_compteur IN ('HEURES', 'KM', 'CYCLES')),
    checklist          jsonb NOT NULL DEFAULT '[]'::jsonb,
    priorite           text NOT NULL DEFAULT 'NORMALE'
                       CHECK (priorite IN ('BASSE', 'NORMALE', 'HAUTE', 'CRITIQUE')),
    actif              boolean NOT NULL DEFAULT true,
    prochaine_echeance date,
    dernier_compteur   numeric(18, 2),
    cree_le            timestamptz NOT NULL DEFAULT now(),
    cree_par           uuid NOT NULL,
    modifie_le         timestamptz,
    modifie_par        uuid,
    version            integer NOT NULL DEFAULT 0,
    CONSTRAINT ck_plan_cible CHECK (bien_id IS NOT NULL OR categorie_id IS NOT NULL),
    CONSTRAINT ux_plan_code UNIQUE (entite_id, code)
);
CREATE INDEX ix_plan_actif ON maintenance.plan_maintenance (entite_id, actif);

CREATE TABLE maintenance.occurrence_plan (
    id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id            uuid NOT NULL REFERENCES referentiel.entite (id),
    plan_maintenance_id  uuid NOT NULL REFERENCES maintenance.plan_maintenance (id) ON DELETE CASCADE,
    bien_id              uuid NOT NULL REFERENCES patrimoine.bien (id),
    echeance             date NOT NULL,
    compteur_declencheur numeric(18, 2),
    statut               text NOT NULL DEFAULT 'DUE'
                         CHECK (statut IN ('DUE', 'OT_CREE', 'ANNULEE', 'IGNOREE')),
    ordre_travail_id     uuid REFERENCES maintenance.ordre_travail (id),
    cree_le              timestamptz NOT NULL DEFAULT now(),
    cree_par             uuid NOT NULL,
    modifie_le           timestamptz,
    modifie_par          uuid,
    version              integer NOT NULL DEFAULT 0
);
CREATE INDEX ix_occ_plan ON maintenance.occurrence_plan (plan_maintenance_id, statut);
CREATE INDEX ix_occ_due ON maintenance.occurrence_plan (entite_id, statut, echeance);

ALTER TABLE maintenance.ordre_travail
    ADD CONSTRAINT fk_ot_occurrence FOREIGN KEY (plan_occurrence_id)
    REFERENCES maintenance.occurrence_plan (id);

-- -----------------------------------------------------------------------------
-- Conformité CI paramétrable (pas de pack réglementaire FR)
-- -----------------------------------------------------------------------------
CREATE TABLE maintenance.exigence_conformite (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id           uuid NOT NULL REFERENCES referentiel.entite (id),
    code                text NOT NULL,
    libelle             text NOT NULL,
    domaine             text NOT NULL
                        CHECK (domaine IN (
                            'INCENDIE', 'ELECTRIQUE', 'EXTINCTION', 'GROUPE_ELECTROGENE',
                            'CVC', 'ASCENSEUR', 'ENVIRONNEMENT', 'AUTRE'
                        )),
    periodicite_jours   integer NOT NULL CHECK (periodicite_jours > 0),
    bien_id             uuid REFERENCES patrimoine.bien (id),
    categorie_id        uuid REFERENCES referentiel.categorie (id),
    localisation_id     uuid REFERENCES referentiel.localisation (id),
    actif               boolean NOT NULL DEFAULT true,
    prochaine_echeance  date,
    alerte_jours_avant  integer NOT NULL DEFAULT 30 CHECK (alerte_jours_avant >= 0),
    cree_le             timestamptz NOT NULL DEFAULT now(),
    cree_par            uuid NOT NULL,
    modifie_le          timestamptz,
    modifie_par         uuid,
    version             integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_exigence_code UNIQUE (entite_id, code)
);

CREATE TABLE maintenance.controle_conformite (
    id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id               uuid NOT NULL REFERENCES referentiel.entite (id),
    exigence_conformite_id  uuid NOT NULL REFERENCES maintenance.exigence_conformite (id),
    date_controle           date NOT NULL,
    resultat                text NOT NULL CHECK (resultat IN ('CONFORME', 'NON_CONFORME', 'A_SURVEILLER')),
    observations            text,
    document_id             uuid REFERENCES document.document (id),
    controleur_id           uuid NOT NULL,
    ordre_travail_id        uuid REFERENCES maintenance.ordre_travail (id),
    cree_le                 timestamptz NOT NULL DEFAULT now(),
    cree_par                uuid NOT NULL,
    modifie_le              timestamptz,
    modifie_par             uuid,
    version                 integer NOT NULL DEFAULT 0
);
CREATE INDEX ix_controle_exigence ON maintenance.controle_conformite (exigence_conformite_id, date_controle DESC);

SELECT socle.attacher_triggers_techniques('maintenance');

-- Inclure le schéma maintenance dans les fonctions de sécurité (copie V012 + maintenance)
CREATE OR REPLACE FUNCTION socle.transferer_propriete()
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
    r        record;
    v_schemas text[] := ARRAY['socle', 'identite', 'referentiel', 'patrimoine', 'acquisition', 'mouvement', 'inventaire',
                              'comptabilite', 'sortie', 'workflow', 'document', 'audit', 'notification', 'reporting',
                              'maintenance'];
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
          AND NOT EXISTS (SELECT 1 FROM pg_depend d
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
END $$;

CREATE OR REPLACE FUNCTION socle.appliquer_securite()
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
    r            record;
    p            record;
    v_metier     text[] := ARRAY['identite', 'referentiel', 'patrimoine', 'acquisition', 'mouvement', 'inventaire',
                                 'comptabilite', 'sortie', 'workflow', 'document', 'notification', 'socle', 'maintenance'];
    v_rls        text[] := ARRAY['referentiel', 'patrimoine', 'acquisition', 'mouvement', 'inventaire',
                                 'comptabilite', 'sortie', 'workflow', 'document', 'notification', 'socle', 'audit',
                                 'maintenance'];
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

    REVOKE EXECUTE ON FUNCTION socle.creer_partition_annuelle(regclass, integer) FROM PUBLIC;
    REVOKE EXECUTE ON FUNCTION socle.attacher_triggers_techniques(text) FROM PUBLIC;
    REVOKE EXECUTE ON FUNCTION socle.transferer_propriete() FROM PUBLIC;
    REVOKE EXECUTE ON FUNCTION socle.appliquer_securite() FROM PUBLIC;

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
            EXECUTE format('CREATE POLICY rls_entite_lecture ON %s FOR SELECT TO sigp_app USING (%s)', v_nom, v_using);
            EXECUTE format('CREATE POLICY rls_entite ON %s FOR ALL TO sigp_app USING (entite_id = ANY %s) WITH CHECK (entite_id = ANY %s)',
                           v_nom, v_entites, v_entites);
        ELSE
            EXECUTE format('CREATE POLICY rls_entite ON %s FOR ALL TO sigp_app USING (%s) WITH CHECK (%s)', v_nom, v_using, v_using);
        END IF;
    END LOOP;
END $$;

SELECT socle.appliquer_securite();

-- Vues reporting exploitation
CREATE OR REPLACE VIEW reporting.v_ordres_travail AS
SELECT
    ot.id,
    ot.entite_id,
    ot.numero,
    ot.bien_id,
    b.code_bien,
    b.libelle AS libelle_bien,
    b.criticite,
    ot.type_ot,
    ot.statut,
    ot.priorite,
    ot.date_planifiee,
    ot.date_limite_sla,
    ot.cout_main_oeuvre + ot.cout_pieces + ot.cout_externe AS cout_total,
    ot.valide_le,
    ot.cree_le
FROM maintenance.ordre_travail ot
JOIN patrimoine.bien b ON b.id = ot.bien_id;

CREATE OR REPLACE VIEW reporting.v_conformite_echeances AS
SELECT
    e.id,
    e.entite_id,
    e.code,
    e.libelle,
    e.domaine,
    e.prochaine_echeance,
    e.alerte_jours_avant,
    e.actif,
    CASE
        WHEN e.prochaine_echeance IS NULL THEN 'SANS_ECHEANCE'
        WHEN e.prochaine_echeance < CURRENT_DATE THEN 'EN_RETARD'
        WHEN e.prochaine_echeance <= CURRENT_DATE + e.alerte_jours_avant THEN 'ALERTE'
        ELSE 'OK'
    END AS statut_echeance
FROM maintenance.exigence_conformite e;

GRANT SELECT ON reporting.v_ordres_travail TO sigp_app, sigp_lecture_bi;
GRANT SELECT ON reporting.v_conformite_echeances TO sigp_app, sigp_lecture_bi;
