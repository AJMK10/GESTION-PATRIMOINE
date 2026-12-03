-- Aligne les types de contrat sur l'OpenAPI (US-015) : GARANTIE, BAIL (ex-LOCATION).
UPDATE referentiel.contrat SET type_contrat = 'BAIL' WHERE type_contrat = 'LOCATION';

ALTER TABLE referentiel.contrat DROP CONSTRAINT IF EXISTS contrat_type_contrat_check;
ALTER TABLE referentiel.contrat DROP CONSTRAINT IF EXISTS ck_contrat_type;

ALTER TABLE referentiel.contrat
    ADD CONSTRAINT ck_contrat_type
    CHECK (type_contrat IN ('GARANTIE', 'MAINTENANCE', 'ASSURANCE', 'BAIL', 'AUTRE'));

COMMENT ON COLUMN referentiel.contrat.type_contrat IS
    'Type OpenAPI : GARANTIE | MAINTENANCE | ASSURANCE | BAIL | AUTRE (US-015).';
