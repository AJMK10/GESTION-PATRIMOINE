-- =============================================================================
-- SIGP — V093 : droits du rôle applicatif sur reporting.export_reversibilite
--
-- Constat (30/12/2026) : sigp_app n'a plus aucun droit sur cette table, en local comme en ligne,
-- alors que V030 les accordait. En ligne l'API se connectait jusqu'ici avec le propriétaire des
-- tables, ce qui masquait le manque ; une fois l'API soumise à la RLS (SIGP_ROLE_BASE=sigp_app),
-- la demande d'export de réversibilité échouerait. Seul l'accord des droits : pas d'appel à
-- socle.appliquer_securite() (interblocage en ligne).
-- =============================================================================

GRANT SELECT, INSERT, UPDATE ON reporting.export_reversibilite TO sigp_app;
