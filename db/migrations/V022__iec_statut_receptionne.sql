-- SIGP — V022 : mise en service IEC crée des fiches RECEPTIONNE (US-024, T01)
-- Puis T02 (étiquetage) et T03 (prise en charge), comme une pièce d'entrée.

INSERT INTO patrimoine.creation_autorisee (origine_creation, statut_initial, source)
VALUES ('IMMOBILISATION_EN_COURS', 'RECEPTIONNE', 'US-024, T01 — PV_MISE_EN_SERVICE_IEC')
ON CONFLICT (origine_creation, statut_initial) DO NOTHING;

COMMENT ON TABLE patrimoine.creation_autorisee IS
  'Statuts autorisés à la création d''un bien selon son origine (T01, Q-10, RG-BIEN-06, US-024, US-025, US-030, US-031).';
