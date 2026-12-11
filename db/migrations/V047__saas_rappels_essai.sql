-- =============================================================================
-- SIGP — V047 : rappels d'essai J-7 / J-3 / J-1 (e-mail + notification dans l'application)
-- =============================================================================

ALTER TABLE saas.relance DROP CONSTRAINT relance_type_check;
ALTER TABLE saas.relance ADD CONSTRAINT relance_type_check CHECK (type IN (
    'ESSAI_J7', 'ESSAI_J3', 'ESSAI_J1', 'ESSAI_TERMINE', 'ECHEANCE_J7', 'ECHEANCE_DEPASSEE'));

-- Nouvelle signature : l'entité du client est renvoyée pour la notification in-app.
DROP FUNCTION saas.relances_dues();
CREATE FUNCTION saas.relances_dues()
RETURNS TABLE (groupe_id uuid, entite_id uuid, organisation text, email text, type text, cle date, offre text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    WITH base AS (
        SELECT a.groupe_id, g.libelle AS organisation, i.email, a.statut, a.fin_essai_le,
               a.prochaine_echeance, o.libelle AS offre,
               (SELECT e.id FROM referentiel.entite e WHERE e.groupe_id = a.groupe_id
                ORDER BY e.cree_le LIMIT 1) AS entite_id
        FROM saas.abonnement a
        JOIN referentiel.groupe g ON g.id = a.groupe_id
        JOIN saas.offre o ON o.code = a.offre_code
        JOIN LATERAL (SELECT email FROM saas.inscription WHERE groupe_id = a.groupe_id
                      ORDER BY cree_le LIMIT 1) i ON true
    ), candidates AS (
        -- Essai : une seule fenêtre active à la fois (J-7 → J-3 → J-1 → terminé).
        SELECT groupe_id, entite_id, organisation, email, 'ESSAI_J7'::text AS type, fin_essai_le::date AS cle, offre
        FROM base WHERE statut = 'ESSAI' AND fin_essai_le > now() + interval '3 days'
          AND fin_essai_le <= now() + interval '7 days'
        UNION ALL
        SELECT groupe_id, entite_id, organisation, email, 'ESSAI_J3', fin_essai_le::date, offre
        FROM base WHERE statut = 'ESSAI' AND fin_essai_le > now() + interval '1 day'
          AND fin_essai_le <= now() + interval '3 days'
        UNION ALL
        SELECT groupe_id, entite_id, organisation, email, 'ESSAI_J1', fin_essai_le::date, offre
        FROM base WHERE statut = 'ESSAI' AND fin_essai_le > now() AND fin_essai_le <= now() + interval '1 day'
        UNION ALL
        SELECT groupe_id, entite_id, organisation, email, 'ESSAI_TERMINE', fin_essai_le::date, offre
        FROM base WHERE statut = 'ESSAI' AND fin_essai_le <= now() AND fin_essai_le > now() - interval '3 days'
        UNION ALL
        SELECT groupe_id, entite_id, organisation, email, 'ECHEANCE_J7', prochaine_echeance, offre
        FROM base WHERE statut = 'ACTIF' AND prochaine_echeance > current_date
          AND prochaine_echeance <= current_date + 7
        UNION ALL
        SELECT groupe_id, entite_id, organisation, email, 'ECHEANCE_DEPASSEE', prochaine_echeance, offre
        FROM base WHERE statut = 'ACTIF' AND prochaine_echeance <= current_date
          AND prochaine_echeance > current_date - 7
    )
    SELECT c.* FROM candidates c
    WHERE NOT EXISTS (SELECT 1 FROM saas.relance r
                      WHERE r.groupe_id = c.groupe_id AND r.type = c.type AND r.cle = c.cle)
$$;

SELECT socle.transferer_propriete();
SELECT socle.appliquer_securite();

REVOKE ALL ON FUNCTION saas.relances_dues() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION saas.relances_dues() TO sigp_app;
