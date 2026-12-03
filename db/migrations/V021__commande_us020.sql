-- US-020 : alignement commande / lignes sur OpenAPI + types d'engagement

ALTER TABLE acquisition.commande DROP CONSTRAINT IF EXISTS commande_statut_check;
ALTER TABLE acquisition.commande DROP CONSTRAINT IF EXISTS ck_commande_statut;

UPDATE acquisition.commande SET statut = 'RECEPTIONNEE' WHERE statut = 'CLOTUREE';
UPDATE acquisition.commande SET statut = 'OUVERTE' WHERE statut = 'BROUILLON';

ALTER TABLE acquisition.commande
    ADD CONSTRAINT ck_commande_statut
    CHECK (statut IN ('OUVERTE', 'PARTIELLEMENT_RECEPTIONNEE', 'RECEPTIONNEE', 'SOLDEE', 'ANNULEE'));

ALTER TABLE acquisition.commande ALTER COLUMN statut SET DEFAULT 'OUVERTE';

COMMENT ON COLUMN acquisition.commande.statut IS
    'Statut calculé (US-020) : OUVERTE | PARTIELLEMENT_RECEPTIONNEE | RECEPTIONNEE | SOLDEE | ANNULEE.';

ALTER TABLE acquisition.ligne_commande
    ADD COLUMN IF NOT EXISTS soldee boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS motif_solde text;

COMMENT ON COLUMN acquisition.ligne_commande.soldee IS
    'Reliqat clos (US-020) : plus aucune réception acceptée sur la ligne.';
COMMENT ON COLUMN acquisition.ligne_commande.motif_solde IS
    'Motif obligatoire lors du solde du reliquat.';

INSERT INTO referentiel.valeur_referentiel (type_referentiel, code, libelle, systeme, ordre, attributs, cree_par)
SELECT t.type_referentiel, t.code, t.libelle, true, t.ordre, '{}'::jsonb, '00000000-0000-0000-0000-000000000000'
FROM (VALUES
    ('TYPE_ENGAGEMENT', 'COMMANDE', 'Commande', 1),
    ('TYPE_ENGAGEMENT', 'MARCHE', 'Marché', 2),
    ('TYPE_ENGAGEMENT', 'CONTRAT', 'Contrat', 3)
) AS t (type_referentiel, code, libelle, ordre)
WHERE NOT EXISTS (
    SELECT 1 FROM referentiel.valeur_referentiel v
    WHERE v.type_referentiel = t.type_referentiel AND v.code = t.code AND v.entite_id IS NULL
);
