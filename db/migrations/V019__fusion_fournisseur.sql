-- Trace de fusion des fournisseurs (US-014, OpenAPI fusionneDansId).
ALTER TABLE referentiel.fournisseur
    ADD COLUMN IF NOT EXISTS fusionne_dans_id uuid REFERENCES referentiel.fournisseur (id);

COMMENT ON COLUMN referentiel.fournisseur.fusionne_dans_id IS
    'Fournisseur conservé après fusion de doublons ; renseigné uniquement sur l’enregistrement absorbé (US-014).';
