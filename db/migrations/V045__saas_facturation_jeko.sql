-- =============================================================================
-- SIGP — V045 : SaaS — facturation, paiements Jèko, plafonds des offres
--
-- Paiement : Jèko Checkout (agréé BCEAO) — Wave, Orange Money, MTN, Moov, Djamo.
-- Une facture est créée à l'initiation du paiement (pro forma, sans numéro) ; son numéro
-- définitif FAC-AAAA-NNNNNN est attribué SANS TROU au moment où le paiement est confirmé.
-- Les plafonds de l'offre (biens, utilisateurs, entités) sont contrôlés en base, quel que
-- soit le chemin de création (réception, reprise, IEC, import…).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- TVA applicable par pays du client (taux à valider par un fiscaliste avant facturation réelle)
-- -----------------------------------------------------------------------------
CREATE TABLE saas.taux_tva (
    pays     char(2) PRIMARY KEY CHECK (pays ~ '^[A-Z]{2}$'),
    taux     numeric(5,2) NOT NULL CHECK (taux >= 0 AND taux < 100),
    libelle  text NOT NULL
);
COMMENT ON TABLE saas.taux_tva IS 'Taux de TVA appliqué sur les factures SaaS selon le pays du client. À VALIDER par un fiscaliste (vente de services numériques transfrontalière).';
INSERT INTO saas.taux_tva (pays, taux, libelle) VALUES
  ('CI', 18, 'TVA Côte d''Ivoire'), ('SN', 18, 'TVA Sénégal'), ('BF', 18, 'TVA Burkina Faso'),
  ('ML', 18, 'TVA Mali'), ('BJ', 18, 'TVA Bénin'), ('TG', 18, 'TVA Togo'),
  ('NE', 19, 'TVA Niger'), ('GW', 19, 'IGV Guinée-Bissau');

ALTER TABLE saas.abonnement ADD COLUMN pays char(2) REFERENCES saas.taux_tva (pays);
UPDATE saas.abonnement a SET pays = i.pays
FROM saas.inscription i WHERE i.groupe_id = a.groupe_id AND a.pays IS NULL;

-- -----------------------------------------------------------------------------
-- Numérotation sans trou des factures (une ligne par année, verrouillée à l'usage)
-- -----------------------------------------------------------------------------
CREATE TABLE saas.compteur_facture (
    annee    integer PRIMARY KEY,
    dernier  integer NOT NULL DEFAULT 0
);

-- -----------------------------------------------------------------------------
-- Factures
-- -----------------------------------------------------------------------------
CREATE TABLE saas.facture (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    groupe_id       uuid NOT NULL REFERENCES referentiel.groupe (id),
    numero          text UNIQUE,
    offre_code      text NOT NULL REFERENCES saas.offre (code),
    periodicite     text NOT NULL CHECK (periodicite IN ('MENSUELLE', 'ANNUELLE')),
    periode_debut   date NOT NULL,
    periode_fin     date NOT NULL,
    montant_ht      numeric(14,0) NOT NULL CHECK (montant_ht >= 0),
    taux_tva        numeric(5,2) NOT NULL CHECK (taux_tva >= 0),
    montant_tva     numeric(14,0) NOT NULL CHECK (montant_tva >= 0),
    montant_ttc     numeric(14,0) NOT NULL CHECK (montant_ttc >= 0),
    devise          char(3) NOT NULL DEFAULT 'XOF',
    client_raison_sociale text NOT NULL,
    client_pays     char(2) NOT NULL,
    statut          text NOT NULL DEFAULT 'A_PAYER' CHECK (statut IN ('A_PAYER', 'PAYEE', 'ANNULEE')),
    emise_le        timestamptz NOT NULL DEFAULT now(),
    payee_le        timestamptz,
    CONSTRAINT ck_facture_periode CHECK (periode_fin >= periode_debut),
    CONSTRAINT ck_facture_total CHECK (montant_ttc = montant_ht + montant_tva),
    CONSTRAINT ck_facture_payee CHECK ((statut = 'PAYEE') = (numero IS NOT NULL AND payee_le IS NOT NULL))
);
CREATE INDEX ix_facture_groupe ON saas.facture (groupe_id, emise_le DESC);
COMMENT ON TABLE saas.facture IS 'Facture d''abonnement. Pro forma tant qu''elle est A_PAYER (sans numéro) ; numéro définitif sans trou à la confirmation du paiement.';

-- -----------------------------------------------------------------------------
-- Paiements (une tentative = une demande Jèko)
-- -----------------------------------------------------------------------------
CREATE TABLE saas.paiement (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    groupe_id           uuid NOT NULL REFERENCES referentiel.groupe (id),
    facture_id          uuid NOT NULL REFERENCES saas.facture (id),
    prestataire         text NOT NULL CHECK (prestataire IN ('JEKO', 'SIMULATION')),
    reference           text NOT NULL UNIQUE CHECK (char_length(reference) BETWEEN 5 AND 100),
    demande_externe_id  text UNIQUE,
    moyen               text NOT NULL CHECK (moyen IN ('wave', 'orange', 'mtn', 'moov', 'djamo')),
    montant             numeric(14,0) NOT NULL CHECK (montant > 0),
    devise              char(3) NOT NULL DEFAULT 'XOF',
    statut              text NOT NULL DEFAULT 'EN_ATTENTE' CHECK (statut IN ('EN_ATTENTE', 'REUSSI', 'ECHOUE')),
    url_paiement        text,
    transaction_externe_id text UNIQUE,
    frais               numeric(14,0),
    motif_echec         text,
    initie_par          uuid NOT NULL,
    cree_le             timestamptz NOT NULL DEFAULT now(),
    confirme_le         timestamptz
);
CREATE INDEX ix_paiement_facture ON saas.paiement (facture_id);
COMMENT ON TABLE saas.paiement IS 'Tentative de paiement Jèko Checkout. Confirmée par le webhook TRANSACTION_COMPLETED (source de vérité) ou par la lecture de la demande.';

-- Journal brut des notifications reçues (preuve, idempotence, diagnostic)
CREATE TABLE saas.notification_paiement (
    id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    prestataire      text NOT NULL,
    evenement        text,
    signature_valide boolean NOT NULL,
    transaction_id   text,
    corps            jsonb,
    traitement       text NOT NULL,
    recue_le         timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE saas.notification_paiement IS 'Webhooks de paiement reçus, valides ou non (journal technique de la plateforme).';

-- -----------------------------------------------------------------------------
-- RLS : un client ne voit que ses factures et paiements
-- -----------------------------------------------------------------------------
ALTER TABLE saas.facture ENABLE ROW LEVEL SECURITY;
ALTER TABLE saas.paiement ENABLE ROW LEVEL SECURITY;
CREATE POLICY rls_entite ON saas.facture
    USING (groupe_id IN (SELECT e.groupe_id FROM referentiel.entite e
                         WHERE e.id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[])))
    WITH CHECK (groupe_id IN (SELECT e.groupe_id FROM referentiel.entite e
                              WHERE e.id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[])));
CREATE POLICY rls_entite ON saas.paiement
    USING (groupe_id IN (SELECT e.groupe_id FROM referentiel.entite e
                         WHERE e.id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[])))
    WITH CHECK (groupe_id IN (SELECT e.groupe_id FROM referentiel.entite e
                              WHERE e.id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[])));

-- -----------------------------------------------------------------------------
-- Webhook : retrouver l'entité d'un paiement sans contexte client (avant d'ouvrir la RLS).
-- Fonction étroite : ne renvoie qu'un identifiant d'entité du groupe du paiement.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION saas.entite_du_paiement(p_reference text, p_demande_externe_id text)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT e.id
    FROM saas.paiement p
    JOIN referentiel.entite e ON e.groupe_id = p.groupe_id
    WHERE (p.reference = p_reference OR p.demande_externe_id = p_demande_externe_id)
    ORDER BY e.cree_le
    LIMIT 1
$$;

-- Numéro définitif sans trou (appelé dans la transaction de confirmation)
CREATE OR REPLACE FUNCTION saas.prochain_numero_facture(p_annee integer)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_n integer;
BEGIN
    INSERT INTO saas.compteur_facture (annee, dernier) VALUES (p_annee, 0) ON CONFLICT (annee) DO NOTHING;
    UPDATE saas.compteur_facture SET dernier = dernier + 1 WHERE annee = p_annee RETURNING dernier INTO v_n;
    RETURN format('FAC-%s-%s', p_annee, lpad(v_n::text, 6, '0'));
END;
$$;

-- État d'abonnement d'un groupe (garde de l'API : lecture seule si essai expiré / impayé)
CREATE OR REPLACE FUNCTION saas.abonnement_du_groupe(p_groupe_id uuid)
RETURNS TABLE (statut text, fin_essai_le timestamptz, prochaine_echeance date, offre_code text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT a.statut, a.fin_essai_le, a.prochaine_echeance, a.offre_code
    FROM saas.abonnement a WHERE a.groupe_id = p_groupe_id
$$;

-- -----------------------------------------------------------------------------
-- Plafonds des offres (contrôle par instruction : un import de N lignes = un seul comptage)
-- Les groupes sans abonnement (pilote, instances dédiées) ne sont pas plafonnés.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION saas.tg_plafond_biens()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    r record;
BEGIN
    FOR r IN
        SELECT DISTINCT e.groupe_id, o.plafond_biens, o.libelle
        FROM nouveaux n
        JOIN referentiel.entite e ON e.id = n.entite_id
        JOIN saas.abonnement a ON a.groupe_id = e.groupe_id
        JOIN saas.offre o ON o.code = a.offre_code
        WHERE o.plafond_biens IS NOT NULL
    LOOP
        PERFORM pg_advisory_xact_lock(hashtextextended('plafond-biens:' || r.groupe_id::text, 0));
        IF (SELECT count(*) FROM patrimoine.bien b JOIN referentiel.entite e ON e.id = b.entite_id
            WHERE e.groupe_id = r.groupe_id AND b.statut <> 'SORTI') > r.plafond_biens THEN
            RAISE EXCEPTION USING ERRCODE = 'SG020', MESSAGE = 'QUOTA_OFFRE_ATTEINT',
                DETAIL = format('Plafond de l''offre %s atteint : %s biens actifs au maximum. Passez à l''offre supérieure.',
                                r.libelle, r.plafond_biens);
        END IF;
    END LOOP;
    RETURN NULL;
END;
$$;
CREATE TRIGGER tg_plafond_biens AFTER INSERT ON patrimoine.bien
    REFERENCING NEW TABLE AS nouveaux FOR EACH STATEMENT EXECUTE FUNCTION saas.tg_plafond_biens();

CREATE OR REPLACE FUNCTION saas.tg_plafond_utilisateurs()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    r record;
BEGIN
    FOR r IN
        SELECT DISTINCT e.groupe_id, o.plafond_utilisateurs, o.libelle
        FROM nouveaux n
        JOIN referentiel.entite e ON e.id = n.entite_rattachement_id
        JOIN saas.abonnement a ON a.groupe_id = e.groupe_id
        JOIN saas.offre o ON o.code = a.offre_code
        WHERE o.plafond_utilisateurs IS NOT NULL
    LOOP
        PERFORM pg_advisory_xact_lock(hashtextextended('plafond-utilisateurs:' || r.groupe_id::text, 0));
        IF (SELECT count(*) FROM identite.utilisateur u JOIN referentiel.entite e ON e.id = u.entite_rattachement_id
            WHERE e.groupe_id = r.groupe_id AND u.statut <> 'SUSPENDU') > r.plafond_utilisateurs THEN
            RAISE EXCEPTION USING ERRCODE = 'SG020', MESSAGE = 'QUOTA_OFFRE_ATTEINT',
                DETAIL = format('Plafond de l''offre %s atteint : %s utilisateurs au maximum. Passez à l''offre supérieure.',
                                r.libelle, r.plafond_utilisateurs);
        END IF;
    END LOOP;
    RETURN NULL;
END;
$$;
CREATE TRIGGER tg_plafond_utilisateurs AFTER INSERT ON identite.utilisateur
    REFERENCING NEW TABLE AS nouveaux FOR EACH STATEMENT EXECUTE FUNCTION saas.tg_plafond_utilisateurs();

CREATE OR REPLACE FUNCTION saas.tg_plafond_entites()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    r record;
BEGIN
    FOR r IN
        SELECT DISTINCT n.groupe_id, o.plafond_entites, o.libelle
        FROM nouveaux n
        JOIN saas.abonnement a ON a.groupe_id = n.groupe_id
        JOIN saas.offre o ON o.code = a.offre_code
        WHERE o.plafond_entites IS NOT NULL
    LOOP
        IF (SELECT count(*) FROM referentiel.entite e WHERE e.groupe_id = r.groupe_id AND e.statut = 'ACTIF')
           > r.plafond_entites THEN
            RAISE EXCEPTION USING ERRCODE = 'SG020', MESSAGE = 'QUOTA_OFFRE_ATTEINT',
                DETAIL = format('Plafond de l''offre %s atteint : %s entité(s) au maximum.', r.libelle, r.plafond_entites);
        END IF;
    END LOOP;
    RETURN NULL;
END;
$$;
CREATE TRIGGER tg_plafond_entites AFTER INSERT ON referentiel.entite
    REFERENCING NEW TABLE AS nouveaux FOR EACH STATEMENT EXECUTE FUNCTION saas.tg_plafond_entites();

SELECT socle.transferer_propriete();
SELECT socle.appliquer_securite();

GRANT SELECT ON saas.taux_tva TO sigp_app;
GRANT SELECT, INSERT, UPDATE ON saas.facture, saas.paiement TO sigp_app;
GRANT INSERT ON saas.notification_paiement TO sigp_app;
REVOKE ALL ON FUNCTION saas.entite_du_paiement(text, text), saas.prochain_numero_facture(integer),
                       saas.abonnement_du_groupe(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION saas.entite_du_paiement(text, text), saas.prochain_numero_facture(integer),
                          saas.abonnement_du_groupe(uuid) TO sigp_app;
