-- Référentiel minimal pour e2e (IDs figés des tests API)
DO $$
DECLARE
  v_entite uuid := '20000000-0000-0000-0000-000000000001';
  v_groupe uuid := '10000000-0000-0000-0000-000000000001';
  v_sys    uuid := '00000000-0000-0000-0000-000000000000';
  v_daf    uuid := '50000000-0000-0000-0000-000000000003';
  v_dpat   uuid := '50000000-0000-0000-0000-000000000001';
  v_fam    uuid := '96000000-0000-0000-0000-000000000001';
  v_sfam   uuid := '96000000-0000-0000-0000-000000000002';
  v_port   uuid := '96000000-0000-0000-0000-000000000003';
  v_site   uuid := '80000000-0000-0000-0000-000000000001';
  v_mag    uuid := '80000000-0000-0000-0000-000000000007';
  v_four   uuid := '90000000-0000-0000-0000-000000000001';
  v_modele uuid := 'a3000000-0000-0000-0000-000000000001';
  v_param  uuid := '97000000-0000-0000-0000-000000000001';
  v_plan   uuid := '97000000-0000-0000-0000-000000000011';
BEGIN
  INSERT INTO referentiel.fournisseur (id, groupe_id, code, raison_sociale, cree_par)
  VALUES (v_four, v_groupe, 'FOUR-001', 'Fournisseur démo E2E', v_sys)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO referentiel.categorie (
    id, entite_id, parent_id, code, libelle, niveau, type_bien, nature_defaut, mode_gestion, type_etiquette, cree_par
  ) VALUES
    (v_fam, v_entite, NULL, 'INFO', 'Informatique', 'FAMILLE', 'INFORMATIQUE', 'IMMOBILISATION', 'UNITE', 'QR', v_sys),
    (v_sfam, v_entite, v_fam, 'PORTF', 'Portables', 'SOUS_FAMILLE', 'INFORMATIQUE', 'IMMOBILISATION', 'UNITE', 'QR', v_sys),
    (v_port, v_entite, v_sfam, 'PORT', 'Portable', 'CATEGORIE', 'INFORMATIQUE', 'IMMOBILISATION', 'UNITE', 'QR', v_sys)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO referentiel.localisation (
    id, entite_id, parent_id, site_id, code, libelle, niveau, cree_par
  ) VALUES
    (v_site, v_entite, NULL, NULL, 'SIEGE', 'Siège', 'SITE', v_sys),
    (v_mag, v_entite, v_site, v_site, 'MAG', 'Magasin central', 'LOCAL', v_sys)
  ON CONFLICT (id) DO NOTHING;

  UPDATE referentiel.localisation SET site_id = v_site WHERE id = v_site AND site_id IS NULL;

  INSERT INTO referentiel.modele_etiquette (
    id, entite_id, nom, usage, largeur_mm, hauteur_mm, symbologie, champs_imprimes, actif, cree_par
  ) VALUES (
    v_modele, v_entite, 'Étiquette bien standard', 'BIEN', 50, 25, 'LES_DEUX',
    '["codeBien","libelle"]'::jsonb, true, v_sys
  ) ON CONFLICT (id) DO NOTHING;

  INSERT INTO referentiel.parametre_comptable_categorie (
    id, entite_id, categorie_id, date_effet, statut, seuil_immobilisation, compte_immobilisation,
    compte_amortissement, compte_dotation, initie_par, valide_par, valide_le, cree_par
  ) VALUES (
    v_param, v_entite, v_port, '2026-01-01', 'VALIDE', 100000, '2441',
    '2841', '6811', v_daf, v_dpat, now(), v_sys
  ) ON CONFLICT (id) DO NOTHING;

  INSERT INTO referentiel.parametre_plan_categorie (
    id, entite_id, parametre_categorie_id, type_plan, methode, duree_mois, cree_par
  ) VALUES (
    v_plan, v_entite, v_param, 'COMPTABLE', 'LINEAIRE', 36, v_sys
  ) ON CONFLICT (id) DO NOTHING;
END $$;
