-- V057 — TVA sur acquisition et cession d'immobilisations (CPT-05).
--
-- Constat (matrice de conformité) : le schéma standard ignore la TVA. Le prix d'acquisition
-- est toujours capitalisé hors taxes et la ligne « montant TVA » saisie sur le PV de réception
-- n'alimente aucune écriture ; de même la cession ne collecte aucune TVA.
--
-- 1. Paramètres : l'entité porte les comptes de TVA (4451 déductible, 4431 collectée) et son
--    assujettissement ; la catégorie porte la récupérabilité de la TVA sur achat d'immobilisation
--    (RG-CPT-11 : TVA non récupérable capitalisée dans la valeur d'origine).
-- 2. Comptes variables COMPTE_TVA_DEDUCTIBLE / COMPTE_TVA_COLLECTEE (résolus sur l'entité, pas la
--    catégorie) et sources de montant TVA_DEDUCTIBLE, MONTANT_TTC, TVA_COLLECTEE, PRIX_CESSION_TTC.
-- 3. Règles standard ACQUISITION (TVA déductible en 4451, fournisseur crédité en TTC) et
--    PRODUIT_CESSION (TVA collectée en 4431, créance sur cession en TTC) ; mise à jour des
--    schémas déjà installés (règles standard non personnalisées).

-- -----------------------------------------------------------------------------
-- 1. Paramètres de TVA
-- -----------------------------------------------------------------------------
ALTER TABLE referentiel.parametre_entite
    ADD COLUMN assujetti_tva         boolean NOT NULL DEFAULT false,
    ADD COLUMN compte_tva_deductible text CHECK (compte_tva_deductible IS NULL OR compte_tva_deductible ~ '^44[0-9A-Z]{0,18}$'),
    ADD COLUMN compte_tva_collectee  text CHECK (compte_tva_collectee IS NULL OR compte_tva_collectee ~ '^44[0-9A-Z]{0,18}$');
COMMENT ON COLUMN referentiel.parametre_entite.assujetti_tva IS
    'Entité assujettie à la TVA (V057). Si vrai, la TVA déductible/collectée est comptabilisée séparément ; sinon elle reste capitalisée (achat) ou ignorée (cession).';
COMMENT ON COLUMN referentiel.parametre_entite.compte_tva_deductible IS 'Classe 44 (Q-21) : alimente {COMPTE_TVA_DEDUCTIBLE} des règles ACQUISITION (V057).';
COMMENT ON COLUMN referentiel.parametre_entite.compte_tva_collectee IS 'Classe 44 (Q-21) : alimente {COMPTE_TVA_COLLECTEE} des règles PRODUIT_CESSION (V057).';

ALTER TABLE referentiel.parametre_comptable_categorie
    ADD COLUMN tva_recuperable boolean NOT NULL DEFAULT true;
COMMENT ON COLUMN referentiel.parametre_comptable_categorie.tva_recuperable IS
    'Faux : la TVA sur achat de cette catégorie n''est pas récupérable (véhicules de tourisme, etc.) et reste capitalisée dans la valeur d''origine (RG-CPT-11, V057).';

-- -----------------------------------------------------------------------------
-- 2. Comptes variables et sources de montant
-- -----------------------------------------------------------------------------
ALTER TABLE comptabilite.ligne_regle_schema
    DROP CONSTRAINT IF EXISTS ligne_regle_schema_variable_compte_check;
ALTER TABLE comptabilite.ligne_regle_schema
    ADD CONSTRAINT ligne_regle_schema_variable_compte_check CHECK (variable_compte IN (
        'COMPTE_IMMOBILISATION', 'COMPTE_AMORTISSEMENT', 'COMPTE_DOTATION', 'COMPTE_DEPRECIATION',
        'COMPTE_SUBVENTION', 'COMPTE_TVA_DEDUCTIBLE', 'COMPTE_TVA_COLLECTEE'));
COMMENT ON COLUMN comptabilite.ligne_regle_schema.variable_compte IS
    'Compte résolu à la génération : comptes de la catégorie du bien (paramètres comptables validés), COMPTE_SUBVENTION (compte 14x de la subvention concernée) ou COMPTE_TVA_DEDUCTIBLE / COMPTE_TVA_COLLECTEE (comptes de TVA de l''entité, V049, V057).';

ALTER TABLE comptabilite.ligne_regle_schema
    DROP CONSTRAINT IF EXISTS ligne_regle_schema_montant_source_check;
ALTER TABLE comptabilite.ligne_regle_schema
    ADD CONSTRAINT ligne_regle_schema_montant_source_check CHECK (montant_source IN (
        'VALEUR_ORIGINE', 'ECART_CORRECTION', 'CUMUL_REPRIS', 'DOTATION', 'MONTANT_OPERATION',
        'ECART_REEVALUATION', 'VALEUR_RETENUE', 'MOUVEMENT_DEROGATOIRE', 'CUMUL_AMORTISSEMENTS',
        'DEPRECIATIONS_CUMULEES', 'VNC', 'PRIX_CESSION', 'INDEMNITE',
        'TVA_DEDUCTIBLE', 'MONTANT_TTC', 'TVA_COLLECTEE', 'PRIX_CESSION_TTC'));

-- -----------------------------------------------------------------------------
-- 3. Règles standard : TVA sur acquisition et cession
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
    'Ajoute au schéma les règles standard SYSCOHADA révisé (toutes catégories) des événements qui n''en ont pas encore (V049) ; ACQUISITION et PRODUIT_CESSION portent la TVA déductible/collectée (V057). Idempotent ; ne modifie aucune règle existante.';

-- Schémas déjà installés : fait évoluer uniquement les règles standard (toutes catégories) non
-- personnalisées, reconnues par leur forme exacte héritée de V049 (2 lignes, comptes 4011 fixes).
DO $$
DECLARE
    v_regle record;
BEGIN
    FOR v_regle IN
        SELECT r.id AS regle_id
        FROM comptabilite.regle_schema_comptable r
        WHERE r.evenement_comptable = 'ACQUISITION' AND r.categorie_id IS NULL
          AND (SELECT count(*) FROM comptabilite.ligne_regle_schema WHERE regle_id = r.id) = 2
          AND EXISTS (
              SELECT 1 FROM comptabilite.ligne_regle_schema l
              WHERE l.regle_id = r.id AND l.sens = 'CREDIT' AND l.compte_fixe = '4011'
                AND l.montant_source = 'VALEUR_ORIGINE'
          )
    LOOP
        UPDATE comptabilite.ligne_regle_schema
        SET montant_source = 'MONTANT_TTC', modifie_le = now()
        WHERE regle_id = v_regle.regle_id AND sens = 'CREDIT' AND compte_fixe = '4011'
          AND montant_source = 'VALEUR_ORIGINE';
        INSERT INTO comptabilite.ligne_regle_schema
            (id, entite_id, regle_id, rang, sens, variable_compte, compte_fixe, montant_source,
             analytique, code_tiers, gabarit_libelle, cree_par)
        SELECT gen_random_uuid(), r.entite_id, r.id,
               (SELECT max(rang) + 1 FROM comptabilite.ligne_regle_schema WHERE regle_id = r.id),
               'DEBIT', 'COMPTE_TVA_DEDUCTIBLE', null, 'TVA_DEDUCTIBLE', 'AUCUN', 'AUCUN',
               'TVA déductible sur immobilisation — {{libelle}}', '00000000-0000-0000-0000-000000000000'
        FROM comptabilite.regle_schema_comptable r WHERE r.id = v_regle.regle_id;
    END LOOP;

    FOR v_regle IN
        SELECT r.id AS regle_id
        FROM comptabilite.regle_schema_comptable r
        WHERE r.evenement_comptable = 'PRODUIT_CESSION' AND r.categorie_id IS NULL
          AND (SELECT count(*) FROM comptabilite.ligne_regle_schema WHERE regle_id = r.id) = 2
          AND EXISTS (
              SELECT 1 FROM comptabilite.ligne_regle_schema l
              WHERE l.regle_id = r.id AND l.sens = 'DEBIT' AND l.compte_fixe = '485'
                AND l.montant_source = 'PRIX_CESSION'
          )
    LOOP
        UPDATE comptabilite.ligne_regle_schema
        SET montant_source = 'PRIX_CESSION_TTC', modifie_le = now()
        WHERE regle_id = v_regle.regle_id AND sens = 'DEBIT' AND compte_fixe = '485'
          AND montant_source = 'PRIX_CESSION';
        INSERT INTO comptabilite.ligne_regle_schema
            (id, entite_id, regle_id, rang, sens, variable_compte, compte_fixe, montant_source,
             analytique, code_tiers, gabarit_libelle, cree_par)
        SELECT gen_random_uuid(), r.entite_id, r.id,
               (SELECT max(rang) + 1 FROM comptabilite.ligne_regle_schema WHERE regle_id = r.id),
               'CREDIT', 'COMPTE_TVA_COLLECTEE', null, 'TVA_COLLECTEE', 'AUCUN', 'AUCUN',
               'TVA collectée sur cession — {{libelle}}', '00000000-0000-0000-0000-000000000000'
        FROM comptabilite.regle_schema_comptable r WHERE r.id = v_regle.regle_id;
    END LOOP;
END;
$$;

SELECT socle.transferer_propriete();
SELECT socle.appliquer_securite();
