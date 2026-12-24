-- V086 — Clés d'accès à l'API (matrice n° 48) : un logiciel tiers (ERP, comptabilité, outil
-- décisionnel) se connecte à SIGP avec une clé donnée par l'organisation.
--
-- Règles de sécurité tenues par la base :
--   * la clé elle-même n'est jamais conservée : seulement son empreinte SHA-256 (32 octets) ;
--   * un identifiant public (préfixe) permet de la retrouver sans balayer la table ;
--   * durée de vie bornée à 366 jours, révocation définitive et tracée ;
--   * cloisonnement par entité (RLS) ; la seule lecture sans entité passe par une fonction
--     SECURITY DEFINER qui ne rend qu'une clé, à partir de son préfixe exact.
-- Table neuve seulement : pas de balayage des autres tables (application en marche en ligne).

CREATE TABLE identite.cle_api (
    id                      uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id               uuid        NOT NULL REFERENCES referentiel.entite (id),
    libelle                 text        NOT NULL CHECK (char_length(btrim(libelle)) BETWEEN 3 AND 80),
    prefixe                 text        NOT NULL UNIQUE CHECK (prefixe ~ '^[a-z0-9]{12}$'),
    empreinte               bytea       NOT NULL CHECK (octet_length(empreinte) = 32),
    permissions             text[]      NOT NULL CHECK (cardinality(permissions) BETWEEN 1 AND 120),
    adresses_autorisees     cidr[]      NOT NULL DEFAULT '{}' CHECK (cardinality(adresses_autorisees) <= 20),
    expire_le               timestamptz NOT NULL,
    cree_le                 timestamptz NOT NULL DEFAULT now(),
    cree_par                uuid        NOT NULL REFERENCES identite.utilisateur (id),
    revoquee_le             timestamptz,
    revoquee_par            uuid        REFERENCES identite.utilisateur (id),
    motif_revocation        text        CHECK (motif_revocation IS NULL OR char_length(motif_revocation) <= 300),
    derniere_utilisation_le timestamptz,
    derniere_adresse_ip     inet,
    nombre_utilisations     bigint      NOT NULL DEFAULT 0,
    CONSTRAINT ck_cle_api_duree CHECK (expire_le > cree_le AND expire_le <= cree_le + interval '366 days'),
    CONSTRAINT ck_cle_api_revocation CHECK ((revoquee_le IS NULL) = (revoquee_par IS NULL))
);
CREATE INDEX ix_cle_api_entite ON identite.cle_api (entite_id, cree_le DESC);
COMMENT ON TABLE identite.cle_api IS
    'Clés d''accès à l''API pour les logiciels tiers. Seule l''empreinte SHA-256 de la clé est gardée.';
COMMENT ON COLUMN identite.cle_api.prefixe IS
    'Identifiant public de la clé (12 caractères), visible dans la clé « sigp_<prefixe>_… ».';
COMMENT ON COLUMN identite.cle_api.permissions IS
    'Droits accordés à la clé ; à l''usage, limités en plus aux droits actuels de la personne qui l''a créée.';

REVOKE ALL ON identite.cle_api FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE ON identite.cle_api TO sigp_app;
ALTER TABLE identite.cle_api ENABLE ROW LEVEL SECURITY;
CREATE POLICY rls_entite ON identite.cle_api FOR ALL TO sigp_app
    USING (entite_id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[]))
    WITH CHECK (entite_id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[]));

DO $$
BEGIN
    IF current_user <> 'sigp_migration' AND pg_has_role(current_user, 'sigp_migration', 'SET') THEN
        ALTER TABLE identite.cle_api OWNER TO sigp_migration;
    END IF;
END $$;

-- Vérification d'une clé présentée : avant de connaître l'entité, l'API ne peut lire que la clé
-- dont elle a le préfixe exact (jamais la liste des clés des autres organisations).
CREATE FUNCTION identite.cle_api_a_verifier(p_prefixe text)
RETURNS TABLE (id uuid, entite_id uuid, libelle text, empreinte bytea, permissions text[],
               adresses_autorisees cidr[], expire_le timestamptz, revoquee_le timestamptz,
               createur_id uuid, identifiant_createur text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT c.id, c.entite_id, c.libelle, c.empreinte, c.permissions, c.adresses_autorisees,
           c.expire_le, c.revoquee_le, c.cree_par, u.identifiant_externe
    FROM identite.cle_api c
    JOIN identite.utilisateur u ON u.id = c.cree_par
    WHERE c.prefixe = p_prefixe AND p_prefixe ~ '^[a-z0-9]{12}$'
$$;
REVOKE ALL ON FUNCTION identite.cle_api_a_verifier(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION identite.cle_api_a_verifier(text) TO sigp_app;

DO $$
BEGIN
    IF current_user <> 'sigp_migration' AND pg_has_role(current_user, 'sigp_migration', 'SET') THEN
        ALTER FUNCTION identite.cle_api_a_verifier(text) OWNER TO sigp_migration;
    END IF;
END $$;

-- Droit de gérer les clés : administrateurs seulement. Rattaché au module « API et connecteur BI ».
INSERT INTO identite.permission (numero, objet, action, libelle, portee, sensibilite, lot, cree_par)
VALUES
    ('162', 'cle-api', 'gerer',
     'Créer et révoquer les clés d''accès à l''API des logiciels tiers', 'E',
     ARRAY['S1']::text[], 'L1', '00000000-0000-0000-0000-000000000000')
ON CONFLICT (objet, action) DO NOTHING;

INSERT INTO identite.profil_permission (profil_id, permission_id, qualificatif, note, cree_par)
SELECT pr.id, pe.id, NULL, NULL, '00000000-0000-0000-0000-000000000000'::uuid
FROM (VALUES ('ADMIN_SYSTEME', '162'), ('ADMIN_FONCTIONNEL', '162')) AS v (profil, numero)
JOIN identite.profil pr ON pr.code = v.profil
JOIN identite.permission pe ON pe.numero = v.numero
WHERE NOT EXISTS (
    SELECT 1 FROM identite.profil_permission x WHERE x.profil_id = pr.id AND x.permission_id = pe.id
);
