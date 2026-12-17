-- =============================================================================
-- SIGP — V064 : SaaS — kit de départ de chaque espace client
--
-- Constat : un nouvel espace était totalement vide (aucune catégorie, aucun exercice). Avant
-- d'enregistrer un premier bien, le client devait créer trois niveaux de nomenclature, des
-- paramètres comptables validés par une seconde personne et un exercice comptable.
--
-- Chaque espace reçoit désormais :
--   * des catégories usuelles, avec comptes SYSCOHADA révisé et durées d'amortissement ;
--   * l'exercice civil en cours, avec ses douze périodes ouvertes.
--
-- Les comptes et durées sont des valeurs usuelles, À FAIRE VALIDER par le comptable du client :
-- ils restent modifiables dans Nomenclature (nouvelle version des paramètres). Seuil fixé à 0 :
-- rien n'est écarté de l'amortissement sans décision du client.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Exercice civil et ses douze périodes
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION saas.installer_exercice_civil(
    p_entite_id uuid,
    p_annee     integer,
    p_acteur    uuid
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_exercice uuid := gen_random_uuid();
    v_debut    constant date := make_date(p_annee, 1, 1);
    v_fin      constant date := make_date(p_annee, 12, 31);
BEGIN
    -- Un exercice existant (même décalé) n'est jamais chevauché.
    IF EXISTS (SELECT 1 FROM comptabilite.exercice
               WHERE entite_id = p_entite_id
                 AND (annee = p_annee OR (date_debut <= v_fin AND date_fin >= v_debut))) THEN
        RETURN;
    END IF;

    INSERT INTO comptabilite.exercice (id, entite_id, annee, date_debut, date_fin, statut, cree_par, version)
    VALUES (v_exercice, p_entite_id, p_annee, v_debut, v_fin, 'OUVERT', p_acteur, 1);

    INSERT INTO comptabilite.periode
        (id, entite_id, exercice_id, numero, date_debut, date_fin, statut, cree_par, version)
    SELECT gen_random_uuid(), p_entite_id, v_exercice, m,
           make_date(p_annee, m, 1),
           (make_date(p_annee, m, 1) + interval '1 month' - interval '1 day')::date,
           'OUVERTE', p_acteur, 1
    FROM generate_series(1, 12) AS m;
END;
$$;
COMMENT ON FUNCTION saas.installer_exercice_civil(uuid, integer, uuid) IS
    'Ouvre l''exercice civil et ses 12 périodes si aucun exercice ne couvre l''année (idempotent). V064.';

-- Offre sans module Comptabilité : l'écran Exercices n'est pas accessible au client. L'exercice de
-- l'année en cours s'ouvre donc tout seul, sinon plus aucun mouvement ne passerait au 1er janvier.
CREATE OR REPLACE FUNCTION saas.assurer_exercice_courant(p_entite_id uuid) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
    -- L'appelant n'agit que sur les entités de sa session (RLS).
    IF NOT (p_entite_id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[])) THEN
        RETURN;
    END IF;
    IF NOT EXISTS (SELECT 1
                   FROM referentiel.entite e
                   JOIN saas.abonnement a ON a.groupe_id = e.groupe_id
                   JOIN saas.offre o ON o.code = a.offre_code
                   WHERE e.id = p_entite_id AND NOT ('COMPTABILITE' = ANY (o.modules))) THEN
        RETURN;
    END IF;
    PERFORM saas.installer_exercice_civil(
        p_entite_id, extract(year FROM current_date)::integer, '00000000-0000-0000-0000-000000000000');
END;
$$;
COMMENT ON FUNCTION saas.assurer_exercice_courant(uuid) IS
    'Ouvre l''exercice de l''année en cours pour les offres sans module Comptabilité. V064.';

-- -----------------------------------------------------------------------------
-- Catégories usuelles
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION saas.installer_categories_usuelles(
    p_entite_id uuid,
    p_acteur    uuid
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    -- Acteurs techniques de l'amorçage : l'initiateur et le valideur restent distincts (SoD).
    v_initie constant uuid := '00000000-0000-0000-0000-000000000000';
    v_valide constant uuid := '00000000-0000-0000-0000-000000000001';
    r        record;
    v_fam    uuid;
    v_sfam   uuid;
    v_cat    uuid;
    v_param  uuid;
BEGIN
    -- Un client qui a déjà sa nomenclature garde la sienne.
    IF EXISTS (SELECT 1 FROM referentiel.categorie WHERE entite_id = p_entite_id) THEN
        RETURN;
    END IF;

    FOR r IN
        SELECT * FROM (VALUES
            --  code     libellé                                type_bien       immo    amort    dot.    mois  étiquette
            (1, 'INFO', 'Matériel informatique',                'INFORMATIQUE', '2442', '28442', '6813', 36,   'QR'),
            (2, 'TEL',  'Téléphones et tablettes',              'INFORMATIQUE', '2443', '28443', '6813', 36,   'QR'),
            (3, 'BUR',  'Matériel de bureau',                   'MOBILIER',     '2441', '28441', '6813', 60,   'QR'),
            (4, 'MOB',  'Mobilier',                             'MOBILIER',     '2444', '28444', '6813', 120,  'QR'),
            (5, 'VEH',  'Véhicules',                            'VEHICULE',     '2451', '28451', '6813', 60,   'QR'),
            (6, 'MAT',  'Machines et outillage',                'TECHNIQUE',    '2411', '28411', '6813', 60,   'QR'),
            (7, 'CLIM', 'Climatiseurs et groupes électrogènes', 'TECHNIQUE',    '234',  '2834',  '6813', 60,   'QR'),
            (8, 'AGE',  'Aménagements et installations',        'IMMOBILIER',   '235',  '2835',  '6813', 120,  'QR'),
            (9, 'BAT',  'Bâtiments',                            'IMMOBILIER',   '2313', '28313', '6813', 240,  'QR'),
            (10, 'TER', 'Terrains',                             'IMMOBILIER',   '222',  NULL,    NULL,   NULL, 'AUCUNE'),
            (11, 'LOG', 'Logiciels et licences',                'INCORPOREL',   '2131', '28131', '6812', 36,   'AUCUNE'),
            (12, 'DIV', 'Autres équipements',                   'MOBILIER',     '248',  '2848',  '6813', 60,   'QR')
        ) AS t(rang, code, libelle, type_bien, immo, amort, dotation, mois, etiquette)
        ORDER BY rang
    LOOP
        -- Les trois niveaux sont exigés par le modèle : une famille et une sous-famille par type de bien.
        SELECT id INTO v_sfam FROM referentiel.categorie
        WHERE entite_id = p_entite_id AND niveau = 'SOUS_FAMILLE' AND type_bien = r.type_bien;
        IF v_sfam IS NULL THEN
            v_fam := gen_random_uuid();
            v_sfam := gen_random_uuid();
            INSERT INTO referentiel.categorie
                (id, entite_id, parent_id, code, libelle, niveau, type_bien, nature_defaut, type_etiquette, cree_par)
            SELECT x.id, p_entite_id, x.parent_id, x.prefixe || left(r.type_bien, 4), f.libelle, x.niveau,
                   r.type_bien, 'IMMOBILISATION', r.etiquette, p_acteur
            FROM (VALUES (1, v_fam, NULL::uuid, 'F', 'FAMILLE'), (2, v_sfam, v_fam, 'SF', 'SOUS_FAMILLE'))
                     AS x(rang, id, parent_id, prefixe, niveau),
                 (SELECT CASE r.type_bien
                             WHEN 'INFORMATIQUE' THEN 'Informatique et téléphonie'
                             WHEN 'MOBILIER'     THEN 'Bureau et mobilier'
                             WHEN 'VEHICULE'     THEN 'Transport'
                             WHEN 'TECHNIQUE'    THEN 'Matériel technique'
                             WHEN 'IMMOBILIER'   THEN 'Terrains et constructions'
                             ELSE 'Incorporels'
                         END AS libelle) AS f
            ORDER BY x.rang;
        END IF;

        v_cat := gen_random_uuid();
        INSERT INTO referentiel.categorie
            (id, entite_id, parent_id, code, libelle, niveau, type_bien, nature_defaut, type_etiquette, cree_par)
        VALUES (v_cat, p_entite_id, v_sfam, r.code, r.libelle, 'CATEGORIE', r.type_bien, 'IMMOBILISATION',
                r.etiquette, p_acteur);

        -- Date d'effet ancienne : les biens acquis avant l'inscription trouvent aussi leurs paramètres.
        v_param := gen_random_uuid();
        INSERT INTO referentiel.parametre_comptable_categorie
            (id, entite_id, categorie_id, date_effet, seuil_immobilisation, compte_immobilisation,
             compte_amortissement, compte_dotation, statut, initie_par, valide_par, valide_le, motif, cree_par)
        VALUES (v_param, p_entite_id, v_cat, date '1990-01-01', 0, r.immo, r.amort, r.dotation,
                'VALIDE', v_initie, v_valide, now(),
                'Valeurs usuelles SYSCOHADA installées à l''ouverture — à confirmer par le comptable.', p_acteur);

        INSERT INTO referentiel.parametre_plan_categorie
            (id, entite_id, parametre_categorie_id, type_plan, methode, duree_mois, cree_par)
        VALUES (gen_random_uuid(), p_entite_id, v_param, 'COMPTABLE',
                CASE WHEN r.mois IS NULL THEN 'NON_AMORTISSABLE' ELSE 'LINEAIRE' END, r.mois, p_acteur);
    END LOOP;
END;
$$;
COMMENT ON FUNCTION saas.installer_categories_usuelles(uuid, uuid) IS
    'Installe douze catégories usuelles (comptes SYSCOHADA, durées) dans un espace sans nomenclature. V064.';

-- -----------------------------------------------------------------------------
-- L'ouverture d'un espace client installe désormais tout le kit
-- -----------------------------------------------------------------------------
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
    PERFORM saas.installer_categories_usuelles(p_entite_id, p_acteur);
    PERFORM saas.installer_exercice_civil(p_entite_id, extract(year FROM current_date)::integer, p_acteur);
END;
$$;
COMMENT ON FUNCTION saas.creer_espace_client(uuid, uuid, uuid, text, text, text, char, date, uuid) IS
    'Inscription SaaS : crée groupe, entité, structure racine, schéma comptable, catégories usuelles et exercice en cours (V044, V048, V064).';

REVOKE ALL ON FUNCTION saas.installer_exercice_civil(uuid, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION saas.installer_categories_usuelles(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION saas.assurer_exercice_courant(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION saas.assurer_exercice_courant(uuid) TO sigp_app;

-- Rattrapage des espaces SaaS déjà ouverts : chaque fonction ignore ceux qui ont déjà leurs données.
SELECT saas.installer_categories_usuelles(e.id, '00000000-0000-0000-0000-000000000000'),
       saas.installer_exercice_civil(
           e.id, extract(year FROM current_date)::integer, '00000000-0000-0000-0000-000000000000')
FROM referentiel.entite e
WHERE EXISTS (SELECT 1 FROM saas.inscription i WHERE i.groupe_id = e.groupe_id)
  AND e.statut = 'ACTIF';

SELECT socle.transferer_propriete();
SELECT socle.appliquer_securite();
