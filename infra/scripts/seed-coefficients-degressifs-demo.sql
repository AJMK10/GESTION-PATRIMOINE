-- Coefficients dégressifs Q-05 (tranches type CGI / pratique UEMOA) — validés pour démo.
-- SoD : initie_par <> valide_par
-- Exécuter en superuser (RLS) : docker exec -i -u postgres sigp-postgres-1 psql -d sigp < ce_fichier.sql

INSERT INTO comptabilite.coefficient_degressif (
  id, entite_id, type_plan, duree_min_mois, duree_max_mois, coefficient,
  date_effet, statut, initie_par, valide_par, valide_le, cree_par, version
) VALUES
  (
    'c1000000-0000-0000-0000-000000000001',
    '20000000-0000-0000-0000-000000000001',
    'FISCAL', 36, 48, 1.250000, CURRENT_DATE - 30,
    'VALIDE',
    '50000000-0000-0000-0000-000000000001',
    '50000000-0000-0000-0000-000000000002',
    now(),
    '50000000-0000-0000-0000-000000000001',
    1
  ),
  (
    'c1000000-0000-0000-0000-000000000002',
    '20000000-0000-0000-0000-000000000001',
    'FISCAL', 49, 72, 1.750000, CURRENT_DATE - 30,
    'VALIDE',
    '50000000-0000-0000-0000-000000000001',
    '50000000-0000-0000-0000-000000000002',
    now(),
    '50000000-0000-0000-0000-000000000001',
    1
  ),
  (
    'c1000000-0000-0000-0000-000000000003',
    '20000000-0000-0000-0000-000000000001',
    'FISCAL', 73, NULL, 2.250000, CURRENT_DATE - 30,
    'VALIDE',
    '50000000-0000-0000-0000-000000000001',
    '50000000-0000-0000-0000-000000000002',
    now(),
    '50000000-0000-0000-0000-000000000001',
    1
  ),
  (
    'c1000000-0000-0000-0000-000000000011',
    '20000000-0000-0000-0000-000000000001',
    'COMPTABLE', 36, 48, 1.250000, CURRENT_DATE - 30,
    'VALIDE',
    '50000000-0000-0000-0000-000000000001',
    '50000000-0000-0000-0000-000000000002',
    now(),
    '50000000-0000-0000-0000-000000000001',
    1
  ),
  (
    'c1000000-0000-0000-0000-000000000012',
    '20000000-0000-0000-0000-000000000001',
    'COMPTABLE', 49, 72, 1.750000, CURRENT_DATE - 30,
    'VALIDE',
    '50000000-0000-0000-0000-000000000001',
    '50000000-0000-0000-0000-000000000002',
    now(),
    '50000000-0000-0000-0000-000000000001',
    1
  ),
  (
    'c1000000-0000-0000-0000-000000000013',
    '20000000-0000-0000-0000-000000000001',
    'COMPTABLE', 73, NULL, 2.250000, CURRENT_DATE - 30,
    'VALIDE',
    '50000000-0000-0000-0000-000000000001',
    '50000000-0000-0000-0000-000000000002',
    now(),
    '50000000-0000-0000-0000-000000000001',
    1
  )
ON CONFLICT (id) DO UPDATE
SET statut = 'VALIDE',
    coefficient = EXCLUDED.coefficient,
    duree_min_mois = EXCLUDED.duree_min_mois,
    duree_max_mois = EXCLUDED.duree_max_mois,
    valide_par = EXCLUDED.valide_par,
    valide_le = now();

SELECT type_plan, duree_min_mois, duree_max_mois, coefficient::text, statut
FROM comptabilite.coefficient_degressif
WHERE entite_id = '20000000-0000-0000-0000-000000000001'
ORDER BY type_plan, duree_min_mois;
