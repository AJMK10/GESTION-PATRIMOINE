-- V052 — Modèles de documents personnalisables et signature simple des PV (WKF-04, WKF-03, MVT-01).
--
-- Constat (matrice de conformité) : la table document.modele_document existait sans usage et aucun
-- PV n'était produit ; la signature d'un PV enregistrait une empreinte fictive. Désormais :
--   * chaque organisation peut adapter le gabarit des PV de prise en charge, de décharge et des
--     bordereaux de transfert (version brouillon proposée, validée par un autre utilisateur) ;
--   * le PV est rendu à partir du modèle en vigueur, son empreinte SHA-256 est contrôlée à la
--     signature et chaque signature est tracée dans document.signature.

-- Une seule version en vigueur et un seul brouillon par type de document.
CREATE UNIQUE INDEX IF NOT EXISTS ux_modele_document_valide
    ON document.modele_document (entite_id, code) WHERE statut = 'VALIDE';
CREATE UNIQUE INDEX IF NOT EXISTS ux_modele_document_brouillon
    ON document.modele_document (entite_id, code) WHERE statut = 'BROUILLON';

ALTER TABLE document.modele_document
    ADD CONSTRAINT ck_modele_document_code
    CHECK (code IN ('PV_PRISE_EN_CHARGE', 'PV_DECHARGE', 'BORDEREAU_TRANSFERT'));

-- Lecture des modèles : auteurs (ADMIN_FONCTIONNEL), valideurs (circuit:valider) et auditeurs.
INSERT INTO identite.permission (numero, objet, action, libelle, portee, sensibilite, lot, cree_par)
VALUES ('154', 'modele-document', 'lire', 'Consulter les modèles de PV, bordereaux, attestations', 'E',
        ARRAY[]::text[], 'L1', '00000000-0000-0000-0000-000000000000')
ON CONFLICT (objet, action) DO NOTHING;

INSERT INTO identite.profil_permission (profil_id, permission_id, qualificatif, note, cree_par)
SELECT pr.id, pe.id, NULL, NULL, '00000000-0000-0000-0000-000000000000'::uuid
FROM identite.profil pr
JOIN identite.permission pe ON pe.objet = 'modele-document' AND pe.action = 'lire'
WHERE pr.code IN ('ADMIN_FONCTIONNEL', 'DIRECTEUR_PATRIMOINE', 'DIRECTEUR_FINANCIER', 'AUDITEUR')
  AND NOT EXISTS (SELECT 1 FROM identite.profil_permission pp WHERE pp.profil_id = pr.id AND pp.permission_id = pe.id);

COMMENT ON TABLE document.signature IS
    'Signature électronique simple (L1) ou avancée (L2) d''une pièce (F-WKF-04, EF-WKF-03, Q-18, US-094, WKF-03) : signataire, horodatage, empreinte SHA-256 du contenu du document signé (contrôlée au moment de la signature), preuve (adresse IP, agent, modèle, attestation de lecture). Insertion seule.';

SELECT socle.transferer_propriete();
SELECT socle.appliquer_securite();
