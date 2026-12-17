-- =============================================================================
-- SIGP — V065 : reporting — cumul des amortissements calculé en direct
--
-- Constat : le registre (E01), les biens totalement amortis (E10), le patrimoine par financement
-- (E16) et les indicateurs lisaient reporting.mv_cumul_plan, vue matérialisée que seul un
-- traitement de fond (jamais mis en place) devait rafraîchir. La valeur nette comptable affichée
-- restait donc figée : ni les dotations validées ni les cumuls repris n'y apparaissaient.
--
-- La vue matérialisée est remplacée par une vue ordinaire de mêmes colonnes. Le cumul est sommé
-- plan par plan (index ix_ligne_amort_plan), pour les seuls biens de l'entité consultée.
-- =============================================================================

CREATE VIEW reporting.v_cumul_plan WITH (security_barrier = true) AS
SELECT p.id AS plan_id,
       p.entite_id,
       p.bien_id,
       p.type_plan,
       p.methode,
       p.base_amortissable,
       p.valeur_residuelle,
       p.cumul_initial + coalesce((
           SELECT sum(l.dotation)
           FROM comptabilite.ligne_amortissement l
           WHERE l.plan_id = p.id AND l.statut = 'COMPTABILISEE' AND l.type_ligne <> 'REPRISE_INITIALE'
       ), 0) AS cumul_amortissements,
       (SELECT max(l.date_fin_periode)
        FROM comptabilite.ligne_amortissement l
        WHERE l.plan_id = p.id AND l.statut = 'COMPTABILISEE') AS derniere_periode_comptabilisee
FROM comptabilite.plan_amortissement p
WHERE p.courant
  AND p.entite_id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[]);
COMMENT ON VIEW reporting.v_cumul_plan IS
    'Cumul des amortissements par plan courant (cumul repris + dotations et extournes comptabilisées), calculé en direct. Remplace mv_cumul_plan (V065).';

-- Les quatre vues qui lisaient la vue matérialisée lisent désormais la vue en direct, sans autre changement.
DO $$
DECLARE
    v_vue text;
BEGIN
    FOREACH v_vue IN ARRAY ARRAY['v_registre_biens', 'v_biens_totalement_amortis',
                                 'v_patrimoine_financement', 'v_indicateurs_entite'] LOOP
        EXECUTE format('CREATE OR REPLACE VIEW reporting.%I WITH (security_barrier = true) AS %s', v_vue,
                       replace(pg_get_viewdef(format('reporting.%I', v_vue)::regclass),
                               'reporting.mv_cumul_plan', 'reporting.v_cumul_plan'));
    END LOOP;
END $$;

DROP FUNCTION reporting.rafraichir();
-- Sans CASCADE : la suppression échoue si une vue en dépend encore.
DROP MATERIALIZED VIEW reporting.mv_cumul_plan;

SELECT socle.transferer_propriete();
SELECT socle.appliquer_securite();
