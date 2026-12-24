-- V084 — Amortissement par unités d'œuvre (SYSCOHADA : méthode des unités de production).
-- La catégorie porte l'unité (km, heures…) et le nombre total d'unités attendu sur la vie du bien ;
-- les dotations suivent les relevés d'unités consommées (comptabilite.releve_unite_oeuvre).
-- Pas de balayage des autres tables (application en marche en ligne).

LOCK TABLE referentiel.parametre_plan_categorie IN ACCESS EXCLUSIVE MODE;

ALTER TABLE referentiel.parametre_plan_categorie
    ADD COLUMN unites_totales numeric(18,3) CHECK (unites_totales IS NULL OR unites_totales > 0),
    ADD CONSTRAINT ck_param_plan_uo_total CHECK (methode <> 'UNITES_OEUVRE' OR unites_totales IS NOT NULL);
COMMENT ON COLUMN referentiel.parametre_plan_categorie.unites_totales IS
    'Unités d''œuvre attendues sur la vie d''un bien de la catégorie (ex. 300 000 km), méthode UNITES_OEUVRE (V084).';

-- Unités d'œuvre communes à toutes les organisations.
INSERT INTO referentiel.valeur_referentiel (type_referentiel, code, libelle, systeme, ordre, cree_par)
VALUES ('UNITE_OEUVRE', 'KM',    'Kilomètres parcourus',      true, 1, '00000000-0000-0000-0000-000000000000'),
       ('UNITE_OEUVRE', 'HEURE', 'Heures de fonctionnement',  true, 2, '00000000-0000-0000-0000-000000000000'),
       ('UNITE_OEUVRE', 'CYCLE', 'Cycles',                    true, 3, '00000000-0000-0000-0000-000000000000'),
       ('UNITE_OEUVRE', 'UNITE', 'Unités produites',          true, 4, '00000000-0000-0000-0000-000000000000')
ON CONFLICT ON CONSTRAINT ux_valeur_referentiel DO NOTHING;
