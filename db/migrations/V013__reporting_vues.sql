-- =============================================================================
-- SIGP — V013 : schéma reporting (vues des états standards et du tableau de bord)
-- Exigences : EF-PIL-01, EF-PIL-03, EF-PIL-06, EF-CPT-07, ENF-PERF-03 ; règle RG-T01 ; décisions D-11, Q-37, Q-89
--
-- Les vues appartiennent à sigp_migration (qui contourne la RLS) : chacune filtre donc
-- explicitement sur sigp.entites et est déclarée security_barrier. Les vues matérialisées
-- ne sont jamais exposées directement (aucun GRANT) ; elles sont lues à travers une vue filtrée.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Cumul des amortissements comptabilisés par plan courant (rafraîchi après chaque traitement)
-- -----------------------------------------------------------------------------
CREATE MATERIALIZED VIEW reporting.mv_cumul_plan AS
SELECT p.id                    AS plan_id,
       p.entite_id,
       p.bien_id,
       p.type_plan,
       p.methode,
       p.base_amortissable,
       p.valeur_residuelle,
       p.cumul_initial + coalesce(sum(l.dotation) FILTER (WHERE l.statut = 'COMPTABILISEE' AND l.type_ligne <> 'REPRISE_INITIALE'), 0)
                               AS cumul_amortissements,
       max(l.date_fin_periode) FILTER (WHERE l.statut = 'COMPTABILISEE') AS derniere_periode_comptabilisee
FROM comptabilite.plan_amortissement p
LEFT JOIN comptabilite.ligne_amortissement l ON l.plan_id = p.id
WHERE p.courant
GROUP BY p.id
WITH NO DATA;

CREATE UNIQUE INDEX ux_mv_cumul_plan ON reporting.mv_cumul_plan (plan_id);
CREATE INDEX ix_mv_cumul_plan_bien ON reporting.mv_cumul_plan (bien_id, type_plan);
CREATE INDEX ix_mv_cumul_plan_entite ON reporting.mv_cumul_plan (entite_id, type_plan);
COMMENT ON MATERIALIZED VIEW reporting.mv_cumul_plan IS 'Cumul des amortissements comptabilisés par plan courant (cumul repris + dotations et extournes comptabilisées). Rafraîchie par reporting.rafraichir() après chaque traitement définitif ; jamais exposée directement (pas de RLS sur une vue matérialisée, Q-89).';

CREATE OR REPLACE FUNCTION reporting.rafraichir()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_matviews WHERE schemaname = 'reporting' AND matviewname = 'mv_cumul_plan' AND ispopulated) THEN
        REFRESH MATERIALIZED VIEW CONCURRENTLY reporting.mv_cumul_plan;
    ELSE
        REFRESH MATERIALIZED VIEW reporting.mv_cumul_plan;
    END IF;
END $$;
COMMENT ON FUNCTION reporting.rafraichir() IS 'Rafraîchit les vues matérialisées du reporting (CONCURRENTLY quand elles sont déjà peuplées). Appelée par le worker après un traitement de dotation, une clôture ou une exécution de sortie.';
REVOKE EXECUTE ON FUNCTION reporting.rafraichir() FROM PUBLIC;

REFRESH MATERIALIZED VIEW reporting.mv_cumul_plan;

-- -----------------------------------------------------------------------------
-- E01 — Registre des immobilisations (situation courante)
-- -----------------------------------------------------------------------------
CREATE VIEW reporting.v_registre_biens WITH (security_barrier = true) AS
SELECT b.entite_id,
       e.code                          AS entite_code,
       b.id                            AS bien_id,
       b.code_bien,
       b.ancien_code,
       b.libelle,
       b.nature,
       b.statut,
       c.code                          AS categorie_code,
       c.libelle                       AS categorie_libelle,
       b.numero_serie,
       b.quantite,
       b.mode_entree,
       b.date_acquisition,
       b.date_mise_en_service,
       b.valeur_origine,
       coalesce(m.cumul_amortissements, 0)                    AS cumul_amortissements,
       b.valeur_origine - coalesce(m.cumul_amortissements, 0) AS vnc,
       CASE WHEN m.base_amortissable > 0
            THEN round(coalesce(m.cumul_amortissements, 0) / m.base_amortissable, 4) END AS taux_vetuste,
       m.methode,
       site.code                       AS site_code,
       loc.code                        AS localisation_code,
       loc.libelle                     AS localisation_libelle,
       s.code                          AS structure_code,
       s.libelle                       AS structure_libelle,
       ag.matricule                    AS detenteur_matricule,
       CASE WHEN ag.id IS NOT NULL THEN ag.nom || ' ' || ag.prenoms END AS detenteur_nom,
       b.type_affectation,
       b.date_sortie,
       b.mode_sortie
FROM patrimoine.bien b
JOIN referentiel.entite e          ON e.id = b.entite_id
JOIN referentiel.categorie c       ON c.id = b.categorie_id
LEFT JOIN reporting.mv_cumul_plan m ON m.bien_id = b.id AND m.type_plan = 'COMPTABLE'
LEFT JOIN referentiel.localisation site ON site.id = b.site_id
LEFT JOIN referentiel.localisation loc  ON loc.id = b.localisation_id
LEFT JOIN referentiel.structure s  ON s.id = b.structure_id
LEFT JOIN referentiel.agent ag     ON ag.id = b.detenteur_agent_id
WHERE b.entite_id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[]);
COMMENT ON VIEW reporting.v_registre_biens IS 'E01 Registre des immobilisations, E07 par localisation, E08 par détenteur (EF-PIL-06, EF-CPT-07) : situation courante avec VNC du plan comptable et taux de vétusté = cumul / base amortissable (Q-37). Les arrêtés à date passée sont calculés par l''application à partir des historiques.';

-- -----------------------------------------------------------------------------
-- E03 / E04 — Lignes d'amortissement et dotations par période, catégorie et centre de coût
-- -----------------------------------------------------------------------------
CREATE VIEW reporting.v_lignes_amortissement WITH (security_barrier = true) AS
SELECT l.entite_id,
       l.bien_id,
       b.code_bien,
       b.libelle,
       l.plan_id,
       l.type_plan,
       p.numero_version              AS version_plan,
       p.methode,
       l.date_debut_periode,
       l.date_fin_periode,
       l.nb_jours,
       l.base,
       l.dotation,
       l.cumul_debut,
       l.cumul_fin,
       l.vnc_fin,
       l.type_ligne,
       l.statut,
       l.traitement_id
FROM comptabilite.ligne_amortissement l
JOIN comptabilite.plan_amortissement p ON p.id = l.plan_id
JOIN patrimoine.bien b                 ON b.id = l.bien_id
WHERE l.entite_id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[]);
COMMENT ON VIEW reporting.v_lignes_amortissement IS 'E03 Tableau d''amortissement d''un bien (toutes versions de plan, lignes prévisionnelles, simulées et comptabilisées).';

CREATE VIEW reporting.v_dotations_periode WITH (security_barrier = true) AS
SELECT l.entite_id,
       per.exercice_id,
       l.periode_id,
       per.date_debut                AS periode_debut,
       per.date_fin                  AS periode_fin,
       l.type_plan,
       b.categorie_id,
       c.code                        AS categorie_code,
       coalesce(l.centre_cout_id, b.centre_cout_id) AS centre_cout_id,
       cc.code                       AS centre_cout_code,
       sum(l.dotation)               AS total_dotations,
       count(DISTINCT l.bien_id)     AS nb_biens
FROM comptabilite.ligne_amortissement l
JOIN patrimoine.bien b           ON b.id = l.bien_id
JOIN referentiel.categorie c     ON c.id = b.categorie_id
LEFT JOIN comptabilite.periode per ON per.id = l.periode_id
LEFT JOIN referentiel.centre_cout cc ON cc.id = coalesce(l.centre_cout_id, b.centre_cout_id)
WHERE l.statut = 'COMPTABILISEE'
  AND l.type_ligne IN ('DOTATION', 'EXTOURNE')
  AND l.entite_id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[])
GROUP BY l.entite_id, per.exercice_id, l.periode_id, per.date_debut, per.date_fin, l.type_plan,
         b.categorie_id, c.code, coalesce(l.centre_cout_id, b.centre_cout_id), cc.code;
COMMENT ON VIEW reporting.v_dotations_periode IS 'E04 Dotations comptabilisées (extournes déduites) par période, plan, catégorie et centre de coût. Le compte est résolu par le schéma comptable de l''entité et les comptes de la catégorie (US-056, US-012).';

-- -----------------------------------------------------------------------------
-- E05 — Acquisitions ; E06 — Sorties et résultats de cession
-- -----------------------------------------------------------------------------
CREATE VIEW reporting.v_acquisitions WITH (security_barrier = true) AS
SELECT b.entite_id,
       b.id                     AS bien_id,
       b.code_bien,
       b.libelle,
       b.mode_entree,
       b.origine_creation,
       b.date_acquisition,
       b.date_mise_en_service,
       b.valeur_acquisition_ht,
       b.frais_accessoires,
       b.valeur_origine,
       b.devise_origine,
       b.montant_devise_origine,
       c.code                   AS categorie_code,
       f.raison_sociale         AS fournisseur,
       pe.numero                AS numero_piece_entree,
       pe.type_piece            AS type_piece_entree
FROM patrimoine.bien b
JOIN referentiel.categorie c          ON c.id = b.categorie_id
LEFT JOIN referentiel.fournisseur f   ON f.id = b.fournisseur_id
LEFT JOIN acquisition.piece_entree pe ON pe.id = b.piece_entree_id
WHERE b.entite_id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[]);
COMMENT ON VIEW reporting.v_acquisitions IS 'E05 Acquisitions et entrées de la période (filtrer sur date_acquisition), par mode d''entrée.';

CREATE VIEW reporting.v_sorties WITH (security_barrier = true) AS
SELECT l.entite_id,
       x.numero                 AS numero_execution,
       x.date_sortie,
       d.numero                 AS numero_dossier,
       d.nature                 AS nature_dossier,
       l.bien_id,
       b.code_bien,
       b.libelle,
       x.mode_sortie,
       l.valeur_brute,
       l.dotation_complementaire,
       l.cumul_amortissements,
       l.depreciations_cumulees,
       l.vnc_sortie,
       l.reprise_derogatoire,
       l.prix_cession,
       l.resultat_sortie,
       (SELECT coalesce(sum(i.montant), 0)
          FROM sortie.indemnite_assurance i
         WHERE i.dossier_id = d.id AND i.bien_id = l.bien_id AND i.statut = 'VALIDEE') AS indemnite_assurance
FROM sortie.ligne_execution_sortie l
JOIN sortie.execution_sortie x ON x.id = l.execution_id
JOIN sortie.dossier_sortie d   ON d.id = x.dossier_id
JOIN patrimoine.bien b         ON b.id = l.bien_id
WHERE x.statut = 'VALIDEE'
  AND l.type_plan = 'COMPTABLE'
  AND l.calcul_resultat
  AND l.entite_id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[]);
COMMENT ON VIEW reporting.v_sorties IS 'E06 Sorties validées et résultats de sortie du plan comptable (RG-SOR-02), indemnité d''assurance affichée à côté sans modifier le résultat (Q-67). Les transferts sortants inter-sociétés et les restitutions (sans résultat) en sont exclus (Q-47, Q-87).';

-- -----------------------------------------------------------------------------
-- E09 — Écarts d'inventaire valorisés
-- -----------------------------------------------------------------------------
CREATE VIEW reporting.v_ecarts_inventaire WITH (security_barrier = true) AS
SELECT ec.entite_id,
       ca.id                    AS campagne_id,
       ca.code                  AS campagne_code,
       ca.statut                AS campagne_statut,
       ec.id                    AS ecart_id,
       ec.type_ecart,
       ec.statut,
       ec.decision,
       ec.justification,
       ec.valeur_reference,
       b.code_bien,
       b.libelle,
       fp.code_provisoire
FROM inventaire.ecart_inventaire ec
JOIN inventaire.campagne ca            ON ca.id = ec.campagne_id
LEFT JOIN patrimoine.bien b            ON b.id = ec.bien_id
LEFT JOIN inventaire.fiche_provisoire fp ON fp.id = ec.fiche_provisoire_id
WHERE ec.entite_id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[]);
COMMENT ON VIEW reporting.v_ecarts_inventaire IS 'E09 Écarts d''inventaire valorisés (valeur de référence figée à l''ouverture) et décisions.';

-- -----------------------------------------------------------------------------
-- E10 — Biens totalement amortis encore en service
-- -----------------------------------------------------------------------------
CREATE VIEW reporting.v_biens_totalement_amortis WITH (security_barrier = true) AS
SELECT b.entite_id,
       b.id                     AS bien_id,
       b.code_bien,
       b.libelle,
       c.code                   AS categorie_code,
       b.date_mise_en_service,
       b.valeur_origine,
       m.cumul_amortissements,
       m.derniere_periode_comptabilisee
FROM patrimoine.bien b
JOIN referentiel.categorie c   ON c.id = b.categorie_id
JOIN reporting.mv_cumul_plan m ON m.bien_id = b.id AND m.type_plan = 'COMPTABLE'
WHERE b.statut IN ('EN_SERVICE', 'EN_STOCK', 'EN_PRET', 'EN_MAINTENANCE')
  AND m.methode <> 'NON_AMORTISSABLE'
  AND m.cumul_amortissements >= m.base_amortissable - m.valeur_residuelle
  AND b.entite_id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[]);
COMMENT ON VIEW reporting.v_biens_totalement_amortis IS 'E10 Biens totalement amortis (plan comptable) encore détenus.';

-- -----------------------------------------------------------------------------
-- E16 — Patrimoine par source de financement / bailleur
-- -----------------------------------------------------------------------------
CREATE VIEW reporting.v_patrimoine_financement WITH (security_barrier = true) AS
SELECT b.entite_id,
       sf.code                  AS source_financement,
       bl.code                  AS bailleur,
       pr.code                  AS projet,
       count(*)                 AS nb_biens,
       sum(b.valeur_origine)    AS valeur_brute,
       sum(b.valeur_origine - coalesce(m.cumul_amortissements, 0)) AS vnc
FROM patrimoine.bien b
LEFT JOIN referentiel.valeur_referentiel sf ON sf.id = b.source_financement_id
LEFT JOIN referentiel.valeur_referentiel bl ON bl.id = b.bailleur_id
LEFT JOIN referentiel.projet pr             ON pr.id = b.projet_id
LEFT JOIN reporting.mv_cumul_plan m         ON m.bien_id = b.id AND m.type_plan = 'COMPTABLE'
WHERE b.statut <> 'SORTI'
  AND b.entite_id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[])
GROUP BY b.entite_id, sf.code, bl.code, pr.code;
COMMENT ON VIEW reporting.v_patrimoine_financement IS 'E16 Patrimoine détenu par source de financement, bailleur et projet.';

-- -----------------------------------------------------------------------------
-- E18 — Piste d'audit filtrée
-- -----------------------------------------------------------------------------
CREATE VIEW reporting.v_piste_audit WITH (security_barrier = true) AS
SELECT j.id,
       j.horodatage,
       j.entite_id,
       j.utilisateur_id,
       u.identifiant_externe     AS utilisateur,
       j.agit_pour_id,
       j.profil_code,
       j.action,
       j.objet_type,
       j.objet_id,
       j.valeur_avant,
       j.valeur_apres,
       j.motif,
       j.adresse_ip,
       j.correlation_id
FROM audit.journal_audit j
LEFT JOIN identite.utilisateur u ON u.id = j.utilisateur_id
WHERE j.entite_id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[]);
COMMENT ON VIEW reporting.v_piste_audit IS 'E18 Piste d''audit filtrée par entité (EF-ADM-05). Le contrôle d''intégrité se fait par audit.verifier_chaine.';

-- -----------------------------------------------------------------------------
-- Tableau de bord (EF-PIL-01)
-- -----------------------------------------------------------------------------
CREATE VIEW reporting.v_indicateurs_entite WITH (security_barrier = true) AS
SELECT b.entite_id,
       count(*) FILTER (WHERE b.statut <> 'SORTI')                                   AS nb_biens_actifs,
       count(*) FILTER (WHERE b.statut = 'EN_SERVICE')                               AS nb_en_service,
       count(*) FILTER (WHERE b.statut = 'EN_STOCK')                                 AS nb_en_stock,
       count(*) FILTER (WHERE b.statut = 'MANQUANT')                                 AS nb_manquants,
       count(*) FILTER (WHERE b.statut IN ('PROPOSE_REFORME', 'REFORME'))            AS nb_en_reforme,
       sum(b.valeur_origine) FILTER (WHERE b.statut <> 'SORTI')                      AS valeur_brute,
       sum(b.valeur_origine - coalesce(m.cumul_amortissements, 0)) FILTER (WHERE b.statut <> 'SORTI') AS vnc,
       CASE WHEN sum(m.base_amortissable) FILTER (WHERE b.statut <> 'SORTI') > 0
            THEN round(sum(m.cumul_amortissements) FILTER (WHERE b.statut <> 'SORTI')
                       / sum(m.base_amortissable) FILTER (WHERE b.statut <> 'SORTI'), 4) END AS taux_vetuste_moyen
FROM patrimoine.bien b
LEFT JOIN reporting.mv_cumul_plan m ON m.bien_id = b.id AND m.type_plan = 'COMPTABLE'
WHERE b.entite_id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[])
GROUP BY b.entite_id;
COMMENT ON VIEW reporting.v_indicateurs_entite IS 'Indicateurs du tableau de bord par entité (EF-PIL-01, US-100) : nombre de biens par statut, valeur brute, VNC, taux de vétusté pondéré (Q-37).';

SELECT socle.transferer_propriete();
SELECT socle.appliquer_securite();
