-- Aligne les types d'attributs dynamiques sur le contrat OpenAPI (US-013) : MONTANT.
ALTER TABLE referentiel.definition_attribut
    DROP CONSTRAINT IF EXISTS definition_attribut_type_attribut_check;

ALTER TABLE referentiel.definition_attribut
    ADD CONSTRAINT ck_definition_attribut_type
    CHECK (type_attribut IN ('TEXTE', 'NOMBRE', 'DATE', 'LISTE', 'BOOLEEN', 'FICHIER', 'MONTANT'));
