-- Agent SIGP, lot 2 : inventaire complet de chaque ordinateur (matériel, logiciels, sécurité) et
-- historique de ses changements. Les alertes couvrent désormais aussi l'état logiciel et la sécurité.

-- Dernier inventaire reçu de la machine (un par machine, remplacé à chaque envoi).
CREATE TABLE supervision.inventaire_poste (
    poste_id          uuid        PRIMARY KEY REFERENCES supervision.poste (id) ON DELETE CASCADE,
    entite_id         uuid        NOT NULL REFERENCES referentiel.entite (id),
    materiel          jsonb       NOT NULL,
    systeme           jsonb       NOT NULL,
    securite          jsonb       NOT NULL,
    logiciels         jsonb       NOT NULL,
    nombre_logiciels  integer     NOT NULL CHECK (nombre_logiciels >= 0),
    recu_le           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_inventaire_poste_entite ON supervision.inventaire_poste (entite_id);

-- Changements constatés d'un inventaire au suivant (pièce retirée, logiciel installé…).
CREATE TABLE supervision.changement_poste (
    id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id   uuid        NOT NULL REFERENCES referentiel.entite (id),
    poste_id    uuid        NOT NULL REFERENCES supervision.poste (id) ON DELETE CASCADE,
    detecte_le  timestamptz NOT NULL DEFAULT now(),
    categorie   text        NOT NULL CHECK (categorie IN ('PROCESSEUR', 'MEMOIRE', 'DISQUE', 'CARTE_MERE',
                                                          'CARTE_GRAPHIQUE', 'ECRAN', 'IMPRIMANTE', 'SYSTEME',
                                                          'LOGICIEL')),
    nature      text        NOT NULL CHECK (nature IN ('AJOUT', 'RETRAIT', 'MODIFICATION')),
    description text        NOT NULL CHECK (char_length(description) BETWEEN 1 AND 300)
);
CREATE INDEX ix_changement_poste ON supervision.changement_poste (poste_id, detecte_le DESC);
CREATE INDEX ix_changement_purge ON supervision.changement_poste (detecte_le);

DO $$
DECLARE
    t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['inventaire_poste', 'changement_poste'] LOOP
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
END $$;
GRANT SELECT, INSERT, UPDATE ON supervision.inventaire_poste TO sigp_app;
GRANT SELECT, INSERT, DELETE ON supervision.changement_poste TO sigp_app;

-- Nouvelles alertes : état logiciel, sécurité et matériel modifié.
ALTER TABLE supervision.alerte DROP CONSTRAINT alerte_code_check;
ALTER TABLE supervision.alerte ADD CONSTRAINT alerte_code_check CHECK (code IN (
    'DISQUE_DEFAILLANT', 'DISQUE_USE', 'DISQUE_PLEIN', 'BATTERIE_USEE', 'SURCHAUFFE', 'PLANTAGES',
    'ARRETS_BRUTAUX', 'MEMOIRE_DEFAILLANTE',
    'ANTIVIRUS_ABSENT', 'ANTIVIRUS_PERIME', 'PARE_FEU_INACTIF', 'WINDOWS_NON_ACTIVE',
    'MISES_A_JOUR_ABSENTES', 'SYSTEME_NON_SUIVI', 'MATERIEL_MODIFIE'));
