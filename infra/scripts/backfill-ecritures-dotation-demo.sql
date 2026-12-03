-- Backfill écritures DOTATION pour DOT-PILOTE-2026-000004 (déjà COMPTABILISE sans écritures).
-- Idempotent : ignore si écriture déjà présente pour (traitement, bien).

DO $$
DECLARE
  v_entite     uuid := '20000000-0000-0000-0000-000000000001';
  v_traitement uuid := '32134b1c-bd5e-40ab-86a1-84be4ceddecb';
  v_schema     uuid;
  v_user       uuid := '50000000-0000-0000-0000-000000000001';
  v_periode    uuid;
  r            record;
  v_ecriture   uuid;
  v_numero     text;
  v_seq        bigint;
  v_dot        text;
  v_amort      text;
  v_libelle    text;
  v_annee      text;
  v_nb         int := 0;
BEGIN
  SELECT s.id INTO v_schema
  FROM comptabilite.schema_comptable s
  JOIN comptabilite.regle_schema_comptable rg ON rg.schema_id = s.id
  WHERE s.entite_id = v_entite AND s.statut = 'VALIDE' AND rg.evenement_comptable = 'DOTATION'
  ORDER BY s.date_effet DESC LIMIT 1;

  IF v_schema IS NULL THEN
    RAISE EXCEPTION 'Règle DOTATION absente du schéma';
  END IF;

  FOR r IN
    SELECT p.bien_id, b.categorie_id, b.code_bien, b.libelle,
           sum(l.dotation) AS total, max(l.date_fin_periode) AS date_fin
    FROM comptabilite.ligne_amortissement l
    JOIN comptabilite.plan_amortissement p ON p.id = l.plan_id
    JOIN patrimoine.bien b ON b.id = p.bien_id
    WHERE l.traitement_id = v_traitement AND l.statut = 'COMPTABILISEE' AND l.dotation > 0
    GROUP BY p.bien_id, b.categorie_id, b.code_bien, b.libelle
  LOOP
    IF EXISTS (
      SELECT 1 FROM comptabilite.ecriture e
      WHERE e.source_type = 'TRAITEMENT_DOTATION' AND e.source_id = v_traitement
        AND e.bien_id = r.bien_id AND e.statut = 'VALIDEE'
    ) THEN
      CONTINUE;
    END IF;

    SELECT id INTO v_periode FROM comptabilite.periode
    WHERE entite_id = v_entite AND statut = 'OUVERTE'
      AND r.date_fin BETWEEN date_debut AND date_fin LIMIT 1;
    IF v_periode IS NULL THEN
      RAISE EXCEPTION 'Période ouverte introuvable pour %', r.date_fin;
    END IF;

    SELECT compte_dotation, compte_amortissement INTO v_dot, v_amort
    FROM referentiel.parametre_comptable_categorie
    WHERE categorie_id = r.categorie_id AND statut = 'VALIDE'
    ORDER BY date_effet DESC LIMIT 1;

    IF v_dot IS NULL OR v_amort IS NULL THEN
      RAISE EXCEPTION 'Comptes DOTATION/AMORT manquants pour catégorie %', r.categorie_id;
    END IF;

    v_annee := to_char(r.date_fin, 'YYYY');
    INSERT INTO socle.sequence_numerotation (entite_id, type_numero, cle_periode, dernier_numero)
    VALUES (v_entite, 'ECRITURE', v_annee, 1)
    ON CONFLICT (entite_id, type_numero, cle_periode)
    DO UPDATE SET dernier_numero = socle.sequence_numerotation.dernier_numero + 1, modifie_le = now()
    RETURNING dernier_numero INTO v_seq;

    v_numero := 'ECR-' || v_annee || '-' || lpad(v_seq::text, 6, '0');
    v_libelle := left('Dotation ' || r.code_bien || ' — ' || r.libelle, 200);

    INSERT INTO comptabilite.ecriture (
      id, entite_id, numero, evenement_comptable, date_comptable, periode_id, journal, libelle,
      devise, source_type, source_id, bien_id, schema_id, cree_par
    ) VALUES (
      gen_random_uuid(), v_entite, v_numero, 'DOTATION', r.date_fin, v_periode, 'OD', v_libelle,
      'XOF', 'TRAITEMENT_DOTATION', v_traitement, r.bien_id, v_schema, v_user
    ) RETURNING id INTO v_ecriture;

    INSERT INTO comptabilite.ligne_ecriture (entite_id, ecriture_id, rang, compte, debit, credit, libelle, cree_par)
    VALUES
      (v_entite, v_ecriture, 1, v_dot, r.total, 0, v_libelle, v_user),
      (v_entite, v_ecriture, 2, v_amort, 0, r.total, v_libelle, v_user);

    v_nb := v_nb + 1;
    RAISE NOTICE 'Écriture % créée pour % (%)', v_numero, r.code_bien, r.total;
  END LOOP;

  UPDATE comptabilite.traitement_dotation
  SET rapport = coalesce(rapport, '{}'::jsonb)
                || jsonb_build_object('ecrituresGenerees', v_nb, 'backfillLe', now()),
      modifie_le = now()
  WHERE id = v_traitement;
END $$;
