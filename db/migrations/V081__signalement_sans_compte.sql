-- V081 — Signalement sans compte : pannes, problèmes et suggestions envoyés par les agents.
-- N'importe quel agent scanne l'étiquette d'un bien (ou l'affiche d'un service) et signale un problème
-- ou fait une suggestion, sans compte. Le QR des étiquettes porte un lien vers l'application mobile
-- contenant une clé aléatoire propre au bien (jamais le code seul, qui se devine) ; l'affiche du service
-- porte la clé de l'organisation. Les pannes deviennent des demandes d'intervention (maintenance) ;
-- les suggestions arrivent dans la boîte à suggestions (administrateur, gestionnaire).

-- Clés publiques (32 caractères hexadécimaux, 122 bits aléatoires) : posées sur chaque bien existant et
-- automatiquement sur chaque nouveau bien.
-- Verrous pris d'un seul coup, dans un ordre fixe, avant toute modification (pas d'interblocage avec
-- l'application en marche).
LOCK TABLE referentiel.entite, patrimoine.bien, maintenance.demande_intervention IN ACCESS EXCLUSIVE MODE;

ALTER TABLE patrimoine.bien
    ADD COLUMN jeton_public text NOT NULL DEFAULT replace(gen_random_uuid()::text, '-', '');
CREATE UNIQUE INDEX ux_bien_jeton_public ON patrimoine.bien (jeton_public);

ALTER TABLE referentiel.entite
    ADD COLUMN jeton_public text NOT NULL DEFAULT replace(gen_random_uuid()::text, '-', ''),
    ADD COLUMN signalement_public_actif boolean NOT NULL DEFAULT true;
CREATE UNIQUE INDEX ux_entite_jeton_public ON referentiel.entite (jeton_public);

CREATE TABLE maintenance.signalement_agent (
    id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id               uuid NOT NULL REFERENCES referentiel.entite (id),
    numero                  text NOT NULL,
    nature                  text NOT NULL
                            CHECK (nature IN ('PANNE', 'CASSE', 'VOL', 'DANGER', 'AUTRE', 'SUGGESTION')),
    bien_id                 uuid REFERENCES patrimoine.bien (id),
    description             text NOT NULL CHECK (char_length(description) BETWEEN 3 AND 2000),
    urgence                 text NOT NULL DEFAULT 'NORMALE' CHECK (urgence IN ('NORMALE', 'HAUTE')),
    nom_declarant           text CHECK (char_length(nom_declarant) <= 120),
    contact_declarant       text CHECK (char_length(contact_declarant) <= 160),
    -- Suivi des suggestions (les problèmes suivent leur demande d'intervention).
    statut                  text NOT NULL DEFAULT 'RECU' CHECK (statut IN ('RECU', 'LU', 'RETENU', 'CLASSE')),
    demande_intervention_id uuid REFERENCES maintenance.demande_intervention (id),
    photo_document_id       uuid,
    -- Empreinte SHA-256 du code de suivi remis au déclarant (le code lui-même n'est jamais stocké).
    empreinte_suivi         char(64) NOT NULL UNIQUE,
    cree_le                 timestamptz NOT NULL DEFAULT now(),
    cree_par                uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000',
    modifie_le              timestamptz,
    modifie_par             uuid,
    version                 integer NOT NULL DEFAULT 1,
    CONSTRAINT ck_signalement_bien CHECK (nature = 'SUGGESTION' OR bien_id IS NOT NULL)
);
COMMENT ON TABLE maintenance.signalement_agent IS
    'Pannes, problèmes et suggestions envoyés sans compte en scannant une étiquette ou l''affiche d''un service.';
CREATE UNIQUE INDEX ux_signalement_agent_numero ON maintenance.signalement_agent (entite_id, numero);
CREATE INDEX ix_signalement_agent_entite ON maintenance.signalement_agent (entite_id, cree_le DESC);
CREATE INDEX ix_signalement_agent_bien ON maintenance.signalement_agent (bien_id, cree_le DESC);

-- Les photos de signalement sont des documents rattachés au signalement.
ALTER TABLE maintenance.demande_intervention
    ADD COLUMN signalement_id uuid REFERENCES maintenance.signalement_agent (id);

-- Cible d'un QR (bien ou organisation) : seule lecture permise sans compte, réduite au strict
-- nécessaire (nom du bien, code, organisation). Ni valeur, ni détenteur, ni historique.
CREATE FUNCTION maintenance.signalement_cible(p_jeton text)
RETURNS TABLE (entite_id uuid, organisation text, actif boolean, jeton_organisation text, bien_id uuid,
               code_bien text, libelle_bien text, en_service boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT e.id, e.raison_sociale, e.signalement_public_actif, e.jeton_public, b.id, b.code_bien, b.libelle,
           b.statut NOT IN ('SORTI', 'REFORME')
    FROM patrimoine.bien b
    JOIN referentiel.entite e ON e.id = b.entite_id
    WHERE b.jeton_public = p_jeton
    UNION ALL
    SELECT e.id, e.raison_sociale, e.signalement_public_actif, e.jeton_public, NULL, NULL, NULL, NULL
    FROM referentiel.entite e
    WHERE e.jeton_public = p_jeton
    LIMIT 1
$$;
REVOKE ALL ON FUNCTION maintenance.signalement_cible(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION maintenance.signalement_cible(text) TO sigp_app;

-- Suivi par le déclarant (« Mes signalements ») à partir des empreintes de ses codes de suivi.
CREATE FUNCTION maintenance.signalement_suivi(p_empreintes text[])
RETURNS TABLE (empreinte text, numero text, nature text, etat text, cree_le timestamptz,
               libelle_bien text, organisation text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT s.empreinte_suivi::text, s.numero, s.nature,
           CASE
               WHEN s.nature = 'SUGGESTION' THEN s.statut
               WHEN di.statut IN ('REJETEE', 'ANNULEE') THEN 'REJETE'
               WHEN di.statut = 'CONVERTIE' AND ot.statut = 'CLOTURE' THEN 'TRAITE'
               WHEN di.statut = 'CONVERTIE' AND ot.statut IN ('ANNULE', 'REJETE') THEN 'REJETE'
               WHEN di.statut = 'CONVERTIE' THEN 'PRIS_EN_CHARGE'
               ELSE 'RECU'
           END,
           s.cree_le, b.libelle, e.raison_sociale
    FROM maintenance.signalement_agent s
    JOIN referentiel.entite e ON e.id = s.entite_id
    LEFT JOIN patrimoine.bien b ON b.id = s.bien_id
    LEFT JOIN maintenance.demande_intervention di ON di.id = s.demande_intervention_id
    LEFT JOIN maintenance.ordre_travail ot ON ot.id = di.ordre_travail_id
    WHERE s.empreinte_suivi = ANY (p_empreintes)
    ORDER BY s.cree_le DESC
    LIMIT 100
$$;
REVOKE ALL ON FUNCTION maintenance.signalement_suivi(text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION maintenance.signalement_suivi(text[]) TO sigp_app;

-- Droits : lire et traiter les signalements des agents (administrateur, gestionnaire, maintenance).
INSERT INTO identite.permission (numero, objet, action, libelle, portee, sensibilite, lot, cree_par)
VALUES
    ('160', 'signalement-agent', 'lire', 'Signalements et suggestions des agents (lecture)', 'E',
     ARRAY[]::text[], 'L1', '00000000-0000-0000-0000-000000000000'),
    ('161', 'signalement-agent', 'traiter',
     'Traiter les suggestions, régler le signalement sans compte et imprimer l''affiche', 'E',
     ARRAY[]::text[], 'L1', '00000000-0000-0000-0000-000000000000')
ON CONFLICT (objet, action) DO NOTHING;

INSERT INTO identite.profil_permission (profil_id, permission_id, qualificatif, note, cree_par)
SELECT pr.id, pe.id, NULL, NULL, '00000000-0000-0000-0000-000000000000'::uuid
FROM (VALUES
    ('ADMIN_SYSTEME', '160'), ('ADMIN_SYSTEME', '161'),
    ('ADMIN_FONCTIONNEL', '160'), ('ADMIN_FONCTIONNEL', '161'),
    ('DIRECTEUR_PATRIMOINE', '160'), ('DIRECTEUR_PATRIMOINE', '161'),
    ('GESTIONNAIRE_PATRIMOINE', '160'), ('GESTIONNAIRE_PATRIMOINE', '161'),
    ('RESPONSABLE_MAINTENANCE', '160')
) AS v (profil, numero)
JOIN identite.profil pr ON pr.code = v.profil
JOIN identite.permission pe ON pe.numero = v.numero
WHERE NOT EXISTS (
    SELECT 1 FROM identite.profil_permission x WHERE x.profil_id = pr.id AND x.permission_id = pe.id
);

-- Droits et cloisonnement de la seule nouvelle table (même règle que socle.appliquer_securite, sans
-- reprendre toutes les tables : en ligne, ce balayage se bloquait contre l'application en marche).
REVOKE ALL ON maintenance.signalement_agent FROM PUBLIC, sigp_app, sigp_lecture_bi;
GRANT SELECT, INSERT, UPDATE, DELETE ON maintenance.signalement_agent TO sigp_app;
ALTER TABLE maintenance.signalement_agent ENABLE ROW LEVEL SECURITY;
CREATE POLICY rls_entite ON maintenance.signalement_agent FOR ALL TO sigp_app
    USING (entite_id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[]))
    WITH CHECK (entite_id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[]));

DO $$
BEGIN
    IF current_user <> 'sigp_migration' AND pg_has_role(current_user, 'sigp_migration', 'SET') THEN
        ALTER TABLE maintenance.signalement_agent OWNER TO sigp_migration;
    END IF;
END $$;
