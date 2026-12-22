-- V082 — Assistant d'aide (IA) : compteur de questions par espace client, pour les quotas.
-- Aucune question ni réponse n'est enregistrée : seulement des nombres (questions posées, réponses
-- jugées utiles ou non), par client et par période (jour pour l'essai, mois sinon).
-- Table neuve seulement : pas de balayage des autres tables (application en marche en ligne).

CREATE TABLE saas.assistant_compteur (
    groupe_id   uuid    NOT NULL REFERENCES referentiel.groupe (id),
    -- « AAAA-MM-JJ » (essai, quota par jour) ou « AAAA-MM » (quota par mois).
    periode     text    NOT NULL CHECK (periode ~ '^\d{4}-\d{2}(-\d{2})?$'),
    questions   integer NOT NULL DEFAULT 0 CHECK (questions >= 0),
    utiles      integer NOT NULL DEFAULT 0 CHECK (utiles >= 0),
    inutiles    integer NOT NULL DEFAULT 0 CHECK (inutiles >= 0),
    modifie_le  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (groupe_id, periode)
);
COMMENT ON TABLE saas.assistant_compteur IS
    'Assistant d''aide : nombre de questions et d''avis par client et par période. Aucun contenu de conversation.';

REVOKE ALL ON saas.assistant_compteur FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE ON saas.assistant_compteur TO sigp_app;
ALTER TABLE saas.assistant_compteur ENABLE ROW LEVEL SECURITY;
-- Même règle que saas.abonnement : visible si une entité du groupe est dans le périmètre.
CREATE POLICY rls_entite ON saas.assistant_compteur
    USING (groupe_id IN (SELECT e.groupe_id FROM referentiel.entite e
                         WHERE e.id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[])))
    WITH CHECK (groupe_id IN (SELECT e.groupe_id FROM referentiel.entite e
                              WHERE e.id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[])));

DO $$
BEGIN
    IF current_user <> 'sigp_migration' AND pg_has_role(current_user, 'sigp_migration', 'SET') THEN
        ALTER TABLE saas.assistant_compteur OWNER TO sigp_migration;
    END IF;
END $$;
