-- =============================================================================
-- SIGP — V055 : consolidation de groupe (ENT-01)
-- Liaison entre le transfert entrant du receveur et le bordereau inter-entités du cédant :
-- elle permet d'éliminer en consolidation la marge interne sur les cessions d'immobilisations
-- intra-groupe et de détecter les doubles comptabilisations.
-- =============================================================================

ALTER TABLE acquisition.piece_entree
    ADD CONSTRAINT fk_piece_entree_bordereau_origine
        FOREIGN KEY (piece_mouvement_origine_id) REFERENCES mouvement.piece_mouvement (id),
    ADD CONSTRAINT ck_piece_entree_bordereau_origine
        CHECK (piece_mouvement_origine_id IS NULL OR mode_entree = 'TRANSFERT_ENTRANT'),
    ADD CONSTRAINT ck_piece_entree_cedante
        CHECK (entite_cedante_id IS NULL OR (mode_entree = 'TRANSFERT_ENTRANT' AND entite_cedante_id <> entite_id));

-- Un bordereau ne peut alimenter qu'une seule entrée active chez le receveur.
CREATE UNIQUE INDEX ux_piece_entree_bordereau_actif
    ON acquisition.piece_entree (piece_mouvement_origine_id)
    WHERE piece_mouvement_origine_id IS NOT NULL AND statut NOT IN ('REJETEE', 'ANNULEE');

COMMENT ON COLUMN acquisition.piece_entree.piece_mouvement_origine_id IS
  'Bordereau de transfert inter-entités du cédant (Q-36, ENT-01) : base de l''élimination de la marge interne en consolidation.';
COMMENT ON COLUMN acquisition.piece_entree.entite_cedante_id IS
  'Entité cédante, recopiée du bordereau d''origine (ENT-01).';

-- Entités du groupe de l'entité de travail (code, raison sociale, devise), pour signaler en
-- consolidation les entités hors du périmètre de l'utilisateur. Ne renvoie rien si l'entité
-- appelante n'est pas dans le périmètre de la session (sigp.entites).
CREATE OR REPLACE FUNCTION referentiel.entites_du_groupe(p_entite uuid)
RETURNS TABLE (id uuid, groupe_id uuid, groupe_code text, groupe_libelle text, code text,
               raison_sociale text, devise_tenue char(3), statut text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT e.id, g.id, g.code, g.libelle, e.code, e.raison_sociale, e.devise_tenue, e.statut
    FROM referentiel.entite moi
    JOIN referentiel.groupe g ON g.id = moi.groupe_id
    JOIN referentiel.entite e ON e.groupe_id = moi.groupe_id
    WHERE moi.id = p_entite
      AND p_entite = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[])
    ORDER BY e.code;
$$;
COMMENT ON FUNCTION referentiel.entites_du_groupe(uuid) IS
  'Entités du groupe de l''entité de travail (ENT-01) : périmètre de consolidation et entités hors droits.';
REVOKE ALL ON FUNCTION referentiel.entites_du_groupe(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION referentiel.entites_du_groupe(uuid) TO sigp_app;

SELECT socle.transferer_propriete();
SELECT socle.appliquer_securite();
