-- Complète SCH-ACQ-2026 avec l'événement DOTATION (US-053 / US-056).
-- Débit compte de charge (COMPTE_DOTATION) / crédit amortissement (COMPTE_AMORTISSEMENT).

INSERT INTO comptabilite.regle_schema_comptable (
  id, entite_id, schema_id, categorie_id, evenement_comptable, sans_ecriture, cree_par
)
VALUES (
  'a1000000-0000-0000-0000-000000000023',
  '20000000-0000-0000-0000-000000000001',
  'a1000000-0000-0000-0000-000000000001',
  NULL,
  'DOTATION',
  false,
  '00000000-0000-0000-0000-000000000000'
)
ON CONFLICT DO NOTHING;

INSERT INTO comptabilite.ligne_regle_schema (
  id, entite_id, regle_id, rang, sens, variable_compte, compte_fixe,
  montant_source, analytique, code_tiers, gabarit_libelle, cree_par
)
VALUES
  (
    'a1000000-0000-0000-0000-000000000125',
    '20000000-0000-0000-0000-000000000001',
    'a1000000-0000-0000-0000-000000000023',
    1, 'DEBIT', 'COMPTE_DOTATION', NULL,
    'DOTATION', 'AUCUN', 'AUCUN',
    'Dotation amortissement — {{libelle}}',
    '00000000-0000-0000-0000-000000000000'
  ),
  (
    'a1000000-0000-0000-0000-000000000126',
    '20000000-0000-0000-0000-000000000001',
    'a1000000-0000-0000-0000-000000000023',
    2, 'CREDIT', 'COMPTE_AMORTISSEMENT', NULL,
    'DOTATION', 'AUCUN', 'AUCUN',
    'Amortissement cumulé — {{libelle}}',
    '00000000-0000-0000-0000-000000000000'
  )
ON CONFLICT DO NOTHING;
