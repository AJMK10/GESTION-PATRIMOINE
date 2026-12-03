-- =============================================================================
-- SIGP — V011 : audit (journal chaîné), numérotation, outbox, idempotence, imports
-- Exigences : EF-ADM-05, ENF-SEC-04, ENF-ARC-06, ENF-DON-02, ENF-DON-04, EF-REF-07, ENF-PERF-03 ;
-- règles RG-DATA-01, RG-T03, RG-T07, RG-T09 ; décisions D-06, Q-26, Q-44, Q-53, Q-81, Q-83, Q-88
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Journal d'audit : append-only, chaîné par empreinte, partitionné par année
-- -----------------------------------------------------------------------------
CREATE SEQUENCE audit.journal_audit_id_seq AS bigint;

CREATE TABLE audit.journal_audit (
    id               bigint NOT NULL DEFAULT nextval('audit.journal_audit_id_seq'),
    horodatage       timestamptz NOT NULL DEFAULT clock_timestamp(),
    entite_id        uuid NOT NULL,
    utilisateur_id   uuid NOT NULL,
    agit_pour_id     uuid,
    profil_code      text,
    action           text NOT NULL,
    objet_type       text NOT NULL,
    objet_id         text NOT NULL,
    valeur_avant     jsonb,
    valeur_apres     jsonb,
    motif            text,
    adresse_ip       inet,
    poste            text,
    correlation_id   uuid,
    hash_precedent   char(64) NOT NULL,
    hash             char(64) NOT NULL,
    PRIMARY KEY (id, horodatage)
) PARTITION BY RANGE (horodatage);

ALTER SEQUENCE audit.journal_audit_id_seq OWNED BY audit.journal_audit.id;

SELECT socle.creer_partition_annuelle('audit.journal_audit', 2026);
SELECT socle.creer_partition_annuelle('audit.journal_audit', 2027);
CREATE TABLE audit.journal_audit_defaut PARTITION OF audit.journal_audit DEFAULT;

CREATE INDEX ix_journal_audit_objet ON audit.journal_audit (objet_type, objet_id, horodatage);
CREATE INDEX ix_journal_audit_utilisateur ON audit.journal_audit (utilisateur_id, horodatage);
CREATE INDEX ix_journal_audit_entite ON audit.journal_audit (entite_id, horodatage);
CREATE INDEX ix_journal_audit_action ON audit.journal_audit (action, horodatage);

COMMENT ON TABLE audit.journal_audit IS 'Piste d''audit inaltérable (CDC §16, F-ADM-10, ENF-SEC-04, RG-T03, RG-DATA-01) : qui, quoi, quand, avant / après, motif, poste. Insertion seule (REVOKE UPDATE / DELETE / TRUNCATE + triggers). Chaînage par empreinte SHA-256 par entité (Q-81) vérifiable par audit.verifier_chaine. Horodatage serveur (ENF-ARC-06). Partitionné par année d''horodatage, conservation 10 ans minimum (ENF-DON-04, Q-26). entite_id nil = événement plate-forme.';

-- Tête de chaîne par entité : verrou de ligne pour sérialiser le chaînage
CREATE TABLE audit.tete_chaine (
    entite_id        uuid PRIMARY KEY,
    dernier_id       bigint NOT NULL,
    dernier_hash     char(64) NOT NULL,
    mis_a_jour_le    timestamptz NOT NULL DEFAULT clock_timestamp()
);
COMMENT ON TABLE audit.tete_chaine IS 'Dernière empreinte de la chaîne d''audit par entité ; verrouillée (SELECT FOR UPDATE) à chaque insertion pour éviter les bifurcations de chaîne (Q-81). Table technique, sans RLS, accessible uniquement par la fonction de chaînage.';

CREATE OR REPLACE FUNCTION audit.calculer_hash(
    p_hash_precedent text, p_id bigint, p_entite uuid, p_horodatage timestamptz, p_utilisateur uuid,
    p_action text, p_objet_type text, p_objet_id text, p_avant jsonb, p_apres jsonb, p_motif text)
RETURNS char(64)
LANGUAGE sql STABLE PARALLEL SAFE
AS $$
    SELECT encode(public.digest(convert_to(concat_ws('|',
        p_hash_precedent, p_id::text, p_entite::text,
        to_char(p_horodatage AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
        p_utilisateur::text, p_action, p_objet_type, p_objet_id,
        coalesce(p_avant::text, ''), coalesce(p_apres::text, ''), coalesce(p_motif, '')), 'UTF8'), 'sha256'), 'hex')::char(64)
$$;
COMMENT ON FUNCTION audit.calculer_hash(text, bigint, uuid, timestamptz, uuid, text, text, text, jsonb, jsonb, text) IS 'Empreinte SHA-256 d''une entrée d''audit chaînée à la précédente (Q-81).';

CREATE OR REPLACE FUNCTION audit.tg_chainer_journal()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_precedent char(64);
BEGIN
    NEW.horodatage := clock_timestamp();
    INSERT INTO audit.tete_chaine (entite_id, dernier_id, dernier_hash)
    VALUES (NEW.entite_id, 0, repeat('0', 64))
    ON CONFLICT (entite_id) DO NOTHING;

    SELECT dernier_hash INTO v_precedent
    FROM audit.tete_chaine WHERE entite_id = NEW.entite_id
    FOR UPDATE;

    NEW.hash_precedent := v_precedent;
    NEW.hash := audit.calculer_hash(v_precedent, NEW.id, NEW.entite_id, NEW.horodatage, NEW.utilisateur_id,
                                    NEW.action, NEW.objet_type, NEW.objet_id, NEW.valeur_avant, NEW.valeur_apres, NEW.motif);

    UPDATE audit.tete_chaine
    SET dernier_id = NEW.id, dernier_hash = NEW.hash, mis_a_jour_le = clock_timestamp()
    WHERE entite_id = NEW.entite_id;
    RETURN NEW;
END $$;
COMMENT ON FUNCTION audit.tg_chainer_journal() IS 'Calcule hash_precedent et hash à l''insertion (horodatage imposé par la base) ; la valeur fournie par l''application est ignorée.';

CREATE TRIGGER tg_journal_audit_chainage
    BEFORE INSERT ON audit.journal_audit
    FOR EACH ROW EXECUTE FUNCTION audit.tg_chainer_journal();
CREATE TRIGGER tg_journal_audit_insertion_seule
    BEFORE UPDATE OR DELETE ON audit.journal_audit
    FOR EACH ROW EXECUTE FUNCTION socle.tg_interdire_modification();
CREATE TRIGGER tg_journal_audit_truncate
    BEFORE TRUNCATE ON audit.journal_audit
    FOR EACH STATEMENT EXECUTE FUNCTION socle.tg_interdire_modification();

CREATE OR REPLACE FUNCTION audit.verifier_chaine(p_entite uuid, p_depuis timestamptz DEFAULT '-infinity')
RETURNS TABLE (id bigint, horodatage timestamptz, anomalie text)
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
    r          record;
    v_attendu  char(64) := NULL;
BEGIN
    FOR r IN
        SELECT j.* FROM audit.journal_audit j
        WHERE j.entite_id = p_entite AND j.horodatage >= p_depuis
        ORDER BY j.horodatage, j.id
    LOOP
        IF v_attendu IS NOT NULL AND r.hash_precedent <> v_attendu THEN
            id := r.id; horodatage := r.horodatage; anomalie := 'CHAINE_ROMPUE'; RETURN NEXT;
        END IF;
        IF r.hash <> audit.calculer_hash(r.hash_precedent, r.id, r.entite_id, r.horodatage, r.utilisateur_id, r.action,
                                         r.objet_type, r.objet_id, r.valeur_avant, r.valeur_apres, r.motif) THEN
            id := r.id; horodatage := r.horodatage; anomalie := 'EMPREINTE_INVALIDE'; RETURN NEXT;
        END IF;
        v_attendu := r.hash;
    END LOOP;
END $$;
COMMENT ON FUNCTION audit.verifier_chaine(uuid, timestamptz) IS 'Contrôle d''intégrité du journal d''audit d''une entité (ENF-SEC-04, Q-81) : renvoie les entrées dont la chaîne est rompue ou l''empreinte invalide. Résultat vide = journal intègre.';

CREATE TABLE audit.journal_connexion (
    id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    horodatage       timestamptz NOT NULL DEFAULT clock_timestamp(),
    utilisateur_id   uuid,
    identifiant_saisi text,
    evenement        text NOT NULL CHECK (evenement IN ('CONNEXION', 'ECHEC_CONNEXION', 'DECONNEXION', 'VERROUILLAGE', 'MFA_ECHEC',
                                                       'CHANGEMENT_ENTITE', 'EXPIRATION_SESSION')),
    entite_id        uuid,
    adresse_ip       inet,
    agent_utilisateur text,
    details          jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX ix_journal_connexion_utilisateur ON audit.journal_connexion (utilisateur_id, horodatage);
CREATE TRIGGER tg_journal_connexion_insertion_seule
    BEFORE UPDATE OR DELETE ON audit.journal_connexion
    FOR EACH ROW EXECUTE FUNCTION socle.tg_interdire_modification();
COMMENT ON TABLE audit.journal_connexion IS 'Journal des connexions, échecs et verrouillages (F-ADM-10, EF-ADM-05, RG-ADM-02). Insertion seule.';

CREATE TABLE audit.journal_traitement (
    id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    entite_id        uuid NOT NULL,
    type_traitement  text NOT NULL,
    reference_id     uuid NOT NULL,
    etape            text NOT NULL CHECK (etape IN ('DEBUT', 'FIN')),
    resultat         text CHECK (resultat IN ('SUCCES', 'ECHEC', 'PARTIEL')),
    lance_par        uuid NOT NULL,
    horodatage       timestamptz NOT NULL DEFAULT clock_timestamp(),
    details          jsonb NOT NULL DEFAULT '{}'::jsonb,
    CONSTRAINT ck_journal_traitement_fin CHECK ((etape = 'FIN') = (resultat IS NOT NULL))
);
CREATE INDEX ix_journal_traitement ON audit.journal_traitement (entite_id, type_traitement, horodatage);
CREATE INDEX ix_journal_traitement_reference ON audit.journal_traitement (reference_id);
CREATE TRIGGER tg_journal_traitement_insertion_seule
    BEFORE UPDATE OR DELETE ON audit.journal_traitement
    FOR EACH ROW EXECUTE FUNCTION socle.tg_interdire_modification();
COMMENT ON TABLE audit.journal_traitement IS 'Journal des traitements de masse (dotations, imports, clôtures, purges) (F-ADM-10, EF-ADM-05) : une ligne DEBUT puis une ligne FIN avec résultat, par traitement (reference_id). Insertion seule.';

CREATE TABLE audit.journal_echange (
    id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    entite_id        uuid,
    sens             text NOT NULL CHECK (sens IN ('ENTRANT', 'SORTANT')),
    partenaire       text NOT NULL,
    operation        text NOT NULL,
    cle_idempotence  text,
    statut_http      smallint,
    resultat         text NOT NULL CHECK (resultat IN ('SUCCES', 'ECHEC', 'REJOUE')),
    empreinte_charge char(64),
    horodatage       timestamptz NOT NULL DEFAULT clock_timestamp(),
    details          jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX ix_journal_echange ON audit.journal_echange (partenaire, horodatage);
CREATE TRIGGER tg_journal_echange_insertion_seule
    BEFORE UPDATE OR DELETE ON audit.journal_echange
    FOR EACH ROW EXECUTE FUNCTION socle.tg_interdire_modification();
COMMENT ON TABLE audit.journal_echange IS 'Journal des échanges avec les systèmes externes (ERP, annuaire, SMS) (F-ADM-10, EF-ADM-05, dossier d''architecture §6.4). Insertion seule.';

-- -----------------------------------------------------------------------------
-- Numérotation sans trou (RG-T07)
-- -----------------------------------------------------------------------------
CREATE TABLE socle.sequence_numerotation (
    entite_id        uuid NOT NULL REFERENCES referentiel.entite (id),
    type_numero      text NOT NULL,
    cle_periode      text NOT NULL DEFAULT '',
    dernier_numero   bigint NOT NULL DEFAULT 0 CHECK (dernier_numero >= 0),
    modifie_le       timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (entite_id, type_numero, cle_periode)
);
COMMENT ON TABLE socle.sequence_numerotation IS 'Compteurs de numérotation par entité, type de pièce / code et période (RG-T07, RG-ADM-04). Incrément sous verrou de ligne dans la transaction de validation : un numéro n''est consommé que si la validation est validée (aucun trou, pas de séquence PostgreSQL).';

CREATE OR REPLACE FUNCTION socle.prochain_numero(p_entite uuid, p_type text, p_cle text DEFAULT '')
RETURNS bigint
LANGUAGE sql
VOLATILE
AS $$
    INSERT INTO socle.sequence_numerotation AS s (entite_id, type_numero, cle_periode, dernier_numero)
    VALUES (p_entite, p_type, coalesce(p_cle, ''), 1)
    ON CONFLICT (entite_id, type_numero, cle_periode)
    DO UPDATE SET dernier_numero = s.dernier_numero + 1, modifie_le = now()
    RETURNING dernier_numero
$$;
COMMENT ON FUNCTION socle.prochain_numero(uuid, text, text) IS 'Réserve le numéro suivant sans trou (verrou de ligne jusqu''à la fin de la transaction appelante). Ex. : prochain_numero(entite, ''PV_RECEPTION'', ''2026'').';

-- -----------------------------------------------------------------------------
-- Outbox transactionnelle, idempotence des consommateurs et des appels HTTP (D-06)
-- -----------------------------------------------------------------------------
CREATE TABLE socle.outbox_evenement (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id        uuid NOT NULL REFERENCES referentiel.entite (id),
    type_evenement   text NOT NULL,
    version_schema   smallint NOT NULL DEFAULT 1,
    agregat_type     text NOT NULL,
    agregat_id       uuid NOT NULL,
    charge_utile     jsonb NOT NULL,
    correlation_id   uuid,
    survenu_le       timestamptz NOT NULL DEFAULT clock_timestamp(),
    publie_le        timestamptz,
    tentatives       integer NOT NULL DEFAULT 0 CHECK (tentatives >= 0),
    derniere_erreur  text,
    statut           text NOT NULL DEFAULT 'A_PUBLIER' CHECK (statut IN ('A_PUBLIER', 'PUBLIE', 'EN_ERREUR'))
);
CREATE INDEX ix_outbox_a_publier ON socle.outbox_evenement (survenu_le) WHERE statut <> 'PUBLIE';
CREATE INDEX ix_outbox_agregat ON socle.outbox_evenement (agregat_type, agregat_id, survenu_le);
COMMENT ON TABLE socle.outbox_evenement IS 'Événements métier écrits dans la même transaction que la modification (patron outbox, D-06) puis publiés par un relais (SELECT ... FOR UPDATE SKIP LOCKED). Contrat : identifiant, type, version de schéma, entité, agrégat, charge utile.';

CREATE TABLE socle.evenement_traite (
    consommateur     text NOT NULL,
    evenement_id     uuid NOT NULL,
    traite_le        timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (consommateur, evenement_id)
);
COMMENT ON TABLE socle.evenement_traite IS 'Idempotence des consommateurs d''événements : un événement n''est traité qu''une fois par consommateur (livraison au moins une fois, D-06).';

CREATE TABLE socle.cle_idempotence (
    cle              text NOT NULL,
    utilisateur_id   uuid NOT NULL,
    entite_id        uuid NOT NULL,
    methode          text NOT NULL CHECK (methode IN ('POST', 'PUT', 'PATCH', 'DELETE')),
    route            text NOT NULL,
    empreinte_requete char(64) NOT NULL,
    statut           text NOT NULL DEFAULT 'EN_COURS' CHECK (statut IN ('EN_COURS', 'TERMINE')),
    code_http        smallint,
    reponse          jsonb,
    cree_le          timestamptz NOT NULL DEFAULT now(),
    expire_le        timestamptz NOT NULL DEFAULT now() + interval '24 hours',
    PRIMARY KEY (utilisateur_id, cle)
);
CREATE INDEX ix_cle_idempotence_expiration ON socle.cle_idempotence (expire_le);
COMMENT ON TABLE socle.cle_idempotence IS 'En-tête HTTP Idempotency-Key (dossier d''architecture §6.4) : même clé + même empreinte = réponse rejouée ; même clé + empreinte différente = 422. Purge après expiration (24 h).';

CREATE TABLE socle.tache_asynchrone (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id        uuid NOT NULL REFERENCES referentiel.entite (id),
    type_tache       text NOT NULL,
    parametres       jsonb NOT NULL DEFAULT '{}'::jsonb,
    statut           text NOT NULL DEFAULT 'EN_ATTENTE' CHECK (statut IN ('EN_ATTENTE', 'EN_COURS', 'TERMINEE', 'EN_ECHEC', 'ANNULEE')),
    progression      smallint NOT NULL DEFAULT 0 CHECK (progression BETWEEN 0 AND 100),
    resultat         jsonb,
    document_id      uuid REFERENCES document.document (id),
    demande_par      uuid NOT NULL,
    demande_le       timestamptz NOT NULL DEFAULT now(),
    demarre_le       timestamptz,
    termine_le       timestamptz,
    tentatives       smallint NOT NULL DEFAULT 0
);
CREATE INDEX ix_tache_asynchrone_file ON socle.tache_asynchrone (demande_le) WHERE statut = 'EN_ATTENTE';
COMMENT ON TABLE socle.tache_asynchrone IS 'Traitements longs (exports volumineux, éditions, imports, dotations) exposés en 202 + ressource de suivi (dossier d''architecture §6.4, ENF-PERF-03).';

-- -----------------------------------------------------------------------------
-- Reprise des données : tables de transit import_* (EF-REF-07, ENF-DON-02, RG-T09, Q-44, Q-88)
-- -----------------------------------------------------------------------------
CREATE TABLE socle.import_lot (
    id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id            uuid NOT NULL REFERENCES referentiel.entite (id),
    type_import          text NOT NULL CHECK (type_import IN ('REFERENTIEL', 'AGENT', 'LOCALISATION', 'STRUCTURE', 'CATEGORIE', 'FOURNISSEUR',
                                                              'BIEN_REPRISE', 'BALANCE', 'RELEVE_UNITE_OEUVRE', 'TAUX_CHANGE')),
    nom_fichier          text NOT NULL,
    empreinte_sha256     char(64) NOT NULL,
    document_id          uuid REFERENCES document.document (id),
    nb_lignes            integer NOT NULL DEFAULT 0,
    nb_valides           integer NOT NULL DEFAULT 0 CHECK (nb_valides >= 0),
    nb_rejets            integer NOT NULL DEFAULT 0 CHECK (nb_rejets >= 0),
    mode                 text NOT NULL DEFAULT 'SIMULATION' CHECK (mode IN ('SIMULATION', 'DEFINITIF')),
    statut               text NOT NULL DEFAULT 'TELEVERSE'
                         CHECK (statut IN ('TELEVERSE', 'CONTROLE', 'EN_VALIDATION', 'VALIDE', 'INTEGRE', 'REJETE', 'ANNULE')),
    totaux_controle      jsonb NOT NULL DEFAULT '{}'::jsonb,
    initie_par           uuid NOT NULL,
    valide_comptable_par uuid,
    valide_metier_par    uuid,
    valide_le            timestamptz,
    integre_le           timestamptz,
    cree_le              timestamptz NOT NULL DEFAULT now(),
    cree_par             uuid NOT NULL,
    modifie_le           timestamptz,
    modifie_par          uuid,
    version              integer NOT NULL DEFAULT 0,
    CONSTRAINT ck_import_sod_comptable CHECK (valide_comptable_par IS NULL OR valide_comptable_par <> initie_par),
    CONSTRAINT ck_import_sod_metier CHECK (valide_metier_par IS NULL OR valide_metier_par <> initie_par),
    CONSTRAINT ck_import_double_validation CHECK (statut NOT IN ('VALIDE', 'INTEGRE') OR type_import <> 'BIEN_REPRISE'
                                                  OR (valide_comptable_par IS NOT NULL AND valide_metier_par IS NOT NULL
                                                      AND valide_comptable_par <> valide_metier_par)),
    CONSTRAINT ck_import_comptes CHECK (nb_valides + nb_rejets <= nb_lignes),
    CONSTRAINT ck_import_taille CHECK (nb_lignes BETWEEN 0 AND 100000 AND (type_import = 'BIEN_REPRISE' OR nb_lignes <= 50000))
);
CREATE UNIQUE INDEX ux_import_fichier ON socle.import_lot (entite_id, type_import, empreinte_sha256) WHERE statut NOT IN ('REJETE', 'ANNULE');
COMMENT ON TABLE socle.import_lot IS 'Lot d''import (EF-REF-07, ENF-DON-02, US-019, US-031) : téléversement, contrôle, simulation (import à blanc), double validation comptable + métier pour la reprise (Q-88), intégration en une transaction. 50 000 lignes par fichier de référentiel, 100 000 pour la reprise du patrimoine (Q-44). Un même fichier n''est intégré qu''une fois.';

CREATE TABLE socle.import_ligne (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id        uuid NOT NULL REFERENCES referentiel.entite (id),
    lot_id           uuid NOT NULL REFERENCES socle.import_lot (id) ON DELETE CASCADE,
    numero_ligne     integer NOT NULL CHECK (numero_ligne > 0),
    donnees          jsonb NOT NULL,
    statut           text NOT NULL DEFAULT 'A_CONTROLER' CHECK (statut IN ('A_CONTROLER', 'VALIDE', 'REJETE', 'INTEGRE')),
    objet_cree_id    uuid,
    CONSTRAINT ux_import_ligne UNIQUE (lot_id, numero_ligne)
);
COMMENT ON TABLE socle.import_ligne IS 'Ligne brute d''un import de référentiel (agents, locaux, structures, catégories, fournisseurs, taux).';

CREATE TABLE socle.import_bien (
    id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id              uuid NOT NULL REFERENCES referentiel.entite (id),
    lot_id                 uuid NOT NULL REFERENCES socle.import_lot (id) ON DELETE CASCADE,
    numero_ligne           integer NOT NULL CHECK (numero_ligne > 0),
    ancien_code            text,
    libelle                text,
    code_categorie         text,
    code_localisation      text,
    matricule_detenteur    text,
    code_structure         text,
    numero_serie           text,
    date_acquisition       date,
    date_mise_en_service   date,
    valeur_origine         numeric(18,2),
    devise                 char(3),
    cumul_amortissements   numeric(18,2),
    duree_restante_mois    integer,
    methode                text,
    compte_immobilisation  text,
    etat_physique          text,
    statut_cible           text CHECK (statut_cible IS NULL OR statut_cible IN ('EN_SERVICE', 'EN_STOCK')),
    attributs              jsonb NOT NULL DEFAULT '{}'::jsonb,
    statut                 text NOT NULL DEFAULT 'A_CONTROLER' CHECK (statut IN ('A_CONTROLER', 'VALIDE', 'REJETE', 'INTEGRE')),
    bien_cree_id           uuid REFERENCES patrimoine.bien (id),
    CONSTRAINT ux_import_bien UNIQUE (lot_id, numero_ligne)
);
CREATE INDEX ix_import_bien_ancien_code ON socle.import_bien (entite_id, ancien_code);
COMMENT ON TABLE socle.import_bien IS 'Fiche bien de reprise initiale en transit (ENF-DON-02, US-031) : valeur d''origine, cumul repris, durée restante ; l''ancien code est conservé et recherchable (ENF-ERG-04). Les biens créés portent origine REPRISE_INITIALE ; aucune écriture générée (Q-53).';

CREATE TABLE socle.import_balance (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id         uuid NOT NULL REFERENCES referentiel.entite (id),
    lot_id            uuid NOT NULL REFERENCES socle.import_lot (id) ON DELETE CASCADE,
    numero_ligne      integer NOT NULL CHECK (numero_ligne > 0),
    compte            text NOT NULL,
    libelle_compte    text,
    solde_debit       numeric(18,2) NOT NULL DEFAULT 0,
    solde_credit      numeric(18,2) NOT NULL DEFAULT 0,
    date_arrete       date NOT NULL,
    CONSTRAINT ux_import_balance UNIQUE (lot_id, numero_ligne)
);
COMMENT ON TABLE socle.import_balance IS 'Balance comptable importée pour le contrôle des totaux de reprise (Q-53) et le rapprochement (F-CPT-07, EF-CPT-09).';

CREATE TABLE socle.import_rejet (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id        uuid NOT NULL REFERENCES referentiel.entite (id),
    lot_id           uuid NOT NULL REFERENCES socle.import_lot (id) ON DELETE CASCADE,
    numero_ligne     integer NOT NULL,
    colonne          text,
    code_erreur      text NOT NULL,
    message          text NOT NULL,
    valeur           text
);
CREATE INDEX ix_import_rejet_lot ON socle.import_rejet (lot_id, numero_ligne);
COMMENT ON TABLE socle.import_rejet IS 'Rapport de rejets ligne par ligne (EF-REF-07, US-019) ; l''intégration est refusée tant qu''un rejet bloquant subsiste.';

ALTER TABLE comptabilite.rapprochement_comptable
    ADD CONSTRAINT fk_rapprochement_import FOREIGN KEY (import_lot_id) REFERENCES socle.import_lot (id);

SELECT socle.attacher_triggers_techniques('socle');
SELECT socle.attacher_triggers_techniques('audit');
