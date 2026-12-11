-- Complète le schéma de démonstration SCH-ACQ-2026 avec toutes les règles standard
-- SYSCOHADA révisé manquantes (V049 : dons, apports, sorties, cessions, dépréciations,
-- réévaluations, subventions, transferts…). Idempotent : les règles existantes sont conservées.
SELECT comptabilite.completer_schema_standard(
  'a1000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000000'
);
