-- =============================================================================
-- SIGP — V061 : SaaS — filet de sécurité sur les paiements Jèko en attente
--
-- Le webhook Jèko (V045) confirme déjà les paiements de façon idempotente, et le retour
-- du client sur l'application resynchronise aussi à la volée (FacturationService.suivrePaiement).
-- Mais si le webhook se perd ET que le client ne revient jamais sur l'application, un paiement
-- reste EN_ATTENTE indéfiniment alors que l'argent a pu être reçu chez Jèko. Cette fonction
-- liste, sans RLS (travail transverse de la plateforme), les paiements EN_ATTENTE assez anciens
-- pour que l'appel Jèko ait eu le temps d'aboutir, afin que la relance horaire (RelancesService)
-- les relise et les confirme.
-- =============================================================================

CREATE OR REPLACE FUNCTION saas.paiements_en_attente(p_minutes integer DEFAULT 10)
RETURNS TABLE (entite_id uuid, paiement_id uuid, demande_externe_id text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT DISTINCT ON (p.id) e.id AS entite_id, p.id AS paiement_id, p.demande_externe_id
    FROM saas.paiement p
    JOIN referentiel.entite e ON e.groupe_id = p.groupe_id
    WHERE p.statut = 'EN_ATTENTE'
      AND p.demande_externe_id IS NOT NULL
      AND p.cree_le < now() - make_interval(mins => greatest(p_minutes, 1))
    ORDER BY p.id, e.cree_le
$$;

COMMENT ON FUNCTION saas.paiements_en_attente(integer) IS
  'Paiements EN_ATTENTE depuis plus de p_minutes : filet de sécurité si le webhook Jèko ne revient jamais. Appelé par la relance horaire.';

SELECT socle.transferer_propriete();
SELECT socle.appliquer_securite();

REVOKE ALL ON FUNCTION saas.paiements_en_attente(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION saas.paiements_en_attente(integer) TO sigp_app;
