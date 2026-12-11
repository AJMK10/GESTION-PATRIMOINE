-- =============================================================================
-- SIGP — V046 : SaaS — montée en gamme au prorata, relances e-mail, console Burinfort
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Factures : prix catalogue et remise au prorata (montée en gamme en cours de période).
-- montant_ht reste le montant net facturé : montant_catalogue_ht - remise_prorata.
-- -----------------------------------------------------------------------------
ALTER TABLE saas.facture
    ADD COLUMN montant_catalogue_ht numeric(14,0),
    ADD COLUMN remise_prorata numeric(14,0) NOT NULL DEFAULT 0 CHECK (remise_prorata >= 0),
    ADD COLUMN libelle_remise text;
UPDATE saas.facture SET montant_catalogue_ht = montant_ht WHERE montant_catalogue_ht IS NULL;
ALTER TABLE saas.facture ALTER COLUMN montant_catalogue_ht SET NOT NULL;
ALTER TABLE saas.facture
    ADD CONSTRAINT ck_facture_remise CHECK (montant_ht = montant_catalogue_ht - remise_prorata);
COMMENT ON COLUMN saas.facture.remise_prorata IS
    'Montée en gamme : valeur HT des jours non consommés de la période payée en cours, déduite du prix catalogue.';

-- Promesse non outillée retirée de l'offre Entreprise (le SLA reste sur l'offre sur devis, contractuel).
UPDATE saas.offre SET avantages = array_remove(avantages, 'Support prioritaire'), modifie_le = now()
WHERE code = 'ENTREPRISE';

-- -----------------------------------------------------------------------------
-- Relances e-mail : une seule fois par client, type et échéance de référence.
-- -----------------------------------------------------------------------------
CREATE TABLE saas.relance (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    groupe_id   uuid NOT NULL REFERENCES referentiel.groupe (id),
    type        text NOT NULL CHECK (type IN ('ESSAI_J3', 'ESSAI_TERMINE', 'ECHEANCE_J7', 'ECHEANCE_DEPASSEE')),
    cle         date NOT NULL,
    envoyee_le  timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ux_relance UNIQUE (groupe_id, type, cle)
);
COMMENT ON TABLE saas.relance IS 'Relances d''abonnement envoyées (idempotence du traitement périodique).';

-- Relances dues : calcul transverse à tous les clients (hors RLS), lecture seule.
CREATE OR REPLACE FUNCTION saas.relances_dues()
RETURNS TABLE (groupe_id uuid, organisation text, email text, type text, cle date, offre text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    WITH base AS (
        SELECT a.groupe_id, g.libelle AS organisation, i.email, a.statut, a.fin_essai_le,
               a.prochaine_echeance, o.libelle AS offre
        FROM saas.abonnement a
        JOIN referentiel.groupe g ON g.id = a.groupe_id
        JOIN saas.offre o ON o.code = a.offre_code
        JOIN LATERAL (SELECT email FROM saas.inscription WHERE groupe_id = a.groupe_id
                      ORDER BY cree_le LIMIT 1) i ON true
    ), candidates AS (
        SELECT groupe_id, organisation, email, 'ESSAI_J3'::text AS type, fin_essai_le::date AS cle, offre
        FROM base WHERE statut = 'ESSAI' AND fin_essai_le > now() AND fin_essai_le <= now() + interval '3 days'
        UNION ALL
        SELECT groupe_id, organisation, email, 'ESSAI_TERMINE', fin_essai_le::date, offre
        FROM base WHERE statut = 'ESSAI' AND fin_essai_le <= now() AND fin_essai_le > now() - interval '3 days'
        UNION ALL
        SELECT groupe_id, organisation, email, 'ECHEANCE_J7', prochaine_echeance, offre
        FROM base WHERE statut = 'ACTIF' AND prochaine_echeance > current_date
          AND prochaine_echeance <= current_date + 7
        UNION ALL
        SELECT groupe_id, organisation, email, 'ECHEANCE_DEPASSEE', prochaine_echeance, offre
        FROM base WHERE statut = 'ACTIF' AND prochaine_echeance <= current_date
          AND prochaine_echeance > current_date - 7
    )
    SELECT c.* FROM candidates c
    WHERE NOT EXISTS (SELECT 1 FROM saas.relance r
                      WHERE r.groupe_id = c.groupe_id AND r.type = c.type AND r.cle = c.cle)
$$;

-- Destinataire des e-mails d'un client (adresse de l'inscription).
CREATE OR REPLACE FUNCTION saas.email_du_client(p_groupe_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT email FROM saas.inscription WHERE groupe_id = p_groupe_id ORDER BY cree_le LIMIT 1
$$;

-- -----------------------------------------------------------------------------
-- Console d'administration Burinfort (accès contrôlé par l'API : SAAS_ADMINS_PLATEFORME)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION saas.console_clients()
RETURNS TABLE (
    groupe_id uuid, code text, organisation text, pays char(2), email text, offre text,
    statut text, periodicite text, fin_essai_le timestamptz, prochaine_echeance date,
    biens bigint, utilisateurs bigint, inscrit_le timestamptz, total_paye numeric, dernier_paiement_le timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT a.groupe_id, g.code, g.libelle, a.pays,
           (SELECT email FROM saas.inscription WHERE groupe_id = a.groupe_id ORDER BY cree_le LIMIT 1),
           a.offre_code, a.statut, a.periodicite, a.fin_essai_le, a.prochaine_echeance,
           (SELECT count(*) FROM patrimoine.bien b JOIN referentiel.entite e ON e.id = b.entite_id
             WHERE e.groupe_id = a.groupe_id AND b.statut <> 'SORTI'),
           (SELECT count(*) FROM identite.utilisateur u JOIN referentiel.entite e ON e.id = u.entite_rattachement_id
             WHERE e.groupe_id = a.groupe_id AND u.statut <> 'SUSPENDU'),
           a.debut_le,
           coalesce((SELECT sum(f.montant_ttc) FROM saas.facture f WHERE f.groupe_id = a.groupe_id AND f.statut = 'PAYEE'), 0),
           (SELECT max(f.payee_le) FROM saas.facture f WHERE f.groupe_id = a.groupe_id AND f.statut = 'PAYEE')
    FROM saas.abonnement a JOIN referentiel.groupe g ON g.id = a.groupe_id
    ORDER BY a.debut_le DESC
$$;

CREATE OR REPLACE FUNCTION saas.console_paiements(p_limite integer)
RETURNS TABLE (
    cree_le timestamptz, organisation text, montant numeric, moyen text, prestataire text,
    statut text, numero_facture text, motif_echec text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT p.cree_le, g.libelle, p.montant, p.moyen, p.prestataire, p.statut, f.numero, p.motif_echec
    FROM saas.paiement p
    JOIN referentiel.groupe g ON g.id = p.groupe_id
    JOIN saas.facture f ON f.id = p.facture_id
    ORDER BY p.cree_le DESC
    LIMIT least(greatest(p_limite, 1), 500)
$$;

-- Actions d'exploitation sur un abonnement (tracées dans les journaux de l'API).
CREATE OR REPLACE FUNCTION saas.console_agir(p_groupe_id uuid, p_action text, p_jours integer)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_statut text;
BEGIN
    SELECT statut INTO v_statut FROM saas.abonnement WHERE groupe_id = p_groupe_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'SG021', MESSAGE = 'ABONNEMENT_INTROUVABLE';
    END IF;
    IF p_action = 'PROLONGER_ESSAI' THEN
        IF v_statut <> 'ESSAI' THEN
            RAISE EXCEPTION USING ERRCODE = 'SG021', MESSAGE = 'ACTION_IMPOSSIBLE', DETAIL = 'Le client n''est pas en essai.';
        END IF;
        IF p_jours IS NULL OR p_jours NOT BETWEEN 1 AND 60 THEN
            RAISE EXCEPTION USING ERRCODE = 'SG021', MESSAGE = 'ACTION_IMPOSSIBLE', DETAIL = 'Durée : 1 à 60 jours.';
        END IF;
        UPDATE saas.abonnement
           SET fin_essai_le = greatest(fin_essai_le, now()) + make_interval(days => p_jours),
               modifie_le = now(), version = version + 1
         WHERE groupe_id = p_groupe_id;
    ELSIF p_action = 'SUSPENDRE' THEN
        UPDATE saas.abonnement SET statut = 'SUSPENDU', modifie_le = now(), version = version + 1
         WHERE groupe_id = p_groupe_id;
    ELSIF p_action = 'REACTIVER' THEN
        IF v_statut <> 'SUSPENDU' THEN
            RAISE EXCEPTION USING ERRCODE = 'SG021', MESSAGE = 'ACTION_IMPOSSIBLE', DETAIL = 'Le client n''est pas suspendu.';
        END IF;
        -- Retour à l'essai si aucune période n'a jamais été payée, sinon actif (l'échéance s'applique).
        UPDATE saas.abonnement
           SET statut = CASE WHEN prochaine_echeance IS NULL THEN 'ESSAI' ELSE 'ACTIF' END,
               fin_essai_le = CASE WHEN prochaine_echeance IS NULL THEN greatest(coalesce(fin_essai_le, now()), now() + interval '7 days') ELSE fin_essai_le END,
               modifie_le = now(), version = version + 1
         WHERE groupe_id = p_groupe_id;
    ELSE
        RAISE EXCEPTION USING ERRCODE = 'SG021', MESSAGE = 'ACTION_IMPOSSIBLE', DETAIL = 'Action inconnue.';
    END IF;
    RETURN p_action;
END;
$$;

SELECT socle.transferer_propriete();
SELECT socle.appliquer_securite();

GRANT SELECT, INSERT ON saas.relance TO sigp_app;
GRANT SELECT, UPDATE ON saas.demande_demo TO sigp_app;
REVOKE ALL ON FUNCTION saas.relances_dues(), saas.email_du_client(uuid), saas.console_clients(),
                       saas.console_paiements(integer), saas.console_agir(uuid, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION saas.relances_dues(), saas.email_du_client(uuid), saas.console_clients(),
                          saas.console_paiements(integer), saas.console_agir(uuid, text, integer) TO sigp_app;
