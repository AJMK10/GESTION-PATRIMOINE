-- Type de pièce CORRECTION_FICHE (US-029).
INSERT INTO referentiel.valeur_referentiel (type_referentiel, code, libelle, systeme, ordre, attributs, cree_par)
SELECT 'TYPE_PIECE', 'CORRECTION_FICHE', 'Correction de fiche d''acquisition', true, 14,
       '{"prefixe":"COR","module":"patrimoine"}'::jsonb, '00000000-0000-0000-0000-000000000000'
WHERE NOT EXISTS (
  SELECT 1 FROM referentiel.valeur_referentiel
  WHERE type_referentiel = 'TYPE_PIECE' AND code = 'CORRECTION_FICHE' AND entite_id IS NULL
);
