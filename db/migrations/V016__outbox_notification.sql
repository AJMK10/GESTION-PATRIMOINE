-- =============================================================================
-- SIGP — V016 : réveil du relais d'outbox (ADR-006, D-06)
-- La notification est émise à la validation de la transaction d'insertion.
-- =============================================================================

CREATE OR REPLACE FUNCTION socle.tg_outbox_notifier()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    PERFORM pg_notify('outbox', NEW.id::text);
    RETURN NEW;
END $$;
COMMENT ON FUNCTION socle.tg_outbox_notifier() IS 'Réveille le relais d''outbox à l''insertion (ADR-006). Le secours reste un scrutation toutes les 2 s.';

CREATE TRIGGER tg_outbox_notifier
    AFTER INSERT ON socle.outbox_evenement
    FOR EACH ROW EXECUTE FUNCTION socle.tg_outbox_notifier();
