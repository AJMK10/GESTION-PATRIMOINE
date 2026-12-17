-- =============================================================================
-- SIGP — V069 : SaaS — trois types de clients et offre Particulier
--
--   * PARTICULIER : une personne et son foyer (offre, catégories et menus à part) ;
--   * PRIVE       : entreprise privée ;
--   * PUBLIC      : organisation (administration, établissement public, association, ONG).
--
-- Chaque offre indique la clientèle à laquelle elle est vendue. Prix de l'offre Particulier : montant
-- de TEST, comme la grille V062 ; à fixer avec les autres avant l'ouverture commerciale.
-- =============================================================================

ALTER TABLE referentiel.entite DROP CONSTRAINT entite_type_organisation_check;
ALTER TABLE referentiel.entite ADD CONSTRAINT entite_type_organisation_check
    CHECK (type_organisation IN ('PARTICULIER', 'PRIVE', 'PUBLIC'));
ALTER TABLE saas.inscription DROP CONSTRAINT inscription_type_organisation_check;
ALTER TABLE saas.inscription ADD CONSTRAINT inscription_type_organisation_check
    CHECK (type_organisation IN ('PARTICULIER', 'PRIVE', 'PUBLIC'));

ALTER TABLE saas.offre ADD COLUMN clientele text[] NOT NULL DEFAULT ARRAY['PRIVE', 'PUBLIC']
    CHECK (cardinality(clientele) > 0 AND clientele <@ ARRAY['PARTICULIER', 'PRIVE', 'PUBLIC']);
COMMENT ON COLUMN saas.offre.clientele IS 'Types de clients qui peuvent souscrire l''offre (referentiel.entite.type_organisation).';

INSERT INTO saas.offre (code, libelle, accroche, prix_mensuel_xof, prix_annuel_xof, plafond_biens,
                        plafond_utilisateurs, plafond_entites, modules, avantages, ordre, clientele)
VALUES
  ('PARTICULIER', 'Particulier', 'Pour suivre les biens de votre maison et de votre famille.',
   50, 500, 200, 3, 1,
   ARRAY['REFERENTIEL', 'PATRIMOINE', 'ACQUISITION', 'MOUVEMENT', 'INVENTAIRE', 'REPORTING',
         'SORTIE', 'MAINTENANCE', 'FLOTTE', 'IMMOBILIER', 'ASSURANCE'],
   ARRAY['Jusqu''à 200 biens', '3 personnes de la famille', 'Photos, factures et garanties au même endroit',
         'Véhicules, maisons et loyers', 'Assurances, pertes et vols', 'Prêts à vos proches'],
   5, ARRAY['PARTICULIER']);

-- Catégories installées à l'ouverture : celles d'un foyer pour un particulier (le reste est repris de V064).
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
    v_particulier boolean;
BEGIN
    -- Un client qui a déjà sa nomenclature garde la sienne.
    IF EXISTS (SELECT 1 FROM referentiel.categorie WHERE entite_id = p_entite_id) THEN
        RETURN;
    END IF;

    SELECT type_organisation = 'PARTICULIER' INTO v_particulier FROM referentiel.entite WHERE id = p_entite_id;

    FOR r IN
        SELECT * FROM (VALUES
            --  code     libellé                                type_bien       immo    amort    dot.    mois  étiquette
            (1, 'INFO', 'Matériel informatique',                'INFORMATIQUE', '2442', '28442', '6813', 36,   'QR', false),
            (2, 'TEL',  'Téléphones et tablettes',              'INFORMATIQUE', '2443', '28443', '6813', 36,   'QR', false),
            (3, 'BUR',  'Matériel de bureau',                   'MOBILIER',     '2441', '28441', '6813', 60,   'QR', false),
            (4, 'MOB',  'Mobilier',                             'MOBILIER',     '2444', '28444', '6813', 120,  'QR', false),
            (5, 'VEH',  'Véhicules',                            'VEHICULE',     '2451', '28451', '6813', 60,   'QR', false),
            (6, 'MAT',  'Machines et outillage',                'TECHNIQUE',    '2411', '28411', '6813', 60,   'QR', false),
            (7, 'CLIM', 'Climatiseurs et groupes électrogènes', 'TECHNIQUE',    '234',  '2834',  '6813', 60,   'QR', false),
            (8, 'AGE',  'Aménagements et installations',        'IMMOBILIER',   '235',  '2835',  '6813', 120,  'QR', false),
            (9, 'BAT',  'Bâtiments',                            'IMMOBILIER',   '2313', '28313', '6813', 240,  'QR', false),
            (10, 'TER', 'Terrains',                             'IMMOBILIER',   '222',  NULL,    NULL,   NULL, 'AUCUNE', false),
            (11, 'LOG', 'Logiciels et licences',                'INCORPOREL',   '2131', '28131', '6812', 36,   'AUCUNE', false),
            (12, 'DIV', 'Autres équipements',                   'MOBILIER',     '248',  '2848',  '6813', 60,   'QR', false),
            -- Espace d'un particulier : les biens de la maison
            (1, 'TEL',  'Téléphones et tablettes',              'INFORMATIQUE', '2443', '28443', '6813', 36,   'QR', true),
            (2, 'INFO', 'Ordinateurs',                          'INFORMATIQUE', '2442', '28442', '6813', 36,   'QR', true),
            (3, 'TV',   'Télévision et son',                    'INFORMATIQUE', '2442', '28442', '6813', 60,   'QR', true),
            (4, 'ELEC', 'Électroménager',                       'TECHNIQUE',    '2411', '28411', '6813', 60,   'QR', true),
            (5, 'CLIM', 'Climatiseurs et groupes électrogènes', 'TECHNIQUE',    '234',  '2834',  '6813', 60,   'QR', true),
            (6, 'OUT',  'Outils et jardin',                     'TECHNIQUE',    '2411', '28411', '6813', 60,   'QR', true),
            (7, 'MOB',  'Meubles',                              'MOBILIER',     '2444', '28444', '6813', 120,  'QR', true),
            (8, 'BIJ',  'Bijoux et objets de valeur',           'MOBILIER',     '248',  NULL,    NULL,   NULL, 'AUCUNE', true),
            (9, 'DIV',  'Autres objets',                        'MOBILIER',     '248',  '2848',  '6813', 60,   'QR', true),
            (10, 'VEH', 'Voitures et motos',                    'VEHICULE',     '2451', '28451', '6813', 60,   'AUCUNE', true),
            (11, 'BAT', 'Maisons et appartements',              'IMMOBILIER',   '2313', '28313', '6813', 240,  'AUCUNE', true),
            (12, 'TER', 'Terrains',                             'IMMOBILIER',   '222',  NULL,    NULL,   NULL, 'AUCUNE', true)
        ) AS t(rang, code, libelle, type_bien, immo, amort, dotation, mois, etiquette, particulier)
        WHERE t.particulier = v_particulier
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
                             WHEN 'MOBILIER'     THEN CASE WHEN v_particulier THEN 'Maison' ELSE 'Bureau et mobilier' END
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
    'Installe douze catégories usuelles (comptes SYSCOHADA, durées), propres aux particuliers le cas échéant, dans un espace sans nomenclature. V064, V069.';

SELECT socle.transferer_propriete();
SELECT socle.appliquer_securite();
