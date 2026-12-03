-- =============================================================================
-- SIGP — V009 : contexte sortie (réforme, perte / vol, exécution de sortie)
-- Exigences : EF-SOR-01 à 04 ; règles RG-SOR-01 à 03, RG-BIEN-05, RG-MVT-04, RG-CPT-03, RG-DRT-01, RG-T04 ;
-- décisions Q-11, Q-32, Q-34, Q-36, Q-39, Q-41, Q-55, Q-67, Q-68, Q-69, Q-82, Q-87 (module-sortie.md)
-- =============================================================================

CREATE TABLE sortie.commission_reforme (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id        uuid NOT NULL REFERENCES referentiel.entite (id),
    code             text NOT NULL,
    libelle          text NOT NULL,
    quorum           integer CHECK (quorum IS NULL OR quorum > 0),
    date_debut_mandat date NOT NULL,
    date_fin_mandat  date,
    reference_acte   text,
    active           boolean NOT NULL DEFAULT true,
    cree_le          timestamptz NOT NULL DEFAULT now(),
    cree_par         uuid NOT NULL,
    modifie_le       timestamptz,
    modifie_par      uuid,
    version          integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_commission_reforme_code UNIQUE (entite_id, code),
    CONSTRAINT ck_commission_mandat CHECK (date_fin_mandat IS NULL OR date_fin_mandat >= date_debut_mandat),
    CONSTRAINT ck_commission_active_quorum CHECK (NOT active OR quorum IS NOT NULL)
);
COMMENT ON TABLE sortie.commission_reforme IS 'Commission de réforme d''une entité (F-SOR-02, EF-SOR-02, US-081) : mandat daté, quorum paramétré sans valeur livrée (QUORUM_NON_ATTEINT) ; une commission active a un quorum.';

CREATE TABLE sortie.membre_commission_reforme (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id        uuid NOT NULL REFERENCES referentiel.entite (id),
    commission_id    uuid NOT NULL REFERENCES sortie.commission_reforme (id) ON DELETE CASCADE,
    utilisateur_id   uuid REFERENCES identite.utilisateur (id),
    nom_externe      text,
    qualite_externe  text,
    role             text NOT NULL CHECK (role IN ('PRESIDENT', 'SECRETAIRE', 'MEMBRE')),
    cree_le          timestamptz NOT NULL DEFAULT now(),
    cree_par         uuid NOT NULL,
    CONSTRAINT ck_membre_reforme_personne CHECK ((utilisateur_id IS NULL) <> (nom_externe IS NULL))
);
CREATE UNIQUE INDEX ux_membre_reforme_utilisateur ON sortie.membre_commission_reforme (commission_id, utilisateur_id) WHERE utilisateur_id IS NOT NULL;
CREATE UNIQUE INDEX ux_membre_reforme_president ON sortie.membre_commission_reforme (commission_id) WHERE role = 'PRESIDENT';
CREATE UNIQUE INDEX ux_membre_reforme_secretaire ON sortie.membre_commission_reforme (commission_id) WHERE role = 'SECRETAIRE';
COMMENT ON TABLE sortie.membre_commission_reforme IS 'Membres de la commission (US-081) : utilisateurs ou personnes externes nommées ; un seul président et un seul secrétaire.';

CREATE TABLE sortie.dossier_sortie (
    id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id              uuid NOT NULL REFERENCES referentiel.entite (id),
    numero                 text,
    nature                 text NOT NULL CHECK (nature IN ('REFORME', 'PERTE_VOL', 'TRANSFERT_SORTANT')),
    origine                text NOT NULL CHECK (origine IN ('FICHE', 'LISTE', 'INVENTAIRE', 'MAINTENANCE', 'DECLARATION_PERTE_VOL', 'TRANSFERT_INTER_ENTITES')),
    statut                 text NOT NULL DEFAULT 'BROUILLON'
                           CHECK (statut IN ('BROUILLON', 'PROPOSE', 'EN_EXAMEN', 'APPROUVE', 'REJETE', 'EXECUTE', 'CLOTURE', 'ANNULE')),
    commission_id          uuid REFERENCES sortie.commission_reforme (id),
    date_seance            date,
    presents               jsonb NOT NULL DEFAULT '[]'::jsonb,
    numero_pv              text,
    vnc_totale_reformee    numeric(18,2) CHECK (vnc_totale_reformee IS NULL OR vnc_totale_reformee >= 0),
    autorite_approbation   text CHECK (autorite_approbation IN ('DIRECTEUR_PATRIMOINE', 'DIRECTION')),
    piece_mouvement_id     uuid REFERENCES mouvement.piece_mouvement (id),
    instance_circuit_id    uuid,
    initie_par             uuid NOT NULL,
    approuve_par           uuid,
    approuve_le            timestamptz,
    motif_rejet            text,
    motif_annulation       text,
    cree_le                timestamptz NOT NULL DEFAULT now(),
    cree_par               uuid NOT NULL,
    modifie_le             timestamptz,
    modifie_par            uuid,
    version                integer NOT NULL DEFAULT 0,
    CONSTRAINT ck_dossier_sortie_sod CHECK (approuve_par IS NULL OR approuve_par <> initie_par),
    CONSTRAINT ck_dossier_sortie_numero CHECK (statut IN ('BROUILLON', 'ANNULE') OR numero IS NOT NULL),
    CONSTRAINT ck_dossier_sortie_commission CHECK (nature <> 'REFORME' OR statut = 'BROUILLON' OR commission_id IS NOT NULL),
    CONSTRAINT ck_dossier_sortie_approuve CHECK (nature <> 'REFORME' OR statut NOT IN ('APPROUVE', 'EXECUTE', 'CLOTURE')
                                                 OR (numero_pv IS NOT NULL AND approuve_par IS NOT NULL AND autorite_approbation IS NOT NULL)),
    CONSTRAINT ck_dossier_sortie_transfert CHECK ((nature = 'TRANSFERT_SORTANT') = (piece_mouvement_id IS NOT NULL)),
    CONSTRAINT ck_dossier_sortie_rejet CHECK (statut <> 'REJETE' OR motif_rejet IS NOT NULL),
    CONSTRAINT ck_dossier_sortie_annulation CHECK (statut <> 'ANNULE' OR motif_annulation IS NOT NULL)
);
CREATE UNIQUE INDEX ux_dossier_sortie_numero ON sortie.dossier_sortie (entite_id, numero) WHERE numero IS NOT NULL;
CREATE UNIQUE INDEX ux_dossier_sortie_pv ON sortie.dossier_sortie (entite_id, numero_pv) WHERE numero_pv IS NOT NULL;
CREATE INDEX ix_dossier_sortie_statut ON sortie.dossier_sortie (entite_id, statut, nature);
COMMENT ON TABLE sortie.dossier_sortie IS 'Dossier de sortie DSO- multi-biens (CDC §16, F-SOR-01, F-SOR-02, US-080, US-081) : réforme avec commission et PV PRF-, perte / vol sans commission (US-083), ou dossier technique du transfert sortant inter-sociétés créé par US-041 (Q-36, T22). Brouillon > Proposé > En examen > Approuvé / Rejeté > Exécuté > Clôturé, ou Annulé (module-sortie §0.3). Approbateur selon les seuils de VNC (Q-32), différent de l''initiateur (RG-DRT-01).';
COMMENT ON COLUMN sortie.dossier_sortie.presents IS 'Présents à la séance (identifiants de membres), saisis par le secrétaire ; quorum contrôlé à la soumission du PV.';

CREATE TABLE sortie.ligne_dossier_sortie (
    id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id            uuid NOT NULL REFERENCES referentiel.entite (id),
    dossier_id           uuid NOT NULL REFERENCES sortie.dossier_sortie (id),
    rang                 integer NOT NULL CHECK (rang > 0),
    bien_id              uuid NOT NULL REFERENCES patrimoine.bien (id),
    motif                text NOT NULL CHECK (motif IN ('OBSOLESCENCE', 'HORS_USAGE', 'IRREPARABLE', 'SINISTRE', 'CESSION_SOUHAITEE',
                                                       'DON_SOUHAITE', 'FIN_MISE_A_DISPOSITION', 'PERTE', 'VOL', 'TRANSFERT_SORTANT')),
    etat_physique_id     uuid REFERENCES referentiel.valeur_referentiel (id),
    mode_souhaite        text CHECK (mode_souhaite IN ('CESSION', 'ENCHERES', 'DON', 'DESTRUCTION', 'MISE_AU_REBUT', 'PERTE', 'VOL',
                                                       'RESTITUTION', 'TRANSFERT_SORTANT')),
    statut_bien_avant    text NOT NULL,
    vnc_apercu           numeric(18,2),
    avis                 text CHECK (avis IN ('REFORMER', 'REPARER', 'REAFFECTER')),
    mode_recommande      text CHECK (mode_recommande IN ('CESSION', 'ENCHERES', 'DON', 'DESTRUCTION', 'MISE_AU_REBUT', 'RESTITUTION')),
    justification_avis   text,
    statut_ligne         text NOT NULL DEFAULT 'PROPOSEE' CHECK (statut_ligne IN ('PROPOSEE', 'REFORMEE', 'ECARTEE', 'RETIREE', 'SORTIE')),
    cree_le              timestamptz NOT NULL DEFAULT now(),
    cree_par             uuid NOT NULL,
    modifie_le           timestamptz,
    modifie_par          uuid,
    version              integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_ligne_dossier_bien UNIQUE (dossier_id, bien_id),
    CONSTRAINT ck_ligne_dossier_avis CHECK (avis IS NULL OR justification_avis IS NOT NULL),
    CONSTRAINT ck_ligne_dossier_reformee CHECK (statut_ligne <> 'REFORMEE' OR avis = 'REFORMER' OR motif IN ('PERTE', 'VOL', 'TRANSFERT_SORTANT'))
);
CREATE INDEX ix_ligne_dossier_bien ON sortie.ligne_dossier_sortie (bien_id);
CREATE UNIQUE INDEX ux_ligne_dossier_bien_active ON sortie.ligne_dossier_sortie (bien_id)
    WHERE statut_ligne IN ('PROPOSEE', 'REFORMEE');
COMMENT ON TABLE sortie.ligne_dossier_sortie IS 'Bien d''un dossier de sortie : motif, état, mode souhaité, avis de la commission (réformer / réparer / réaffecter, AVIS_MANQUANT) et mode recommandé (F-SOR-01). Un bien n''est engagé que dans un seul dossier actif (RG-SOR-01, BIEN_DEJA_ENGAGE). statut_bien_avant mémorise le statut antérieur, rétabli sur rejet ou avis « réparer / réaffecter » (Q-11, T15). Lot proposé en entier (Q-41) ; composants avec le parent (RG-BIEN-05).';

CREATE TABLE sortie.declaration_perte_vol (
    id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id              uuid NOT NULL REFERENCES referentiel.entite (id),
    numero                 text NOT NULL,
    bien_id                uuid NOT NULL REFERENCES patrimoine.bien (id),
    nature                 text NOT NULL CHECK (nature IN ('PERTE', 'VOL')),
    date_constat           date NOT NULL,
    lieu_constat           text NOT NULL,
    circonstances          text NOT NULL,
    declarant_id           uuid NOT NULL,
    statut                 text NOT NULL DEFAULT 'DECLAREE' CHECK (statut IN ('DECLAREE', 'ACCEPTEE', 'REJETEE', 'ANNULEE')),
    qualifie_par           uuid,
    qualifie_le            timestamptz,
    motif_qualification    text,
    imputation_agent       boolean,
    agent_imputable_id     uuid REFERENCES referentiel.agent (id),
    imputation_levee_par   uuid,
    imputation_levee_le    timestamptz,
    motif_levee_imputation text,
    plainte_numero         text,
    plainte_date           date,
    plainte_autorite       text,
    plainte_document_id    uuid,
    assureur               text,
    assurance_reference    text,
    assurance_date         date,
    dossier_sortie_id      uuid REFERENCES sortie.dossier_sortie (id),
    incident_id            uuid REFERENCES patrimoine.incident (id),
    cree_le                timestamptz NOT NULL DEFAULT now(),
    cree_par               uuid NOT NULL,
    modifie_le             timestamptz,
    modifie_par            uuid,
    version                integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_declaration_numero UNIQUE (entite_id, numero),
    CONSTRAINT ck_declaration_sod CHECK (qualifie_par IS NULL OR qualifie_par <> declarant_id),
    CONSTRAINT ck_declaration_qualifiee CHECK (statut NOT IN ('ACCEPTEE', 'REJETEE') OR (qualifie_par IS NOT NULL AND motif_qualification IS NOT NULL)),
    CONSTRAINT ck_declaration_acceptee CHECK (statut <> 'ACCEPTEE' OR (dossier_sortie_id IS NOT NULL AND imputation_agent IS NOT NULL)),
    CONSTRAINT ck_declaration_imputation CHECK (NOT coalesce(imputation_agent, false) OR agent_imputable_id IS NOT NULL),
    CONSTRAINT ck_declaration_levee CHECK (imputation_levee_par IS NULL OR motif_levee_imputation IS NOT NULL)
);
CREATE INDEX ix_declaration_bien ON sortie.declaration_perte_vol (bien_id);
CREATE INDEX ix_declaration_agent ON sortie.declaration_perte_vol (agent_imputable_id)
    WHERE imputation_agent AND imputation_levee_par IS NULL;
COMMENT ON TABLE sortie.declaration_perte_vol IS 'Déclaration de perte ou de vol DPV- (US-083, F-SOR-01) qualifiée par un gestionnaire différent du déclarant (RG-DRT-01) : acceptation = T11 et dossier de sortie PERTE / VOL ; imputation à l''agent bloquant son quitus (RG-MVT-04) jusqu''à levée motivée. Plainte obligatoire pour un vol avant exécution (PLAINTE_OBLIGATOIRE, contrôle applicatif). Bien EN_STOCK / EN_TRANSIT : incident sans changement de statut (Q-35, Q-54, Q-55, Q-69).';

CREATE TABLE sortie.execution_sortie (
    id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id            uuid NOT NULL REFERENCES referentiel.entite (id),
    numero               text,
    numero_ordre_sortie  text,
    dossier_id           uuid NOT NULL REFERENCES sortie.dossier_sortie (id),
    mode_sortie          text NOT NULL CHECK (mode_sortie IN ('CESSION', 'ENCHERES', 'DON', 'DESTRUCTION', 'MISE_AU_REBUT', 'PERTE', 'VOL',
                                                              'RESTITUTION', 'TRANSFERT_SORTANT')),
    date_sortie          date NOT NULL,
    acte_type            text,
    acte_numero          text,
    acte_date            date,
    acte_document_id     uuid,
    tiers                text,
    encheres_lot         text,
    encheres_mise_a_prix numeric(18,2) CHECK (encheres_mise_a_prix IS NULL OR encheres_mise_a_prix >= 0),
    prix_global          numeric(18,2) CHECK (prix_global IS NULL OR prix_global >= 0),
    statut               text NOT NULL DEFAULT 'BROUILLON' CHECK (statut IN ('BROUILLON', 'SOUMISE', 'VALIDEE', 'REJETEE', 'RENVOYEE')),
    instance_circuit_id  uuid,
    initie_par           uuid NOT NULL,
    valide_par           uuid,
    valide_le            timestamptz,
    motif_rejet          text,
    cree_le              timestamptz NOT NULL DEFAULT now(),
    cree_par             uuid NOT NULL,
    modifie_le           timestamptz,
    modifie_par          uuid,
    version              integer NOT NULL DEFAULT 0,
    CONSTRAINT ck_execution_sod CHECK (valide_par IS NULL OR valide_par <> initie_par),
    CONSTRAINT ck_execution_validee CHECK (statut <> 'VALIDEE' OR (numero IS NOT NULL AND numero_ordre_sortie IS NOT NULL AND valide_par IS NOT NULL)),
    CONSTRAINT ck_execution_rejet CHECK (statut NOT IN ('REJETEE', 'RENVOYEE') OR motif_rejet IS NOT NULL),
    CONSTRAINT ck_execution_prix CHECK (mode_sortie NOT IN ('CESSION', 'ENCHERES') OR statut = 'BROUILLON' OR prix_global IS NOT NULL),
    CONSTRAINT ck_execution_encheres CHECK (mode_sortie <> 'ENCHERES' OR statut = 'BROUILLON' OR encheres_lot IS NOT NULL),
    CONSTRAINT ck_execution_tiers CHECK (mode_sortie NOT IN ('CESSION', 'ENCHERES', 'DON', 'DESTRUCTION') OR statut = 'BROUILLON' OR tiers IS NOT NULL)
);
CREATE UNIQUE INDEX ux_execution_numero ON sortie.execution_sortie (entite_id, numero) WHERE numero IS NOT NULL;
CREATE UNIQUE INDEX ux_execution_ordre ON sortie.execution_sortie (entite_id, numero_ordre_sortie) WHERE numero_ordre_sortie IS NOT NULL;
CREATE INDEX ix_execution_dossier ON sortie.execution_sortie (dossier_id);
COMMENT ON TABLE sortie.execution_sortie IS 'Exécution EXS- d''un dossier approuvé, partielle ou totale, avec ordre de sortie OSO- (F-SOR-03, EF-SOR-04, US-082) : dotation complémentaire jusqu''à la date de sortie (RG-CPT-03, Q-39), résultat et écritures. Validée par la DAF, valideur <> initiateur (RG-DRT-01). Une exécution validée ne s''annule pas : régularisation d''inventaire avec un nouveau code (RG-SOR-03). Les biens passent à SORTI (T18, T19, T22).';

CREATE TABLE sortie.ligne_execution_sortie (
    id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id              uuid NOT NULL REFERENCES referentiel.entite (id),
    execution_id           uuid NOT NULL REFERENCES sortie.execution_sortie (id),
    ligne_dossier_id       uuid NOT NULL REFERENCES sortie.ligne_dossier_sortie (id),
    bien_id                uuid NOT NULL REFERENCES patrimoine.bien (id),
    type_plan              text NOT NULL CHECK (type_plan IN ('COMPTABLE', 'FISCAL', 'IFRS')),
    plan_id                uuid REFERENCES comptabilite.plan_amortissement (id),
    calcul_resultat        boolean NOT NULL,
    valeur_brute           numeric(18,2) NOT NULL,
    dotation_complementaire numeric(18,2) NOT NULL DEFAULT 0,
    cumul_amortissements   numeric(18,2) NOT NULL,
    depreciations_cumulees numeric(18,2) NOT NULL DEFAULT 0 CHECK (depreciations_cumulees >= 0),
    vnc_sortie             numeric(18,2) NOT NULL,
    reprise_derogatoire    numeric(18,2) NOT NULL DEFAULT 0 CHECK (reprise_derogatoire >= 0),
    prix_cession           numeric(18,2) NOT NULL DEFAULT 0 CHECK (prix_cession >= 0),
    resultat_sortie        numeric(18,2) GENERATED ALWAYS AS (CASE WHEN calcul_resultat THEN prix_cession - vnc_sortie END) STORED,
    cree_le                timestamptz NOT NULL DEFAULT now(),
    cree_par               uuid NOT NULL,
    modifie_le             timestamptz,
    modifie_par            uuid,
    version                integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_ligne_execution_bien UNIQUE (execution_id, bien_id, type_plan),
    CONSTRAINT ck_ligne_execution_vnc CHECK (vnc_sortie = valeur_brute - cumul_amortissements - depreciations_cumulees)
);
CREATE INDEX ix_ligne_execution_bien ON sortie.ligne_execution_sortie (bien_id);
COMMENT ON TABLE sortie.ligne_execution_sortie IS 'Aperçu figé à la validation, par bien et par type de plan (Q-87) : cumul, dépréciations, VNC = brut - cumul - dépréciations, reprise dérogatoire, prix HT réparti au prorata des VNC (Q-68), résultat = prix - VNC (RG-SOR-02, EF-CPT-04). calcul_resultat = false pour TRANSFERT_SORTANT et RESTITUTION (pas de résultat, hors E06).';

CREATE TABLE sortie.indemnite_assurance (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id        uuid NOT NULL REFERENCES referentiel.entite (id),
    dossier_id       uuid NOT NULL REFERENCES sortie.dossier_sortie (id),
    bien_id          uuid REFERENCES patrimoine.bien (id),
    montant          numeric(18,2) NOT NULL CHECK (montant > 0),
    date_indemnite   date NOT NULL,
    reference_assureur text NOT NULL,
    statut           text NOT NULL DEFAULT 'SAISIE' CHECK (statut IN ('SAISIE', 'VALIDEE', 'REJETEE')),
    initie_par       uuid NOT NULL,
    valide_par       uuid,
    valide_le        timestamptz,
    cree_le          timestamptz NOT NULL DEFAULT now(),
    cree_par         uuid NOT NULL,
    modifie_le       timestamptz,
    modifie_par      uuid,
    version          integer NOT NULL DEFAULT 0,
    CONSTRAINT ck_indemnite_sod CHECK (valide_par IS NULL OR valide_par <> initie_par)
);
CREATE INDEX ix_indemnite_dossier ON sortie.indemnite_assurance (dossier_id);
COMMENT ON TABLE sortie.indemnite_assurance IS 'Indemnité d''assurance saisie à l''exécution ou en complément avant clôture du dossier, validée par la DAF (Q-67, US-083) ; écriture INDEMNITE_ASSURANCE distincte ; affichée dans E06 à côté du résultat, sans le modifier.';

SELECT socle.attacher_triggers_techniques('sortie');
