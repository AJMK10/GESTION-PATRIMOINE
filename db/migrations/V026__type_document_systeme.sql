-- Types de documents système (US-026 / US-016, RG-T10).
INSERT INTO referentiel.valeur_referentiel (type_referentiel, code, libelle, systeme, ordre, attributs, cree_par)
SELECT t.type_referentiel, t.code, t.libelle, true, t.ordre, '{}'::jsonb, '00000000-0000-0000-0000-000000000000'
FROM (VALUES
    ('TYPE_DOCUMENT', 'FACTURE',       'Facture',        1),
    ('TYPE_DOCUMENT', 'PV',            'PV / procès-verbal', 2),
    ('TYPE_DOCUMENT', 'TITRE',         'Titre / acte',   3),
    ('TYPE_DOCUMENT', 'CONTRAT',       'Contrat',        4),
    ('TYPE_DOCUMENT', 'PHOTO',         'Photo',          5),
    ('TYPE_DOCUMENT', 'RAPPORT',       'Rapport',        6),
    ('TYPE_DOCUMENT', 'JUSTIFICATIF',  'Justificatif',   7),
    ('TYPE_DOCUMENT', 'AUTRE',         'Autre',          8)
) AS t(type_referentiel, code, libelle, ordre)
WHERE NOT EXISTS (
  SELECT 1 FROM referentiel.valeur_referentiel v
  WHERE v.type_referentiel = t.type_referentiel AND v.code = t.code AND v.entite_id IS NULL
);
