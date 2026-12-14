-- =============================================================================
-- SIGP — V056 : cycle de vie complet du bien (AJ-09, AJ-10, ACQ-05)
-- 1. Transitions manquantes : en prêt / en transit / en stock → manquant, en stock ⇄ proposé à la
--    réforme, maintenance ⇄ proposé à la réforme (GMAO active), restitution au bailleur.
-- 2. Régime de détention (pleine propriété, crédit-bail, mise à disposition) et ses transitions :
--    levée d'option d'achat ; restitution en fin de contrat (sortie RESTITUTION).
-- 3. Référentiel des statuts : un libellé unique par statut (AJ-10), y compris immobilisation en
--    cours, pour l'affichage et la documentation du cycle de vie.
-- =============================================================================

-- 1. Transitions -------------------------------------------------------------
ALTER TABLE patrimoine.bien DROP CONSTRAINT bien_statut_avant_proposition_check;
ALTER TABLE patrimoine.bien ADD CONSTRAINT bien_statut_avant_proposition_check
    CHECK (statut_avant_proposition IN ('EN_SERVICE', 'EN_MAINTENANCE', 'EN_STOCK'));

UPDATE patrimoine.transition_statut SET actif = true WHERE code IN ('T14', 'T16');

INSERT INTO patrimoine.transition_statut (code, statut_de, statut_vers, declencheur, lot, mode_sortie_requis, source, actif) VALUES
    ('T31', 'EN_PRET',         'MANQUANT',        'Bien prêté non restitué : déclaration de perte ou vol qualifiée (prêt clos « non restitué »)', 'L1', NULL, 'AJ-09', true),
    ('T32', 'EN_TRANSIT',      'MANQUANT',        'Bien non reçu à destination : déclaration de perte ou vol qualifiée', 'L1', NULL, 'AJ-09', true),
    ('T33', 'EN_STOCK',        'MANQUANT',        'Écart manquant d''inventaire validé / déclaration de perte ou vol qualifiée (bien en stock)', 'L1', NULL, 'AJ-09', true),
    ('T26', 'EN_STOCK',        'PROPOSE_REFORME', 'Proposition de sortie d''un bien en stock (obsolète, hors d''usage)', 'L1', NULL, 'AJ-09', true),
    ('T27', 'PROPOSE_REFORME', 'EN_STOCK',        'Rejet ou avis « réaffecter » d''un bien proposé depuis le stock', 'L1', NULL, 'AJ-09', true),
    ('T28', 'MANQUANT',        'EN_STOCK',        'Bien retrouvé en stock', 'L1', NULL, 'AJ-09', true),
    ('T29', 'EN_SERVICE',      'SORTI',           'Restitution au bailleur ou au propriétaire en fin de contrat (crédit-bail, mise à disposition)', 'L1', 'RESTITUTION', 'AJ-09, ACQ-05', true),
    ('T30', 'EN_STOCK',        'SORTI',           'Restitution au bailleur ou au propriétaire en fin de contrat (bien en stock)', 'L1', 'RESTITUTION', 'AJ-09, ACQ-05', true);

ALTER TABLE exploitation.pret_bien DROP CONSTRAINT pret_bien_statut_check;
ALTER TABLE exploitation.pret_bien ADD CONSTRAINT pret_bien_statut_check
    CHECK (statut IN ('BROUILLON', 'EN_COURS', 'RETOURNE', 'NON_RESTITUE', 'ANNULE'));

-- 2. Régime de détention ------------------------------------------------------
ALTER TABLE patrimoine.bien
    ADD COLUMN regime_detention text NOT NULL DEFAULT 'PROPRIETE',
    ADD COLUMN option_levee_le date,
    ADD COLUMN option_levee_reference text,
    ADD COLUMN option_levee_prix numeric(18,2);

ALTER TABLE patrimoine.bien DISABLE TRIGGER tg_bien_controle_statut;
UPDATE patrimoine.bien SET regime_detention = mode_entree
WHERE mode_entree IN ('CREDIT_BAIL', 'MISE_A_DISPOSITION');
ALTER TABLE patrimoine.bien ENABLE TRIGGER tg_bien_controle_statut;

ALTER TABLE patrimoine.bien
    ADD CONSTRAINT ck_bien_regime CHECK (regime_detention IN ('PROPRIETE', 'CREDIT_BAIL', 'MISE_A_DISPOSITION')),
    ADD CONSTRAINT ck_bien_regime_origine CHECK (
        regime_detention = 'PROPRIETE' OR regime_detention = mode_entree),
    ADD CONSTRAINT ck_bien_option_levee CHECK (
        (option_levee_le IS NULL AND option_levee_reference IS NULL AND option_levee_prix IS NULL)
        OR (mode_entree = 'CREDIT_BAIL' AND regime_detention = 'PROPRIETE'
            AND option_levee_le IS NOT NULL AND option_levee_reference IS NOT NULL
            AND (option_levee_prix IS NULL OR option_levee_prix >= 0))),
    ADD CONSTRAINT ck_bien_credit_bail_leve CHECK (
        mode_entree <> 'CREDIT_BAIL' OR regime_detention = 'CREDIT_BAIL' OR option_levee_le IS NOT NULL),
    ADD CONSTRAINT ck_bien_restitution CHECK (
        mode_sortie IS DISTINCT FROM 'RESTITUTION' OR regime_detention <> 'PROPRIETE'),
    ADD CONSTRAINT ck_bien_alienation_propriete CHECK (
        regime_detention = 'PROPRIETE' OR mode_sortie IS NULL
        OR mode_sortie IN ('RESTITUTION', 'VOL', 'PERTE', 'DESTRUCTION'));

COMMENT ON COLUMN patrimoine.bien.regime_detention IS
  'Régime de détention (AJ-09, ACQ-05) : PROPRIETE, CREDIT_BAIL (jusqu''à la levée d''option), MISE_A_DISPOSITION (convention, hors actif). Un bien non détenu en propriété ne se cède pas : il se restitue.';

CREATE TABLE patrimoine.transition_regime (
    code         text PRIMARY KEY CHECK (code ~ '^R[0-9]{2}$'),
    regime_de    text CHECK (regime_de IN ('PROPRIETE', 'CREDIT_BAIL', 'MISE_A_DISPOSITION')),
    regime_vers  text NOT NULL CHECK (regime_vers IN ('PROPRIETE', 'CREDIT_BAIL', 'MISE_A_DISPOSITION')),
    declencheur  text NOT NULL,
    source       text NOT NULL,
    CONSTRAINT ux_transition_regime UNIQUE NULLS NOT DISTINCT (regime_de, regime_vers)
);
COMMENT ON TABLE patrimoine.transition_regime IS
  'Transitions du régime de détention (AJ-09, ACQ-05). La restitution en fin de contrat est une sortie (T29, T30) sans changement de régime.';
INSERT INTO patrimoine.transition_regime (code, regime_de, regime_vers, declencheur, source) VALUES
    ('R01', NULL,          'PROPRIETE',          'Entrée en pleine propriété (achat, don, legs, apport, production, transfert)', 'F-ACQ-05'),
    ('R02', NULL,          'CREDIT_BAIL',        'Contrat de crédit-bail validé (pièce d''entrée CONTRAT_CREDIT_BAIL)', 'F-ACQ-05, ACQ-05'),
    ('R03', NULL,          'MISE_A_DISPOSITION', 'Convention de mise à disposition validée (bien hors actif)', 'F-ACQ-05, ACQ-05'),
    ('R04', 'CREDIT_BAIL', 'PROPRIETE',          'Levée de l''option d''achat en fin de contrat', 'AJ-09, ACQ-05');

-- Le régime suit le mode d'entrée à la création, puis ne change que par une transition autorisée.
CREATE OR REPLACE FUNCTION patrimoine.tg_bien_regime_detention()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        NEW.regime_detention := CASE NEW.mode_entree
            WHEN 'CREDIT_BAIL' THEN 'CREDIT_BAIL'
            WHEN 'MISE_A_DISPOSITION' THEN 'MISE_A_DISPOSITION'
            ELSE 'PROPRIETE' END;
        RETURN NEW;
    END IF;
    IF NEW.regime_detention IS DISTINCT FROM OLD.regime_detention
       AND NOT EXISTS (SELECT 1 FROM patrimoine.transition_regime t
                       WHERE t.regime_de = OLD.regime_detention AND t.regime_vers = NEW.regime_detention) THEN
        RAISE EXCEPTION USING ERRCODE = 'SG001', MESSAGE = 'BIEN_TRANSITION_INTERDITE',
            DETAIL = format('Régime %s -> %s interdit pour le bien %s (AJ-09).', OLD.regime_detention, NEW.regime_detention, OLD.code_bien);
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER tg_bien_regime_detention
    BEFORE INSERT OR UPDATE OF regime_detention ON patrimoine.bien
    FOR EACH ROW EXECUTE FUNCTION patrimoine.tg_bien_regime_detention();

INSERT INTO identite.permission (numero, objet, action, libelle, portee, sensibilite, lot, cree_par)
VALUES ('157', 'bien', 'regime', 'Lever l''option d''un crédit-bail ou restituer un bien loué ou mis à disposition (AJ-09)', 'E',
        ARRAY['S1']::text[], 'L1', '00000000-0000-0000-0000-000000000000')
ON CONFLICT (objet, action) DO NOTHING;
INSERT INTO identite.profil_permission (profil_id, permission_id, qualificatif, note, cree_par)
SELECT pr.id, pe.id, NULL, NULL, '00000000-0000-0000-0000-000000000000'::uuid
FROM identite.profil pr
JOIN identite.permission pe ON pe.objet = 'bien' AND pe.action = 'regime'
WHERE pr.code IN ('DIRECTEUR_FINANCIER', 'DIRECTEUR_PATRIMOINE')
  AND NOT EXISTS (SELECT 1 FROM identite.profil_permission pp WHERE pp.profil_id = pr.id AND pp.permission_id = pe.id);

-- 3. Référentiel des statuts (libellé unique, AJ-10) ----------------------------
CREATE TABLE patrimoine.statut_cycle_vie (
    objet        text NOT NULL CHECK (objet IN ('BIEN', 'IMMOBILISATION_EN_COURS', 'REGIME')),
    code         text NOT NULL,
    libelle      text NOT NULL,
    description  text NOT NULL,
    ordre        smallint NOT NULL,
    terminal     boolean NOT NULL DEFAULT false,
    PRIMARY KEY (objet, code)
);
COMMENT ON TABLE patrimoine.statut_cycle_vie IS
  'Libellé unique de chaque statut du cycle de vie (AJ-10) : bien, immobilisation en cours, régime de détention.';
INSERT INTO patrimoine.statut_cycle_vie (objet, code, libelle, description, ordre, terminal) VALUES
    ('BIEN', 'RECEPTIONNE',     'Réceptionné',              'Créé par une pièce d''entrée validée, en attente d''étiquetage.', 1, false),
    ('BIEN', 'EN_STOCK',        'En stock',                 'Étiqueté, disponible au magasin, non affecté.', 2, false),
    ('BIEN', 'EN_SERVICE',      'En service',               'Affecté à un détenteur ou à une structure.', 3, false),
    ('BIEN', 'EN_TRANSIT',      'En transit',               'Expédié par bordereau, en attente de réception.', 4, false),
    ('BIEN', 'EN_PRET',         'En prêt',                  'Prêté temporairement, retour attendu.', 5, false),
    ('BIEN', 'EN_MAINTENANCE',  'En maintenance',           'Immobilisé par un ordre de travail.', 6, false),
    ('BIEN', 'MANQUANT',        'Manquant',                 'Non retrouvé (écart d''inventaire, perte ou vol déclarés), en attente de régularisation.', 7, false),
    ('BIEN', 'PROPOSE_REFORME', 'Proposé à la réforme',     'Inscrit dans un dossier de sortie soumis à la commission.', 8, false),
    ('BIEN', 'REFORME',         'Réformé, en attente de sortie', 'Réforme prononcée par PV, exécution de la sortie à valider.', 9, false),
    ('BIEN', 'SORTI',           'Sorti de l’actif',        'Cédé, donné, détruit, perdu, volé, transféré ou restitué : fiche en lecture seule.', 10, true),
    ('IMMOBILISATION_EN_COURS', 'OUVERT',                      'En cours',                     'Immobilisation en cours ouverte : décomptes de coûts en cumul.', 1, false),
    ('IMMOBILISATION_EN_COURS', 'PARTIELLEMENT_MIS_EN_SERVICE','Partiellement mise en service','Une partie du coût a donné naissance à des biens.', 2, false),
    ('IMMOBILISATION_EN_COURS', 'MIS_EN_SERVICE',              'Mise en service',              'Tout le coût a été transféré en biens.', 3, false),
    ('IMMOBILISATION_EN_COURS', 'CLOTURE',                     'Clôturée',                     'Solde nul, dossier clos.', 4, true),
    ('REGIME', 'PROPRIETE',          'Pleine propriété',     'Bien appartenant à l''entité : cessible après réforme.', 1, false),
    ('REGIME', 'CREDIT_BAIL',        'Crédit-bail',          'Bien loué avec option d''achat, inscrit à l''actif : se restitue ou devient propriété par levée d''option.', 2, false),
    ('REGIME', 'MISE_A_DISPOSITION', 'Mis à disposition',    'Bien d''un tiers utilisé par l''entité, hors actif : se restitue.', 3, false);

SELECT socle.transferer_propriete();
SELECT socle.appliquer_securite();
