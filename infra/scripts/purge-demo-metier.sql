-- Purge one-shot : modules métier + référentiels démo.
-- Conserve : groupe, entité, structure, agents, utilisateurs, profils/attributions.
-- Utilise session_replication_role pour contourner triggers « insertion seule ».

BEGIN;

-- Détacher les FK utilisateurs → documents avant purge document
UPDATE identite.utilisateur
SET photo_profil_document_id = NULL,
    signature_document_id = NULL
WHERE photo_profil_document_id IS NOT NULL
   OR signature_document_id IS NOT NULL;

SET LOCAL session_replication_role = 'replica';

DO $purge$
DECLARE
  r record;
BEGIN
  -- Modules métier
  FOR r IN
    SELECT format('%I.%I', schemaname, tablename) AS fq
    FROM pg_tables
    WHERE schemaname IN (
      'inventaire','sortie','mouvement','acquisition','comptabilite',
      'notification','workflow','maintenance','exploitation','reporting',
      'patrimoine','document'
    )
    ORDER BY schemaname, tablename
  LOOP
    EXECUTE 'DELETE FROM ' || r.fq;
  END LOOP;

  -- Référentiels métier (hors org / agents / listes système)
  FOR r IN
    SELECT format('%I.%I', schemaname, tablename) AS fq
    FROM pg_tables
    WHERE schemaname = 'referentiel'
      AND tablename IN (
        'parametre_plan_categorie',
        'parametre_comptable_categorie',
        'categorie',
        'localisation',
        'contrat',
        'modele',
        'marque',
        'fournisseur',
        'masque_code',
        'modele_etiquette',
        'parametre_entite',
        'definition_attribut',
        'modele_categorie',
        'centre_cout',
        'projet'
      )
    ORDER BY tablename
  LOOP
    EXECUTE 'DELETE FROM ' || r.fq;
  END LOOP;
END
$purge$;

SET LOCAL session_replication_role = 'origin';

COMMIT;

SELECT 'localisation' AS t, count(*)::text AS n FROM referentiel.localisation
UNION ALL SELECT 'categorie', count(*)::text FROM referentiel.categorie
UNION ALL SELECT 'fournisseur', count(*)::text FROM referentiel.fournisseur
UNION ALL SELECT 'bien', count(*)::text FROM patrimoine.bien
UNION ALL SELECT 'campagne', count(*)::text FROM inventaire.campagne
UNION ALL SELECT 'agent', count(*)::text FROM referentiel.agent
UNION ALL SELECT 'utilisateur', count(*)::text FROM identite.utilisateur
UNION ALL SELECT 'structure', count(*)::text FROM referentiel.structure
UNION ALL SELECT 'entite', count(*)::text FROM referentiel.entite
UNION ALL SELECT 'attribution', count(*)::text FROM identite.attribution_profil;
