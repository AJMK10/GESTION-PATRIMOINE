-- =============================================================================
-- SIGP — V060 : SaaS — résiliation en libre-service, sans remboursement
--
-- Le client résilie depuis son espace (/abonnement). Pas de remboursement : le service
-- reste utilisable jusqu'à la fin de la période déjà payée (fin_prevue_le = prochaine
-- échéance). En ESSAI, SUSPENDU ou en retard de paiement, la résiliation est immédiate
-- (rien n'est dû). Tant que la date d'effet n'est pas atteinte, le client peut annuler
-- sa demande. La colonne resilie_le, prévue dès V044 mais jamais renseignée, acte le
-- passage effectif au statut RESILIE.
--
-- Visibilité admin (pour ne pas se tromper en compta) : la console Burinfort voit la
-- résiliation programmée (date d'effet, date de la demande, motif) dès qu'elle est
-- posée, sans attendre qu'elle devienne effective.
-- =============================================================================

ALTER TABLE saas.abonnement
    ADD COLUMN fin_prevue_le           date,
    ADD COLUMN resiliation_demandee_le timestamptz,
    ADD COLUMN resiliation_motif       text CHECK (resiliation_motif IS NULL OR char_length(resiliation_motif) <= 500);
COMMENT ON COLUMN saas.abonnement.fin_prevue_le IS
    'Résiliation demandée par le client, à effet à cette date (NULL = pas de résiliation en cours). Non remboursé : le service reste actif jusque-là.';
COMMENT ON COLUMN saas.abonnement.resilie_le IS
    'Date effective à laquelle le statut est passé à RESILIE (immédiat en ESSAI/IMPAYE/SUSPENDU, ou à fin_prevue_le sinon).';

-- -----------------------------------------------------------------------------
-- Demande de résiliation par le client (propriétaire de l'espace).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION saas.demander_resiliation(p_groupe_id uuid, p_motif text)
RETURNS date
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v record;
    v_effet date;
BEGIN
    SELECT statut, prochaine_echeance, fin_prevue_le INTO v
    FROM saas.abonnement WHERE groupe_id = p_groupe_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'SG021', MESSAGE = 'ABONNEMENT_INTROUVABLE';
    END IF;
    IF v.statut = 'RESILIE' THEN
        RAISE EXCEPTION USING ERRCODE = 'SG021', MESSAGE = 'ACTION_IMPOSSIBLE',
            DETAIL = 'Abonnement déjà résilié.';
    END IF;
    IF v.fin_prevue_le IS NOT NULL THEN
        RAISE EXCEPTION USING ERRCODE = 'SG021', MESSAGE = 'ACTION_IMPOSSIBLE',
            DETAIL = 'Une résiliation est déjà en cours.';
    END IF;

    -- Essai, suspendu ou sans échéance connue : rien n'est dû, résiliation immédiate.
    -- Sinon, effet à la prochaine échéance (déjà dépassée => immédiate aussi, via le test plus bas).
    v_effet := CASE
        WHEN v.statut IN ('ESSAI', 'SUSPENDU', 'IMPAYE') THEN current_date
        WHEN v.prochaine_echeance IS NULL THEN current_date
        ELSE v.prochaine_echeance
    END;

    IF v_effet <= current_date THEN
        UPDATE saas.abonnement
           SET statut = 'RESILIE', resilie_le = now(), fin_prevue_le = v_effet,
               resiliation_demandee_le = now(), resiliation_motif = p_motif,
               modifie_le = now(), version = version + 1
         WHERE groupe_id = p_groupe_id;
    ELSE
        UPDATE saas.abonnement
           SET fin_prevue_le = v_effet, resiliation_demandee_le = now(), resiliation_motif = p_motif,
               modifie_le = now(), version = version + 1
         WHERE groupe_id = p_groupe_id;
    END IF;
    RETURN v_effet;
END;
$$;
COMMENT ON FUNCTION saas.demander_resiliation(uuid, text) IS
    'Résiliation sans remboursement : immédiate en ESSAI/SUSPENDU/retard de paiement, sinon à la prochaine échéance.';

-- Date d'effet si une résiliation était demandée maintenant (lecture seule, pour l'attestation
-- à signer : même règle que demander_resiliation, sans écrire).
CREATE OR REPLACE FUNCTION saas.previsualiser_resiliation(p_groupe_id uuid)
RETURNS date
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT CASE
        WHEN a.statut IN ('ESSAI', 'SUSPENDU', 'IMPAYE') THEN current_date
        WHEN a.prochaine_echeance IS NULL THEN current_date
        ELSE a.prochaine_echeance
    END
    FROM saas.abonnement a WHERE a.groupe_id = p_groupe_id
$$;

-- -----------------------------------------------------------------------------
-- Annulation d'une résiliation pas encore effective (le client change d'avis).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION saas.annuler_resiliation(p_groupe_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v record;
BEGIN
    SELECT statut, fin_prevue_le INTO v FROM saas.abonnement WHERE groupe_id = p_groupe_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'SG021', MESSAGE = 'ABONNEMENT_INTROUVABLE';
    END IF;
    IF v.statut = 'RESILIE' OR v.fin_prevue_le IS NULL THEN
        RAISE EXCEPTION USING ERRCODE = 'SG021', MESSAGE = 'ACTION_IMPOSSIBLE',
            DETAIL = 'Aucune résiliation en cours à annuler.';
    END IF;
    UPDATE saas.abonnement
       SET fin_prevue_le = NULL, resiliation_demandee_le = NULL, resiliation_motif = NULL,
           modifie_le = now(), version = version + 1
     WHERE groupe_id = p_groupe_id;
END;
$$;

-- -----------------------------------------------------------------------------
-- Passage effectif au statut RESILIE des résiliations dont la date d'effet est atteinte
-- (appelée par le traitement périodique des relances, saas.relances_dues() voisine).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION saas.appliquer_resiliations_echues()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_n integer;
BEGIN
    UPDATE saas.abonnement
       SET statut = 'RESILIE', resilie_le = now(), modifie_le = now(), version = version + 1
     WHERE fin_prevue_le IS NOT NULL AND fin_prevue_le <= current_date AND statut <> 'RESILIE';
    GET DIAGNOSTICS v_n = ROW_COUNT;
    RETURN v_n;
END;
$$;

-- État d'abonnement (garde de l'API) : la date d'effet d'une résiliation en cours s'y ajoute.
-- DROP d'abord : PostgreSQL refuse de changer les colonnes de sortie d'une fonction par REPLACE.
DROP FUNCTION IF EXISTS saas.abonnement_du_groupe(uuid);
CREATE FUNCTION saas.abonnement_du_groupe(p_groupe_id uuid)
RETURNS TABLE (statut text, fin_essai_le timestamptz, prochaine_echeance date, offre_code text, fin_prevue_le date)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT a.statut, a.fin_essai_le, a.prochaine_echeance, a.offre_code, a.fin_prevue_le
    FROM saas.abonnement a WHERE a.groupe_id = p_groupe_id
$$;

-- Console Burinfort : résiliation programmée visible dès la demande, pas seulement à l'effet.
DROP FUNCTION IF EXISTS saas.console_clients();
CREATE FUNCTION saas.console_clients()
RETURNS TABLE (
    groupe_id uuid, code text, organisation text, pays char(2), email text, offre text,
    statut text, periodicite text, fin_essai_le timestamptz, prochaine_echeance date,
    biens bigint, utilisateurs bigint, inscrit_le timestamptz, total_paye numeric, dernier_paiement_le timestamptz,
    fin_prevue_le date, resiliation_demandee_le timestamptz, resiliation_motif text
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
           (SELECT max(f.payee_le) FROM saas.facture f WHERE f.groupe_id = a.groupe_id AND f.statut = 'PAYEE'),
           a.fin_prevue_le, a.resiliation_demandee_le, a.resiliation_motif
    FROM saas.abonnement a JOIN referentiel.groupe g ON g.id = a.groupe_id
    ORDER BY a.debut_le DESC
$$;

-- -----------------------------------------------------------------------------
-- Relances : pas de rappel « renouvelez » (ECHEANCE_J7) pour un client qui a déjà
-- demandé sa résiliation. ECHEANCE_DEPASSEE ne la concerne plus une fois le statut
-- passé à RESILIE par appliquer_resiliations_echues(), appelée avant dans le même cycle.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION saas.relances_dues()
RETURNS TABLE (groupe_id uuid, entite_id uuid, organisation text, email text, type text, cle date, offre text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    WITH base AS (
        SELECT a.groupe_id, g.libelle AS organisation, i.email, a.statut, a.fin_essai_le,
               a.prochaine_echeance, a.fin_prevue_le, o.libelle AS offre,
               (SELECT e.id FROM referentiel.entite e WHERE e.groupe_id = a.groupe_id
                ORDER BY e.cree_le LIMIT 1) AS entite_id
        FROM saas.abonnement a
        JOIN referentiel.groupe g ON g.id = a.groupe_id
        JOIN saas.offre o ON o.code = a.offre_code
        JOIN LATERAL (SELECT email FROM saas.inscription WHERE groupe_id = a.groupe_id
                      ORDER BY cree_le LIMIT 1) i ON true
    ), candidates AS (
        -- Essai : une seule fenêtre active à la fois (J-7 → J-3 → J-1 → terminé).
        SELECT groupe_id, entite_id, organisation, email, 'ESSAI_J7'::text AS type, fin_essai_le::date AS cle, offre
        FROM base WHERE statut = 'ESSAI' AND fin_essai_le > now() + interval '3 days'
          AND fin_essai_le <= now() + interval '7 days'
        UNION ALL
        SELECT groupe_id, entite_id, organisation, email, 'ESSAI_J3', fin_essai_le::date, offre
        FROM base WHERE statut = 'ESSAI' AND fin_essai_le > now() + interval '1 day'
          AND fin_essai_le <= now() + interval '3 days'
        UNION ALL
        SELECT groupe_id, entite_id, organisation, email, 'ESSAI_J1', fin_essai_le::date, offre
        FROM base WHERE statut = 'ESSAI' AND fin_essai_le > now() AND fin_essai_le <= now() + interval '1 day'
        UNION ALL
        SELECT groupe_id, entite_id, organisation, email, 'ESSAI_TERMINE', fin_essai_le::date, offre
        FROM base WHERE statut = 'ESSAI' AND fin_essai_le <= now() AND fin_essai_le > now() - interval '3 days'
        UNION ALL
        SELECT groupe_id, entite_id, organisation, email, 'ECHEANCE_J7', prochaine_echeance, offre
        FROM base WHERE statut = 'ACTIF' AND fin_prevue_le IS NULL AND prochaine_echeance > current_date
          AND prochaine_echeance <= current_date + 7
        UNION ALL
        SELECT groupe_id, entite_id, organisation, email, 'ECHEANCE_DEPASSEE', prochaine_echeance, offre
        FROM base WHERE statut = 'ACTIF' AND prochaine_echeance <= current_date
          AND prochaine_echeance > current_date - 7
    )
    SELECT c.* FROM candidates c
    WHERE NOT EXISTS (SELECT 1 FROM saas.relance r
                      WHERE r.groupe_id = c.groupe_id AND r.type = c.type AND r.cle = c.cle)
$$;

-- -----------------------------------------------------------------------------
-- Console Burinfort : preuve de signature électronique d'une résiliation (document.signature,
-- voir aussi V052). Lecture transverse, comme les autres fonctions saas.console_*.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION saas.console_signatures_resiliation(p_groupe_id uuid)
RETURNS TABLE (
    signe_le timestamptz, signataire text, mode_signature text, empreinte_signee text,
    adresse_ip text, agent_utilisateur text, motif text, html text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT s.signe_le,
           coalesce(nullif(trim(coalesce(a.prenoms, '') || ' ' || coalesce(a.nom, '')), ''), u.email, '—'),
           s.mode_signature, s.empreinte_signee,
           s.preuve ->> 'adresseIp', s.preuve ->> 'agentUtilisateur',
           s.preuve -> 'contenu' ->> 'motif', s.preuve -> 'contenu' ->> 'html'
    FROM document.signature s
    LEFT JOIN identite.utilisateur u ON u.id = s.signataire_utilisateur_id
    LEFT JOIN referentiel.agent a ON a.id = coalesce(s.signataire_agent_id, u.agent_id)
    WHERE s.objet_type = 'resiliation_abonnement' AND s.objet_id = p_groupe_id
    ORDER BY s.signe_le DESC
$$;

SELECT socle.transferer_propriete();
SELECT socle.appliquer_securite();

-- abonnement_du_groupe et console_clients ont été DROP puis recréées (changement des colonnes de
-- sortie) : leurs privilèges d'exécution (accordés en V045/V046) doivent être redonnés.
REVOKE ALL ON FUNCTION saas.demander_resiliation(uuid, text), saas.annuler_resiliation(uuid),
                       saas.appliquer_resiliations_echues(), saas.previsualiser_resiliation(uuid),
                       saas.console_signatures_resiliation(uuid), saas.abonnement_du_groupe(uuid),
                       saas.console_clients() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION saas.demander_resiliation(uuid, text), saas.annuler_resiliation(uuid),
                          saas.appliquer_resiliations_echues(), saas.previsualiser_resiliation(uuid),
                          saas.console_signatures_resiliation(uuid), saas.abonnement_du_groupe(uuid),
                          saas.console_clients() TO sigp_app;
