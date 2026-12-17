-- =============================================================================
-- SIGP — V072 : SaaS — modification des offres depuis la console Burinfort
--
-- Les factures émises gardent leur montant ; le nouveau prix s'applique au prochain paiement.
-- Chaque modification est gardée avec son auteur, l'ancienne et la nouvelle valeur.
-- =============================================================================

ALTER TABLE saas.offre ADD COLUMN version integer NOT NULL DEFAULT 0;

CREATE TABLE saas.offre_historique (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    offre_code   text NOT NULL REFERENCES saas.offre (code),
    modifie_par  text NOT NULL,
    avant        jsonb NOT NULL,
    apres        jsonb NOT NULL,
    cree_le      timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE saas.offre_historique IS 'Modifications des offres faites depuis la console (champs changés seulement).';
CREATE INDEX ix_offre_historique ON saas.offre_historique (cree_le DESC);

CREATE FUNCTION saas.console_offres()
RETURNS TABLE (
    code text, libelle text, accroche text, prix_mensuel double precision, prix_annuel double precision,
    plafond_biens integer, plafond_utilisateurs integer, plafond_entites integer,
    modules text[], avantages text[], sur_devis boolean, mise_en_avant boolean, publique boolean,
    clientele text[], version integer, clients integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT o.code, o.libelle, o.accroche, o.prix_mensuel_xof::float8, o.prix_annuel_xof::float8,
           o.plafond_biens, o.plafond_utilisateurs, o.plafond_entites,
           o.modules, o.avantages, o.sur_devis, o.mise_en_avant, o.publique, o.clientele, o.version,
           (SELECT count(*)::int FROM saas.abonnement a WHERE a.offre_code = o.code AND a.statut <> 'RESILIE')
    FROM saas.offre o ORDER BY o.ordre
$$;

CREATE FUNCTION saas.console_offre_historique(p_limite integer)
RETURNS TABLE (offre text, modifie_par text, avant jsonb, apres jsonb, cree_le timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT o.libelle, h.modifie_par, h.avant, h.apres, h.cree_le
    FROM saas.offre_historique h JOIN saas.offre o ON o.code = h.offre_code
    ORDER BY h.cree_le DESC, h.id DESC
    LIMIT least(greatest(p_limite, 1), 200)
$$;

-- p_modules : modules au choix seulement ; ceux du socle (p_modules_choix ne les cite pas) sont conservés.
CREATE FUNCTION saas.console_modifier_offre(
    p_code text, p_version integer, p_par text, p_libelle text, p_accroche text,
    p_prix_mensuel numeric, p_prix_annuel numeric,
    p_plafond_biens integer, p_plafond_utilisateurs integer, p_plafond_entites integer,
    p_modules text[], p_modules_choix text[], p_avantages text[], p_mise_en_avant boolean, p_publique boolean
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_avant saas.offre;
    v_apres saas.offre;
BEGIN
    -- Deux équipiers ne peuvent pas masquer en même temps les deux dernières offres d'un type de client.
    PERFORM pg_advisory_xact_lock(hashtextextended('saas.offre', 0));
    SELECT * INTO v_avant FROM saas.offre WHERE code = p_code FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'SG021', MESSAGE = 'OFFRE_INTROUVABLE', DETAIL = 'Offre introuvable.';
    END IF;
    IF v_avant.version <> p_version THEN
        RAISE EXCEPTION USING ERRCODE = 'SG021', MESSAGE = 'OFFRE_MODIFIEE',
            DETAIL = 'Cette offre vient d''être modifiée par quelqu''un d''autre : rechargez la page.';
    END IF;

    UPDATE saas.offre o
       SET libelle = p_libelle, accroche = p_accroche,
           prix_mensuel_xof = CASE WHEN o.sur_devis THEN o.prix_mensuel_xof ELSE p_prix_mensuel END,
           prix_annuel_xof = CASE WHEN o.sur_devis THEN o.prix_annuel_xof ELSE p_prix_annuel END,
           plafond_biens = p_plafond_biens, plafond_utilisateurs = p_plafond_utilisateurs,
           plafond_entites = p_plafond_entites,
           modules = ARRAY(SELECT m FROM unnest(o.modules) m WHERE m <> ALL (p_modules_choix)) || p_modules,
           avantages = p_avantages, mise_en_avant = p_mise_en_avant, publique = p_publique,
           modifie_le = now(), version = o.version + 1
     WHERE o.code = p_code
    RETURNING * INTO v_apres;

    -- Une seule offre « la plus choisie » par type de client.
    IF p_mise_en_avant THEN
        UPDATE saas.offre o SET mise_en_avant = false, version = o.version + 1
         WHERE o.code <> p_code AND o.mise_en_avant AND o.clientele && v_apres.clientele;
    END IF;

    -- Sans offre visible, plus aucun client de ce type ne pourrait s'inscrire.
    IF v_avant.publique AND NOT p_publique AND NOT v_avant.sur_devis AND EXISTS (
        SELECT 1 FROM unnest(v_avant.clientele) AS t (type_client)
         WHERE NOT EXISTS (SELECT 1 FROM saas.offre o
                            WHERE o.publique AND NOT o.sur_devis AND t.type_client = ANY (o.clientele))) THEN
        RAISE EXCEPTION USING ERRCODE = 'SG021', MESSAGE = 'DERNIERE_OFFRE',
            DETAIL = 'C''est la seule offre à laquelle ces clients peuvent s''inscrire : elle doit rester visible.';
    END IF;

    INSERT INTO saas.offre_historique (offre_code, modifie_par, avant, apres)
    SELECT p_code, p_par, jsonb_object_agg(a.key, a.value), jsonb_object_agg(a.key, b.value)
    FROM jsonb_each(to_jsonb(v_avant)) a JOIN jsonb_each(to_jsonb(v_apres)) b USING (key)
    WHERE a.value IS DISTINCT FROM b.value AND a.key NOT IN ('version', 'modifie_le')
    HAVING count(*) > 0;
END;
$$;

REVOKE ALL ON FUNCTION saas.console_offres(), saas.console_offre_historique(integer),
    saas.console_modifier_offre(text, integer, text, text, text, numeric, numeric, integer, integer, integer,
                                text[], text[], text[], boolean, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION saas.console_offres(), saas.console_offre_historique(integer),
    saas.console_modifier_offre(text, integer, text, text, text, numeric, numeric, integer, integer, integer,
                                text[], text[], text[], boolean, boolean) TO sigp_app;

SELECT socle.transferer_propriete();
