-- V058 — Dette locative et échéancier de loyers (ENT-03, IFRS 16 côté lessee).
--
-- Constat (matrice de conformité) : un bien en crédit-bail est capitalisé (droit d'utilisation) mais
-- aucune dette locative n'est reconnue en contrepartie, et aucun échéancier de loyers ne distingue
-- la part d'intérêt (charge financière) de la part de remboursement du capital.
--
-- 1. Une fois le bien créé (entrée CONTRAT_CREDIT_BAIL, événement ACQUISITION inchangé), le comptable
--    déclare la dette locative du contrat : reclassement du compte fournisseur temporaire (4011) vers
--    le compte de dette locative (classe 17), et génération de l'échéancier (intérêt / principal).
-- 2. Chaque échéance comptabilisée réduit la dette et constate la charge financière (D 6762 / D 17x / C 4011).

-- -----------------------------------------------------------------------------
-- 1. Événements, comptes variables et sources de montant
-- -----------------------------------------------------------------------------
ALTER TABLE comptabilite.regle_schema_comptable
    DROP CONSTRAINT IF EXISTS regle_schema_comptable_evenement_comptable_check;
ALTER TABLE comptabilite.regle_schema_comptable
    ADD CONSTRAINT regle_schema_comptable_evenement_comptable_check CHECK (evenement_comptable IN (
        'ACQUISITION', 'ENTREE_DON', 'ENTREE_APPORT', 'PRODUCTION_IMMOBILISEE', 'ENTREE_TRANSFERT',
        'ENTREE_REGULARISATION', 'COUT_IMMOBILISATION_EN_COURS', 'MISE_EN_SERVICE_IEC', 'CORRECTION_ACQUISITION',
        'DOTATION', 'DEPRECIATION', 'REPRISE_DEPRECIATION', 'REEVALUATION', 'DEPENSE_ULTERIEURE',
        'VALORISATION_BIEN_ANCIEN', 'DOTATION_DEROGATOIRE', 'REPRISE_DEROGATOIRE', 'SORTIE',
        'PRODUIT_CESSION', 'INDEMNITE_ASSURANCE', 'TRANSFERT_SORTANT', 'REPRISE_SUBVENTION',
        'CONSTATATION_DETTE_LOCATIVE', 'ECHEANCE_LOCATIVE'));

ALTER TABLE comptabilite.ligne_regle_schema
    DROP CONSTRAINT IF EXISTS ligne_regle_schema_variable_compte_check;
ALTER TABLE comptabilite.ligne_regle_schema
    ADD CONSTRAINT ligne_regle_schema_variable_compte_check CHECK (variable_compte IN (
        'COMPTE_IMMOBILISATION', 'COMPTE_AMORTISSEMENT', 'COMPTE_DOTATION', 'COMPTE_DEPRECIATION',
        'COMPTE_SUBVENTION', 'COMPTE_TVA_DEDUCTIBLE', 'COMPTE_TVA_COLLECTEE', 'COMPTE_DETTE_LOCATIVE'));

ALTER TABLE comptabilite.ligne_regle_schema
    DROP CONSTRAINT IF EXISTS ligne_regle_schema_montant_source_check;
ALTER TABLE comptabilite.ligne_regle_schema
    ADD CONSTRAINT ligne_regle_schema_montant_source_check CHECK (montant_source IN (
        'VALEUR_ORIGINE', 'ECART_CORRECTION', 'CUMUL_REPRIS', 'DOTATION', 'MONTANT_OPERATION',
        'ECART_REEVALUATION', 'VALEUR_RETENUE', 'MOUVEMENT_DEROGATOIRE', 'CUMUL_AMORTISSEMENTS',
        'DEPRECIATIONS_CUMULEES', 'VNC', 'PRIX_CESSION', 'INDEMNITE',
        'TVA_DEDUCTIBLE', 'MONTANT_TTC', 'TVA_COLLECTEE', 'PRIX_CESSION_TTC',
        'INTERET_LOCATIF', 'PRINCIPAL_LOCATIF'));

ALTER TABLE referentiel.parametre_entite
    ADD COLUMN compte_dette_locative text CHECK (compte_dette_locative IS NULL OR compte_dette_locative ~ '^17[0-9A-Z]{0,18}$');
COMMENT ON COLUMN referentiel.parametre_entite.compte_dette_locative IS
    'Classe 17, dettes de location-acquisition (SYSCOHADA révisé) : alimente {COMPTE_DETTE_LOCATIVE} des règles CONSTATATION_DETTE_LOCATIVE / ECHEANCE_LOCATIVE (V058, ENT-03).';

-- -----------------------------------------------------------------------------
-- 2. Dette locative et échéancier (IFRS 16 côté lessee)
-- -----------------------------------------------------------------------------
CREATE TABLE comptabilite.dette_locative (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id           uuid NOT NULL REFERENCES referentiel.entite (id),
    bien_id             uuid NOT NULL REFERENCES patrimoine.bien (id),
    bail_id             uuid REFERENCES exploitation.bail (id),
    date_debut          date NOT NULL,
    duree_mois          integer NOT NULL CHECK (duree_mois > 0 AND duree_mois <= 600),
    periodicite         text NOT NULL DEFAULT 'MENSUELLE' CHECK (periodicite IN ('MENSUELLE', 'TRIMESTRIELLE', 'ANNUELLE')),
    taux_actualisation  numeric(7, 4) NOT NULL CHECK (taux_actualisation >= 0 AND taux_actualisation < 100),
    loyer_periodique    numeric(18, 2) NOT NULL CHECK (loyer_periodique > 0),
    montant_initial     numeric(18, 2) NOT NULL CHECK (montant_initial > 0),
    solde_restant       numeric(18, 2) NOT NULL CHECK (solde_restant >= 0),
    statut              text NOT NULL DEFAULT 'ACTIVE' CHECK (statut IN ('ACTIVE', 'SOLDEE', 'RESILIEE')),
    source_type         text,
    source_id           uuid,
    cree_le             timestamptz NOT NULL DEFAULT now(),
    cree_par            uuid NOT NULL,
    modifie_le          timestamptz,
    modifie_par         uuid,
    version             integer NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX ux_dette_locative_bien_active ON comptabilite.dette_locative (bien_id) WHERE statut = 'ACTIVE';
COMMENT ON TABLE comptabilite.dette_locative IS
    'Dette locative IFRS 16 d''un bien en crédit-bail (ENT-03) : déclarée par le comptable une fois le droit d''utilisation capitalisé (reclassement 4011 → 17x), amortie par l''échéancier intérêt/principal.';

CREATE TABLE comptabilite.echeance_locative (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id       uuid NOT NULL REFERENCES referentiel.entite (id),
    dette_id        uuid NOT NULL REFERENCES comptabilite.dette_locative (id),
    rang            integer NOT NULL CHECK (rang > 0),
    date_echeance   date NOT NULL,
    loyer           numeric(18, 2) NOT NULL CHECK (loyer > 0),
    interet         numeric(18, 2) NOT NULL CHECK (interet >= 0),
    principal       numeric(18, 2) NOT NULL CHECK (principal >= 0),
    solde_apres     numeric(18, 2) NOT NULL CHECK (solde_apres >= 0),
    statut          text NOT NULL DEFAULT 'A_ECHOIR' CHECK (statut IN ('A_ECHOIR', 'COMPTABILISEE')),
    ecriture_id     uuid,
    cree_le         timestamptz NOT NULL DEFAULT now(),
    cree_par        uuid NOT NULL,
    modifie_le      timestamptz,
    modifie_par     uuid,
    version         integer NOT NULL DEFAULT 1,
    CONSTRAINT ux_echeance_locative_rang UNIQUE (dette_id, rang)
);
CREATE INDEX ix_echeance_locative_dette ON comptabilite.echeance_locative (dette_id, date_echeance);
COMMENT ON TABLE comptabilite.echeance_locative IS
    'Échéance de l''échéancier d''une dette locative (ENT-03) : loyer = intérêt (charge financière, 6762) + principal (réduction de la dette).';

-- -----------------------------------------------------------------------------
-- 3. Permissions
-- -----------------------------------------------------------------------------
INSERT INTO identite.permission (numero, objet, action, libelle, portee, sensibilite, lot, cree_par)
VALUES
    ('158', 'dette-locative', 'lire', 'Dette locative et échéancier (lecture)', 'E', ARRAY[]::text[], 'L1', '00000000-0000-0000-0000-000000000000'),
    ('159', 'dette-locative', 'gerer', 'Déclarer une dette locative et comptabiliser ses échéances', 'E', ARRAY['S1']::text[], 'L1', '00000000-0000-0000-0000-000000000000')
ON CONFLICT (objet, action) DO NOTHING;

INSERT INTO identite.profil_permission (profil_id, permission_id, qualificatif, note, cree_par)
SELECT pr.id, pe.id, NULL, NULL, '00000000-0000-0000-0000-000000000000'::uuid
FROM (VALUES
    ('DIRECTEUR_FINANCIER', 'dette-locative', 'lire'),
    ('DIRECTEUR_FINANCIER', 'dette-locative', 'gerer'),
    ('COMPTABLE', 'dette-locative', 'lire'),
    ('COMPTABLE', 'dette-locative', 'gerer'),
    ('DIRECTEUR_PATRIMOINE', 'dette-locative', 'lire'),
    ('GESTIONNAIRE_PATRIMOINE', 'dette-locative', 'lire'),
    ('AUDITEUR', 'dette-locative', 'lire'),
    ('DIRECTION', 'dette-locative', 'lire')
) AS v(profil_code, objet, action)
JOIN identite.profil pr ON pr.code = v.profil_code
JOIN identite.permission pe ON pe.objet = v.objet AND pe.action = v.action
WHERE NOT EXISTS (
    SELECT 1 FROM identite.profil_permission pp WHERE pp.profil_id = pr.id AND pp.permission_id = pe.id
);

-- -----------------------------------------------------------------------------
-- 4. Schéma standard
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION comptabilite.completer_schema_standard(p_schema_id uuid, p_acteur uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
    -- Entrées
    PERFORM comptabilite.ajouter_regle_standard(p_schema_id, 'ACQUISITION', false, '[
        ["DEBIT",  "COMPTE_IMMOBILISATION", null, "VALEUR_ORIGINE", "AUCUN", "Immobilisation — {{libelle}}"],
        ["DEBIT",  "COMPTE_TVA_DEDUCTIBLE", null, "TVA_DEDUCTIBLE", "AUCUN", "TVA déductible sur immobilisation — {{libelle}}"],
        ["CREDIT", null, "4011", "MONTANT_TTC", "FOURNISSEUR", "Fournisseur — acquisition {{libelle}}"]]', p_acteur);
    PERFORM comptabilite.ajouter_regle_standard(p_schema_id, 'ENTREE_DON', false, '[
        ["DEBIT",  "COMPTE_IMMOBILISATION", null, "VALEUR_ORIGINE", "AUCUN", "Bien reçu en don — {{libelle}}"],
        ["CREDIT", "COMPTE_SUBVENTION", null, "VALEUR_ORIGINE", "AUCUN", "Subvention d''investissement — {{libelle}}"]]', p_acteur);
    PERFORM comptabilite.ajouter_regle_standard(p_schema_id, 'ENTREE_APPORT', false, '[
        ["DEBIT",  "COMPTE_IMMOBILISATION", null, "VALEUR_ORIGINE", "AUCUN", "Apport en nature — {{libelle}}"],
        ["CREDIT", null, "4611", "VALEUR_ORIGINE", "AUCUN", "Apporteur, apport en nature — {{libelle}}"]]', p_acteur);
    PERFORM comptabilite.ajouter_regle_standard(p_schema_id, 'PRODUCTION_IMMOBILISEE', false, '[
        ["DEBIT",  "COMPTE_IMMOBILISATION", null, "VALEUR_ORIGINE", "AUCUN", "Production immobilisée — {{libelle}}"],
        ["CREDIT", null, "722", "VALEUR_ORIGINE", "AUCUN", "Production immobilisée corporelle — {{libelle}}"]]', p_acteur);
    PERFORM comptabilite.ajouter_regle_standard(p_schema_id, 'ENTREE_TRANSFERT', false, '[
        ["DEBIT",  "COMPTE_IMMOBILISATION", null, "VALEUR_ORIGINE", "AUCUN", "Transfert reçu — {{libelle}}"],
        ["CREDIT", null, "181", "VALEUR_ORIGINE", "AUCUN", "Compte de liaison — transfert reçu {{libelle}}"]]', p_acteur);
    PERFORM comptabilite.ajouter_regle_standard(p_schema_id, 'ENTREE_REGULARISATION', false, '[
        ["DEBIT",  "COMPTE_IMMOBILISATION", null, "VALEUR_ORIGINE", "AUCUN", "Bien omis régularisé — {{libelle}}"],
        ["CREDIT", null, "121", "VALEUR_ORIGINE", "AUCUN", "Correction d''erreur antérieure — {{libelle}}"]]', p_acteur);
    PERFORM comptabilite.ajouter_regle_standard(p_schema_id, 'COUT_IMMOBILISATION_EN_COURS', false, '[
        ["DEBIT",  null, "231", "MONTANT_OPERATION", "AUCUN", "Immobilisation en cours — {{libelle}}"],
        ["CREDIT", null, "4011", "MONTANT_OPERATION", "FOURNISSEUR", "Fournisseur — {{libelle}}"]]', p_acteur);
    PERFORM comptabilite.ajouter_regle_standard(p_schema_id, 'MISE_EN_SERVICE_IEC', false, '[
        ["DEBIT",  "COMPTE_IMMOBILISATION", null, "VALEUR_ORIGINE", "AUCUN", "Mise en service — {{libelle}}"],
        ["CREDIT", null, "231", "VALEUR_ORIGINE", "AUCUN", "Solde immobilisation en cours — {{libelle}}"]]', p_acteur);
    PERFORM comptabilite.ajouter_regle_standard(p_schema_id, 'CORRECTION_ACQUISITION', false, '[
        ["DEBIT",  "COMPTE_IMMOBILISATION", null, "ECART_CORRECTION", "AUCUN", "Correction de valeur — {{libelle}}"],
        ["CREDIT", null, "4011", "ECART_CORRECTION", "FOURNISSEUR", "Fournisseur — correction {{libelle}}"]]', p_acteur);
    -- Amortissements et valorisation
    PERFORM comptabilite.ajouter_regle_standard(p_schema_id, 'DOTATION', false, '[
        ["DEBIT",  "COMPTE_DOTATION", null, "DOTATION", "AUCUN", "Dotation amortissement — {{libelle}}"],
        ["CREDIT", "COMPTE_AMORTISSEMENT", null, "DOTATION", "AUCUN", "Amortissement cumulé — {{libelle}}"]]', p_acteur);
    PERFORM comptabilite.ajouter_regle_standard(p_schema_id, 'DEPRECIATION', false, '[
        ["DEBIT",  null, "6914", "MONTANT_OPERATION", "AUCUN", "Dotation dépréciation — {{libelle}}"],
        ["CREDIT", "COMPTE_DEPRECIATION", null, "MONTANT_OPERATION", "AUCUN", "Dépréciation — {{libelle}}"]]', p_acteur);
    PERFORM comptabilite.ajouter_regle_standard(p_schema_id, 'REPRISE_DEPRECIATION', false, '[
        ["DEBIT",  "COMPTE_DEPRECIATION", null, "MONTANT_OPERATION", "AUCUN", "Reprise dépréciation — {{libelle}}"],
        ["CREDIT", null, "7914", "MONTANT_OPERATION", "AUCUN", "Reprise de dépréciation — {{libelle}}"]]', p_acteur);
    PERFORM comptabilite.ajouter_regle_standard(p_schema_id, 'REEVALUATION', false, '[
        ["DEBIT",  "COMPTE_AMORTISSEMENT", null, "CUMUL_AMORTISSEMENTS", "AUCUN", "Réévaluation, annulation des amortissements — {{libelle}}"],
        ["CREDIT", "COMPTE_IMMOBILISATION", null, "CUMUL_AMORTISSEMENTS", "AUCUN", "Réévaluation, annulation des amortissements — {{libelle}}"],
        ["DEBIT",  "COMPTE_IMMOBILISATION", null, "ECART_REEVALUATION", "AUCUN", "Réévaluation — {{libelle}}"],
        ["CREDIT", null, "1061", "ECART_REEVALUATION", "AUCUN", "Écart de réévaluation — {{libelle}}"]]', p_acteur);
    PERFORM comptabilite.ajouter_regle_standard(p_schema_id, 'DEPENSE_ULTERIEURE', false, '[
        ["DEBIT",  "COMPTE_IMMOBILISATION", null, "MONTANT_OPERATION", "AUCUN", "Dépense immobilisée — {{libelle}}"],
        ["CREDIT", null, "4011", "MONTANT_OPERATION", "FOURNISSEUR", "Fournisseur — {{libelle}}"]]', p_acteur);
    -- Q-66 : la valorisation d'un bien ancien (bilan d'ouverture) ne produit pas d'écriture.
    PERFORM comptabilite.ajouter_regle_standard(p_schema_id, 'VALORISATION_BIEN_ANCIEN', true, '[]', p_acteur);
    PERFORM comptabilite.ajouter_regle_standard(p_schema_id, 'DOTATION_DEROGATOIRE', false, '[
        ["DEBIT",  null, "851", "MOUVEMENT_DEROGATOIRE", "AUCUN", "Dotation amortissement dérogatoire — {{libelle}}"],
        ["CREDIT", null, "151", "MOUVEMENT_DEROGATOIRE", "AUCUN", "Amortissement dérogatoire — {{libelle}}"]]', p_acteur);
    PERFORM comptabilite.ajouter_regle_standard(p_schema_id, 'REPRISE_DEROGATOIRE', false, '[
        ["DEBIT",  null, "151", "MOUVEMENT_DEROGATOIRE", "AUCUN", "Reprise amortissement dérogatoire — {{libelle}}"],
        ["CREDIT", null, "861", "MOUVEMENT_DEROGATOIRE", "AUCUN", "Reprise provision réglementée — {{libelle}}"]]', p_acteur);
    PERFORM comptabilite.ajouter_regle_standard(p_schema_id, 'REPRISE_SUBVENTION', false, '[
        ["DEBIT",  "COMPTE_SUBVENTION", null, "MONTANT_OPERATION", "AUCUN", "Reprise subvention — {{libelle}}"],
        ["CREDIT", null, "799", "MONTANT_OPERATION", "AUCUN", "Reprise de subvention d''investissement — {{libelle}}"]]', p_acteur);
    -- IFRS 16 : dette locative (ENT-03)
    PERFORM comptabilite.ajouter_regle_standard(p_schema_id, 'CONSTATATION_DETTE_LOCATIVE', false, '[
        ["DEBIT",  null, "4011", "VALEUR_ORIGINE", "FOURNISSEUR", "Reclassement en dette locative — {{libelle}}"],
        ["CREDIT", "COMPTE_DETTE_LOCATIVE", null, "VALEUR_ORIGINE", "AUCUN", "Dette locative — {{libelle}}"]]', p_acteur);
    PERFORM comptabilite.ajouter_regle_standard(p_schema_id, 'ECHEANCE_LOCATIVE', false, '[
        ["DEBIT",  null, "6762", "INTERET_LOCATIF", "AUCUN", "Intérêts sur dette locative — {{libelle}}"],
        ["DEBIT",  "COMPTE_DETTE_LOCATIVE", null, "PRINCIPAL_LOCATIF", "AUCUN", "Remboursement dette locative — {{libelle}}"],
        ["CREDIT", null, "4011", "MONTANT_OPERATION", "FOURNISSEUR", "Loyer — {{libelle}}"]]', p_acteur);
    -- Sorties
    PERFORM comptabilite.ajouter_regle_standard(p_schema_id, 'SORTIE', false, '[
        ["DEBIT",  "COMPTE_AMORTISSEMENT", null, "CUMUL_AMORTISSEMENTS", "AUCUN", "Sortie, amortissements cumulés — {{libelle}}"],
        ["DEBIT",  null, "812", "VNC", "AUCUN", "Valeur comptable de sortie — {{libelle}}"],
        ["CREDIT", "COMPTE_IMMOBILISATION", null, "VALEUR_ORIGINE", "AUCUN", "Sortie de l''actif — {{libelle}}"]]', p_acteur);
    PERFORM comptabilite.ajouter_regle_standard(p_schema_id, 'PRODUIT_CESSION', false, '[
        ["DEBIT",  null, "485", "PRIX_CESSION_TTC", "ACQUEREUR", "Créance sur cession — {{libelle}}"],
        ["CREDIT", null, "822", "PRIX_CESSION", "AUCUN", "Produit de cession — {{libelle}}"],
        ["CREDIT", "COMPTE_TVA_COLLECTEE", null, "TVA_COLLECTEE", "AUCUN", "TVA collectée sur cession — {{libelle}}"]]', p_acteur);
    PERFORM comptabilite.ajouter_regle_standard(p_schema_id, 'INDEMNITE_ASSURANCE', false, '[
        ["DEBIT",  null, "4711", "INDEMNITE", "AUCUN", "Indemnité d''assurance à recevoir — {{libelle}}"],
        ["CREDIT", null, "822", "INDEMNITE", "AUCUN", "Indemnité d''assurance — {{libelle}}"]]', p_acteur);
    PERFORM comptabilite.ajouter_regle_standard(p_schema_id, 'TRANSFERT_SORTANT', false, '[
        ["DEBIT",  "COMPTE_AMORTISSEMENT", null, "CUMUL_AMORTISSEMENTS", "AUCUN", "Transfert, amortissements cumulés — {{libelle}}"],
        ["DEBIT",  null, "181", "VNC", "AUCUN", "Compte de liaison — transfert envoyé {{libelle}}"],
        ["CREDIT", "COMPTE_IMMOBILISATION", null, "VALEUR_ORIGINE", "AUCUN", "Transfert sortant — {{libelle}}"]]', p_acteur);
END;
$$;
COMMENT ON FUNCTION comptabilite.completer_schema_standard(uuid, uuid) IS
    'Ajoute au schéma les règles standard SYSCOHADA révisé (toutes catégories) des événements qui n''en ont pas encore (V049) ; ACQUISITION et PRODUIT_CESSION portent la TVA déductible/collectée (V057) ; CONSTATATION_DETTE_LOCATIVE et ECHEANCE_LOCATIVE portent la dette locative IFRS 16 (V058). Idempotent ; ne modifie aucune règle existante.';

-- Schémas déjà installés : complète uniquement les événements sans règle (idempotent, V049/V058).
DO $$
DECLARE
    v_schema record;
BEGIN
    FOR v_schema IN SELECT id FROM comptabilite.schema_comptable WHERE statut = 'VALIDE' LOOP
        PERFORM comptabilite.completer_schema_standard(v_schema.id, '00000000-0000-0000-0000-000000000000');
    END LOOP;
END;
$$;

SELECT socle.transferer_propriete();
SELECT socle.appliquer_securite();
