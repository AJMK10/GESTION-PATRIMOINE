-- Types de site du référentiel TYPE_LOCALISATION (US-011, F-ADM-04).
INSERT INTO referentiel.valeur_referentiel (type_referentiel, code, libelle, systeme, ordre, attributs, cree_par)
SELECT 'TYPE_LOCALISATION', t.code, t.libelle, true, t.ordre, '{}'::jsonb, '00000000-0000-0000-0000-000000000000'
FROM (VALUES
    ('SIEGE',    'Siège',     1),
    ('AGENCE',   'Agence',    2),
    ('ENTREPOT', 'Entrepôt',  3),
    ('LOGEMENT', 'Logement',  4),
    ('CHANTIER', 'Chantier',  5)
) AS t (code, libelle, ordre)
WHERE NOT EXISTS (
    SELECT 1 FROM referentiel.valeur_referentiel v
    WHERE v.entite_id IS NULL AND v.type_referentiel = 'TYPE_LOCALISATION' AND v.code = t.code
);
