-- Commission de réforme démo (US-081) — requise pour créer un dossier REFORME.
-- IDs alignés sur les tests e2e et l’UI dossiers-sortie.

INSERT INTO sortie.commission_reforme (
  id, entite_id, code, libelle, quorum, date_debut_mandat, date_fin_mandat,
  reference_acte, active, cree_par, version
) VALUES (
  'd1000000-0000-0000-0000-000000000001',
  '20000000-0000-0000-0000-000000000001',
  'COM-REF-DEMO',
  'Commission réforme démo',
  2,
  CURRENT_DATE - 30,
  CURRENT_DATE + 365,
  'ARRETE-DEMO-2026',
  true,
  '00000000-0000-0000-0000-000000000000',
  1
)
ON CONFLICT (entite_id, code) DO UPDATE
SET active = true,
    quorum = EXCLUDED.quorum,
    libelle = EXCLUDED.libelle,
    date_fin_mandat = EXCLUDED.date_fin_mandat;

-- Présidents / membres = utilisateurs démo (k.traore, a.bamba, m.ouedraogo)
INSERT INTO sortie.membre_commission_reforme (
  id, entite_id, commission_id, utilisateur_id, role, cree_par
) VALUES
  (
    'd1000000-0000-0000-0000-000000000011',
    '20000000-0000-0000-0000-000000000001',
    'd1000000-0000-0000-0000-000000000001',
    '50000000-0000-0000-0000-000000000001',
    'PRESIDENT',
    '00000000-0000-0000-0000-000000000000'
  ),
  (
    'd1000000-0000-0000-0000-000000000012',
    '20000000-0000-0000-0000-000000000001',
    'd1000000-0000-0000-0000-000000000001',
    '50000000-0000-0000-0000-000000000002',
    'SECRETAIRE',
    '00000000-0000-0000-0000-000000000000'
  ),
  (
    'd1000000-0000-0000-0000-000000000013',
    '20000000-0000-0000-0000-000000000001',
    'd1000000-0000-0000-0000-000000000001',
    '50000000-0000-0000-0000-000000000003',
    'MEMBRE',
    '00000000-0000-0000-0000-000000000000'
  )
ON CONFLICT (id) DO NOTHING;

SELECT c.code, c.libelle, c.quorum, c.active, count(m.id) AS membres
FROM sortie.commission_reforme c
LEFT JOIN sortie.membre_commission_reforme m ON m.commission_id = c.id
WHERE c.id = 'd1000000-0000-0000-0000-000000000001'
GROUP BY c.code, c.libelle, c.quorum, c.active;
