-- Remplit la fiche BIEN-000001 avec des données système existantes (démo présentation).
-- Idempotent : ré-exécutable.

DO $$
DECLARE
  v_entite      uuid := '20000000-0000-0000-0000-000000000001';
  v_acteur      uuid := '50000000-0000-0000-0000-000000000002'; -- a.bamba
  v_valideur    uuid := '50000000-0000-0000-0000-000000000001'; -- k.traore (SoD)
  v_agent       uuid := '40000000-0000-0000-0000-000000000004'; -- Ibrahim KONE
  v_structure   uuid := 'e1887763-c129-4342-b770-87f5c2218069'; -- DPAT (existant)
  v_local       uuid := '58e75e43-9721-4812-bd54-b440388167a1'; -- Local 1
  v_site        uuid := 'fe6c1e45-ba33-4c47-8b76-5cc3282916af'; -- KOPA
  v_bien1       uuid;
  v_bien2       uuid;
  v_bien3       uuid;
  v_contrat     uuid;
  v_fournisseur uuid;
  v_marque_hp   uuid;
  v_modele_hp   uuid;
  v_marque_dell uuid;
  v_modele_dell uuid;
  v_piece       uuid := 'a1000000-0000-0000-0000-000000000001';
  v_ligne       uuid := 'a1000000-0000-0000-0000-000000000011';
  v_aff         uuid := 'a2000000-0000-0000-0000-000000000001';
  v_doc         uuid := 'a3000000-0000-0000-0000-000000000001';
  v_ot          uuid := 'a4000000-0000-0000-0000-000000000001';
  v_type_fact   uuid;
  v_etat_bon    uuid;
  v_groupe      uuid := '10000000-0000-0000-0000-000000000001';
  v_date_aff    date := CURRENT_DATE - 30;
BEGIN
  SELECT id INTO v_bien1 FROM patrimoine.bien WHERE entite_id = v_entite AND code_bien = 'BIEN-000001';
  SELECT id INTO v_bien2 FROM patrimoine.bien WHERE entite_id = v_entite AND code_bien = 'BIEN-000002';
  SELECT id INTO v_bien3 FROM patrimoine.bien WHERE entite_id = v_entite AND code_bien = 'BIEN-000003';
  IF v_bien1 IS NULL THEN
    RAISE EXCEPTION 'BIEN-000001 introuvable';
  END IF;

  SELECT id INTO v_contrat FROM referentiel.contrat WHERE entite_id = v_entite AND numero = 'CTR-2026-001';
  SELECT id INTO v_fournisseur FROM referentiel.fournisseur WHERE groupe_id = v_groupe AND code = 'FOUR-001';
  SELECT id INTO v_marque_hp FROM referentiel.marque WHERE groupe_id = v_groupe AND libelle = 'HP';
  SELECT id INTO v_modele_hp FROM referentiel.modele WHERE groupe_id = v_groupe AND libelle = 'ELITEBOOK G7';
  SELECT id INTO v_type_fact FROM referentiel.valeur_referentiel WHERE type_referentiel = 'TYPE_DOCUMENT' AND code = 'FACTURE';
  SELECT id INTO v_etat_bon FROM referentiel.valeur_referentiel WHERE type_referentiel = 'ETAT_PHYSIQUE' AND code = 'BON';

  IF NOT EXISTS (SELECT 1 FROM referentiel.marque WHERE groupe_id = v_groupe AND libelle = 'Dell') THEN
    INSERT INTO referentiel.marque (id, groupe_id, libelle, pays, statut, cree_par)
    VALUES ('a5000000-0000-0000-0000-000000000001', v_groupe, 'Dell', 'US', 'ACTIF', v_acteur);
  END IF;
  SELECT id INTO v_marque_dell FROM referentiel.marque WHERE groupe_id = v_groupe AND libelle = 'Dell';

  IF NOT EXISTS (SELECT 1 FROM referentiel.modele WHERE groupe_id = v_groupe AND libelle = 'Latitude 5540') THEN
    INSERT INTO referentiel.modele (id, groupe_id, marque_id, libelle, caracteristiques, statut, cree_par)
    VALUES (
      'a5000000-0000-0000-0000-000000000002', v_groupe, v_marque_dell, 'Latitude 5540',
      '{"ecran":"15.6","cpu":"Intel i7"}'::jsonb, 'ACTIF', v_acteur
    );
  END IF;
  SELECT id INTO v_modele_dell FROM referentiel.modele WHERE groupe_id = v_groupe AND libelle = 'Latitude 5540';

  UPDATE patrimoine.bien
  SET marque_id = COALESCE(v_marque_dell, marque_id),
      modele_id = COALESCE(v_modele_dell, modele_id),
      description = COALESCE(NULLIF(trim(description), ''), 'Portable de production — Direction du patrimoine'),
      identifiant_etiquette = code_bien,
      statut_etiquetage = 'CONFIRMEE',
      localisation_id = v_local,
      site_id = v_site,
      structure_id = v_structure,
      detenteur_agent_id = v_agent,
      detenteur_structure_id = NULL,
      criticite = 'B',
      etat_physique_id = COALESCE(v_etat_bon, etat_physique_id),
      modifie_par = v_acteur,
      modifie_le = now(),
      version = version + 1
  WHERE id = v_bien1;

  IF v_bien2 IS NOT NULL THEN
    UPDATE patrimoine.bien
    SET marque_id = COALESCE(v_marque_hp, marque_id),
        modele_id = COALESCE(v_modele_hp, modele_id),
        localisation_id = v_local,
        structure_id = v_structure,
        detenteur_agent_id = '40000000-0000-0000-0000-000000000002',
        detenteur_structure_id = NULL,
        identifiant_etiquette = code_bien,
        statut_etiquetage = 'IMPRIMEE',
        criticite = 'C',
        modifie_par = v_acteur,
        modifie_le = now(),
        version = version + 1
    WHERE id = v_bien2;
  END IF;

  IF v_bien3 IS NOT NULL THEN
    UPDATE patrimoine.bien
    SET bien_parent_id = v_bien1,
        type_lien_parent = 'ACCESSOIRE',
        localisation_id = v_local,
        structure_id = v_structure,
        libelle = 'Dock / station d''accueil Lenovo (accessoire)',
        description = 'Accessoire rattaché pour démonstration de l''onglet Composants',
        statut_etiquetage = 'NON_IMPRIMEE',
        modifie_par = v_acteur,
        modifie_le = now(),
        version = version + 1
    WHERE id = v_bien3;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM patrimoine.garantie WHERE id = 'a6000000-0000-0000-0000-000000000001') THEN
    INSERT INTO patrimoine.garantie (id, entite_id, bien_id, date_fin, conditions, fournisseur_id, cree_par)
    VALUES (
      'a6000000-0000-0000-0000-000000000001', v_entite, v_bien1, '2027-01-15',
      'Garantie constructeur 36 mois — pièces et main d''œuvre',
      v_fournisseur, v_acteur
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM mouvement.piece_mouvement WHERE id = v_piece) THEN
    INSERT INTO mouvement.piece_mouvement (
      id, entite_id, type_piece, numero, statut, type_affectation, date_effet,
      localisation_destination_id, structure_destination_id, detenteur_agent_id,
      mode_signature, signataire_agent_id, signe_le,
      initie_par, soumis_le, valide_par, valide_le, cree_par, version
    ) VALUES (
      v_piece, v_entite, 'PV_PRISE_EN_CHARGE', 'PV-2026-0001', 'CLOTURE', 'INDIVIDUELLE', v_date_aff,
      v_local, v_structure, v_agent,
      'PAPIER_SCANNE', v_agent, (v_date_aff + 1)::timestamp with time zone,
      v_acteur, v_date_aff::timestamp with time zone, v_valideur, (v_date_aff + 1)::timestamp with time zone,
      v_acteur, 3
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM mouvement.ligne_mouvement WHERE id = v_ligne) THEN
    INSERT INTO mouvement.ligne_mouvement (
      id, date_effet, entite_id, piece_id, rang, bien_id,
      statut_bien_avant, statut_bien_apres,
      destination_localisation_id, destination_structure_id, destination_detenteur_agent_id,
      etat_reception_id, constat_reception, date_mise_en_service, cree_par
    ) VALUES (
      v_ligne, v_date_aff, v_entite, v_piece, 1, v_bien1,
      'EN_STOCK', 'EN_SERVICE',
      v_local, v_structure, v_agent,
      v_etat_bon, 'RECU', v_date_aff, v_acteur
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM mouvement.affectation WHERE id = v_aff) THEN
    INSERT INTO mouvement.affectation (
      id, entite_id, bien_id, piece_type, piece_id, type_affectation,
      detenteur_agent_id, structure_id, localisation_id, date_debut, cree_par
    ) VALUES (
      v_aff, v_entite, v_bien1, 'PV_PRISE_EN_CHARGE', v_piece, 'INDIVIDUELLE',
      v_agent, v_structure, v_local, v_date_aff, v_acteur
    );
  END IF;

  IF v_type_fact IS NOT NULL AND NOT EXISTS (SELECT 1 FROM document.document WHERE id = v_doc) THEN
    INSERT INTO document.document (
      id, entite_id, titre, type_document_id, origine, objet_type, objet_id,
      confidentialite, cree_par, version
    ) VALUES (
      v_doc, v_entite, 'Facture AITEK — Dell Latitude 5540', v_type_fact, 'TELEVERSE', 'BIEN', v_bien1,
      'INTERNE', v_acteur, 1
    );

    INSERT INTO document.version_document (
      entite_id, document_id, numero_version, cle_stockage, nom_fichier, type_mime,
      taille_octets, empreinte_sha256, analyse_antivirus, cree_par
    ) VALUES (
      v_entite, v_doc, 1,
      'documents/' || v_entite::text || '/' || v_doc::text || '/v1',
      'facture-aitek-dell-latitude-5540.pdf',
      'application/pdf',
      24576,
      'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      'SAIN',
      v_acteur
    );
  END IF;

  IF v_contrat IS NOT NULL AND NOT EXISTS (SELECT 1 FROM maintenance.ordre_travail WHERE id = v_ot) THEN
    INSERT INTO maintenance.ordre_travail (
      id, entite_id, numero, bien_id, contrat_id, type_ot, libelle, description,
      priorite, criticite_bien, statut, date_planifiee, initie_par, prestataire_id, cree_par, version
    ) VALUES (
      v_ot, v_entite, 'OT-2026-0001', v_bien1, v_contrat, 'PREVENTIF',
      'Visite préventive trimestrielle — parc portable',
      'Contrôle prévu au contrat CTR-2026-001 (AITEK)',
      'NORMALE', 'B', 'VALIDE', CURRENT_DATE + 14, v_acteur, v_fournisseur, v_acteur, 1
    );
  END IF;

  -- Journal d'audit (hashs gérés par trigger)
  IF NOT EXISTS (
    SELECT 1 FROM audit.journal_audit
    WHERE objet_type = 'bien' AND objet_id = v_bien1::text AND motif = 'Entrée en patrimoine (reprise / réception)'
  ) THEN
    INSERT INTO audit.journal_audit (
      horodatage, entite_id, utilisateur_id, action, objet_type, objet_id, motif, valeur_apres, correlation_id
    ) VALUES (
      now() - interval '40 days', v_entite, v_acteur, 'CREATION', 'bien', v_bien1::text,
      'Entrée en patrimoine (reprise / réception)',
      jsonb_build_object('codeBien', 'BIEN-000001', 'statut', 'RECEPTIONNE'),
      'a7000000-0000-0000-0000-000000000001'
    );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM audit.journal_audit
    WHERE objet_type = 'bien' AND objet_id = v_bien1::text AND motif = 'Première impression étiquette'
  ) THEN
    INSERT INTO audit.journal_audit (
      horodatage, entite_id, utilisateur_id, action, objet_type, objet_id, motif,
      valeur_avant, valeur_apres, correlation_id
    ) VALUES (
      now() - interval '35 days', v_entite, v_acteur, 'MODIFICATION', 'bien', v_bien1::text,
      'Première impression étiquette',
      jsonb_build_object('statutEtiquetage', 'NON_IMPRIMEE'),
      jsonb_build_object('statutEtiquetage', 'IMPRIMEE', 'identifiantEtiquette', 'BIEN-000001'),
      'a7000000-0000-0000-0000-000000000002'
    );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM audit.journal_audit
    WHERE objet_type = 'bien' AND objet_id = v_bien1::text
      AND motif = 'Affectation à Ibrahim KONE — Local 1 (DPAT)'
  ) THEN
    INSERT INTO audit.journal_audit (
      horodatage, entite_id, utilisateur_id, action, objet_type, objet_id, motif,
      valeur_avant, valeur_apres, correlation_id
    ) VALUES (
      now() - interval '30 days', v_entite, v_acteur, 'MODIFICATION', 'bien', v_bien1::text,
      'Affectation à Ibrahim KONE — Local 1 (DPAT)',
      jsonb_build_object('statut', 'EN_STOCK'),
      jsonb_build_object('statut', 'EN_SERVICE', 'detenteur', 'Ibrahim KONE', 'localisation', 'Local 1'),
      'a7000000-0000-0000-0000-000000000003'
    );
  END IF;
END $$;
