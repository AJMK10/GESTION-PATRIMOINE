-- =============================================================================
-- SIGP — V066 : validation simple ou contrôlée, au choix de chaque entité (RG-DRT-01, Q-09)
--
-- Contrôlée (comportement historique) : celui qui prépare un mouvement ou un inventaire n'est jamais
-- celui qui le valide. Simple : la même personne peut faire les deux ; la pièce garde alors la trace
-- « sans_controle ». Ne concerne QUE les mouvements internes et les inventaires : sorties d'actif,
-- comptabilité, habilitations et transferts entre entités restent à deux personnes.
--
-- Nouveaux espaces SaaS : simple. Entités existantes : contrôlée, jusqu'à ce qu'elles en décident.
-- =============================================================================

ALTER TABLE referentiel.entite ADD COLUMN validation_simple boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN referentiel.entite.validation_simple IS
    'Vrai : mouvements internes et inventaires validables par leur auteur (V066). Faux : séparation des tâches (RG-DRT-01).';

ALTER TABLE mouvement.piece_mouvement ADD COLUMN sans_controle boolean NOT NULL DEFAULT false;
ALTER TABLE inventaire.campagne ADD COLUMN sans_controle boolean NOT NULL DEFAULT false;
ALTER TABLE inventaire.lot_decision_ecart ADD COLUMN sans_controle boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN mouvement.piece_mouvement.sans_controle IS 'Validée par son auteur, l''entité étant en validation simple (V066).';
COMMENT ON COLUMN inventaire.campagne.sans_controle IS 'Ouverte ou validée par son auteur, l''entité étant en validation simple (V066).';
COMMENT ON COLUMN inventaire.lot_decision_ecart.sans_controle IS 'Approuvé par son auteur, l''entité étant en validation simple (V066).';

ALTER TABLE mouvement.piece_mouvement DROP CONSTRAINT ck_piece_mvt_sod;
ALTER TABLE mouvement.piece_mouvement ADD CONSTRAINT ck_piece_mvt_sod
    CHECK (valide_par IS NULL OR valide_par <> initie_par OR (sans_controle AND type_transfert IS DISTINCT FROM 'INTER_ENTITES'));
ALTER TABLE inventaire.campagne DROP CONSTRAINT ck_campagne_sod;
ALTER TABLE inventaire.campagne ADD CONSTRAINT ck_campagne_sod
    CHECK (valide_par IS NULL OR valide_par <> initie_par OR sans_controle);
ALTER TABLE inventaire.campagne DROP CONSTRAINT ck_campagne_sod_ouverture;
ALTER TABLE inventaire.campagne ADD CONSTRAINT ck_campagne_sod_ouverture
    CHECK (ouvert_par IS NULL OR ouvert_par <> initie_par OR sans_controle);
ALTER TABLE inventaire.lot_decision_ecart DROP CONSTRAINT ck_lot_decision_sod;
ALTER TABLE inventaire.lot_decision_ecart ADD CONSTRAINT ck_lot_decision_sod
    CHECK (valide_par IS NULL OR valide_par <> initie_par OR sans_controle);

-- Garde en base : « sans contrôle » n'est accepté que si l'entité a choisi la validation simple.
CREATE FUNCTION referentiel.tg_sans_controle() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM referentiel.entite e WHERE e.id = NEW.entite_id AND e.validation_simple) THEN
        RAISE EXCEPTION 'Validation par l''auteur refusée : l''entité est en validation contrôlée (RG-DRT-01).'
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER tg_sans_controle_i BEFORE INSERT ON mouvement.piece_mouvement
    FOR EACH ROW WHEN (NEW.sans_controle) EXECUTE FUNCTION referentiel.tg_sans_controle();
CREATE TRIGGER tg_sans_controle_u BEFORE UPDATE ON mouvement.piece_mouvement
    FOR EACH ROW WHEN (NEW.sans_controle AND NOT OLD.sans_controle) EXECUTE FUNCTION referentiel.tg_sans_controle();
CREATE TRIGGER tg_sans_controle_i BEFORE INSERT ON inventaire.campagne
    FOR EACH ROW WHEN (NEW.sans_controle) EXECUTE FUNCTION referentiel.tg_sans_controle();
CREATE TRIGGER tg_sans_controle_u BEFORE UPDATE ON inventaire.campagne
    FOR EACH ROW WHEN (NEW.sans_controle AND NOT OLD.sans_controle) EXECUTE FUNCTION referentiel.tg_sans_controle();
CREATE TRIGGER tg_sans_controle_i BEFORE INSERT ON inventaire.lot_decision_ecart
    FOR EACH ROW WHEN (NEW.sans_controle) EXECUTE FUNCTION referentiel.tg_sans_controle();
CREATE TRIGGER tg_sans_controle_u BEFORE UPDATE ON inventaire.lot_decision_ecart
    FOR EACH ROW WHEN (NEW.sans_controle AND NOT OLD.sans_controle) EXECUTE FUNCTION referentiel.tg_sans_controle();

-- Inscription en ligne : mêmes données qu'en V064, l'espace naît en validation simple.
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
                                    date_debut_premier_exercice, validation_simple, cree_par)
    VALUES (p_entite_id, p_groupe_id, p_code, p_raison_sociale, p_type_organisation, p_devise,
            p_debut_exercice, true, p_acteur);

    INSERT INTO referentiel.structure (id, entite_id, parent_id, code, libelle, niveau, cree_par)
    VALUES (p_structure_id, p_entite_id, NULL, p_code, left(p_raison_sociale, 150), 'ENTITE', p_acteur);

    PERFORM saas.installer_schema_comptable_standard(p_entite_id, LEAST(p_debut_exercice, current_date), p_acteur);
    PERFORM saas.installer_categories_usuelles(p_entite_id, p_acteur);
    PERFORM saas.installer_exercice_civil(p_entite_id, extract(year FROM current_date)::integer, p_acteur);
END;
$$;
COMMENT ON FUNCTION saas.creer_espace_client(uuid, uuid, uuid, text, text, text, char, date, uuid) IS
    'Inscription SaaS : crée groupe, entité (validation simple), structure racine, schéma comptable, catégories usuelles et exercice en cours (V044, V048, V064, V066).';

SELECT socle.transferer_propriete();
SELECT socle.appliquer_securite();
