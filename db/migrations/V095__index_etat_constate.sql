-- État des équipements : retrouver vite le dernier comptage qui a noté l'état d'un bien.
-- Le comptage enregistre désormais l'état physique noté (constat.etat_physique_id) et le reporte
-- sur la fiche du bien (bien.etat_physique_id).
CREATE INDEX IF NOT EXISTS ix_constat_bien_etat
    ON inventaire.constat (bien_id, horodatage_constat DESC)
    WHERE etat_physique_id IS NOT NULL;
