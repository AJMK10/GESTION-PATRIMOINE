-- US-059 : statuts API (SOUMIS / REJETE) pour le rapprochement comptable
ALTER TABLE comptabilite.rapprochement_comptable
  DROP CONSTRAINT IF EXISTS rapprochement_comptable_statut_check;

ALTER TABLE comptabilite.rapprochement_comptable
  ADD CONSTRAINT rapprochement_comptable_statut_check
  CHECK (statut = ANY (ARRAY[
    'EN_COURS'::text,
    'ECARTS'::text,
    'CONCORDANT'::text,
    'SOUMIS'::text,
    'VALIDE'::text,
    'REJETE'::text
  ]));
