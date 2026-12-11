-- V049 — Schéma comptable complet et subventions d'investissement (CPT-05, AJ-01, SOR-04, MVT-02).
--
-- Constat (matrice de conformité) : le schéma standard ne couvrait que l'achat, les immobilisations
-- en cours et les dotations. Les dons, legs, apports, productions immobilisées, transferts,
-- régularisations, dépréciations, réévaluations, sorties et cessions échouaient ou ne produisaient
-- aucune écriture ; les subventions d'investissement n'étaient ni suivies ni reprises au résultat.
--
-- 1. Nouvel événement REPRISE_SUBVENTION et nouveau compte variable COMPTE_SUBVENTION.
-- 2. Table des subventions d'investissement par bien (don, legs, financement bailleur).
-- 3. Schéma standard SYSCOHADA révisé complété pour tous les événements ; les comptes restent
--    modifiables par le comptable et validés par le DAF (écran « Schéma comptable »).

-- -----------------------------------------------------------------------------
-- 1. Événements et comptes variables
-- -----------------------------------------------------------------------------
ALTER TABLE comptabilite.regle_schema_comptable
    DROP CONSTRAINT IF EXISTS regle_schema_comptable_evenement_comptable_check;
ALTER TABLE comptabilite.regle_schema_comptable
    ADD CONSTRAINT regle_schema_comptable_evenement_comptable_check CHECK (evenement_comptable IN (
        'ACQUISITION', 'ENTREE_DON', 'ENTREE_APPORT', 'PRODUCTION_IMMOBILISEE', 'ENTREE_TRANSFERT',
        'ENTREE_REGULARISATION', 'COUT_IMMOBILISATION_EN_COURS', 'MISE_EN_SERVICE_IEC', 'CORRECTION_ACQUISITION',
        'DOTATION', 'DEPRECIATION', 'REPRISE_DEPRECIATION', 'REEVALUATION', 'DEPENSE_ULTERIEURE',
        'VALORISATION_BIEN_ANCIEN', 'DOTATION_DEROGATOIRE', 'REPRISE_DEROGATOIRE', 'SORTIE',
        'PRODUIT_CESSION', 'INDEMNITE_ASSURANCE', 'TRANSFERT_SORTANT', 'REPRISE_SUBVENTION'));

ALTER TABLE comptabilite.ligne_regle_schema
    DROP CONSTRAINT IF EXISTS ligne_regle_schema_variable_compte_check;
ALTER TABLE comptabilite.ligne_regle_schema
    ADD CONSTRAINT ligne_regle_schema_variable_compte_check CHECK (variable_compte IN (
        'COMPTE_IMMOBILISATION', 'COMPTE_AMORTISSEMENT', 'COMPTE_DOTATION', 'COMPTE_DEPRECIATION',
        'COMPTE_SUBVENTION'));
COMMENT ON COLUMN comptabilite.ligne_regle_schema.variable_compte IS
    'Compte résolu à la génération : comptes de la catégorie du bien (paramètres comptables validés) ou, pour COMPTE_SUBVENTION, compte 14x de la subvention d''investissement concernée (V049).';

-- -----------------------------------------------------------------------------
-- 2. Subventions d'investissement (AJ-01, SYSCOHADA révisé : compte 14, reprise 799)
-- -----------------------------------------------------------------------------
CREATE TABLE comptabilite.subvention_investissement (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id     uuid NOT NULL REFERENCES referentiel.entite (id),
    bien_id       uuid NOT NULL REFERENCES patrimoine.bien (id),
    origine       text NOT NULL CHECK (origine IN ('DON', 'LEGS', 'SUBVENTION_BAILLEUR', 'SUBVENTION_ETAT', 'AUTRE')),
    organisme     text NOT NULL CHECK (char_length(organisme) BETWEEN 1 AND 200),
    compte        text NOT NULL CHECK (compte ~ '^14[0-9A-Z]{0,18}$'),
    montant       numeric(18,2) NOT NULL CHECK (montant > 0),
    date_octroi   date NOT NULL,
    reference     text CHECK (reference IS NULL OR char_length(reference) <= 100),
    cumul_repris  numeric(18,2) NOT NULL DEFAULT 0,
    statut        text NOT NULL DEFAULT 'ACTIVE' CHECK (statut IN ('ACTIVE', 'SOLDEE', 'ANNULEE')),
    source_type   text,
    source_id     uuid,
    cree_le       timestamptz NOT NULL DEFAULT now(),
    cree_par      uuid NOT NULL,
    modifie_le    timestamptz,
    modifie_par   uuid,
    version       integer NOT NULL DEFAULT 1,
    CONSTRAINT ck_subvention_cumul CHECK (cumul_repris >= 0 AND cumul_repris <= montant)
);
CREATE INDEX ix_subvention_bien ON comptabilite.subvention_investissement (bien_id) WHERE statut = 'ACTIVE';
CREATE UNIQUE INDEX ux_subvention_source ON comptabilite.subvention_investissement (source_type, source_id, bien_id)
    WHERE source_id IS NOT NULL;
COMMENT ON TABLE comptabilite.subvention_investissement IS
    'Subvention d''investissement attachée à un bien (AJ-01) : don ou legs (créée à la validation de la pièce d''entrée), financement de bailleur ou de l''État (déclarée par le comptable). Reprise au résultat (D 14x / C 799) au rythme de l''amortissement à chaque traitement de dotation validé ; solde repris à la sortie du bien.';

-- Permissions
INSERT INTO identite.permission (numero, objet, action, libelle, portee, sensibilite, lot, cree_par)
VALUES
    ('152', 'subvention', 'lire', 'Subventions d''investissement (lecture)', 'E', ARRAY[]::text[], 'L1', '00000000-0000-0000-0000-000000000000'),
    ('153', 'subvention', 'gerer', 'Déclarer / annuler une subvention d''investissement', 'E', ARRAY['S1']::text[], 'L1', '00000000-0000-0000-0000-000000000000')
ON CONFLICT (objet, action) DO NOTHING;

INSERT INTO identite.profil_permission (profil_id, permission_id, qualificatif, note, cree_par)
SELECT pr.id, pe.id, NULL, NULL, '00000000-0000-0000-0000-000000000000'::uuid
FROM (VALUES
    ('DIRECTEUR_FINANCIER', 'subvention', 'lire'),
    ('DIRECTEUR_FINANCIER', 'subvention', 'gerer'),
    ('COMPTABLE', 'subvention', 'lire'),
    ('COMPTABLE', 'subvention', 'gerer'),
    ('DIRECTEUR_PATRIMOINE', 'subvention', 'lire'),
    ('GESTIONNAIRE_PATRIMOINE', 'subvention', 'lire'),
    ('AUDITEUR', 'subvention', 'lire'),
    ('DIRECTION', 'subvention', 'lire')
) AS v(profil_code, objet, action)
JOIN identite.profil pr ON pr.code = v.profil_code
JOIN identite.permission pe ON pe.objet = v.objet AND pe.action = v.action
WHERE NOT EXISTS (
    SELECT 1 FROM identite.profil_permission pp WHERE pp.profil_id = pr.id AND pp.permission_id = pe.id
);

-- Schéma comptable : le comptable propose, le DAF valide (déjà 099 / 100 / 014). Le DAF doit pouvoir lire.
INSERT INTO identite.profil_permission (profil_id, permission_id, qualificatif, note, cree_par)
SELECT pr.id, pe.id, NULL, NULL, '00000000-0000-0000-0000-000000000000'::uuid
FROM identite.profil pr
JOIN identite.permission pe ON pe.objet = 'schema-comptable' AND pe.action = 'lire'
WHERE pr.code IN ('DIRECTEUR_FINANCIER', 'COMPTABLE')
  AND NOT EXISTS (SELECT 1 FROM identite.profil_permission pp WHERE pp.profil_id = pr.id AND pp.permission_id = pe.id);

-- -----------------------------------------------------------------------------
-- 3. Schéma standard complet
-- -----------------------------------------------------------------------------
-- Ajoute une règle (toutes catégories) si l'événement n'en a pas encore dans ce schéma.
-- p_lignes : tableau JSON de [sens, variable_compte|null, compte_fixe|null, montant_source, code_tiers, gabarit].
CREATE OR REPLACE FUNCTION comptabilite.ajouter_regle_standard(
    p_schema_id  uuid,
    p_evenement  text,
    p_sans       boolean,
    p_lignes     jsonb,
    p_acteur     uuid
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_entite uuid;
    v_regle  uuid := gen_random_uuid();
    v_rang   int := 0;
    v_l      jsonb;
BEGIN
    SELECT entite_id INTO v_entite FROM comptabilite.schema_comptable WHERE id = p_schema_id;
    IF v_entite IS NULL THEN
        RAISE EXCEPTION 'Schéma % introuvable', p_schema_id;
    END IF;
    IF EXISTS (SELECT 1 FROM comptabilite.regle_schema_comptable
               WHERE schema_id = p_schema_id AND evenement_comptable = p_evenement AND categorie_id IS NULL) THEN
        RETURN;
    END IF;
    INSERT INTO comptabilite.regle_schema_comptable
        (id, entite_id, schema_id, categorie_id, evenement_comptable, sans_ecriture, cree_par)
    VALUES (v_regle, v_entite, p_schema_id, NULL, p_evenement, p_sans, p_acteur);
    IF p_sans THEN
        RETURN;
    END IF;
    FOR v_l IN SELECT * FROM jsonb_array_elements(p_lignes) LOOP
        v_rang := v_rang + 1;
        INSERT INTO comptabilite.ligne_regle_schema
            (id, entite_id, regle_id, rang, sens, variable_compte, compte_fixe, montant_source,
             analytique, code_tiers, gabarit_libelle, cree_par)
        VALUES
            (gen_random_uuid(), v_entite, v_regle, v_rang, v_l->>0, v_l->>1, v_l->>2, v_l->>3,
             'AUCUN', v_l->>4, v_l->>5, p_acteur);
    END LOOP;
END;
$$;

-- Complète un schéma avec les règles standard SYSCOHADA révisé manquantes (idempotent).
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
        ["CREDIT", null, "4011", "VALEUR_ORIGINE", "FOURNISSEUR", "Fournisseur — acquisition {{libelle}}"]]', p_acteur);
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
        ["DEBIT",  null, "485", "PRIX_CESSION", "ACQUEREUR", "Créance sur cession — {{libelle}}"],
        ["CREDIT", null, "822", "PRIX_CESSION", "AUCUN", "Produit de cession — {{libelle}}"]]', p_acteur);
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
    'Ajoute au schéma les règles standard SYSCOHADA révisé (toutes catégories) des événements qui n''en ont pas encore (V049). Idempotent ; ne modifie aucune règle existante.';

-- L'installation d'un espace pose désormais le schéma complet.
CREATE OR REPLACE FUNCTION saas.installer_schema_comptable_standard(
    p_entite_id   uuid,
    p_date_effet  date,
    p_acteur      uuid
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_initie   constant uuid := '00000000-0000-0000-0000-000000000000';
    v_valide   constant uuid := '00000000-0000-0000-0000-000000000001';
    v_schema   uuid := gen_random_uuid();
BEGIN
    IF EXISTS (SELECT 1 FROM comptabilite.schema_comptable
               WHERE entite_id = p_entite_id AND statut = 'VALIDE') THEN
        RETURN;
    END IF;
    INSERT INTO comptabilite.schema_comptable
        (id, entite_id, code, libelle, date_effet, statut, initie_par, valide_par, valide_le, cree_par)
    VALUES
        (v_schema, p_entite_id, 'SCH-STD-SYSCOHADA', 'Schéma standard SYSCOHADA révisé (installé à l’ouverture)',
         p_date_effet, 'VALIDE', v_initie, v_valide, now(), p_acteur);
    PERFORM comptabilite.completer_schema_standard(v_schema, p_acteur);
END;
$$;

REVOKE ALL ON FUNCTION comptabilite.ajouter_regle_standard(uuid, text, boolean, jsonb, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION comptabilite.completer_schema_standard(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION saas.installer_schema_comptable_standard(uuid, date, uuid) FROM PUBLIC;

-- Rattrapage : schémas standard déjà installés (V048).
SELECT comptabilite.completer_schema_standard(s.id, '00000000-0000-0000-0000-000000000000')
FROM comptabilite.schema_comptable s
WHERE s.code = 'SCH-STD-SYSCOHADA' AND s.statut = 'VALIDE';

SELECT socle.transferer_propriete();
SELECT socle.appliquer_securite();
