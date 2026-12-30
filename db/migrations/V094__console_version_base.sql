-- =============================================================================
-- SIGP — V094 : version de la base pour la rubrique « Système » de la console Burinfort
--
-- La rubrique cachée de la console (informations du développeur et état technique) affiche la
-- dernière migration appliquée. Le rôle applicatif (sigp_app) ne lit pas l'historique de Flyway :
-- cette fonction lui en donne seulement le numéro et la date. Aucune donnée de client.
-- Pas d'appel à socle.appliquer_securite() : aucune table nouvelle.
-- =============================================================================

CREATE OR REPLACE FUNCTION socle.version_base()
RETURNS TABLE (version text, description text, appliquee_le timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT h.version::text, h.description::text, h.installed_on
    FROM public.flyway_schema_history h
    WHERE h.success AND h.version IS NOT NULL
    ORDER BY h.installed_rank DESC
    LIMIT 1
$$;

COMMENT ON FUNCTION socle.version_base() IS
    'Dernière migration appliquée (numéro, libellé, date), pour la console Burinfort. V094.';

REVOKE ALL ON FUNCTION socle.version_base() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION socle.version_base() TO sigp_app;
