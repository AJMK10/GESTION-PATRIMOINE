-- V088 — Agent SIGP installé sur les ordinateurs (matrice comparative n° 31) : la machine se
-- reconnaît par son numéro de série (même sans étiquette), se compte d'elle-même pendant un
-- inventaire et fait remonter ses pannes (disque, batterie, surchauffe, plantages).
--
-- Règles de sécurité tenues par la base :
--   * jeton d'installation et clé de chaque machine : seule l'empreinte SHA-256 est gardée ;
--   * un identifiant public (préfixe) retrouve le jeton ou la machine sans balayer les tables ;
--   * cloisonnement par entité (RLS) ; les seules lectures sans entité passent par deux fonctions
--     SECURITY DEFINER qui ne rendent qu'une ligne, à partir de son préfixe exact ;
--   * l'agent ne relève que l'état du matériel : ni fichiers, ni navigation, ni écran, ni clavier.
-- Tables neuves seulement : aucune table existante n'est modifiée ni balayée.

CREATE SCHEMA IF NOT EXISTS supervision;
COMMENT ON SCHEMA supervision IS
    'Agent SIGP sur les ordinateurs : identification matérielle, santé, présence pendant les inventaires.';
GRANT USAGE ON SCHEMA supervision TO sigp_app;

-- Jeton d'installation : donné au service informatique pour inscrire les machines d'une organisation.
CREATE TABLE supervision.jeton_inscription (
    id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id           uuid        NOT NULL REFERENCES referentiel.entite (id),
    libelle             text        NOT NULL CHECK (char_length(btrim(libelle)) BETWEEN 3 AND 80),
    prefixe             text        NOT NULL UNIQUE CHECK (prefixe ~ '^[a-z0-9]{12}$'),
    empreinte           bytea       NOT NULL CHECK (octet_length(empreinte) = 32),
    expire_le           timestamptz NOT NULL,
    nombre_inscriptions integer     NOT NULL DEFAULT 0 CHECK (nombre_inscriptions >= 0),
    cree_le             timestamptz NOT NULL DEFAULT now(),
    cree_par            uuid        NOT NULL REFERENCES identite.utilisateur (id),
    revoque_le          timestamptz,
    revoque_par         uuid        REFERENCES identite.utilisateur (id),
    CONSTRAINT ck_jeton_inscription_duree CHECK (expire_le > cree_le AND expire_le <= cree_le + interval '92 days'),
    CONSTRAINT ck_jeton_inscription_revocation CHECK ((revoque_le IS NULL) = (revoque_par IS NULL))
);
CREATE INDEX ix_jeton_inscription_entite ON supervision.jeton_inscription (entite_id, cree_le DESC);

-- Machine inscrite : sa clé propre (empreinte), son identité matérielle et son dernier état.
CREATE TABLE supervision.poste (
    id                   uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id            uuid        NOT NULL REFERENCES referentiel.entite (id),
    jeton_inscription_id uuid        NOT NULL REFERENCES supervision.jeton_inscription (id),
    prefixe              text        NOT NULL UNIQUE CHECK (prefixe ~ '^[a-z0-9]{12}$'),
    empreinte            bytea       NOT NULL CHECK (octet_length(empreinte) = 32),
    bien_id              uuid        REFERENCES patrimoine.bien (id),
    rattachement         text        CHECK (rattachement IN ('AUTOMATIQUE', 'MANUEL')),
    numero_serie         text        CHECK (numero_serie IS NULL OR char_length(numero_serie) <= 100),
    uuid_materiel        text        NOT NULL CHECK (char_length(uuid_materiel) BETWEEN 8 AND 100),
    nom_machine          text        NOT NULL CHECK (char_length(nom_machine) BETWEEN 1 AND 100),
    fabricant            text        CHECK (fabricant IS NULL OR char_length(fabricant) <= 100),
    modele               text        CHECK (modele IS NULL OR char_length(modele) <= 100),
    systeme              text        CHECK (systeme IS NULL OR char_length(systeme) <= 150),
    adresses_mac         text[]      NOT NULL DEFAULT '{}' CHECK (cardinality(adresses_mac) <= 20),
    version_agent        text        CHECK (version_agent IS NULL OR char_length(version_agent) <= 30),
    etat                 text        NOT NULL DEFAULT 'INCONNU' CHECK (etat IN ('INCONNU', 'BON', 'ATTENTION', 'PANNE')),
    sante                jsonb,
    inscrit_le           timestamptz NOT NULL DEFAULT now(),
    dernier_releve_le    timestamptz,
    derniere_adresse_ip  inet,
    nombre_releves       bigint      NOT NULL DEFAULT 0,
    revoque_le           timestamptz,
    revoque_par          uuid        REFERENCES identite.utilisateur (id),
    motif_revocation     text        CHECK (motif_revocation IS NULL OR char_length(motif_revocation) <= 300),
    modifie_le           timestamptz,
    modifie_par          uuid,
    CONSTRAINT ck_poste_rattachement CHECK ((bien_id IS NULL) = (rattachement IS NULL)),
    CONSTRAINT ck_poste_revocation CHECK ((revoque_le IS NULL) = (revoque_par IS NULL))
);
-- Une machine physique n'a qu'une inscription active ; un bien n'est suivi que par une machine.
CREATE UNIQUE INDEX ux_poste_materiel ON supervision.poste (entite_id, uuid_materiel) WHERE revoque_le IS NULL;
CREATE UNIQUE INDEX ux_poste_bien ON supervision.poste (bien_id) WHERE bien_id IS NOT NULL AND revoque_le IS NULL;
CREATE INDEX ix_poste_entite ON supervision.poste (entite_id, etat, dernier_releve_le DESC);

-- Historique court des relevés (90 jours, purgé par l'API).
CREATE TABLE supervision.releve (
    id        uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id uuid        NOT NULL REFERENCES referentiel.entite (id),
    poste_id  uuid        NOT NULL REFERENCES supervision.poste (id) ON DELETE CASCADE,
    recu_le   timestamptz NOT NULL DEFAULT now(),
    etat      text        NOT NULL CHECK (etat IN ('BON', 'ATTENTION', 'PANNE')),
    sante     jsonb       NOT NULL
);
CREATE INDEX ix_releve_poste ON supervision.releve (poste_id, recu_le DESC);
CREATE INDEX ix_releve_purge ON supervision.releve (recu_le);

-- Alertes : une par machine et par type tant qu'elle n'est pas résolue.
CREATE TABLE supervision.alerte (
    id                      uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id               uuid        NOT NULL REFERENCES referentiel.entite (id),
    poste_id                uuid        NOT NULL REFERENCES supervision.poste (id) ON DELETE CASCADE,
    bien_id                 uuid        REFERENCES patrimoine.bien (id),
    code                    text        NOT NULL CHECK (code IN ('DISQUE_DEFAILLANT', 'DISQUE_USE', 'DISQUE_PLEIN',
                                                                  'BATTERIE_USEE', 'SURCHAUFFE', 'PLANTAGES',
                                                                  'ARRETS_BRUTAUX', 'MEMOIRE_DEFAILLANTE')),
    niveau                  text        NOT NULL CHECK (niveau IN ('ATTENTION', 'PANNE')),
    message                 text        NOT NULL CHECK (char_length(message) <= 500),
    apparue_le              timestamptz NOT NULL DEFAULT now(),
    derniere_fois_le        timestamptz NOT NULL DEFAULT now(),
    resolue_le              timestamptz,
    demande_intervention_id uuid        REFERENCES maintenance.demande_intervention (id)
);
CREATE UNIQUE INDEX ux_alerte_ouverte ON supervision.alerte (poste_id, code) WHERE resolue_le IS NULL;
CREATE INDEX ix_alerte_entite ON supervision.alerte (entite_id, apparue_le DESC);

-- Présence d'une machine pendant un inventaire ouvert : compte le bien au rapprochement.
CREATE TABLE supervision.presence_campagne (
    campagne_id   uuid        NOT NULL REFERENCES inventaire.campagne (id),
    bien_id       uuid        NOT NULL REFERENCES patrimoine.bien (id),
    entite_id     uuid        NOT NULL REFERENCES referentiel.entite (id),
    poste_id      uuid        NOT NULL REFERENCES supervision.poste (id),
    premiere_fois timestamptz NOT NULL DEFAULT now(),
    derniere_fois timestamptz NOT NULL DEFAULT now(),
    adresse_ip    inet,
    PRIMARY KEY (campagne_id, bien_id)
);

DO $$
DECLARE
    t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['jeton_inscription', 'poste', 'releve', 'alerte', 'presence_campagne'] LOOP
        EXECUTE format('REVOKE ALL ON supervision.%I FROM PUBLIC', t);
        EXECUTE format('ALTER TABLE supervision.%I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format(
            'CREATE POLICY rls_entite ON supervision.%I FOR ALL TO sigp_app '
            'USING (entite_id = ANY (string_to_array(current_setting(''sigp.entites'', true), '','')::uuid[])) '
            'WITH CHECK (entite_id = ANY (string_to_array(current_setting(''sigp.entites'', true), '','')::uuid[]))',
            t);
        IF current_user <> 'sigp_migration' AND pg_has_role(current_user, 'sigp_migration', 'SET') THEN
            EXECUTE format('ALTER TABLE supervision.%I OWNER TO sigp_migration', t);
        END IF;
    END LOOP;
    IF current_user <> 'sigp_migration' AND pg_has_role(current_user, 'sigp_migration', 'SET') THEN
        ALTER SCHEMA supervision OWNER TO sigp_migration;
    END IF;
END $$;
GRANT SELECT, INSERT, UPDATE ON supervision.jeton_inscription, supervision.poste, supervision.alerte,
    supervision.presence_campagne TO sigp_app;
GRANT SELECT, INSERT, DELETE ON supervision.releve TO sigp_app;

-- Lectures avant de connaître l'entité : un seul jeton, ou une seule machine, par préfixe exact.
CREATE FUNCTION supervision.jeton_a_verifier(p_prefixe text)
RETURNS TABLE (id uuid, entite_id uuid, empreinte bytea, expire_le timestamptz, revoque_le timestamptz,
               entite_active boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
    SELECT j.id, j.entite_id, j.empreinte, j.expire_le, j.revoque_le, e.statut = 'ACTIF'
    FROM supervision.jeton_inscription j JOIN referentiel.entite e ON e.id = j.entite_id
    WHERE j.prefixe = p_prefixe AND p_prefixe ~ '^[a-z0-9]{12}$'
$$;

CREATE FUNCTION supervision.poste_a_verifier(p_prefixe text)
RETURNS TABLE (id uuid, entite_id uuid, empreinte bytea, revoque_le timestamptz, entite_active boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
    SELECT p.id, p.entite_id, p.empreinte, p.revoque_le, e.statut = 'ACTIF'
    FROM supervision.poste p JOIN referentiel.entite e ON e.id = p.entite_id
    WHERE p.prefixe = p_prefixe AND p_prefixe ~ '^[a-z0-9]{12}$'
$$;

REVOKE ALL ON FUNCTION supervision.jeton_a_verifier(text), supervision.poste_a_verifier(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION supervision.jeton_a_verifier(text), supervision.poste_a_verifier(text) TO sigp_app;
DO $$
BEGIN
    IF current_user <> 'sigp_migration' AND pg_has_role(current_user, 'sigp_migration', 'SET') THEN
        ALTER FUNCTION supervision.jeton_a_verifier(text) OWNER TO sigp_migration;
        ALTER FUNCTION supervision.poste_a_verifier(text) OWNER TO sigp_migration;
    END IF;
END $$;

-- Droits : lecture du parc suivi, gestion (jetons, rattachement, retrait d'une machine).
INSERT INTO identite.permission (numero, objet, action, libelle, portee, sensibilite, lot, cree_par)
VALUES
    ('166', 'agent-sigp', 'lire', 'Ordinateurs suivis par l’agent SIGP : état de santé et alertes', 'E',
     ARRAY[]::text[], 'L2', '00000000-0000-0000-0000-000000000000'),
    ('167', 'agent-sigp', 'gerer',
     'Agent SIGP : jetons d’installation, rattachement d’une machine à un bien, retrait d’une machine', 'E',
     ARRAY['S1']::text[], 'L2', '00000000-0000-0000-0000-000000000000')
ON CONFLICT (objet, action) DO NOTHING;

INSERT INTO identite.profil_permission (profil_id, permission_id, qualificatif, note, cree_par)
SELECT pr.id, pe.id, NULL, NULL, '00000000-0000-0000-0000-000000000000'::uuid
FROM (VALUES
    ('ADMIN_SYSTEME', '166'), ('ADMIN_FONCTIONNEL', '166'), ('DIRECTEUR_PATRIMOINE', '166'),
    ('GESTIONNAIRE_PATRIMOINE', '166'), ('RESPONSABLE_MAINTENANCE', '166'), ('AUDITEUR', '166'),
    ('SUPERVISEUR_INVENTAIRE', '166'),
    ('ADMIN_SYSTEME', '167'), ('ADMIN_FONCTIONNEL', '167'), ('GESTIONNAIRE_PATRIMOINE', '167')
) AS v (profil, numero)
JOIN identite.profil pr ON pr.code = v.profil
JOIN identite.permission pe ON pe.numero = v.numero
WHERE NOT EXISTS (
    SELECT 1 FROM identite.profil_permission x WHERE x.profil_id = pr.id AND x.permission_id = pe.id
);
