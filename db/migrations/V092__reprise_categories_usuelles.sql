-- =============================================================================
-- SIGP — V092 : la reprise de biens installe les catégories usuelles d'un espace vide
--
-- Constat : un espace sans aucune catégorie (espace ouvert avant le kit de départ V064, ou
-- nomenclature vidée) rejetait toutes les lignes d'un fichier Excel : « Catégorie inconnue.
-- Catégories possibles : . ». Sans catégorie existante, l'import n'a aucun modèle comptable sur
-- lequel créer celles du fichier.
--
-- Désormais, au contrôle d'une reprise, un espace qui n'a AUCUNE catégorie reçoit les catégories
-- usuelles du kit de départ (organisation ou particulier, comptes SYSCOHADA révisé et durées à
-- faire valider). Un espace qui a déjà sa nomenclature n'est jamais modifié.
-- Pas d'appel à socle.appliquer_securite() : aucune table nouvelle.
-- =============================================================================

CREATE OR REPLACE FUNCTION saas.assurer_categories_usuelles(p_entite_id uuid, p_acteur uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
    -- L'appelant n'agit que sur les entités de sa session (RLS).
    IF NOT (p_entite_id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[])) THEN
        RETURN false;
    END IF;
    IF EXISTS (SELECT 1 FROM referentiel.categorie WHERE entite_id = p_entite_id) THEN
        RETURN false;
    END IF;
    PERFORM saas.installer_categories_usuelles(p_entite_id, p_acteur);
    RETURN EXISTS (SELECT 1 FROM referentiel.categorie WHERE entite_id = p_entite_id);
END;
$$;

COMMENT ON FUNCTION saas.assurer_categories_usuelles(uuid, uuid) IS
    'Installe les catégories usuelles d''un espace qui n''en a aucune (reprise de biens). Vrai si installées. V092.';

REVOKE ALL ON FUNCTION saas.assurer_categories_usuelles(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION saas.assurer_categories_usuelles(uuid, uuid) TO sigp_app;

-- -----------------------------------------------------------------------------
-- La personne qui importe ses biens valide elle-même les totaux (demande client du 30/12/2026).
-- Le Gestionnaire de patrimoine, qui dépose les fichiers, reçoit « reprise:valider-totaux » ;
-- quand il valide son propre fichier, le lot est marqué auto_valide (V076) dans la piste d'audit.
-- -----------------------------------------------------------------------------
INSERT INTO identite.profil_permission (profil_id, permission_id, qualificatif, note, cree_par)
SELECT pr.id, pe.id, NULL, NULL, '00000000-0000-0000-0000-000000000000'::uuid
FROM identite.profil pr
JOIN identite.permission pe ON pe.objet = 'reprise' AND pe.action = 'valider-totaux'
WHERE pr.code = 'GESTIONNAIRE_PATRIMOINE'
  AND NOT EXISTS (
    SELECT 1 FROM identite.profil_permission x WHERE x.profil_id = pr.id AND x.permission_id = pe.id
  );
