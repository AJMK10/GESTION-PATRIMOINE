-- =============================================================================
-- SIGP — V077 : SaaS — paquets de biens achetés par le client
--
-- Un client qui atteint le plafond de son offre achète des paquets de biens (ex. 100 biens).
-- Achat en cours de période : seuls les jours restants sont facturés ; ensuite le prix des paquets
-- s'ajoute à chaque échéance. Changer d'offre remplace les paquets (choisis à nouveau).
-- Plafond effectif = plafond de l'offre + biens accordés par Burinfort + paquets × taille du paquet.
-- =============================================================================

ALTER TABLE saas.offre
    ADD COLUMN paquet_biens integer CHECK (paquet_biens IS NULL OR paquet_biens > 0),
    ADD COLUMN prix_paquet_mensuel_xof numeric(18, 2) CHECK (prix_paquet_mensuel_xof IS NULL OR prix_paquet_mensuel_xof > 0),
    ADD COLUMN prix_paquet_annuel_xof numeric(18, 2) CHECK (prix_paquet_annuel_xof IS NULL OR prix_paquet_annuel_xof > 0);
COMMENT ON COLUMN saas.offre.paquet_biens IS 'Biens par paquet vendu en plus de l''offre ; NULL = pas de paquets pour cette offre.';

-- Prix de départ, au prorata du prix de l'offre (à ajuster dans la console Burinfort).
UPDATE saas.offre
   SET paquet_biens = 100,
       prix_paquet_mensuel_xof = greatest(1, ceil(prix_mensuel_xof * 100 / plafond_biens)),
       prix_paquet_annuel_xof = greatest(1, ceil(prix_annuel_xof * 100 / plafond_biens))
 WHERE NOT sur_devis AND plafond_biens IS NOT NULL AND plafond_biens > 0
   AND prix_mensuel_xof IS NOT NULL AND prix_annuel_xof IS NOT NULL;

ALTER TABLE saas.abonnement ADD COLUMN paquets integer NOT NULL DEFAULT 0 CHECK (paquets BETWEEN 0 AND 100000);
COMMENT ON COLUMN saas.abonnement.paquets IS 'Paquets de biens payés par le client (taille : saas.offre.paquet_biens).';

ALTER TABLE saas.facture
    ADD COLUMN nature text NOT NULL DEFAULT 'ABONNEMENT' CHECK (nature IN ('ABONNEMENT', 'PAQUETS')),
    ADD COLUMN paquets integer NOT NULL DEFAULT 0 CHECK (paquets >= 0),
    ADD COLUMN montant_paquets_ht numeric(18, 2) NOT NULL DEFAULT 0 CHECK (montant_paquets_ht >= 0);
COMMENT ON COLUMN saas.facture.nature IS 'ABONNEMENT : période d''abonnement (paquets compris) ; PAQUETS : achat de paquets jusqu''à l''échéance.';
COMMENT ON COLUMN saas.facture.paquets IS 'ABONNEMENT : paquets compris dans la période ; PAQUETS : paquets ajoutés par cet achat.';

-- -----------------------------------------------------------------------------
-- Plafond de biens : paquets compris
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
        SELECT DISTINCT e.groupe_id,
               o.plafond_biens + a.biens_supplementaires + a.paquets * coalesce(o.paquet_biens, 0) AS plafond_biens,
               o.libelle, o.paquet_biens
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
                DETAIL = format('Vous avez atteint la limite de votre offre %s (%s biens). %s',
                                r.libelle, r.plafond_biens,
                                CASE WHEN r.paquet_biens IS NOT NULL
                                     THEN format('Achetez des paquets de %s biens ou passez à l''offre supérieure dans Abonnement.', r.paquet_biens)
                                     ELSE 'Passez à l''offre supérieure dans Abonnement.' END);
        END IF;
    END LOOP;
    RETURN NULL;
END;
$$;

-- -----------------------------------------------------------------------------
-- Console : paquets des clients et réglage des paquets par offre
-- -----------------------------------------------------------------------------
DROP FUNCTION saas.console_clients();
CREATE FUNCTION saas.console_clients()
RETURNS TABLE (
    groupe_id uuid, code text, organisation text, type_client text, pays char(2), email text, telephone text,
    offre text, statut text, periodicite text, fin_essai_le timestamptz, prochaine_echeance date,
    biens bigint, plafond_biens integer, biens_supplementaires integer,
    utilisateurs bigint, plafond_utilisateurs integer, inscrit_le timestamptz,
    total_paye numeric, dernier_paiement_le timestamptz,
    fin_prevue_le date, resiliation_demandee_le timestamptz, resiliation_motif text,
    biens_achetes integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT a.groupe_id, g.code, g.libelle,
           (SELECT e.type_organisation FROM referentiel.entite e
             WHERE e.groupe_id = a.groupe_id ORDER BY e.cree_le LIMIT 1),
           a.pays, i.email, i.telephone,
           o.libelle, a.statut, a.periodicite, a.fin_essai_le, a.prochaine_echeance,
           (SELECT count(*) FROM patrimoine.bien b JOIN referentiel.entite e ON e.id = b.entite_id
             WHERE e.groupe_id = a.groupe_id AND b.statut <> 'SORTI'),
           o.plafond_biens, a.biens_supplementaires,
           (SELECT count(*) FROM identite.utilisateur u JOIN referentiel.entite e ON e.id = u.entite_rattachement_id
             WHERE e.groupe_id = a.groupe_id AND u.statut NOT IN ('SUSPENDU', 'EXPIRE')),
           o.plafond_utilisateurs, a.debut_le,
           coalesce((SELECT sum(p.montant) FROM saas.paiement p
                      WHERE p.groupe_id = a.groupe_id AND p.statut = 'REUSSI' AND p.prestataire <> 'SIMULATION'), 0),
           (SELECT max(p.confirme_le) FROM saas.paiement p
             WHERE p.groupe_id = a.groupe_id AND p.statut = 'REUSSI' AND p.prestataire <> 'SIMULATION'),
           a.fin_prevue_le, a.resiliation_demandee_le, a.resiliation_motif,
           a.paquets * coalesce(o.paquet_biens, 0)
    FROM saas.abonnement a
    JOIN referentiel.groupe g ON g.id = a.groupe_id
    JOIN saas.offre o ON o.code = a.offre_code
    LEFT JOIN LATERAL (SELECT x.email, x.telephone FROM saas.inscription x
                        WHERE x.groupe_id = a.groupe_id ORDER BY x.cree_le LIMIT 1) i ON true
    ORDER BY a.debut_le DESC
$$;

DROP FUNCTION saas.console_offres();
CREATE FUNCTION saas.console_offres()
RETURNS TABLE (
    code text, libelle text, accroche text, prix_mensuel double precision, prix_annuel double precision,
    plafond_biens integer, plafond_utilisateurs integer, plafond_entites integer,
    modules text[], avantages text[], sur_devis boolean, mise_en_avant boolean, publique boolean,
    clientele text[], version integer, clients integer,
    paquet_biens integer, prix_paquet_mensuel double precision, prix_paquet_annuel double precision
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT o.code, o.libelle, o.accroche, o.prix_mensuel_xof::float8, o.prix_annuel_xof::float8,
           o.plafond_biens, o.plafond_utilisateurs, o.plafond_entites,
           o.modules, o.avantages, o.sur_devis, o.mise_en_avant, o.publique, o.clientele, o.version,
           (SELECT count(*)::int FROM saas.abonnement a WHERE a.offre_code = o.code AND a.statut <> 'RESILIE'),
           o.paquet_biens, o.prix_paquet_mensuel_xof::float8, o.prix_paquet_annuel_xof::float8
    FROM saas.offre o ORDER BY o.ordre
$$;

-- Réglage des paquets d'une offre (taille et prix) ; tracé comme les autres modifications d'offre.
CREATE FUNCTION saas.console_modifier_paquets(
    p_code text, p_version integer, p_par text,
    p_paquet_biens integer, p_prix_mensuel numeric, p_prix_annuel numeric
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_avant saas.offre;
    v_apres saas.offre;
BEGIN
    SELECT * INTO v_avant FROM saas.offre WHERE code = p_code FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'SG021', MESSAGE = 'OFFRE_INTROUVABLE', DETAIL = 'Offre introuvable.';
    END IF;
    IF v_avant.version <> p_version THEN
        RAISE EXCEPTION USING ERRCODE = 'SG021', MESSAGE = 'OFFRE_MODIFIEE',
            DETAIL = 'Cette offre vient d''être modifiée par quelqu''un d''autre : rechargez la page.';
    END IF;
    IF p_paquet_biens IS NOT NULL AND (p_prix_mensuel IS NULL OR p_prix_annuel IS NULL) THEN
        RAISE EXCEPTION USING ERRCODE = 'SG021', MESSAGE = 'PAQUET_SANS_PRIX',
            DETAIL = 'Indiquez le prix du paquet au mois et à l''année.';
    END IF;
    IF p_paquet_biens IS NULL AND EXISTS (SELECT 1 FROM saas.abonnement a
                                          WHERE a.offre_code = p_code AND a.paquets > 0 AND a.statut <> 'RESILIE') THEN
        RAISE EXCEPTION USING ERRCODE = 'SG021', MESSAGE = 'PAQUETS_EN_COURS',
            DETAIL = 'Des clients ont déjà acheté des paquets sur cette offre : on ne peut pas les supprimer.';
    END IF;
    UPDATE saas.offre o
       SET paquet_biens = p_paquet_biens,
           prix_paquet_mensuel_xof = CASE WHEN p_paquet_biens IS NULL THEN NULL ELSE p_prix_mensuel END,
           prix_paquet_annuel_xof = CASE WHEN p_paquet_biens IS NULL THEN NULL ELSE p_prix_annuel END,
           modifie_le = now(), version = o.version + 1
     WHERE o.code = p_code
    RETURNING * INTO v_apres;
    INSERT INTO saas.offre_historique (offre_code, modifie_par, avant, apres)
    SELECT p_code, p_par, jsonb_object_agg(a.key, a.value), jsonb_object_agg(a.key, b.value)
    FROM jsonb_each(to_jsonb(v_avant)) a JOIN jsonb_each(to_jsonb(v_apres)) b USING (key)
    WHERE a.value IS DISTINCT FROM b.value AND a.key NOT IN ('version', 'modifie_le')
    HAVING count(*) > 0;
END;
$$;

REVOKE ALL ON FUNCTION saas.console_clients(), saas.console_offres(),
    saas.console_modifier_paquets(text, integer, text, integer, numeric, numeric) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION saas.console_clients(), saas.console_offres(),
    saas.console_modifier_paquets(text, integer, text, integer, numeric, numeric) TO sigp_app;

SELECT socle.transferer_propriete();
