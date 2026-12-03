-- =============================================================================
-- SIGP — V008 : contexte inventaire (campagnes, comptages, constats, écarts)
-- Exigences : EF-INV-01 à 07, ENF-MOB-01 ; règles RG-INV-01 à 05, RG-T02, RG-T04, RG-CYC-01 ;
-- décisions Q-13, Q-35, Q-70 à Q-76, Q-83, Q-85
-- =============================================================================

CREATE TABLE inventaire.campagne (
    id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id                uuid NOT NULL REFERENCES referentiel.entite (id),
    code                     text,
    libelle                  text NOT NULL,
    type_campagne            text NOT NULL CHECK (type_campagne IN ('GENERAL_ANNUEL', 'TOURNANT', 'PARTIEL', 'CONTRADICTOIRE_PASSATION', 'INOPINE')),
    date_reference           date NOT NULL,
    date_debut               date NOT NULL,
    date_fin                 date NOT NULL,
    mode_comptage            text NOT NULL CHECK (mode_comptage IN ('SIMPLE', 'DOUBLE')),
    mode_mouvements          text NOT NULL CHECK (mode_mouvements IN ('BLOQUER', 'SIGNALER')),
    statut                   text NOT NULL DEFAULT 'PREPARATION'
                             CHECK (statut IN ('PREPARATION', 'OUVERTURE_EN_COURS', 'OUVERTE', 'EN_COURS', 'COMPTAGE_TERMINE',
                                               'RAPPROCHEMENT', 'VALIDEE', 'CLOTUREE', 'ANNULEE')),
    responsable_id           uuid NOT NULL REFERENCES identite.utilisateur (id),
    instantane_pris_le       timestamptz,
    nb_biens_theoriques      integer CHECK (nb_biens_theoriques IS NULL OR nb_biens_theoriques >= 0),
    initie_par               uuid NOT NULL,
    ouvert_par               uuid,
    ouvert_le                timestamptz,
    valide_par               uuid,
    valide_le                timestamptz,
    cloture_par              uuid,
    cloture_le               timestamptz,
    motif_annulation         text,
    pv_document_id           uuid,
    cree_le                  timestamptz NOT NULL DEFAULT now(),
    cree_par                 uuid NOT NULL,
    modifie_le               timestamptz,
    modifie_par              uuid,
    version                  integer NOT NULL DEFAULT 0,
    CONSTRAINT ck_campagne_dates CHECK (date_fin >= date_debut),
    CONSTRAINT ck_campagne_sod CHECK (valide_par IS NULL OR valide_par <> initie_par),
    CONSTRAINT ck_campagne_sod_ouverture CHECK (ouvert_par IS NULL OR ouvert_par <> initie_par),
    CONSTRAINT ck_campagne_annulation CHECK (statut <> 'ANNULEE' OR motif_annulation IS NOT NULL),
    CONSTRAINT ck_campagne_ouverte CHECK (statut IN ('PREPARATION', 'OUVERTURE_EN_COURS', 'ANNULEE')
                                          OR (instantane_pris_le IS NOT NULL AND ouvert_par IS NOT NULL)),
    CONSTRAINT ck_campagne_validee CHECK (statut NOT IN ('VALIDEE', 'CLOTUREE') OR valide_par IS NOT NULL)
);
CREATE UNIQUE INDEX ux_campagne_code ON inventaire.campagne (entite_id, code) WHERE code IS NOT NULL;
CREATE INDEX ix_campagne_statut ON inventaire.campagne (entite_id, statut);
COMMENT ON TABLE inventaire.campagne IS 'Campagne d''inventaire (CDC §16, F-INV-01) : Préparation > Ouverte > En cours > Comptage terminé > Rapprochement > Validée > Clôturée, plus Annulée. Créateur <> ouvreur <> valideur (RG-DRT-01). Une campagne = une entité (Q-70). Mode de comptage simple / double (RG-INV-04), mouvements bloqués ou signalés jusqu''à la validation (RG-INV-02, Q-76). Clôture = PV signé + écarts traités, pas de retour arrière (RG-T04, US-079).';

CREATE TABLE inventaire.perimetre_campagne (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id     uuid NOT NULL REFERENCES referentiel.entite (id),
    campagne_id   uuid NOT NULL REFERENCES inventaire.campagne (id) ON DELETE CASCADE,
    type_element  text NOT NULL CHECK (type_element IN ('SITE', 'LOCALISATION', 'STRUCTURE', 'CATEGORIE', 'DETENTEUR')),
    element_id    uuid NOT NULL,
    cree_le       timestamptz NOT NULL DEFAULT now(),
    cree_par      uuid NOT NULL,
    CONSTRAINT ux_perimetre_campagne UNIQUE (campagne_id, type_element, element_id)
);
COMMENT ON TABLE inventaire.perimetre_campagne IS 'Critères de périmètre de la campagne (F-INV-01) : sites, locaux, structures, catégories.';

CREATE TABLE inventaire.membre_commission (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id       uuid NOT NULL REFERENCES referentiel.entite (id),
    campagne_id     uuid NOT NULL REFERENCES inventaire.campagne (id) ON DELETE CASCADE,
    agent_id        uuid NOT NULL REFERENCES referentiel.agent (id),
    role            text NOT NULL CHECK (role IN ('PRESIDENT', 'MEMBRE', 'RAPPORTEUR', 'OBSERVATEUR')),
    signe_le        timestamptz,
    cree_le         timestamptz NOT NULL DEFAULT now(),
    cree_par        uuid NOT NULL,
    modifie_le      timestamptz,
    modifie_par     uuid,
    version         integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_membre_commission UNIQUE (campagne_id, agent_id)
);
COMMENT ON TABLE inventaire.membre_commission IS 'Commission d''inventaire signataire du PV et du registre (F-INV-05, EF-INV-06, US-079).';

CREATE TABLE inventaire.zone (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id     uuid NOT NULL REFERENCES referentiel.entite (id),
    campagne_id   uuid NOT NULL REFERENCES inventaire.campagne (id),
    code          text NOT NULL,
    libelle       text NOT NULL,
    statut        text NOT NULL DEFAULT 'A_COMPTER' CHECK (statut IN ('A_COMPTER', 'EN_COMPTAGE', 'COMPTEE', 'VALIDEE', 'RETIREE')),
    motif_retrait text,
    cree_le       timestamptz NOT NULL DEFAULT now(),
    cree_par      uuid NOT NULL,
    modifie_le    timestamptz,
    modifie_par   uuid,
    version       integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_zone_code UNIQUE (campagne_id, code),
    CONSTRAINT ck_zone_retrait CHECK (statut <> 'RETIREE' OR motif_retrait IS NOT NULL)
);
COMMENT ON TABLE inventaire.zone IS 'Zone de comptage regroupant des locaux (F-INV-01) : À compter > En comptage > Comptée > Validée, ou Retirée (motif).';

CREATE TABLE inventaire.zone_localisation (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id        uuid NOT NULL REFERENCES referentiel.entite (id),
    campagne_id      uuid NOT NULL REFERENCES inventaire.campagne (id),
    zone_id          uuid NOT NULL REFERENCES inventaire.zone (id) ON DELETE CASCADE,
    localisation_id  uuid NOT NULL REFERENCES referentiel.localisation (id),
    cree_le          timestamptz NOT NULL DEFAULT now(),
    cree_par         uuid NOT NULL,
    CONSTRAINT ux_zone_localisation UNIQUE (campagne_id, localisation_id)
);
COMMENT ON TABLE inventaire.zone_localisation IS 'Affectation d''un local à une seule zone par campagne (F-INV-01 « sans chevauchement »).';

CREATE TABLE inventaire.equipe (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id      uuid NOT NULL REFERENCES referentiel.entite (id),
    campagne_id    uuid NOT NULL REFERENCES inventaire.campagne (id),
    code           text NOT NULL,
    cree_le        timestamptz NOT NULL DEFAULT now(),
    cree_par       uuid NOT NULL,
    modifie_le     timestamptz,
    modifie_par    uuid,
    version        integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_equipe_code UNIQUE (campagne_id, code)
);
COMMENT ON TABLE inventaire.equipe IS 'Équipe de comptage (F-INV-01).';

CREATE TABLE inventaire.membre_equipe (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id        uuid NOT NULL REFERENCES referentiel.entite (id),
    equipe_id        uuid NOT NULL REFERENCES inventaire.equipe (id) ON DELETE CASCADE,
    utilisateur_id   uuid NOT NULL REFERENCES identite.utilisateur (id),
    chef             boolean NOT NULL DEFAULT false,
    cree_le          timestamptz NOT NULL DEFAULT now(),
    cree_par         uuid NOT NULL,
    CONSTRAINT ux_membre_equipe UNIQUE (equipe_id, utilisateur_id)
);
COMMENT ON TABLE inventaire.membre_equipe IS 'Inventoriste d''une équipe ; le chef d''équipe arbitre les conflits et valide le double comptage de ses zones (US-075).';

CREATE TABLE inventaire.comptage_zone (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id          uuid NOT NULL REFERENCES referentiel.entite (id),
    campagne_id        uuid NOT NULL REFERENCES inventaire.campagne (id),
    zone_id            uuid NOT NULL REFERENCES inventaire.zone (id),
    equipe_id          uuid NOT NULL REFERENCES inventaire.equipe (id),
    numero_passage     smallint NOT NULL DEFAULT 1 CHECK (numero_passage BETWEEN 1 AND 3),
    statut             text NOT NULL DEFAULT 'ASSIGNE' CHECK (statut IN ('ASSIGNE', 'EN_COURS', 'TERMINE', 'VALIDE', 'REJETE')),
    demarre_le         timestamptz,
    termine_le         timestamptz,
    valide_par         uuid,
    valide_le          timestamptz,
    cree_le            timestamptz NOT NULL DEFAULT now(),
    cree_par           uuid NOT NULL,
    modifie_le         timestamptz,
    modifie_par        uuid,
    version            integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_comptage_zone UNIQUE (zone_id, numero_passage)
);
COMMENT ON TABLE inventaire.comptage_zone IS 'Assignation d''une zone à une équipe pour un passage ; deux passages en double comptage (RG-INV-04), troisième passage en arbitrage.';

-- Instantané théorique figé à l'ouverture (RG-INV-01)
CREATE TABLE inventaire.instantane_theorique (
    id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id               uuid NOT NULL REFERENCES referentiel.entite (id),
    campagne_id             uuid NOT NULL REFERENCES inventaire.campagne (id),
    bien_id                 uuid NOT NULL REFERENCES patrimoine.bien (id),
    code_bien               text NOT NULL,
    code_etiquette          text,
    libelle                 text NOT NULL,
    statut_bien             text NOT NULL,
    localisation_id         uuid,
    zone_id                 uuid REFERENCES inventaire.zone (id),
    structure_id            uuid,
    detenteur_agent_id      uuid,
    detenteur_structure_id  uuid,
    categorie_id            uuid NOT NULL,
    valeur_brute            numeric(18,2),
    vnc                     numeric(18,2),
    cree_le                 timestamptz NOT NULL DEFAULT now(),
    cree_par                uuid NOT NULL,
    CONSTRAINT ux_instantane_bien UNIQUE (campagne_id, bien_id)
);
CREATE INDEX ix_instantane_zone ON inventaire.instantane_theorique (campagne_id, zone_id);
CREATE TRIGGER tg_instantane_insertion_seule
    BEFORE UPDATE OR DELETE ON inventaire.instantane_theorique
    FOR EACH ROW EXECUTE FUNCTION socle.tg_interdire_modification();
CREATE TRIGGER tg_instantane_truncate
    BEFORE TRUNCATE ON inventaire.instantane_theorique
    FOR EACH STATEMENT EXECUTE FUNCTION socle.tg_interdire_modification();
COMMENT ON TABLE inventaire.instantane_theorique IS 'Liste théorique figée à l''ouverture de la campagne, non modifiable (RG-INV-01). Base du rapprochement (US-077) et du téléchargement terminal (US-072).';

CREATE TABLE inventaire.lot_synchronisation (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id         uuid NOT NULL REFERENCES referentiel.entite (id),
    campagne_id       uuid NOT NULL REFERENCES inventaire.campagne (id),
    terminal_id       text NOT NULL,
    utilisateur_id    uuid NOT NULL REFERENCES identite.utilisateur (id),
    cle_idempotence   text NOT NULL,
    nb_constats       integer NOT NULL CHECK (nb_constats >= 0),
    nb_acceptes       integer NOT NULL DEFAULT 0 CHECK (nb_acceptes >= 0),
    nb_conflits       integer NOT NULL DEFAULT 0 CHECK (nb_conflits >= 0),
    recu_le           timestamptz NOT NULL DEFAULT now(),
    cree_par          uuid NOT NULL,
    CONSTRAINT ux_lot_synchronisation UNIQUE (campagne_id, terminal_id, cle_idempotence)
);
COMMENT ON TABLE inventaire.lot_synchronisation IS 'Lot de constats remonté par un terminal (POST /campagnes/{id}/constats:sync, dossier d''architecture §6.4) ; rejouable sans doublon (D-07, RG-INV-03).';

-- Constat de terrain : partitionné par année, insertion seule (RG-INV-03, Q-83)
CREATE TABLE inventaire.constat (
    id                    uuid NOT NULL,
    horodatage_constat    timestamptz NOT NULL,
    entite_id             uuid NOT NULL REFERENCES referentiel.entite (id),
    campagne_id           uuid NOT NULL REFERENCES inventaire.campagne (id),
    zone_id               uuid REFERENCES inventaire.zone (id),
    comptage_zone_id      uuid REFERENCES inventaire.comptage_zone (id),
    numero_passage        smallint NOT NULL DEFAULT 1 CHECK (numero_passage BETWEEN 1 AND 3),
    bien_id               uuid REFERENCES patrimoine.bien (id),
    code_scanne           text,
    mode_identification   text NOT NULL CHECK (mode_identification IN ('SCAN', 'SAISIE_MANUELLE', 'RECHERCHE', 'FICHE_PROVISOIRE')),
    localisation_id       uuid NOT NULL REFERENCES referentiel.localisation (id),
    etat_physique_id      uuid REFERENCES referentiel.valeur_referentiel (id),
    observation           text,
    photos                uuid[] NOT NULL DEFAULT '{}',
    position              geography(Point, 4326),
    precision_m           numeric(9,2),
    inventoriste_id       uuid NOT NULL REFERENCES identite.utilisateur (id),
    terminal_id           text NOT NULL,
    lot_synchronisation_id uuid REFERENCES inventaire.lot_synchronisation (id),
    fiche_provisoire_id   uuid,
    constat_annule_id     uuid,
    est_annulation        boolean NOT NULL DEFAULT false,
    recu_le               timestamptz NOT NULL DEFAULT now(),
    cree_par              uuid NOT NULL,
    PRIMARY KEY (id, horodatage_constat),
    CONSTRAINT ck_constat_identification CHECK (bien_id IS NOT NULL OR fiche_provisoire_id IS NOT NULL OR code_scanne IS NOT NULL),
    CONSTRAINT ck_constat_annulation CHECK (est_annulation = (constat_annule_id IS NOT NULL))
) PARTITION BY RANGE (horodatage_constat);

SELECT socle.creer_partition_annuelle('inventaire.constat', 2026);
SELECT socle.creer_partition_annuelle('inventaire.constat', 2027);
CREATE TABLE inventaire.constat_defaut PARTITION OF inventaire.constat DEFAULT;

CREATE INDEX ix_constat_campagne_bien ON inventaire.constat (campagne_id, bien_id);
CREATE INDEX ix_constat_zone ON inventaire.constat (campagne_id, zone_id, numero_passage);
CREATE INDEX ix_constat_lot ON inventaire.constat (lot_synchronisation_id) WHERE lot_synchronisation_id IS NOT NULL;
CREATE INDEX ix_constat_position ON inventaire.constat USING gist (position) WHERE position IS NOT NULL;
CREATE TRIGGER tg_constat_insertion_seule
    BEFORE UPDATE OR DELETE ON inventaire.constat
    FOR EACH ROW EXECUTE FUNCTION socle.tg_interdire_modification();
COMMENT ON TABLE inventaire.constat IS 'Constat de terrain horodaté, en insertion seule (CDC §16, F-INV-02, EF-INV-03, RG-INV-03, RG-T02) : une correction crée un constat d''annulation, jamais une modification. Identifiant UUID généré par le terminal (idempotence de synchronisation, D-07, ENF-MOB-01). Partitionné par année d''horodatage (Q-83). Position PostGIS facultative.';

CREATE TABLE inventaire.fiche_provisoire (
    id                    uuid PRIMARY KEY,
    entite_id             uuid NOT NULL REFERENCES referentiel.entite (id),
    campagne_id           uuid NOT NULL REFERENCES inventaire.campagne (id),
    code_provisoire       text NOT NULL,
    libelle               text NOT NULL,
    categorie_id          uuid REFERENCES referentiel.categorie (id),
    marque                text,
    modele                text,
    numero_serie          text,
    localisation_id       uuid NOT NULL REFERENCES referentiel.localisation (id),
    etat_physique_id      uuid REFERENCES referentiel.valeur_referentiel (id),
    photos                uuid[] NOT NULL DEFAULT '{}',
    statut                text NOT NULL DEFAULT 'A_TRAITER' CHECK (statut IN ('A_TRAITER', 'RATTACHEE', 'REGULARISEE', 'REJETEE')),
    bien_rattache_id      uuid REFERENCES patrimoine.bien (id),
    cree_le               timestamptz NOT NULL DEFAULT now(),
    cree_par              uuid NOT NULL,
    modifie_le            timestamptz,
    modifie_par           uuid,
    version               integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_fiche_provisoire_code UNIQUE (campagne_id, code_provisoire)
);
COMMENT ON TABLE inventaire.fiche_provisoire IS 'Bien trouvé non répertorié saisi sur le terrain (EF-INV-03, US-074, code PROV- de Q-74) ; écart Excédent à régulariser (rattachement ou pièce d''entrée REGULARISATION_INVENTAIRE).';

CREATE TABLE inventaire.conflit_synchronisation (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id          uuid NOT NULL REFERENCES referentiel.entite (id),
    campagne_id        uuid NOT NULL REFERENCES inventaire.campagne (id),
    bien_id            uuid REFERENCES patrimoine.bien (id),
    constat_ids        uuid[] NOT NULL,
    type_conflit       text NOT NULL CHECK (type_conflit IN ('DOUBLE_SCAN', 'LOCALISATIONS_DIFFERENTES', 'COMPTAGES_DIVERGENTS', 'BIEN_SORTI')),
    statut             text NOT NULL DEFAULT 'OUVERT' CHECK (statut IN ('OUVERT', 'ARBITRE')),
    constat_retenu_id  uuid,
    arbitre_par        uuid,
    arbitre_le         timestamptz,
    motif_arbitrage    text,
    cree_le            timestamptz NOT NULL DEFAULT now(),
    cree_par           uuid NOT NULL,
    modifie_le         timestamptz,
    modifie_par        uuid,
    version            integer NOT NULL DEFAULT 0,
    CONSTRAINT ck_conflit_arbitrage CHECK (statut <> 'ARBITRE' OR (arbitre_par IS NOT NULL AND motif_arbitrage IS NOT NULL))
);
COMMENT ON TABLE inventaire.conflit_synchronisation IS 'Conflit de synchronisation ou divergence de double comptage, jamais résolu silencieusement : arbitrage humain (RG-INV-03, RG-INV-04, US-075).';

CREATE TABLE inventaire.resultat_rapprochement (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id          uuid NOT NULL REFERENCES referentiel.entite (id),
    campagne_id        uuid NOT NULL REFERENCES inventaire.campagne (id),
    bien_id            uuid REFERENCES patrimoine.bien (id),
    fiche_provisoire_id uuid REFERENCES inventaire.fiche_provisoire (id),
    resultat           text NOT NULL CHECK (resultat IN ('CONFORME', 'DEPLACE', 'MANQUANT', 'EXCEDENTAIRE', 'CHANGEMENT_ETAT', 'DOUBLON_ETIQUETTE')),
    mention            text,
    localisation_theorique_id uuid,
    localisation_constatee_id uuid,
    constat_retenu_id  uuid,
    execute_le         timestamptz NOT NULL DEFAULT now(),
    cree_par           uuid NOT NULL,
    CONSTRAINT ck_resultat_objet CHECK (bien_id IS NOT NULL OR fiche_provisoire_id IS NOT NULL)
);
CREATE UNIQUE INDEX ux_resultat_bien ON inventaire.resultat_rapprochement (campagne_id, bien_id) WHERE bien_id IS NOT NULL;
COMMENT ON TABLE inventaire.resultat_rapprochement IS 'Résultat du rapprochement théorique / physique par bien (F-INV-04, EF-INV-04, US-077) ; rejouable : recalculé intégralement à chaque exécution.';

CREATE TABLE inventaire.lot_decision_ecart (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id         uuid NOT NULL REFERENCES referentiel.entite (id),
    campagne_id       uuid NOT NULL REFERENCES inventaire.campagne (id),
    numero            text,
    statut            text NOT NULL DEFAULT 'BROUILLON' CHECK (statut IN ('BROUILLON', 'SOUMIS', 'APPROUVE', 'REJETE', 'RENVOYE')),
    instance_circuit_id uuid,
    initie_par        uuid NOT NULL,
    valide_par        uuid,
    valide_le         timestamptz,
    motif_rejet       text,
    cree_le           timestamptz NOT NULL DEFAULT now(),
    cree_par          uuid NOT NULL,
    modifie_le        timestamptz,
    modifie_par       uuid,
    version           integer NOT NULL DEFAULT 0,
    CONSTRAINT ck_lot_decision_sod CHECK (valide_par IS NULL OR valide_par <> initie_par),
    CONSTRAINT ck_lot_decision_approuve CHECK (statut <> 'APPROUVE' OR (numero IS NOT NULL AND valide_par IS NOT NULL)),
    CONSTRAINT ck_lot_decision_rejet CHECK (statut NOT IN ('REJETE', 'RENVOYE') OR motif_rejet IS NOT NULL)
);
CREATE UNIQUE INDEX ux_lot_decision_numero ON inventaire.lot_decision_ecart (entite_id, numero) WHERE numero IS NOT NULL;
COMMENT ON TABLE inventaire.lot_decision_ecart IS 'Lot de décisions d''écart (LRI-) soumis par le gestionnaire et approuvé par le directeur du patrimoine, auteur <> approbateur (Q-73, Q-85, RG-DRT-01, US-078).';

CREATE TABLE inventaire.ecart_inventaire (
    id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id             uuid NOT NULL REFERENCES referentiel.entite (id),
    campagne_id           uuid NOT NULL REFERENCES inventaire.campagne (id),
    type_ecart            text NOT NULL CHECK (type_ecart IN ('DEPLACE', 'MANQUANT', 'EXCEDENTAIRE', 'CHANGEMENT_ETAT', 'DOUBLON_ETIQUETTE')),
    bien_id               uuid REFERENCES patrimoine.bien (id),
    fiche_provisoire_id   uuid REFERENCES inventaire.fiche_provisoire (id),
    valeur_reference      numeric(18,2),
    decision              text CHECK (decision IN ('REGULARISER_LOCALISATION', 'REMIS_EN_PLACE', 'DEJA_REGULARISE',
                                                   'MAJ_ETAT', 'MAJ_ETAT_PROPOSER_REFORME',
                                                   'DECLARER_MANQUANT', 'ECART_JUSTIFIE', 'RETROUVE',
                                                   'REGULARISATION_ENTREE', 'ETIQUETTE_PERDUE', 'BIEN_TIERS', 'BIEN_SORTI_RETROUVE')),
    justification         text,
    impute_agent_id       uuid REFERENCES referentiel.agent (id),
    ecart_apparie_id      uuid REFERENCES inventaire.ecart_inventaire (id),
    statut                text NOT NULL DEFAULT 'OUVERT' CHECK (statut IN ('OUVERT', 'PROPOSE', 'APPROUVE', 'CLOS')),
    lot_decision_id       uuid REFERENCES inventaire.lot_decision_ecart (id),
    piece_regularisation_type text,
    piece_regularisation_id   uuid,
    decide_par            uuid,
    decide_le             timestamptz,
    cree_le               timestamptz NOT NULL DEFAULT now(),
    cree_par              uuid NOT NULL,
    modifie_le            timestamptz,
    modifie_par           uuid,
    version               integer NOT NULL DEFAULT 0,
    CONSTRAINT ck_ecart_objet CHECK (bien_id IS NOT NULL OR fiche_provisoire_id IS NOT NULL),
    CONSTRAINT ck_ecart_decision CHECK (statut = 'OUVERT' OR (decision IS NOT NULL AND justification IS NOT NULL AND decide_par IS NOT NULL)),
    CONSTRAINT ck_ecart_lot CHECK (statut NOT IN ('PROPOSE', 'APPROUVE') OR lot_decision_id IS NOT NULL)
);
CREATE INDEX ix_ecart_lot ON inventaire.ecart_inventaire (lot_decision_id) WHERE lot_decision_id IS NOT NULL;
CREATE UNIQUE INDEX ux_ecart_bien ON inventaire.ecart_inventaire (campagne_id, bien_id, type_ecart) WHERE bien_id IS NOT NULL;
CREATE INDEX ix_ecart_statut ON inventaire.ecart_inventaire (campagne_id, statut);
COMMENT ON TABLE inventaire.ecart_inventaire IS 'Écart d''inventaire à justifier et décider (CDC §16, F-INV-04, EF-INV-05, US-078) ; une décision par écart (RG-INV-05) ; jamais de correction directe du fichier : la régularisation passe par une pièce (RG-CYC-01, Q-72). Bien en stock manquant : écart justifié sans changement de statut (Q-35, Q-71). Décisions approuvées par le directeur du patrimoine (Q-73), valideur <> décideur (RG-DRT-01).';

ALTER TABLE acquisition.piece_entree
    ADD CONSTRAINT fk_piece_entree_ecart FOREIGN KEY (ecart_inventaire_id) REFERENCES inventaire.ecart_inventaire (id);

SELECT socle.attacher_triggers_techniques('inventaire');
