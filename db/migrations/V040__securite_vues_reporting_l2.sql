-- =============================================================================
-- SIGP — V040 : sécuriser les vues reporting L2 (GMAO / consolidation)
-- Les vues V031/V032 n'avaient ni security_barrier ni filtre sigp.entites,
-- contrairement au modèle V013 → risque de fuite multi-entités pour
-- sigp_app / sigp_lecture_bi (owner migration contourne la RLS sous-jacente).
-- =============================================================================

DROP VIEW IF EXISTS reporting.v_ordres_travail;
DROP VIEW IF EXISTS reporting.v_conformite_echeances;
DROP VIEW IF EXISTS reporting.v_consolidation_gestion;

CREATE VIEW reporting.v_ordres_travail WITH (security_barrier = true) AS
SELECT
    ot.id,
    ot.entite_id,
    ot.numero,
    ot.bien_id,
    b.code_bien,
    b.libelle AS libelle_bien,
    b.criticite,
    ot.type_ot,
    ot.statut,
    ot.priorite,
    ot.date_planifiee,
    ot.date_limite_sla,
    ot.cout_main_oeuvre + ot.cout_pieces + ot.cout_externe AS cout_total,
    ot.valide_le,
    ot.cree_le
FROM maintenance.ordre_travail ot
JOIN patrimoine.bien b ON b.id = ot.bien_id
WHERE ot.entite_id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[]);

COMMENT ON VIEW reporting.v_ordres_travail IS
  'Reporting GMAO — OT filtrés par sigp.entites (security_barrier).';

CREATE VIEW reporting.v_conformite_echeances WITH (security_barrier = true) AS
SELECT
    e.id,
    e.entite_id,
    e.code,
    e.libelle,
    e.domaine,
    e.prochaine_echeance,
    e.alerte_jours_avant,
    e.actif,
    CASE
        WHEN e.prochaine_echeance IS NULL THEN 'SANS_ECHEANCE'
        WHEN e.prochaine_echeance < CURRENT_DATE THEN 'EN_RETARD'
        WHEN e.prochaine_echeance <= CURRENT_DATE + e.alerte_jours_avant THEN 'ALERTE'
        ELSE 'OK'
    END AS statut_echeance
FROM maintenance.exigence_conformite e
WHERE e.entite_id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[]);

COMMENT ON VIEW reporting.v_conformite_echeances IS
  'Reporting conformité — échéances filtrées par sigp.entites (security_barrier).';

CREATE VIEW reporting.v_consolidation_gestion WITH (security_barrier = true) AS
SELECT
    e.groupe_id,
    e.id AS entite_id,
    e.code AS entite_code,
    e.raison_sociale,
    e.devise_tenue,
    count(*) FILTER (WHERE b.statut NOT IN ('SORTI', 'REFORME')) AS nb_biens_actifs,
    coalesce(sum(b.valeur_origine) FILTER (WHERE b.statut NOT IN ('SORTI', 'REFORME')), 0) AS valeur_brute
FROM referentiel.entite e
LEFT JOIN patrimoine.bien b ON b.entite_id = e.id
WHERE e.id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[])
GROUP BY e.groupe_id, e.id, e.code, e.raison_sociale, e.devise_tenue;

COMMENT ON VIEW reporting.v_consolidation_gestion IS
  'Consolidation de gestion — entités du périmètre sigp.entites (security_barrier).';

GRANT SELECT ON reporting.v_ordres_travail TO sigp_app, sigp_lecture_bi;
GRANT SELECT ON reporting.v_conformite_echeances TO sigp_app, sigp_lecture_bi;
GRANT SELECT ON reporting.v_consolidation_gestion TO sigp_app, sigp_lecture_bi;

SELECT socle.transferer_propriete();
