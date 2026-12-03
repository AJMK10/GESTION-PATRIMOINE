-- =============================================================================
-- SIGP — V002 : contexte identite (utilisateurs, profils, droits, périmètres, délégations)
-- Exigences : EF-ADM-01, EF-ADM-02, ENF-SEC-01/02/03/10 ; règles RG-ADM-01, RG-ADM-02, RG-DRT-01
-- Les clés étrangères vers referentiel (agent, entité) sont ajoutées en V003, après
-- la création des tables cibles.
-- Décision Q-80 : tables de plateforme, hors RLS (résolution de la session).
-- =============================================================================

CREATE TABLE identite.utilisateur (
    id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    agent_id                uuid NOT NULL,
    entite_rattachement_id  uuid NOT NULL,
    identifiant_externe     text,
    email                   text NOT NULL,
    telephone               text,
    date_expiration         date,
    signature_document_id   uuid,
    mfa_force               boolean NOT NULL DEFAULT false,
    statut                  text NOT NULL DEFAULT 'ACTIF'
                            CHECK (statut IN ('ACTIF', 'SUSPENDU', 'VERROUILLE', 'EXPIRE')),
    motif_statut            text,
    nb_echecs_connexion     integer NOT NULL DEFAULT 0 CHECK (nb_echecs_connexion >= 0),
    derniere_connexion_le   timestamptz,
    derniere_entite_id      uuid,
    dernier_exercice        integer,
    anonymise_le            timestamptz,
    cree_le                 timestamptz NOT NULL DEFAULT now(),
    cree_par                uuid NOT NULL,
    modifie_le              timestamptz,
    modifie_par             uuid,
    version                 integer NOT NULL DEFAULT 0,
    CONSTRAINT ck_utilisateur_email CHECK (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$')
);
CREATE UNIQUE INDEX ux_utilisateur_email ON identite.utilisateur (lower(email));
CREATE UNIQUE INDEX ux_utilisateur_identifiant_externe ON identite.utilisateur (identifiant_externe) WHERE identifiant_externe IS NOT NULL;
CREATE UNIQUE INDEX ux_utilisateur_agent ON identite.utilisateur (agent_id);
CREATE INDEX ix_utilisateur_entite ON identite.utilisateur (entite_rattachement_id);

COMMENT ON TABLE identite.utilisateur IS 'Compte de connexion rattaché obligatoirement à un agent (RG-ADM-01, code AGENT_OBLIGATOIRE). Jamais supprimé : suspendu (RG-T02). E-mail unique sur la plateforme. Verrouillage RG-ADM-02. Anonymisation Q-26.';
COMMENT ON COLUMN identite.utilisateur.identifiant_externe IS 'Sujet (sub) du fournisseur d''identité Keycloak fédéré AD (D-05).';
COMMENT ON COLUMN identite.utilisateur.mfa_force IS 'Double facteur forcé (F-ADM-01) ; vrai d''office pour les profils sensibles (US-001).';

CREATE TABLE identite.profil (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code              text NOT NULL,
    libelle           text NOT NULL,
    description       text,
    predefini         boolean NOT NULL DEFAULT false,
    sensible          boolean NOT NULL DEFAULT false,
    administration_systeme boolean NOT NULL DEFAULT false,
    profil_source_id  uuid REFERENCES identite.profil (id),
    actif             boolean NOT NULL DEFAULT true,
    cree_le           timestamptz NOT NULL DEFAULT now(),
    cree_par          uuid NOT NULL,
    modifie_le        timestamptz,
    modifie_par       uuid,
    version           integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_profil_code UNIQUE (code)
);
COMMENT ON TABLE identite.profil IS 'Profil = ensemble de droits objet x action (F-ADM-02, US-003). Profils prédéfinis CDC §15 + administrateur fonctionnel (Q-22), dupliquables non modifiables. Aucun profil livré par migration.';
COMMENT ON COLUMN identite.profil.administration_systeme IS 'Profil administrateur système : aucune écriture métier, cumul interdit avec un profil métier en écriture (Q-23).';

CREATE TABLE identite.permission (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    objet       text NOT NULL,
    action      text NOT NULL CHECK (action IN ('CONSULTER', 'CREER', 'MODIFIER', 'VALIDER', 'ANNULER',
                                                 'EXPORTER', 'IMPRIMER', 'ADMINISTRER', 'SIGNER')),
    libelle     text NOT NULL,
    delegable   boolean GENERATED ALWAYS AS (action = 'VALIDER') STORED,
    cree_le     timestamptz NOT NULL DEFAULT now(),
    cree_par    uuid NOT NULL,
    modifie_le  timestamptz,
    modifie_par uuid,
    version     integer NOT NULL DEFAULT 0,
    CONSTRAINT ux_permission UNIQUE (objet, action)
);
COMMENT ON TABLE identite.permission IS 'Droit élémentaire objet x action (F-ADM-02). Seuls les droits VALIDER sont délégables (US-004).';

CREATE TABLE identite.profil_permission (
    profil_id      uuid NOT NULL REFERENCES identite.profil (id),
    permission_id  uuid NOT NULL REFERENCES identite.permission (id),
    cree_le        timestamptz NOT NULL DEFAULT now(),
    cree_par       uuid NOT NULL,
    PRIMARY KEY (profil_id, permission_id)
);
COMMENT ON TABLE identite.profil_permission IS 'Association n-n profil / permission (CDC §16).';

CREATE TABLE identite.attribution_profil (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    utilisateur_id   uuid NOT NULL REFERENCES identite.utilisateur (id),
    profil_id        uuid NOT NULL REFERENCES identite.profil (id),
    seuil_montant    numeric(18,2) CHECK (seuil_montant IS NULL OR seuil_montant >= 0),
    date_debut       date NOT NULL DEFAULT current_date,
    date_fin         date,
    statut           text NOT NULL DEFAULT 'EN_ATTENTE_APPROBATION'
                     CHECK (statut IN ('EN_ATTENTE_APPROBATION', 'ACTIVE', 'REFUSEE', 'RETIREE')),
    demande_par      uuid NOT NULL,
    approuve_par     uuid,
    approuve_le      timestamptz,
    motif            text,
    cree_le          timestamptz NOT NULL DEFAULT now(),
    cree_par         uuid NOT NULL,
    modifie_le       timestamptz,
    modifie_par      uuid,
    version          integer NOT NULL DEFAULT 0,
    CONSTRAINT ck_attribution_dates CHECK (date_fin IS NULL OR date_fin >= date_debut),
    CONSTRAINT ck_attribution_approbateur CHECK (approuve_par IS NULL OR approuve_par <> demande_par),
    CONSTRAINT ck_attribution_pas_auto_approbation CHECK (approuve_par IS NULL OR approuve_par <> utilisateur_id)
);
CREATE INDEX ix_attribution_utilisateur ON identite.attribution_profil (utilisateur_id) WHERE statut = 'ACTIVE';
COMMENT ON TABLE identite.attribution_profil IS 'Attribution d''un profil à un utilisateur, avec seuil de montant du droit VALIDER (F-ADM-02, Q-32). Profil sensible : approbation par une seconde personne (Q-46, RG-DRT-01).';
COMMENT ON COLUMN identite.attribution_profil.seuil_montant IS 'Seuil de validation en devise de tenue ; montant de référence = VNC, ou valeur d''origine si non amorti (Q-32). Aucune valeur livrée.';

CREATE TABLE identite.perimetre_attribution (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    attribution_id   uuid NOT NULL REFERENCES identite.attribution_profil (id),
    type_element     text NOT NULL CHECK (type_element IN ('ENTITE', 'SITE', 'STRUCTURE', 'CATEGORIE')),
    element_id       uuid NOT NULL,
    entite_id        uuid NOT NULL,
    cree_le          timestamptz NOT NULL DEFAULT now(),
    cree_par         uuid NOT NULL,
    CONSTRAINT ux_perimetre_attribution UNIQUE (attribution_id, type_element, element_id)
);
CREATE INDEX ix_perimetre_entite ON identite.perimetre_attribution (entite_id);
COMMENT ON TABLE identite.perimetre_attribution IS 'Périmètre d''une attribution : entités, sites, structures, catégories (RG-T01, F-ADM-02). La liste des entités alimente la variable de session sigp.entites utilisée par la RLS (D-11).';

CREATE TABLE identite.delegation (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    delegant_id       uuid NOT NULL REFERENCES identite.utilisateur (id),
    delegataire_id    uuid NOT NULL REFERENCES identite.utilisateur (id),
    profil_id         uuid REFERENCES identite.profil (id),
    date_debut        timestamptz NOT NULL,
    date_fin          timestamptz NOT NULL,
    motif             text NOT NULL,
    statut            text NOT NULL DEFAULT 'ACTIVE' CHECK (statut IN ('ACTIVE', 'TERMINEE', 'REVOQUEE')),
    creee_pour_absent boolean NOT NULL DEFAULT false,
    cree_le           timestamptz NOT NULL DEFAULT now(),
    cree_par          uuid NOT NULL,
    modifie_le        timestamptz,
    modifie_par       uuid,
    version           integer NOT NULL DEFAULT 0,
    CONSTRAINT ck_delegation_personnes CHECK (delegant_id <> delegataire_id),
    CONSTRAINT ck_delegation_dates CHECK (date_fin > date_debut)
);
CREATE INDEX ix_delegation_delegataire ON identite.delegation (delegataire_id, date_debut, date_fin) WHERE statut = 'ACTIVE';
COMMENT ON TABLE identite.delegation IS 'Délégation temporaire et tracée des droits VALIDER (F-ADM-02, US-004). Ne contourne jamais RG-DRT-01 : le contrôle valideur <> initiateur porte sur la personne qui agit.';

SELECT socle.attacher_triggers_techniques('identite');
