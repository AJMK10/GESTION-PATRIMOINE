-- V087 — Passation de service entre comptables-matières (EF-PUB-02, RG-CMAT-03, matrice n° 40).
--
-- Le comptable-matières répond personnellement des biens dont il a la garde. Quand il quitte son
-- poste, il les remet à son successeur : inventaire contradictoire, réserves de l'entrant, PV signé
-- des deux et approuvé par l'autorité. À la date de la passation, la responsabilité change de main.
-- Tables neuves seulement : pas de balayage des autres tables (application en marche en ligne).

-- Mandats successifs du comptable-matières d'une entité (RG-CMAT-03 : prise et cessation de fonction).
CREATE TABLE inventaire.comptable_matieres (
    id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id           uuid        NOT NULL REFERENCES referentiel.entite (id),
    agent_id            uuid        NOT NULL REFERENCES referentiel.agent (id),
    date_prise_fonction date        NOT NULL,
    date_cessation      date,
    acte_nomination     text        CHECK (acte_nomination IS NULL OR char_length(acte_nomination) <= 200),
    origine             text        NOT NULL CHECK (origine IN ('INSTALLATION', 'PASSATION')),
    passation_id        uuid,
    motif_cessation     text        CHECK (motif_cessation IS NULL OR char_length(motif_cessation) <= 300),
    cree_le             timestamptz NOT NULL DEFAULT now(),
    cree_par            uuid        NOT NULL,
    modifie_le          timestamptz,
    modifie_par         uuid,
    CONSTRAINT ck_comptable_matieres_dates CHECK (date_cessation IS NULL OR date_cessation >= date_prise_fonction),
    CONSTRAINT ck_comptable_matieres_origine CHECK ((origine = 'PASSATION') = (passation_id IS NOT NULL))
);
-- Un seul comptable-matières en poste par entité.
CREATE UNIQUE INDEX ux_comptable_matieres_en_poste ON inventaire.comptable_matieres (entite_id)
    WHERE date_cessation IS NULL;
CREATE INDEX ix_comptable_matieres_entite ON inventaire.comptable_matieres (entite_id, date_prise_fonction);
COMMENT ON TABLE inventaire.comptable_matieres IS
    'Mandats successifs du comptable-matières de l''entité (RG-CMAT-03).';

CREATE TABLE inventaire.passation_service (
    id                        uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id                 uuid        NOT NULL REFERENCES referentiel.entite (id),
    numero                    text        NOT NULL,
    sortant_id                uuid        NOT NULL REFERENCES inventaire.comptable_matieres (id),
    entrant_agent_id          uuid        NOT NULL REFERENCES referentiel.agent (id),
    acte_nomination_entrant   text        CHECK (acte_nomination_entrant IS NULL OR char_length(acte_nomination_entrant) <= 200),
    date_passation            date        NOT NULL,
    campagne_id               uuid        NOT NULL UNIQUE REFERENCES inventaire.campagne (id),
    statut                    text        NOT NULL DEFAULT 'INVENTAIRE'
                              CHECK (statut IN ('INVENTAIRE', 'A_SIGNER', 'APPROUVEE', 'ANNULEE')),
    observations              text        CHECK (observations IS NULL OR char_length(observations) <= 2000),
    bilan                     jsonb,
    bilan_etabli_le           timestamptz,
    bilan_etabli_par          uuid,
    signature_sortant_le      timestamptz,
    signature_sortant_mode    text        CHECK (signature_sortant_mode IN ('COMPTE', 'PAPIER')),
    signature_sortant_par     uuid,
    signature_entrant_le      timestamptz,
    signature_entrant_mode    text        CHECK (signature_entrant_mode IN ('COMPTE', 'PAPIER')),
    signature_entrant_par     uuid,
    reference_papier          text        CHECK (reference_papier IS NULL OR char_length(reference_papier) <= 200),
    approuve_le               timestamptz,
    approuve_par              uuid,
    pv_html                   text,
    pv_empreinte              char(64),
    pv_document_id            uuid,
    motif_annulation          text        CHECK (motif_annulation IS NULL OR char_length(motif_annulation) <= 300),
    cree_le                   timestamptz NOT NULL DEFAULT now(),
    cree_par                  uuid        NOT NULL,
    modifie_le                timestamptz,
    modifie_par               uuid,
    version                   integer     NOT NULL DEFAULT 1,
    CONSTRAINT ux_passation_numero UNIQUE (entite_id, numero),
    CONSTRAINT ck_passation_bilan CHECK (statut IN ('INVENTAIRE', 'ANNULEE') OR bilan IS NOT NULL),
    CONSTRAINT ck_passation_approuvee CHECK (
        statut <> 'APPROUVEE'
        OR (approuve_par IS NOT NULL AND signature_sortant_le IS NOT NULL AND signature_entrant_le IS NOT NULL
            AND pv_html IS NOT NULL AND pv_empreinte IS NOT NULL)),
    CONSTRAINT ck_passation_annulee CHECK ((statut = 'ANNULEE') = (motif_annulation IS NOT NULL)),
    -- L'approbateur n'est ni le sortant ni l'entrant (séparation des tâches).
    CONSTRAINT ck_passation_approbateur CHECK (
        approuve_par IS NULL
        OR (approuve_par IS DISTINCT FROM signature_sortant_par AND approuve_par IS DISTINCT FROM signature_entrant_par))
);
-- Une seule passation en cours à la fois par entité.
CREATE UNIQUE INDEX ux_passation_en_cours ON inventaire.passation_service (entite_id)
    WHERE statut IN ('INVENTAIRE', 'A_SIGNER');
ALTER TABLE inventaire.comptable_matieres
    ADD CONSTRAINT fk_comptable_matieres_passation
    FOREIGN KEY (passation_id) REFERENCES inventaire.passation_service (id);
COMMENT ON TABLE inventaire.passation_service IS
    'Passation de service entre comptables-matières : inventaire contradictoire, réserves, PV signé et approuvé (EF-PUB-02).';

-- Réserves formulées sur le PV (par l'entrant le plus souvent) : l'entrant ne répond pas de ces points.
CREATE TABLE inventaire.reserve_passation (
    id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id     uuid        NOT NULL REFERENCES referentiel.entite (id),
    passation_id  uuid        NOT NULL REFERENCES inventaire.passation_service (id) ON DELETE CASCADE,
    formulee_par  text        NOT NULL CHECK (formulee_par IN ('ENTRANT', 'SORTANT')),
    nature        text        NOT NULL CHECK (nature IN ('MANQUANT', 'DETERIORE', 'NON_INSCRIT', 'DOCUMENT_MANQUANT', 'AUTRE')),
    bien_id       uuid        REFERENCES patrimoine.bien (id),
    description   text        NOT NULL CHECK (char_length(btrim(description)) BETWEEN 3 AND 1000),
    cree_le       timestamptz NOT NULL DEFAULT now(),
    cree_par      uuid        NOT NULL
);
CREATE INDEX ix_reserve_passation ON inventaire.reserve_passation (passation_id);

-- Droits et cloisonnement des seules nouvelles tables.
DO $$
DECLARE
    t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['comptable_matieres', 'passation_service', 'reserve_passation'] LOOP
        EXECUTE format('REVOKE ALL ON inventaire.%I FROM PUBLIC', t);
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON inventaire.%I TO sigp_app', t);
        EXECUTE format('ALTER TABLE inventaire.%I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format(
            'CREATE POLICY rls_entite ON inventaire.%I FOR ALL TO sigp_app '
            'USING (entite_id = ANY (string_to_array(current_setting(''sigp.entites'', true), '','')::uuid[])) '
            'WITH CHECK (entite_id = ANY (string_to_array(current_setting(''sigp.entites'', true), '','')::uuid[]))',
            t);
        IF current_user <> 'sigp_migration' AND pg_has_role(current_user, 'sigp_migration', 'SET') THEN
            EXECUTE format('ALTER TABLE inventaire.%I OWNER TO sigp_migration', t);
        END IF;
    END LOOP;
END $$;

-- Droits : lire, préparer (comptable-matières, gestionnaire), approuver (autorité hiérarchique).
INSERT INTO identite.permission (numero, objet, action, libelle, portee, sensibilite, lot, cree_par)
VALUES
    ('163', 'passation', 'lire', 'Comptable-matières en poste et passations de service (lecture)', 'E',
     ARRAY[]::text[], 'L2', '00000000-0000-0000-0000-000000000000'),
    ('164', 'passation', 'gerer',
     'Préparer une passation de service : inventaire contradictoire, bilan, réserves, signature papier', 'E',
     ARRAY['S1']::text[], 'L2', '00000000-0000-0000-0000-000000000000'),
    ('165', 'passation', 'valider',
     'Approuver une passation de service ; installer ou faire cesser un comptable-matières', 'E',
     ARRAY['S1']::text[], 'L2', '00000000-0000-0000-0000-000000000000')
ON CONFLICT (objet, action) DO NOTHING;

INSERT INTO identite.profil_permission (profil_id, permission_id, qualificatif, note, cree_par)
SELECT pr.id, pe.id, NULL, NULL, '00000000-0000-0000-0000-000000000000'::uuid
FROM (VALUES
    ('ADMIN_SYSTEME', '163'), ('ADMIN_FONCTIONNEL', '163'), ('DIRECTEUR_PATRIMOINE', '163'),
    ('GESTIONNAIRE_PATRIMOINE', '163'), ('DIRECTEUR_FINANCIER', '163'), ('DIRECTION', '163'),
    ('AUDITEUR', '163'), ('COMPTABLE', '163'),
    ('ADMIN_FONCTIONNEL', '164'), ('DIRECTEUR_PATRIMOINE', '164'), ('GESTIONNAIRE_PATRIMOINE', '164'),
    ('DIRECTION', '165'), ('DIRECTEUR_PATRIMOINE', '165'), ('DIRECTEUR_FINANCIER', '165')
) AS v (profil, numero)
JOIN identite.profil pr ON pr.code = v.profil
JOIN identite.permission pe ON pe.numero = v.numero
WHERE NOT EXISTS (
    SELECT 1 FROM identite.profil_permission x WHERE x.profil_id = pr.id AND x.permission_id = pe.id
);
