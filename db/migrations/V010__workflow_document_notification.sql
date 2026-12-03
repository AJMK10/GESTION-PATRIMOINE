-- =============================================================================
-- SIGP — V010 : contextes workflow, document et notification
-- Exigences : EF-WKF-01 à 04, EF-ACQ-08, EF-PIL-04, ENF-PI-01, ENF-INT-03 ; règles RG-DRT-01,
-- RG-T04, RG-T11 ; décisions D-08, D-12, Q-18, Q-29, Q-32, Q-77
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Workflow : circuits paramétrables, instances, tâches
-- -----------------------------------------------------------------------------
CREATE TABLE workflow.definition_circuit (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id         uuid NOT NULL REFERENCES referentiel.entite (id),
    code              text NOT NULL,
    libelle           text NOT NULL,
    type_objet        text NOT NULL CHECK (type_objet IN ('PIECE_ENTREE', 'PIECE_MOUVEMENT', 'PIECE_PATRIMOINE', 'OPERATION_VALORISATION',
                                                          'DOSSIER_SORTIE', 'EXECUTION_SORTIE', 'CAMPAGNE', 'ECART_INVENTAIRE',
                                                          'PARAMETRE', 'ATTRIBUTION_PROFIL', 'IMPORT', 'CLOTURE', 'TRAITEMENT_DOTATION')),
    numero_version    integer NOT NULL DEFAULT 1 CHECK (numero_version > 0),
    date_effet        date NOT NULL,
    conditions        jsonb NOT NULL DEFAULT '{}'::jsonb,
    statut            text NOT NULL DEFAULT 'BROUILLON' CHECK (statut IN ('BROUILLON', 'SOUMIS', 'VALIDE', 'REJETE', 'REMPLACE')),
    initie_par        uuid NOT NULL,
    valide_par        uuid,
    valide_le         timestamptz,
    cree_le           timestamptz NOT NULL DEFAULT now(),
    cree_par          uuid NOT NULL,
    modifie_le        timestamptz,
    modifie_par       uuid,
    version           integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_definition_circuit UNIQUE (entite_id, code, numero_version),
    CONSTRAINT ck_definition_circuit_sod CHECK (valide_par IS NULL OR valide_par <> initie_par)
);
COMMENT ON TABLE workflow.definition_circuit IS 'Circuit de validation paramétrable par type d''objet, versionné et daté (F-WKF-01, EF-WKF-01, D-12, US-090). Conditions de déclenchement (montant, catégorie, nature) en JSON. Toute modification de circuit est approuvée par un tiers ; les instances en cours terminent sur leur version (Q-77).';

CREATE TABLE workflow.etape_circuit (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id          uuid NOT NULL REFERENCES referentiel.entite (id),
    circuit_id         uuid NOT NULL REFERENCES workflow.definition_circuit (id) ON DELETE CASCADE,
    rang               smallint NOT NULL CHECK (rang > 0),
    libelle            text NOT NULL,
    profil_id          uuid NOT NULL REFERENCES identite.profil (id),
    seuil_min          numeric(18,2) CHECK (seuil_min IS NULL OR seuil_min >= 0),
    seuil_max          numeric(18,2) CHECK (seuil_max IS NULL OR seuil_max >= 0),
    delai_heures       integer CHECK (delai_heures IS NULL OR delai_heures > 0),
    relance_heures     integer CHECK (relance_heures IS NULL OR relance_heures > 0),
    escalade_profil_id uuid REFERENCES identite.profil (id),
    signature_requise  boolean NOT NULL DEFAULT false,
    cree_le            timestamptz NOT NULL DEFAULT now(),
    cree_par           uuid NOT NULL,
    modifie_le         timestamptz,
    modifie_par        uuid,
    version            integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_etape_circuit UNIQUE (circuit_id, rang),
    CONSTRAINT ck_etape_seuils CHECK (seuil_min IS NULL OR seuil_max IS NULL OR seuil_max >= seuil_min)
);
COMMENT ON TABLE workflow.etape_circuit IS 'Étape ordonnée d''un circuit : profil valideur, seuils de montant (Q-32), délai, relance, escalade (F-WKF-01). Aucun seuil livré par défaut.';

CREATE TABLE workflow.instance_circuit (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id          uuid NOT NULL REFERENCES referentiel.entite (id),
    circuit_id         uuid NOT NULL REFERENCES workflow.definition_circuit (id),
    objet_type         text NOT NULL,
    objet_id           uuid NOT NULL,
    montant            numeric(18,2),
    initiateur_id      uuid NOT NULL,
    statut             text NOT NULL DEFAULT 'EN_COURS' CHECK (statut IN ('EN_COURS', 'APPROUVEE', 'REJETEE', 'RETOURNEE', 'ANNULEE')),
    etape_courante     smallint,
    demarre_le         timestamptz NOT NULL DEFAULT now(),
    termine_le         timestamptz,
    cree_le            timestamptz NOT NULL DEFAULT now(),
    cree_par           uuid NOT NULL,
    modifie_le         timestamptz,
    modifie_par        uuid,
    version            integer NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX ux_instance_active ON workflow.instance_circuit (objet_type, objet_id) WHERE statut = 'EN_COURS';
CREATE INDEX ix_instance_objet ON workflow.instance_circuit (objet_type, objet_id);
COMMENT ON TABLE workflow.instance_circuit IS 'Instance d''un circuit pour un objet soumis (F-WKF-01, US-091) : version du circuit figée à la soumission ; un renvoi termine l''instance (Q-77).';

CREATE TABLE workflow.tache (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id          uuid NOT NULL REFERENCES referentiel.entite (id),
    instance_id        uuid NOT NULL REFERENCES workflow.instance_circuit (id),
    etape_id           uuid NOT NULL REFERENCES workflow.etape_circuit (id),
    rang               smallint NOT NULL,
    profil_id          uuid NOT NULL REFERENCES identite.profil (id),
    assigne_a          uuid REFERENCES identite.utilisateur (id),
    initiateur_id      uuid NOT NULL,
    statut             text NOT NULL DEFAULT 'A_TRAITER' CHECK (statut IN ('A_TRAITER', 'APPROUVEE', 'REJETEE', 'RETOURNEE', 'ESCALADEE', 'ANNULEE')),
    echeance           timestamptz,
    derniere_relance   timestamptz,
    traite_par         uuid,
    traite_pour        uuid,
    delegation_id      uuid REFERENCES identite.delegation (id),
    traite_le          timestamptz,
    commentaire        text,
    cree_le            timestamptz NOT NULL DEFAULT now(),
    cree_par           uuid NOT NULL,
    modifie_le         timestamptz,
    modifie_par        uuid,
    version            integer NOT NULL DEFAULT 0,
    CONSTRAINT ck_tache_sod CHECK (traite_par IS NULL OR traite_par <> initiateur_id),
    CONSTRAINT ck_tache_sod_delegation CHECK (traite_pour IS NULL OR traite_pour <> initiateur_id),
    CONSTRAINT ck_tache_motif CHECK (statut NOT IN ('REJETEE', 'RETOURNEE') OR commentaire IS NOT NULL),
    CONSTRAINT ck_tache_traitee CHECK (statut IN ('A_TRAITER', 'ESCALADEE', 'ANNULEE') OR (traite_par IS NOT NULL AND traite_le IS NOT NULL))
);
CREATE INDEX ix_tache_corbeille ON workflow.tache (entite_id, profil_id, statut) WHERE statut = 'A_TRAITER';
CREATE INDEX ix_tache_assigne ON workflow.tache (assigne_a, statut) WHERE assigne_a IS NOT NULL;
CREATE INDEX ix_tache_echeance ON workflow.tache (echeance) WHERE statut = 'A_TRAITER';
COMMENT ON TABLE workflow.tache IS 'Tâche de validation dans la corbeille (F-WKF-01, US-091). RG-DRT-01 : le valideur (ou le délégant pour qui il agit) n''est jamais l''initiateur ; une personne approuve au plus une étape par instance (Q-77, contrôle applicatif). Rejet et renvoi motivés. Relance et escalade sur échéance.';

ALTER TABLE acquisition.piece_entree
    ADD CONSTRAINT fk_piece_entree_instance FOREIGN KEY (instance_circuit_id) REFERENCES workflow.instance_circuit (id);
ALTER TABLE mouvement.piece_mouvement
    ADD CONSTRAINT fk_piece_mouvement_instance FOREIGN KEY (instance_circuit_id) REFERENCES workflow.instance_circuit (id);
ALTER TABLE patrimoine.piece_patrimoine
    ADD CONSTRAINT fk_piece_patrimoine_instance FOREIGN KEY (instance_circuit_id) REFERENCES workflow.instance_circuit (id);
ALTER TABLE comptabilite.operation_valorisation
    ADD CONSTRAINT fk_operation_instance FOREIGN KEY (instance_circuit_id) REFERENCES workflow.instance_circuit (id);
ALTER TABLE sortie.dossier_sortie
    ADD CONSTRAINT fk_dossier_sortie_instance FOREIGN KEY (instance_circuit_id) REFERENCES workflow.instance_circuit (id);
ALTER TABLE sortie.execution_sortie
    ADD CONSTRAINT fk_execution_sortie_instance FOREIGN KEY (instance_circuit_id) REFERENCES workflow.instance_circuit (id);
ALTER TABLE inventaire.lot_decision_ecart
    ADD CONSTRAINT fk_lot_decision_instance FOREIGN KEY (instance_circuit_id) REFERENCES workflow.instance_circuit (id);

-- -----------------------------------------------------------------------------
-- Document : GED, versions, modèles, signatures (D-08 : contenu en stockage objet)
-- -----------------------------------------------------------------------------
CREATE TABLE document.modele_document (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id         uuid NOT NULL REFERENCES referentiel.entite (id),
    code              text NOT NULL,
    type_piece_id     uuid REFERENCES referentiel.valeur_referentiel (id),
    libelle           text NOT NULL,
    numero_version    integer NOT NULL DEFAULT 1 CHECK (numero_version > 0),
    gabarit           text NOT NULL,
    statut            text NOT NULL DEFAULT 'BROUILLON' CHECK (statut IN ('BROUILLON', 'VALIDE', 'REMPLACE')),
    initie_par        uuid NOT NULL,
    valide_par        uuid,
    valide_le         timestamptz,
    cree_le           timestamptz NOT NULL DEFAULT now(),
    cree_par          uuid NOT NULL,
    modifie_le        timestamptz,
    modifie_par       uuid,
    version           integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_modele_document UNIQUE (entite_id, code, numero_version),
    CONSTRAINT ck_modele_document_sod CHECK (valide_par IS NULL OR valide_par <> initie_par)
);
COMMENT ON TABLE document.modele_document IS 'Modèle de document généré (PV, bordereau, attestation, état) versionné par entité (F-WKF-03, EF-WKF-04, US-093).';

CREATE TABLE document.document (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id          uuid NOT NULL REFERENCES referentiel.entite (id),
    titre              text NOT NULL,
    type_document_id   uuid REFERENCES referentiel.valeur_referentiel (id),
    origine            text NOT NULL CHECK (origine IN ('TELEVERSE', 'GENERE', 'SCANNE', 'PHOTO_TERRAIN', 'IMPORT')),
    objet_type         text,
    objet_id           uuid,
    modele_document_id uuid REFERENCES document.modele_document (id),
    confidentialite    text NOT NULL DEFAULT 'INTERNE' CHECK (confidentialite IN ('PUBLIC', 'INTERNE', 'CONFIDENTIEL')),
    date_document      date,
    mots_cles          text[] NOT NULL DEFAULT '{}',
    texte_extrait      text,
    recherche          tsvector GENERATED ALWAYS AS (
                           setweight(to_tsvector('socle.francais_sans_accent', coalesce(titre, '')), 'A') ||
                           setweight(to_tsvector('socle.francais_sans_accent', coalesce(texte_extrait, '')), 'C')) STORED,
    verrouille         boolean NOT NULL DEFAULT false,
    supprime_le        timestamptz,
    cree_le            timestamptz NOT NULL DEFAULT now(),
    cree_par           uuid NOT NULL,
    modifie_le         timestamptz,
    modifie_par        uuid,
    version            integer NOT NULL DEFAULT 0,
    CONSTRAINT ck_document_objet CHECK ((objet_type IS NULL) = (objet_id IS NULL))
);
CREATE INDEX ix_document_objet ON document.document (objet_type, objet_id);
CREATE INDEX ix_document_recherche ON document.document USING gin (recherche);
CREATE INDEX ix_document_mots_cles ON document.document USING gin (mots_cles);
COMMENT ON TABLE document.document IS 'Document de la GED rattaché à un objet métier (F-WKF-02, EF-WKF-02, EF-ACQ-08, US-026, US-092). Le contenu est en stockage objet compatible S3 (D-08), la base ne garde que les métadonnées ; recherche plein texte sur PDF natifs et métadonnées, OCR en L2 (Q-29). Pièce justificative d''une pièce validée : verrouillée, jamais supprimée physiquement (RG-T04).';

CREATE TABLE document.version_document (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id         uuid NOT NULL REFERENCES referentiel.entite (id),
    document_id       uuid NOT NULL REFERENCES document.document (id),
    numero_version    integer NOT NULL CHECK (numero_version > 0),
    cle_stockage      text NOT NULL,
    nom_fichier       text NOT NULL,
    type_mime         text NOT NULL CHECK (type_mime IN ('application/pdf', 'image/jpeg', 'image/png', 'image/tiff', 'image/webp',
                                                         'text/csv', 'application/xml',
                                                         'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                                                         'application/vnd.openxmlformats-officedocument.wordprocessingml.document')),
    taille_octets     bigint NOT NULL CHECK (taille_octets > 0),
    empreinte_sha256  char(64) NOT NULL CHECK (empreinte_sha256 ~ '^[0-9a-f]{64}$'),
    analyse_antivirus text NOT NULL DEFAULT 'EN_ATTENTE' CHECK (analyse_antivirus IN ('EN_ATTENTE', 'SAIN', 'INFECTE', 'ERREUR')),
    cree_le           timestamptz NOT NULL DEFAULT now(),
    cree_par          uuid NOT NULL,
    CONSTRAINT ux_version_document UNIQUE (document_id, numero_version),
    CONSTRAINT ux_version_cle UNIQUE (cle_stockage)
);
CREATE INDEX ix_version_empreinte ON document.version_document (empreinte_sha256);
CREATE TRIGGER tg_version_document_insertion_seule
    BEFORE UPDATE OR DELETE ON document.version_document
    FOR EACH ROW WHEN (pg_trigger_depth() = 0 AND current_setting('sigp.maj_antivirus', true) IS DISTINCT FROM 'on')
    EXECUTE FUNCTION socle.tg_interdire_modification();
COMMENT ON TABLE document.version_document IS 'Version immuable d''un fichier : clé de stockage objet, type MIME autorisé, taille, empreinte SHA-256 (F-WKF-02, ENF-PI-01, RG-T11). Insertion seule, sauf mise à jour du résultat antivirus par le service habilité (sigp.maj_antivirus).';

CREATE TABLE document.signature (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id          uuid NOT NULL REFERENCES referentiel.entite (id),
    objet_type         text NOT NULL,
    objet_id           uuid NOT NULL,
    version_document_id uuid REFERENCES document.version_document (id),
    signataire_utilisateur_id uuid REFERENCES identite.utilisateur (id),
    signataire_agent_id uuid REFERENCES referentiel.agent (id),
    qualite            text NOT NULL,
    mode_signature     text NOT NULL CHECK (mode_signature IN ('SIMPLE_PORTAIL', 'TABLETTE', 'PAPIER_SCANNE', 'AVANCEE')),
    signe_le           timestamptz NOT NULL DEFAULT now(),
    empreinte_signee   char(64) NOT NULL CHECK (empreinte_signee ~ '^[0-9a-f]{64}$'),
    preuve             jsonb NOT NULL DEFAULT '{}'::jsonb,
    cree_par           uuid NOT NULL,
    CONSTRAINT ck_signature_signataire CHECK (signataire_utilisateur_id IS NOT NULL OR signataire_agent_id IS NOT NULL)
);
CREATE INDEX ix_signature_objet ON document.signature (objet_type, objet_id);
CREATE TRIGGER tg_signature_insertion_seule
    BEFORE UPDATE OR DELETE ON document.signature
    FOR EACH ROW EXECUTE FUNCTION socle.tg_interdire_modification();
COMMENT ON TABLE document.signature IS 'Signature électronique simple (L1) ou avancée (L2) d''une pièce (F-WKF-04, EF-WKF-03, Q-18, US-094) : signataire, horodatage, empreinte du document signé, preuve. Insertion seule.';

-- Clés étrangères vers document différées depuis les migrations antérieures
ALTER TABLE referentiel.entite
    ADD CONSTRAINT fk_entite_logo FOREIGN KEY (logo_document_id) REFERENCES document.document (id);
ALTER TABLE referentiel.modele_etiquette
    ADD CONSTRAINT fk_modele_etiquette_logo FOREIGN KEY (logo_document_id) REFERENCES document.document (id);
ALTER TABLE identite.utilisateur
    ADD CONSTRAINT fk_utilisateur_signature FOREIGN KEY (signature_document_id) REFERENCES document.document (id);
ALTER TABLE patrimoine.impression_etiquette
    ADD CONSTRAINT fk_impression_document FOREIGN KEY (document_id) REFERENCES document.document (id);
ALTER TABLE mouvement.attestation_non_detention
    ADD CONSTRAINT fk_attestation_document FOREIGN KEY (document_id) REFERENCES document.document (id);
ALTER TABLE comptabilite.lot_export
    ADD CONSTRAINT fk_lot_export_document FOREIGN KEY (document_id) REFERENCES document.document (id);
ALTER TABLE inventaire.campagne
    ADD CONSTRAINT fk_campagne_pv FOREIGN KEY (pv_document_id) REFERENCES document.document (id);
ALTER TABLE sortie.execution_sortie
    ADD CONSTRAINT fk_execution_acte FOREIGN KEY (acte_document_id) REFERENCES document.document (id);
ALTER TABLE sortie.declaration_perte_vol
    ADD CONSTRAINT fk_declaration_plainte FOREIGN KEY (plainte_document_id) REFERENCES document.document (id);

-- -----------------------------------------------------------------------------
-- Notification
-- -----------------------------------------------------------------------------
CREATE TABLE notification.notification (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id          uuid NOT NULL REFERENCES referentiel.entite (id),
    destinataire_id    uuid NOT NULL REFERENCES identite.utilisateur (id),
    type_evenement     text NOT NULL,
    canal              text NOT NULL CHECK (canal IN ('APPLICATION', 'COURRIEL', 'SMS')),
    titre              text NOT NULL,
    message            text NOT NULL,
    objet_type         text,
    objet_id           uuid,
    priorite           text NOT NULL DEFAULT 'NORMALE' CHECK (priorite IN ('BASSE', 'NORMALE', 'HAUTE')),
    statut             text NOT NULL DEFAULT 'A_ENVOYER' CHECK (statut IN ('A_ENVOYER', 'ENVOYEE', 'ECHEC', 'LUE', 'ARCHIVEE')),
    tentatives         smallint NOT NULL DEFAULT 0 CHECK (tentatives >= 0),
    evenement_id       uuid,
    envoye_le          timestamptz,
    lu_le              timestamptz,
    cree_le            timestamptz NOT NULL DEFAULT now(),
    cree_par           uuid NOT NULL,
    modifie_le         timestamptz,
    modifie_par        uuid,
    version            integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_notification_evenement UNIQUE NULLS DISTINCT (evenement_id, destinataire_id, canal)
);
CREATE INDEX ix_notification_destinataire ON notification.notification (destinataire_id, statut, cree_le DESC);
CREATE INDEX ix_notification_a_envoyer ON notification.notification (cree_le) WHERE statut = 'A_ENVOYER';
COMMENT ON TABLE notification.notification IS 'Notification applicative, courriel ou SMS (F-WKF-05, EF-PIL-04, ENF-INT-03, US-095) produite par le consommateur d''événements ; unicité (événement, destinataire, canal) pour l''idempotence.';

CREATE TABLE notification.preference_notification (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id          uuid NOT NULL REFERENCES referentiel.entite (id),
    utilisateur_id     uuid NOT NULL REFERENCES identite.utilisateur (id),
    type_evenement     text NOT NULL,
    canal              text NOT NULL CHECK (canal IN ('APPLICATION', 'COURRIEL', 'SMS')),
    actif              boolean NOT NULL DEFAULT true,
    resume_quotidien   boolean NOT NULL DEFAULT false,
    cree_le            timestamptz NOT NULL DEFAULT now(),
    cree_par           uuid NOT NULL,
    modifie_le         timestamptz,
    modifie_par        uuid,
    version            integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_preference_notification UNIQUE (utilisateur_id, entite_id, type_evenement, canal)
);
COMMENT ON TABLE notification.preference_notification IS 'Préférences d''abonnement par type d''événement et canal (F-WKF-05, US-095). Les alertes réglementaires obligatoires ne sont pas désactivables (contrôle applicatif).';

CREATE TABLE notification.regle_alerte (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id          uuid NOT NULL REFERENCES referentiel.entite (id),
    code               text NOT NULL,
    type_alerte        text NOT NULL CHECK (type_alerte IN ('FIN_GARANTIE', 'FIN_CONTRAT', 'TACHE_EN_RETARD', 'BIEN_TOTALEMENT_AMORTI',
                                                            'IEC_ANCIENNE', 'CAMPAGNE_ECHEANCE', 'PRET_EN_RETARD', 'AUTRE')),
    delai_jours        integer CHECK (delai_jours IS NULL OR delai_jours >= 0),
    profils_cibles     uuid[] NOT NULL DEFAULT '{}',
    obligatoire        boolean NOT NULL DEFAULT false,
    actif              boolean NOT NULL DEFAULT true,
    cree_le            timestamptz NOT NULL DEFAULT now(),
    cree_par           uuid NOT NULL,
    modifie_le         timestamptz,
    modifie_par        uuid,
    version            integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_regle_alerte UNIQUE (entite_id, code)
);
COMMENT ON TABLE notification.regle_alerte IS 'Règle d''alerte d''échéance paramétrable (F-WKF-05, EF-PIL-04, E11). Aucun délai livré par défaut.';

SELECT socle.attacher_triggers_techniques('workflow');
SELECT socle.attacher_triggers_techniques('document');
SELECT socle.attacher_triggers_techniques('notification');
