-- Agent SIGP : pour chaque machine qui n'est reliée à aucun bien, une personne décide de l'ajouter
-- aux biens (fiche pré-remplie) ou de la laisser hors du patrimoine (machine personnelle, d'un
-- prestataire, de test…). La décision est tracée et peut être reprise.
ALTER TABLE supervision.poste
  ADD COLUMN hors_patrimoine_motif text CHECK (char_length(hors_patrimoine_motif) BETWEEN 3 AND 300),
  ADD COLUMN hors_patrimoine_le timestamptz,
  ADD COLUMN hors_patrimoine_par uuid,
  ADD CONSTRAINT ck_poste_hors_patrimoine CHECK (
    (hors_patrimoine_motif IS NULL) = (hors_patrimoine_le IS NULL)
    AND (hors_patrimoine_motif IS NULL OR bien_id IS NULL)
  );
