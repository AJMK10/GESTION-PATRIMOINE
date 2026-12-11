-- V048 — Schéma comptable standard SYSCOHADA pour chaque espace client SaaS.
--
-- Constat : la validation d'une réception exige un schéma comptable VALIDE (RG-CPT-09) ;
-- seul l'espace de démonstration en possédait un (scripts infra/scripts/*-demo.sql) et aucune
-- API ne permet d'en créer. Un client inscrit en libre-service ne pouvait donc jamais faire
-- entrer un bien. Chaque nouvel espace reçoit désormais le schéma standard ci-dessous, et les
-- espaces SaaS déjà créés sont rattrapés.
--
-- Contenu (identique au schéma de démonstration éprouvé) :
--   ACQUISITION                   D compte immobilisation de la catégorie / C 4011 fournisseurs
--   COUT_IMMOBILISATION_EN_COURS  D 231 immobilisations en cours        / C 4011 fournisseurs
--   MISE_EN_SERVICE_IEC           D compte immobilisation de la catégorie / C 231
--   DOTATION                      D compte de dotation de la catégorie  / C compte d'amortissement
-- Les comptes variables viennent des paramètres comptables de chaque catégorie, validés par le DAF.

CREATE OR REPLACE FUNCTION saas.installer_schema_comptable_standard(
    p_entite_id   uuid,
    p_date_effet  date,
    p_acteur      uuid
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    -- Acteurs techniques de l'amorçage : l'initiateur et le valideur restent distincts (SoD).
    v_initie   constant uuid := '00000000-0000-0000-0000-000000000000';
    v_valide   constant uuid := '00000000-0000-0000-0000-000000000001';
    v_schema   uuid := gen_random_uuid();
    v_regle    uuid;
BEGIN
    IF EXISTS (SELECT 1 FROM comptabilite.schema_comptable
               WHERE entite_id = p_entite_id AND statut = 'VALIDE') THEN
        RETURN;
    END IF;

    INSERT INTO comptabilite.schema_comptable
        (id, entite_id, code, libelle, date_effet, statut, initie_par, valide_par, valide_le, cree_par)
    VALUES
        (v_schema, p_entite_id, 'SCH-STD-SYSCOHADA', 'Schéma standard SYSCOHADA révisé (installé à l’ouverture)',
         p_date_effet, 'VALIDE', v_initie, v_valide, now(), p_acteur);

    -- ACQUISITION
    v_regle := gen_random_uuid();
    INSERT INTO comptabilite.regle_schema_comptable
        (id, entite_id, schema_id, categorie_id, evenement_comptable, sans_ecriture, cree_par)
    VALUES (v_regle, p_entite_id, v_schema, NULL, 'ACQUISITION', false, p_acteur);
    INSERT INTO comptabilite.ligne_regle_schema
        (id, entite_id, regle_id, rang, sens, variable_compte, compte_fixe, montant_source,
         analytique, code_tiers, gabarit_libelle, cree_par)
    VALUES
        (gen_random_uuid(), p_entite_id, v_regle, 1, 'DEBIT', 'COMPTE_IMMOBILISATION', NULL, 'VALEUR_ORIGINE',
         'AUCUN', 'AUCUN', 'Immobilisation — {{libelle}}', p_acteur),
        (gen_random_uuid(), p_entite_id, v_regle, 2, 'CREDIT', NULL, '4011', 'VALEUR_ORIGINE',
         'AUCUN', 'FOURNISSEUR', 'Fournisseur — acquisition {{libelle}}', p_acteur);

    -- COUT_IMMOBILISATION_EN_COURS
    v_regle := gen_random_uuid();
    INSERT INTO comptabilite.regle_schema_comptable
        (id, entite_id, schema_id, categorie_id, evenement_comptable, sans_ecriture, cree_par)
    VALUES (v_regle, p_entite_id, v_schema, NULL, 'COUT_IMMOBILISATION_EN_COURS', false, p_acteur);
    INSERT INTO comptabilite.ligne_regle_schema
        (id, entite_id, regle_id, rang, sens, variable_compte, compte_fixe, montant_source,
         analytique, code_tiers, gabarit_libelle, cree_par)
    VALUES
        (gen_random_uuid(), p_entite_id, v_regle, 1, 'DEBIT', NULL, '231', 'MONTANT_OPERATION',
         'AUCUN', 'AUCUN', 'Immobilisation en cours — {{libelle}}', p_acteur),
        (gen_random_uuid(), p_entite_id, v_regle, 2, 'CREDIT', NULL, '4011', 'MONTANT_OPERATION',
         'AUCUN', 'FOURNISSEUR', 'Fournisseur — {{libelle}}', p_acteur);

    -- MISE_EN_SERVICE_IEC
    v_regle := gen_random_uuid();
    INSERT INTO comptabilite.regle_schema_comptable
        (id, entite_id, schema_id, categorie_id, evenement_comptable, sans_ecriture, cree_par)
    VALUES (v_regle, p_entite_id, v_schema, NULL, 'MISE_EN_SERVICE_IEC', false, p_acteur);
    INSERT INTO comptabilite.ligne_regle_schema
        (id, entite_id, regle_id, rang, sens, variable_compte, compte_fixe, montant_source,
         analytique, code_tiers, gabarit_libelle, cree_par)
    VALUES
        (gen_random_uuid(), p_entite_id, v_regle, 1, 'DEBIT', 'COMPTE_IMMOBILISATION', NULL, 'VALEUR_ORIGINE',
         'AUCUN', 'AUCUN', 'Mise en service — {{libelle}}', p_acteur),
        (gen_random_uuid(), p_entite_id, v_regle, 2, 'CREDIT', NULL, '231', 'VALEUR_ORIGINE',
         'AUCUN', 'AUCUN', 'Solde immobilisation en cours — {{libelle}}', p_acteur);

    -- DOTATION
    v_regle := gen_random_uuid();
    INSERT INTO comptabilite.regle_schema_comptable
        (id, entite_id, schema_id, categorie_id, evenement_comptable, sans_ecriture, cree_par)
    VALUES (v_regle, p_entite_id, v_schema, NULL, 'DOTATION', false, p_acteur);
    INSERT INTO comptabilite.ligne_regle_schema
        (id, entite_id, regle_id, rang, sens, variable_compte, compte_fixe, montant_source,
         analytique, code_tiers, gabarit_libelle, cree_par)
    VALUES
        (gen_random_uuid(), p_entite_id, v_regle, 1, 'DEBIT', 'COMPTE_DOTATION', NULL, 'DOTATION',
         'AUCUN', 'AUCUN', 'Dotation amortissement — {{libelle}}', p_acteur),
        (gen_random_uuid(), p_entite_id, v_regle, 2, 'CREDIT', 'COMPTE_AMORTISSEMENT', NULL, 'DOTATION',
         'AUCUN', 'AUCUN', 'Amortissement cumulé — {{libelle}}', p_acteur);
END;
$$;
COMMENT ON FUNCTION saas.installer_schema_comptable_standard(uuid, date, uuid) IS
    'Installe le schéma comptable standard SYSCOHADA d''un espace client (idempotent : ne fait rien si un schéma VALIDE existe). V048.';

-- L'ouverture d'un espace client installe désormais le schéma standard.
CREATE OR REPLACE FUNCTION saas.creer_espace_client(
    p_groupe_id         uuid,
    p_entite_id         uuid,
    p_structure_id      uuid,
    p_code              text,
    p_raison_sociale    text,
    p_type_organisation text,
    p_devise            char(3),
    p_debut_exercice    date,
    p_acteur            uuid
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
    INSERT INTO referentiel.groupe (id, code, libelle, cree_par)
    VALUES (p_groupe_id, p_code, p_raison_sociale, p_acteur);

    INSERT INTO referentiel.entite (id, groupe_id, code, raison_sociale, type_organisation, devise_tenue,
                                    date_debut_premier_exercice, cree_par)
    VALUES (p_entite_id, p_groupe_id, p_code, p_raison_sociale, p_type_organisation, p_devise,
            p_debut_exercice, p_acteur);

    INSERT INTO referentiel.structure (id, entite_id, parent_id, code, libelle, niveau, cree_par)
    VALUES (p_structure_id, p_entite_id, NULL, p_code, left(p_raison_sociale, 150), 'ENTITE', p_acteur);

    PERFORM saas.installer_schema_comptable_standard(p_entite_id, LEAST(p_debut_exercice, current_date), p_acteur);
END;
$$;
COMMENT ON FUNCTION saas.creer_espace_client(uuid, uuid, uuid, text, text, text, char, date, uuid) IS
    'Inscription SaaS : crée groupe, entité, structure racine et schéma comptable standard d''un nouveau client (V044, V048).';

REVOKE ALL ON FUNCTION saas.installer_schema_comptable_standard(uuid, date, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION saas.creer_espace_client(uuid, uuid, uuid, text, text, text, char, date, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION saas.creer_espace_client(uuid, uuid, uuid, text, text, text, char, date, uuid) TO sigp_app;

-- Rattrapage : espaces SaaS déjà ouverts sans schéma comptable validé.
SELECT saas.installer_schema_comptable_standard(
           e.id,
           LEAST(COALESCE(e.date_debut_premier_exercice, current_date), current_date),
           '00000000-0000-0000-0000-000000000000')
FROM referentiel.entite e
JOIN saas.inscription i ON i.groupe_id = e.groupe_id
WHERE NOT EXISTS (SELECT 1 FROM comptabilite.schema_comptable s
                  WHERE s.entite_id = e.id AND s.statut = 'VALIDE');

SELECT socle.transferer_propriete();
SELECT socle.appliquer_securite();
