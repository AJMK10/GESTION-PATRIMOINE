-- V053 — Domaine public / domaine privé des biens mobiliers (PUB-03, F-IMMO-01 étendu au mobilier).
--
-- Constat (matrice de conformité) : la domanialité n'existait que pour l'immobilier
-- (exploitation.immeuble.domaine). Pour les organismes publics, un bien mobilier peut être qualifié
-- « domaine public » (inaliénable : ni cession, ni enchères, ni don) ou « domaine privé ». Le passage
-- du public au privé exige un acte de déclassement, tracé sur le bien.

ALTER TABLE patrimoine.bien
    ADD COLUMN IF NOT EXISTS domaine             text,
    ADD COLUMN IF NOT EXISTS declassement_acte   text,
    ADD COLUMN IF NOT EXISTS declassement_date   date,
    ADD COLUMN IF NOT EXISTS declassement_motif  text,
    ADD COLUMN IF NOT EXISTS declasse_par        uuid,
    ADD COLUMN IF NOT EXISTS declasse_le         timestamptz;

ALTER TABLE patrimoine.bien
    ADD CONSTRAINT ck_bien_domaine CHECK (domaine IS NULL OR domaine IN ('PUBLIC', 'PRIVE')),
    ADD CONSTRAINT ck_bien_declassement CHECK (
        (declassement_acte IS NULL AND declassement_date IS NULL AND declasse_par IS NULL)
        OR (domaine = 'PRIVE' AND declassement_acte IS NOT NULL AND declassement_date IS NOT NULL
            AND declasse_par IS NOT NULL)
    );

COMMENT ON COLUMN patrimoine.bien.domaine IS
    'Domanialité (PUB-03) : PUBLIC (inaliénable : cession, enchères et don refusés), PRIVE, ou NULL (non qualifié / organisme privé). PUBLIC → PRIVE uniquement par déclassement.';
COMMENT ON COLUMN patrimoine.bien.declassement_acte IS
    'Référence de l''acte de déclassement (arrêté, décision) ayant fait passer le bien du domaine public au domaine privé.';

INSERT INTO identite.permission (numero, objet, action, libelle, portee, sensibilite, lot, cree_par)
VALUES ('155', 'bien', 'declasser', 'Prononcer le déclassement d''un bien du domaine public (PUB-03)', 'E',
        ARRAY['S1']::text[], 'L1', '00000000-0000-0000-0000-000000000000')
ON CONFLICT (objet, action) DO NOTHING;

INSERT INTO identite.profil_permission (profil_id, permission_id, qualificatif, note, cree_par)
SELECT pr.id, pe.id, NULL, NULL, '00000000-0000-0000-0000-000000000000'::uuid
FROM identite.profil pr
JOIN identite.permission pe ON pe.objet = 'bien' AND pe.action = 'declasser'
WHERE pr.code IN ('DIRECTEUR_PATRIMOINE', 'DIRECTION')
  AND NOT EXISTS (SELECT 1 FROM identite.profil_permission pp WHERE pp.profil_id = pr.id AND pp.permission_id = pe.id);

SELECT socle.transferer_propriete();
SELECT socle.appliquer_securite();
