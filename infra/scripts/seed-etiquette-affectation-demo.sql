-- Modèle d'étiquette + agent détenteur pour enchaînement démo
INSERT INTO referentiel.modele_etiquette (
  id, entite_id, nom, usage, largeur_mm, hauteur_mm, symbologie, champs_imprimes, actif, cree_par
) VALUES (
  'a3000000-0000-0000-0000-000000000001',
  '20000000-0000-0000-0000-000000000001',
  'Étiquette bien standard',
  'BIEN',
  70.00,
  40.00,
  'QR',
  '["codeBien","libelle"]'::jsonb,
  true,
  '00000000-0000-0000-0000-000000000000'
) ON CONFLICT (id) DO NOTHING;

UPDATE referentiel.agent
SET statut = 'ACTIF', date_depart = NULL, modifie_le = now(), version = version + 1
WHERE id = '40000000-0000-0000-0000-000000000004';

SELECT id, nom, actif FROM referentiel.modele_etiquette;
SELECT id, matricule, nom, statut FROM referentiel.agent WHERE id = '40000000-0000-0000-0000-000000000004';
