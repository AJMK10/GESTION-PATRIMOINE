-- Complète le schéma comptable existant (SCH-ACQ-2026) pour le parcours IEC
-- avec les données déjà présentes (catégorie LAPTOP, période 2026 ouverte).

INSERT INTO comptabilite.regle_schema_comptable (
  id, entite_id, schema_id, categorie_id, evenement_comptable, sans_ecriture, cree_par
)
VALUES
  (
    'a1000000-0000-0000-0000-000000000021',
    '20000000-0000-0000-0000-000000000001',
    'a1000000-0000-0000-0000-000000000001',
    NULL,
    'COUT_IMMOBILISATION_EN_COURS',
    false,
    '00000000-0000-0000-0000-000000000000'
  ),
  (
    'a1000000-0000-0000-0000-000000000022',
    '20000000-0000-0000-0000-000000000001',
    'a1000000-0000-0000-0000-000000000001',
    NULL,
    'MISE_EN_SERVICE_IEC',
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
    'a1000000-0000-0000-0000-000000000121',
    '20000000-0000-0000-0000-000000000001',
    'a1000000-0000-0000-0000-000000000021',
    1, 'DEBIT', NULL, '231',
    'MONTANT_OPERATION', 'AUCUN', 'AUCUN',
    'IEC — coût {{libelle}}',
    '00000000-0000-0000-0000-000000000000'
  ),
  (
    'a1000000-0000-0000-0000-000000000122',
    '20000000-0000-0000-0000-000000000001',
    'a1000000-0000-0000-0000-000000000021',
    2, 'CREDIT', NULL, '4011',
    'MONTANT_OPERATION', 'AUCUN', 'FOURNISSEUR',
    'Fournisseur — décompte IEC {{libelle}}',
    '00000000-0000-0000-0000-000000000000'
  ),
  (
    'a1000000-0000-0000-0000-000000000123',
    '20000000-0000-0000-0000-000000000001',
    'a1000000-0000-0000-0000-000000000022',
    1, 'DEBIT', 'COMPTE_IMMOBILISATION', NULL,
    'VALEUR_ORIGINE', 'AUCUN', 'AUCUN',
    'Mise en service IEC — {{libelle}}',
    '00000000-0000-0000-0000-000000000000'
  ),
  (
    'a1000000-0000-0000-0000-000000000124',
    '20000000-0000-0000-0000-000000000001',
    'a1000000-0000-0000-0000-000000000022',
    2, 'CREDIT', NULL, '231',
    'VALEUR_ORIGINE', 'AUCUN', 'AUCUN',
    'Sortie IEC — {{libelle}}',
    '00000000-0000-0000-0000-000000000000'
  )
ON CONFLICT DO NOTHING;
