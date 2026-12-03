-- Amorçage démo : schéma ACQUISITION + exercice/périodes 2026 (pour test réception)
DO $$
DECLARE
  v_entite    uuid := '20000000-0000-0000-0000-000000000001';
  v_initie    uuid := '50000000-0000-0000-0000-000000000003'; -- m.ouedraogo (DAF)
  v_valide    uuid := '50000000-0000-0000-0000-000000000001'; -- k.traore (SoD)
  v_sys       uuid := '00000000-0000-0000-0000-000000000000';
  v_schema    uuid := 'a1000000-0000-0000-0000-000000000001';
  v_regle     uuid := 'a1000000-0000-0000-0000-000000000011';
  v_exercice  uuid := 'a2000000-0000-0000-0000-000000000001';
  v_mois      int;
  v_debut     date;
  v_fin       date;
BEGIN
  INSERT INTO comptabilite.schema_comptable (
    id, entite_id, code, libelle, date_effet, statut, initie_par, valide_par, valide_le, cree_par
  ) VALUES (
    v_schema, v_entite, 'SCH-ACQ-2026', 'Schéma acquisitions 2026', '2026-01-01',
    'VALIDE', v_initie, v_valide, now(), v_sys
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO comptabilite.regle_schema_comptable (
    id, entite_id, schema_id, categorie_id, evenement_comptable, sans_ecriture, cree_par
  ) VALUES (
    v_regle, v_entite, v_schema, NULL, 'ACQUISITION', false, v_sys
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO comptabilite.ligne_regle_schema (
    id, entite_id, regle_id, rang, sens, variable_compte, compte_fixe,
    montant_source, analytique, code_tiers, gabarit_libelle, cree_par
  ) VALUES
    ('a1000000-0000-0000-0000-000000000021', v_entite, v_regle, 1, 'DEBIT',
     'COMPTE_IMMOBILISATION', NULL, 'VALEUR_ORIGINE', 'AUCUN', 'AUCUN',
     'Immobilisation — {{libelle}}', v_sys),
    ('a1000000-0000-0000-0000-000000000022', v_entite, v_regle, 2, 'CREDIT',
     NULL, '4011', 'VALEUR_ORIGINE', 'AUCUN', 'FOURNISSEUR',
     'Fournisseur — acquisition {{libelle}}', v_sys)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO comptabilite.exercice (
    id, entite_id, annee, date_debut, date_fin, statut, cree_par
  ) VALUES (
    v_exercice, v_entite, 2026, '2026-01-01', '2026-12-31', 'OUVERT', v_sys
  )
  ON CONFLICT (id) DO NOTHING;

  FOR v_mois IN 1..12 LOOP
    v_debut := make_date(2026, v_mois, 1);
    v_fin := (v_debut + INTERVAL '1 month' - INTERVAL '1 day')::date;
    INSERT INTO comptabilite.periode (
      id, entite_id, exercice_id, numero, date_debut, date_fin, statut, cree_par
    ) VALUES (
      ('a2000000-0000-0000-0000-0000000000' || lpad(v_mois::text, 2, '0'))::uuid,
      v_entite, v_exercice, v_mois, v_debut, v_fin, 'OUVERTE', v_sys
    )
    ON CONFLICT (id) DO NOTHING;
  END LOOP;
END $$;

SELECT s.code, s.statut, r.evenement_comptable, r.sans_ecriture,
       (SELECT count(*) FROM comptabilite.ligne_regle_schema l WHERE l.regle_id = r.id) AS nb_lignes
FROM comptabilite.schema_comptable s
JOIN comptabilite.regle_schema_comptable r ON r.schema_id = s.id
WHERE s.entite_id = '20000000-0000-0000-0000-000000000001';

SELECT annee, statut FROM comptabilite.exercice WHERE entite_id = '20000000-0000-0000-0000-000000000001';
SELECT numero, date_debut, date_fin, statut FROM comptabilite.periode
WHERE entite_id = '20000000-0000-0000-0000-000000000001' AND numero = 12;
