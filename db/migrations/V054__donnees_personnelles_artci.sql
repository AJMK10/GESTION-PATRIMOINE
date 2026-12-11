-- V054 — Protection des données personnelles (SEC-07, ARTCI ; PRV-20 pour l'offre particuliers).
--
-- Constat (matrice de conformité) : aucune fonction pour les droits des personnes (accès,
-- rectification, effacement) ni de durée de conservation appliquée. Ajouts :
--   * registre des demandes d'exercice des droits, avec échéance de réponse et réponse tracée ;
--   * durée de conservation des données des agents partis, paramétrable par organisation
--     (60 mois par défaut, Q-26), servant à lister les agents à anonymiser ;
--   * permission donnees-personnelles:gerer (correspondant à la protection des données).

CREATE TABLE identite.demande_droit_personne (
    id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id                 uuid NOT NULL REFERENCES referentiel.entite (id),
    demandeur_utilisateur_id  uuid NOT NULL REFERENCES identite.utilisateur (id),
    agent_id                  uuid REFERENCES referentiel.agent (id),
    type_droit                text NOT NULL CHECK (type_droit IN ('ACCES', 'RECTIFICATION', 'EFFACEMENT', 'OPPOSITION', 'LIMITATION')),
    message                   text NOT NULL CHECK (length(message) BETWEEN 3 AND 2000),
    statut                    text NOT NULL DEFAULT 'RECUE' CHECK (statut IN ('RECUE', 'EN_COURS', 'TRAITEE', 'REJETEE')),
    echeance                  date NOT NULL,
    reponse                   text,
    traite_par                uuid,
    traite_le                 timestamptz,
    cree_le                   timestamptz NOT NULL DEFAULT now(),
    cree_par                  uuid NOT NULL,
    modifie_le                timestamptz,
    modifie_par               uuid,
    version                   integer NOT NULL DEFAULT 1,
    CONSTRAINT ck_demande_droit_cloture CHECK (
        statut IN ('RECUE', 'EN_COURS')
        OR (reponse IS NOT NULL AND traite_par IS NOT NULL AND traite_le IS NOT NULL)
    )
);
CREATE INDEX ix_demande_droit_entite ON identite.demande_droit_personne (entite_id, statut, echeance);
CREATE INDEX ix_demande_droit_demandeur ON identite.demande_droit_personne (demandeur_utilisateur_id);
COMMENT ON TABLE identite.demande_droit_personne IS
    'Registre des demandes d''exercice des droits des personnes (SEC-07, ARTCI) : accès, rectification, effacement, opposition, limitation ; échéance de réponse, réponse et responsable du traitement.';

ALTER TABLE referentiel.entite
    ADD COLUMN IF NOT EXISTS conservation_agents_mois integer NOT NULL DEFAULT 60
        CHECK (conservation_agents_mois BETWEEN 12 AND 240),
    ADD COLUMN IF NOT EXISTS delai_reponse_droits_jours integer NOT NULL DEFAULT 30
        CHECK (delai_reponse_droits_jours BETWEEN 1 AND 90);
COMMENT ON COLUMN referentiel.entite.conservation_agents_mois IS
    'Durée de conservation des données personnelles d''un agent après son départ, avant anonymisation (SEC-07, Q-26).';
COMMENT ON COLUMN referentiel.entite.delai_reponse_droits_jours IS
    'Délai cible de réponse aux demandes d''exercice des droits des personnes (SEC-07).';

INSERT INTO identite.permission (numero, objet, action, libelle, portee, sensibilite, lot, cree_par)
VALUES ('156', 'donnees-personnelles', 'gerer',
        'Traiter les demandes des personnes, exporter et anonymiser leurs données (ARTCI)', 'E',
        ARRAY['S1']::text[], 'L1', '00000000-0000-0000-0000-000000000000')
ON CONFLICT (objet, action) DO NOTHING;

INSERT INTO identite.profil_permission (profil_id, permission_id, qualificatif, note, cree_par)
SELECT pr.id, pe.id, NULL, NULL, '00000000-0000-0000-0000-000000000000'::uuid
FROM identite.profil pr
JOIN identite.permission pe ON pe.objet = 'donnees-personnelles' AND pe.action = 'gerer'
WHERE pr.code IN ('ADMIN_FONCTIONNEL', 'ADMIN_SYSTEME')
  AND NOT EXISTS (SELECT 1 FROM identite.profil_permission pp WHERE pp.profil_id = pr.id AND pp.permission_id = pe.id);

SELECT socle.transferer_propriete();
SELECT socle.appliquer_securite();
