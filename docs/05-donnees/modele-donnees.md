# SIGP — Modèle de données physique (PostgreSQL 16)

| Champ | Valeur |
|-------|--------|
| Projet | SIGP — Système Intégré de Gestion du Patrimoine |
| Pilote | Société privée ivoirienne, SYSCOHADA révisé, devise de tenue XOF |
| Document | Modèle de données physique et stratégie de données |
| Statut | Rédigé — exécuté et validé sur PostgreSQL 16 + PostGIS 3.4 (§12) |
| Scripts | `db/migrations/V001` à `V013` (Flyway, une transaction par fichier) |
| Sources | `registre-des-decisions`, `glossaire`, `modele-domaine.md`, `regles-de-gestion`, `dossier-architecture`, CDC, `docs/03-specifications/module-*.md` |
| Questions ouvertes par ce document | Q-80 à Q-89 (décisions MOE, §11) |

> Principe directeur : **aucune donnée comptable n'est livrée**. Les scripts ne créent ni
> compte, ni seuil, ni coefficient, ni convention, ni schéma comptable. Seules les données
> de référence autorisées sont insérées : transitions de statut (T01 à T22), valeurs
> système (modes d'entrée, modes de sortie, types de pièce, états physiques du CDC),
> devises XOF / EUR / USD.

---

## 1. Conventions

### 1.1 Nommage

| Élément | Convention | Exemple |
|---------|-----------|---------|
| Schéma | un par contexte délimité, en minuscules | `patrimoine`, `comptabilite` |
| Table | nom singulier, `snake_case`, sans accent | `piece_mouvement`, `ligne_amortissement` |
| Clé primaire | `id uuid DEFAULT gen_random_uuid()` | — |
| Clé étrangère | `<objet>_id` ; contrainte `fk_<table>_<objet>` quand elle est ajoutée par `ALTER TABLE` | `bien_id`, `fk_plan_operation` |
| Unicité | `ux_<table>_<colonnes>` (contrainte ou index partiel) | `ux_bien_code` |
| Contrôle | `ck_<table abrégée>_<règle>` | `ck_piece_mvt_sod` |
| Exclusion | `ex_<table>_<règle>` | `ex_affectation_chevauchement` |
| Index | `ix_<table abrégée>_<colonnes>` | `ix_ligne_amort_bien` |
| Trigger | `tg_<table>_<rôle>` | `tg_bien_controle_statut` |
| Énumération | `text` + `CHECK (col IN (...))`, valeurs en MAJUSCULES sans accent | `statut IN ('BROUILLON', 'VALIDEE')` |

### 1.2 Types

| Donnée | Type | Règle |
|--------|------|-------|
| Montant | `numeric(18,2)` | arrondi au nombre de décimales de la devise (`referentiel.devise.decimales`, 0 pour XOF, RG-T05, Q-03) appliqué par l'application |
| Taux, coefficient | `numeric(9,6)` | — |
| Quantité, unités d'œuvre | `integer` (> 0) ou `numeric(18,3)` | quantité > 0 partout |
| Date métier | `date` | date d'effet, d'acquisition, de mise en service |
| Horodatage | `timestamptz` | horodatage serveur (ENF-ARC-06) |
| Énumération | `text` + `CHECK` | jamais de type `ENUM` PostgreSQL (évolution sans verrou) |
| Données variables | `jsonb` + index GIN (`jsonb_path_ops`) | attributs dynamiques (D-04), charges utiles, rapports |
| Recherche | `tsvector` généré + GIN ; `pg_trgm` | configuration `socle.francais_sans_accent` (unaccent + français) |
| Position | `geography(Point, 4326)` (PostGIS) | locaux, constats terrain |
| Empreinte | `char(64)` hexadécimal SHA-256 | fichiers, chaîne d'audit |

### 1.3 Colonnes techniques communes

Toutes les tables métier portent :

| Colonne | Rôle |
|---------|------|
| `id uuid` | clé primaire (UUID v4 ; les constats terrain reçoivent l'UUID généré par le terminal, D-07) |
| `entite_id uuid NOT NULL` | entité juridique propriétaire : clé de cloisonnement RLS (RG-T01, D-11) |
| `cree_le`, `cree_par` | création (horodatage serveur, utilisateur) |
| `modifie_le`, `modifie_par` | dernière modification |
| `version integer` | verrouillage optimiste (ETag / `If-Match`, dossier d'architecture §6.4) |

Le trigger générique `socle.tg_colonnes_techniques` (attaché par
`socle.attacher_triggers_techniques(schéma)` à toute table portant `version` et
`modifie_le`) fige `cree_le` / `cree_par`, renseigne `modifie_le` et incrémente `version` à
chaque mise à jour. `cree_par` et `modifie_par` sont fournis par l'application
(utilisateur authentifié).

Exceptions justifiées : tables en insertion seule (pas de `modifie_*` ni `version`),
tables de plateforme du schéma `identite` (pas d'`entite_id`, Q-80), tables techniques du
socle (outbox, idempotence).

### 1.4 Contexte de session

L'application ouvre chaque transaction par :

```sql
SET LOCAL sigp.entites = '<uuid entité 1>,<uuid entité 2>';  -- entités du périmètre de l'attribution
```

Sans `sigp.entites`, les politiques RLS et les vues de reporting ne renvoient **aucune
ligne** (§8). La variable `sigp.maj_antivirus = 'on'` est réservée au service antivirus
(mise à jour du résultat d'analyse d'une version de document).

### 1.5 Codes d'erreur métier (SQLSTATE personnalisés)

| SQLSTATE | Code métier | Déclencheur |
|----------|-------------|-------------|
| `SG001` | `BIEN_TRANSITION_INTERDITE` | transition de statut absente de `patrimoine.transition_statut`, ou création à un statut non autorisé (`creation_autorisee`) |
| `SG002` | `INSERTION_SEULE` | `UPDATE` / `DELETE` / `TRUNCATE` sur une table en insertion seule |
| `SG003` | `LIGNE_COMPTABILISEE_IMMUABLE` | modification ou suppression d'une ligne d'amortissement ou dérogatoire comptabilisée (RG-DATA-01) |
| `SG004` | `BIEN_SORTI_LECTURE_SEULE` | modification d'un bien `SORTI` (RG-SOR-03) |
| `SG005` | `SUPPRESSION_INTERDITE` | suppression physique d'un bien (RG-T02) |
| `SG006` | `CODE_BIEN_IMMUABLE` | modification du code d'un bien (RG-ADM-04) |
| `SG007` | `ECRITURE_DESEQUILIBREE` | écriture dont Σ débit ≠ Σ crédit en fin de transaction |

Les violations de contraintes standard remontent avec leur SQLSTATE natif (`23505`
unicité, `23514` contrôle, `23P01` exclusion, `23503` clé étrangère) ; l'adaptateur de
persistance les traduit en codes métier à partir du nom de la contrainte.

### 1.6 Extensions

`pgcrypto` (UUID, SHA-256), `btree_gist` (contraintes d'exclusion mixtes), `pg_trgm`
(recherche approchée), `postgis` (positions), `unaccent` (recherche sans accent).

---

## 2. Schémas par contexte délimité

| Schéma | Contexte | Migration | Tables | Rôle |
|--------|----------|-----------|-------:|------|
| `socle` | transverse | V001, V011 | 10 | fonctions communes, numérotation, outbox, idempotence, tâches asynchrones, tables d'import |
| `identite` | identité et administration | V002 | 7 | utilisateurs, profils, droits, périmètres, délégations (tables de plateforme) |
| `referentiel` | référentiels | V003 | 23 | groupe, entités, paramètres, organisation, localisation, nomenclature, tiers, listes de valeurs |
| `patrimoine` | patrimoine | V004 | 15 | bien, cycle de vie, IEC, décomposition / éclatement, étiquettes, historique, incidents |
| `acquisition` | acquisition | V005 | 7 | commandes, PV de réception, pièces d'entrée hors achat |
| `mouvement` | mouvements | V006 | 7 | pièces de mouvement, affectations, localisations, quitus |
| `comptabilite` | amortissements et comptabilité | V007 | 19 | exercices, plans, traitements, lignes, valorisation, schéma comptable, écritures, export |
| `inventaire` | inventaire physique | V008 | 16 | campagnes, zones, équipes, constats, rapprochement, écarts |
| `sortie` | sorties | V009 | 8 | commissions, dossiers, pertes / vols, exécutions, indemnités |
| `workflow` | circuits de validation | V010 | 4 | définitions, étapes, instances, tâches |
| `document` | GED | V010 | 4 | modèles, documents, versions, signatures |
| `notification` | notifications | V010 | 3 | notifications, préférences, règles d'alerte |
| `audit` | piste d'audit | V011 | 5 | journal chaîné, connexions, traitements, échanges |
| `reporting` | restitution | V013 | 0 (+ 10 vues, 1 vue matérialisée) | états E01 à E18 |
| **Total** | | | **128** | + 12 partitions, 10 vues, 1 vue matérialisée |

Les clés étrangères entre schémas pointent toujours vers un schéma créé **avant** ; une
référence vers un schéma créé plus tard est ajoutée par `ALTER TABLE` dans la migration de
ce dernier (ex. `instance_circuit_id`, `document_id` ajoutées en V010).

### Ordre des migrations

| Fichier | Contenu |
|---------|---------|
| `V001__extensions_et_schemas.sql` | extensions, 14 schémas, configuration de recherche, fonctions du socle (colonnes techniques, insertion seule, partitions) |
| `V002__identite.sql` | identité |
| `V003__referentiel.sql` | référentiels, devises XOF / EUR / USD, 52 valeurs système |
| `V004__patrimoine.sql` | patrimoine, transitions T01 à T22, statuts de création autorisés, triggers du bien |
| `V005__acquisition.sql` | acquisition |
| `V006__mouvement.sql` | mouvements (ligne partitionnée) |
| `V007__comptabilite.sql` | comptabilité (ligne d'amortissement partitionnée, triggers d'immuabilité et d'équilibre) |
| `V008__inventaire.sql` | inventaire (constat partitionné) |
| `V009__sortie.sql` | sorties |
| `V010__workflow_document_notification.sql` | circuits, GED, notifications ; clés étrangères différées |
| `V011__audit_outbox_socle.sql` | audit chaîné (partitionné), numérotation, outbox, idempotence, imports |
| `V012__securite_rls_roles.sql` | rôles, propriété, privilèges, politiques RLS |
| `V013__reporting_vues.sql` | vues de restitution, vue matérialisée, réapplication de la sécurité |

---

## 3. Diagrammes entité-association

Les diagrammes ne montrent que les colonnes structurantes ; les colonnes techniques
(§1.3) sont omises.

### 3.1 Identité et référentiels

```mermaid
erDiagram
    GROUPE ||--o{ ENTITE : regroupe
    GROUPE ||--o{ FOURNISSEUR : partage
    GROUPE ||--o{ MARQUE : partage
    MARQUE ||--o{ MODELE : decline
    ENTITE ||--o{ PARAMETRE_ENTITE : "versionne (date d'effet)"
    ENTITE ||--o{ STRUCTURE : organise
    ENTITE ||--o{ LOCALISATION : localise
    ENTITE ||--o{ AGENT : emploie
    ENTITE ||--o{ CATEGORIE : classe
    CATEGORIE ||--o{ CATEGORIE : "parent de"
    CATEGORIE ||--o{ PARAMETRE_COMPTABLE_CATEGORIE : "versionne"
    PARAMETRE_COMPTABLE_CATEGORIE ||--o{ PARAMETRE_PLAN_CATEGORIE : "par type de plan"
    CATEGORIE ||--o{ DEFINITION_ATTRIBUT : definit
    STRUCTURE ||--o{ CENTRE_COUT : porte
    LOCALISATION ||--o{ LOCALISATION : contient
    AGENT ||--o| UTILISATEUR : "compte de"
    UTILISATEUR ||--o{ ATTRIBUTION_PROFIL : recoit
    PROFIL ||--o{ ATTRIBUTION_PROFIL : attribue
    PROFIL ||--o{ PROFIL_PERMISSION : contient
    PERMISSION ||--o{ PROFIL_PERMISSION : compose
    ATTRIBUTION_PROFIL ||--o{ PERIMETRE_ATTRIBUTION : limite
    UTILISATEUR ||--o{ DELEGATION : delegue

    ENTITE {
        uuid id PK
        uuid groupe_id FK
        text code UK
        char devise_tenue FK
    }
    PARAMETRE_ENTITE {
        uuid entite_id FK
        date date_effet
        text convention_prorata "NULL tant que non validé"
        text mode_arrondi "NULL tant que non validé"
        text statut
        uuid valide_par "≠ initie_par"
    }
    CATEGORIE {
        uuid id PK
        uuid parent_id FK
        text niveau "FAMILLE, SOUS_FAMILLE, CATEGORIE"
        text code UK
    }
    PARAMETRE_COMPTABLE_CATEGORIE {
        uuid categorie_id FK
        date date_effet
        numeric seuil_immobilisation
        text compte_immobilisation "classe 2"
        text compte_amortissement "classe 28"
        text statut
    }
    UTILISATEUR {
        uuid id PK
        uuid agent_id FK
        text email UK
        text statut
    }
```

### 3.2 Patrimoine et acquisition

```mermaid
erDiagram
    CATEGORIE ||--o{ BIEN : classe
    BIEN ||--o{ BIEN : "composant de / unité de lot"
    TRANSITION_STATUT ||..o{ BIEN : "contrôle (trigger)"
    CREATION_AUTORISEE ||..o{ BIEN : "contrôle (trigger)"
    IMMOBILISATION_EN_COURS ||--o{ DECOMPTE_IMMOBILISATION_EN_COURS : cumule
    IMMOBILISATION_EN_COURS ||--o{ MISE_EN_SERVICE_IEC : "met en service"
    MISE_EN_SERVICE_IEC ||--o{ LIGNE_MISE_EN_SERVICE_IEC : detaille
    LIGNE_MISE_EN_SERVICE_IEC }o--|| BIEN : cree
    PIECE_PATRIMOINE ||--o{ LIGNE_PIECE_PATRIMOINE : produit
    BIEN ||--o{ EVENEMENT_BIEN : historise
    BIEN ||--o{ GARANTIE : couvre
    BIEN ||--o{ CONTRAT_BIEN : "lié à"
    BIEN ||--o{ IMPRESSION_ETIQUETTE : etiquette
    BIEN ||--o{ INCIDENT : subit
    FOURNISSEUR ||--o{ COMMANDE : recoit
    COMMANDE ||--o{ LIGNE_COMMANDE : contient
    PIECE_ENTREE ||--o{ LIGNE_PIECE_ENTREE : contient
    LIGNE_COMMANDE ||--o{ LIGNE_PIECE_ENTREE : "réceptionnée par"
    LIGNE_PIECE_ENTREE ||--o{ UNITE_LIGNE_ENTREE : "une unité par bien"
    UNITE_LIGNE_ENTREE }o--o| BIEN : cree
    LIGNE_PIECE_ENTREE ||--o{ REPRISE_PLAN_ENTREE : "cumul repris (transfert)"
    PIECE_ENTREE ||--o{ MEMBRE_COMMISSION_RECEPTION : signe

    BIEN {
        uuid id PK
        uuid entite_id FK
        text code_bien "UK (entite_id, code_bien), immuable"
        text statut "jamais saisi : transitions"
        text nature
        text mode_entree
        date date_acquisition
        date date_mise_en_service ">= date_acquisition"
        numeric valeur_origine
        int quantite "> 0"
        jsonb attributs "GIN"
        tsvector recherche "GIN"
    }
    PIECE_ENTREE {
        uuid id PK
        text type_piece "PV_RECEPTION ou PIECE_ENTREE"
        text mode_entree
        text statut
        text numero "sans trou, à la validation"
        uuid valide_par "≠ initie_par"
    }
    TRANSITION_STATUT {
        text code PK "T01 à T22"
        text statut_origine
        text statut_destination
        bool active "L2 inactives"
    }
```

### 3.3 Mouvements

```mermaid
erDiagram
    PIECE_MOUVEMENT ||--o{ LIGNE_MOUVEMENT : contient
    PIECE_MOUVEMENT ||--o| PIECE_MOUVEMENT : "annulée par (ANN-)"
    LIGNE_MOUVEMENT }o--|| BIEN : deplace
    BIEN ||--o{ AFFECTATION : "détenu (daté)"
    BIEN ||--o{ HISTORIQUE_LOCALISATION : "localisé (daté)"
    AGENT ||--o{ AFFECTATION : detient
    LOCALISATION ||--o{ AFFECTATION : heberge
    UTILISATEUR ||--o{ PANIER : constitue
    PANIER ||--o{ LIGNE_PANIER : contient
    AGENT ||--o{ ATTESTATION_NON_DETENTION : obtient

    PIECE_MOUVEMENT {
        uuid id PK
        text type_piece "PPC, BTR, PVD, ANN"
        uuid entite_id
        uuid entite_destination_id "inter-entités"
        text statut
        uuid valide_par "≠ initie_par"
        uuid receptionne_par "≠ initie_par"
    }
    LIGNE_MOUVEMENT {
        uuid id PK
        date date_effet "clé de partition"
        uuid piece_id
        uuid bien_id
    }
    AFFECTATION {
        uuid bien_id
        date date_debut
        date date_fin "EXCLUDE gist sans chevauchement"
    }
```

### 3.4 Comptabilité et amortissements

```mermaid
erDiagram
    EXERCICE ||--o{ PERIODE : decoupe
    EXERCICE ||--o{ EVENEMENT_CLOTURE : trace
    BIEN ||--o{ PLAN_AMORTISSEMENT : "un plan courant par type"
    PLAN_AMORTISSEMENT ||--o| PLAN_AMORTISSEMENT : "version précédente"
    OPERATION_VALORISATION ||--o{ PLAN_AMORTISSEMENT : "crée une version"
    PLAN_AMORTISSEMENT ||--o{ LIGNE_AMORTISSEMENT : echeancier
    TRAITEMENT_DOTATION ||--o{ LIGNE_AMORTISSEMENT : calcule
    TRAITEMENT_DOTATION ||--o| TRAITEMENT_DOTATION : "annule (extourne)"
    TRAITEMENT_DOTATION ||--o{ LIGNE_DEROGATOIRE : calcule
    BIEN ||--o{ RELEVE_UNITE_OEUVRE : mesure
    SCHEMA_COMPTABLE ||--o{ REGLE_SCHEMA_COMPTABLE : "événement x catégorie"
    REGLE_SCHEMA_COMPTABLE ||--o{ LIGNE_REGLE_SCHEMA : "sens, compte, montant"
    SCHEMA_COMPTABLE ||--o{ ECRITURE : "appliqué à"
    ECRITURE ||--o{ LIGNE_ECRITURE : equilibre
    LOT_EXPORT ||--o{ ECRITURE : transmet
    LOT_EXPORT ||--o{ ACCUSE_INTEGRATION : "accusé ERP"
    RAPPROCHEMENT_COMPTABLE ||--o{ LIGNE_RAPPROCHEMENT : "écart par compte"

    PLAN_AMORTISSEMENT {
        uuid bien_id
        text type_plan "COMPTABLE, FISCAL, IFRS"
        int numero_version
        bool courant "unique par (bien, type)"
        text methode
        text convention_prorata "copiée, obligatoire"
        text mode_arrondi "copié, obligatoire"
    }
    LIGNE_AMORTISSEMENT {
        uuid id PK
        date date_fin_periode "clé de partition"
        numeric dotation
        numeric cumul_fin "= cumul_debut + dotation"
        numeric vnc_fin
        text statut "COMPTABILISEE = immuable"
        text type_ligne "DOTATION, REPRISE_INITIALE, REGULARISATION, EXTOURNE"
    }
    TRAITEMENT_DOTATION {
        text type_plan
        text mode "SIMULATION, DEFINITIF"
        daterange periode "EXCLUDE : un définitif par type"
        text cle_idempotence UK
    }
    COEFFICIENT_DEGRESSIF {
        text type_plan
        int duree_min_mois
        int duree_max_mois
        numeric coefficient "LIVRÉE VIDE"
    }
```

### 3.5 Inventaire

```mermaid
erDiagram
    CAMPAGNE ||--o{ PERIMETRE_CAMPAGNE : cible
    CAMPAGNE ||--o{ MEMBRE_COMMISSION : signe
    CAMPAGNE ||--o{ ZONE : decoupe
    ZONE ||--o{ ZONE_LOCALISATION : regroupe
    CAMPAGNE ||--o{ EQUIPE : mobilise
    EQUIPE ||--o{ MEMBRE_EQUIPE : compose
    ZONE ||--o{ COMPTAGE_ZONE : "passage 1, 2, arbitrage"
    EQUIPE ||--o{ COMPTAGE_ZONE : realise
    CAMPAGNE ||--o{ INSTANTANE_THEORIQUE : "figé à l'ouverture"
    CAMPAGNE ||--o{ LOT_SYNCHRONISATION : recoit
    LOT_SYNCHRONISATION ||--o{ CONSTAT : apporte
    CAMPAGNE ||--o{ FICHE_PROVISOIRE : "bien trouvé non répertorié"
    CAMPAGNE ||--o{ CONFLIT_SYNCHRONISATION : arbitre
    CAMPAGNE ||--o{ RESULTAT_RAPPROCHEMENT : "par bien"
    RESULTAT_RAPPROCHEMENT ||--o| ECART_INVENTAIRE : genere
    LOT_DECISION_ECART ||--o{ ECART_INVENTAIRE : approuve
    ECART_INVENTAIRE ||--o| PIECE_ENTREE : "régularisation"

    CONSTAT {
        uuid id PK "UUID du terminal"
        timestamptz horodatage_constat "clé de partition"
        uuid bien_id
        text mode_identification
        bool est_annulation
        uuid constat_annule_id "correction = nouveau constat"
    }
    ECART_INVENTAIRE {
        text type_ecart
        text decision
        text statut "OUVERT, PROPOSE, APPROUVE, CLOS"
    }
```

### 3.6 Sorties

```mermaid
erDiagram
    COMMISSION_REFORME ||--o{ MEMBRE_COMMISSION_REFORME : compose
    COMMISSION_REFORME ||--o{ DOSSIER_SORTIE : examine
    DOSSIER_SORTIE ||--o{ LIGNE_DOSSIER_SORTIE : contient
    LIGNE_DOSSIER_SORTIE }o--|| BIEN : propose
    DECLARATION_PERTE_VOL }o--|| BIEN : declare
    DECLARATION_PERTE_VOL ||--o| DOSSIER_SORTIE : ouvre
    PIECE_MOUVEMENT ||--o| DOSSIER_SORTIE : "transfert sortant (T22)"
    DOSSIER_SORTIE ||--o{ EXECUTION_SORTIE : "exécution partielle ou totale"
    EXECUTION_SORTIE ||--o{ LIGNE_EXECUTION_SORTIE : "par bien et par plan"
    DOSSIER_SORTIE ||--o{ INDEMNITE_ASSURANCE : complete

    DOSSIER_SORTIE {
        text numero "DSO-"
        text nature "REFORME, PERTE_VOL, TRANSFERT_SORTANT"
        text statut
        text numero_pv "PRF-"
        uuid approuve_par "≠ initie_par"
    }
    LIGNE_EXECUTION_SORTIE {
        text type_plan
        numeric vnc_sortie "= brut - cumul - dépréciations"
        numeric prix_cession
        numeric resultat_sortie "généré : prix - VNC"
    }
```

### 3.7 Circuits, documents, notifications

```mermaid
erDiagram
    DEFINITION_CIRCUIT ||--o{ ETAPE_CIRCUIT : ordonne
    DEFINITION_CIRCUIT ||--o{ INSTANCE_CIRCUIT : "version figée"
    INSTANCE_CIRCUIT ||--o{ TACHE : genere
    PROFIL ||--o{ ETAPE_CIRCUIT : valide
    MODELE_DOCUMENT ||--o{ DOCUMENT : genere
    DOCUMENT ||--o{ VERSION_DOCUMENT : "versions immuables"
    VERSION_DOCUMENT ||--o{ SIGNATURE : "empreinte signée"
    UTILISATEUR ||--o{ NOTIFICATION : recoit
    UTILISATEUR ||--o{ PREFERENCE_NOTIFICATION : choisit

    TACHE {
        uuid instance_id
        uuid assigne_a
        uuid traite_par "≠ initiateur"
        text statut
        timestamptz echeance
    }
    VERSION_DOCUMENT {
        text cle_stockage UK
        text type_mime "liste blanche"
        char empreinte_sha256
        text analyse_antivirus
    }
```

### 3.8 Audit et socle

```mermaid
erDiagram
    TETE_CHAINE ||--o{ JOURNAL_AUDIT : "dernière empreinte par entité"
    IMPORT_LOT ||--o{ IMPORT_LIGNE : contient
    IMPORT_LOT ||--o{ IMPORT_BIEN : contient
    IMPORT_LOT ||--o{ IMPORT_BALANCE : contient
    IMPORT_LOT ||--o{ IMPORT_REJET : rejette
    IMPORT_BIEN }o--o| BIEN : cree
    IMPORT_LOT ||--o{ RAPPROCHEMENT_COMPTABLE : controle

    JOURNAL_AUDIT {
        bigint id
        timestamptz horodatage "clé de partition"
        uuid entite_id
        text action
        jsonb valeur_avant
        jsonb valeur_apres
        char hash_precedent
        char hash "SHA-256 chaîné"
    }
    SEQUENCE_NUMEROTATION {
        uuid entite_id
        text type_numero
        text cle_periode
        bigint dernier_numero
    }
    OUTBOX_EVENEMENT {
        uuid id PK
        text type_evenement
        jsonb charge_utile
        timestamptz publie_le
    }
```

---

## 4. Dictionnaire de données

Colonnes techniques (§1.3) omises. « SoD » = séparation des tâches, contrainte
`valide_par <> initie_par` (RG-DRT-01). La colonne « Règles » sert de matrice
table → exigences (complétée par la matrice inverse du §10).

### 4.1 `identite` (V002) — tables de plateforme, hors RLS (Q-80)

| Table | Rôle | Colonnes clés | Contraintes | Règles |
|-------|------|---------------|-------------|--------|
| `utilisateur` | compte de connexion | `agent_id`, `email`, `statut`, `mfa_*`, `signature_document_id` | `agent_id` NOT NULL ; e-mail unique ; suspendu plutôt que supprimé (contrôle applicatif, références d'audit) | RG-ADM-01, RG-ADM-02, RG-T02, Q-26 |
| `profil` | ensemble de droits | `code`, `predefini`, `sensible` | code unique ; aucun profil livré | F-ADM-02, Q-22, US-003 |
| `permission` | droit objet × action | `objet`, `action`, `delegable` | unique (objet, action) ; seul `VALIDER` délégable | F-ADM-02, US-004 |
| `profil_permission` | association n-n | `profil_id`, `permission_id` | PK composite | CDC §16 |
| `attribution_profil` | profil attribué à un utilisateur | `utilisateur_id`, `profil_id`, `seuil_montant`, dates, `statut`, `demande_par`, `approuve_par` | approbateur ≠ demandeur et ≠ bénéficiaire | Q-32, Q-46, RG-DRT-01 |
| `perimetre_attribution` | périmètre d'une attribution | `attribution_id`, `type_element`, `element_id`, `entite_id` | unique | RG-T01, D-11 |
| `delegation` | délégation temporaire des droits VALIDER | `delegant_id`, `delegataire_id`, période | délégant ≠ délégataire ; dates cohérentes | US-004, RG-DRT-01 |

### 4.2 `referentiel` (V003)

| Table | Rôle | Colonnes clés | Contraintes | Règles |
|-------|------|---------------|-------------|--------|
| `devise` | devises ISO et décimales | `code`, `decimales` | **données livrées** : XOF (0), EUR (2), USD (2) | RG-T05, Q-03, Q-24 |
| `groupe` | consolidation, porte les référentiels partagés | `code` | code unique | F-ADM-03, Q-43 |
| `entite` | entité juridique, unité de cloisonnement | `groupe_id`, `code`, `devise_tenue` | code unique | RG-T01, RG-T07, D-11, RG-ADM-04 |
| `parametre_entite` | paramètres versionnés par date d'effet | `date_effet`, `plans_actifs`, `convention_prorata`, `convention_prorata_fiscal`, `mode_arrondi`, `traitement_credit_bail`, `ventilation_analytique`, `journal_immobilisations`, `statut` | une version validée par date ; SoD ; **aucune valeur comptable par défaut** (colonnes NULL) ; plan COMPTABLE toujours actif | RG-REF-01, Q-03, Q-04, Q-42, Q-50, Q-61, Q-64, Q-86 |
| `valeur_referentiel` | listes de valeurs | `type_referentiel`, `code`, `systeme`, `attributs` | `entite_id` NULL = valeur système verrouillée ; **52 valeurs livrées** (10 modes d'entrée, 9 modes de sortie, 5 états physiques, 28 types de pièce) | RG-T10, F-ADM-07, Q-80 |
| `centre_cout` | axe analytique | `structure_id`, `code` | unique par entité | F-ADM-03 |
| `projet` | axe d'affectation | `code`, dates | unique par entité | CDC §4.3 |
| `structure` | arbre organisationnel | `parent_id`, `niveau`, validité | niveau ENTITE sans parent ; dates de validité | F-ADM-03, RG-ADM-03, US-010 |
| `localisation` | arbre géographique | `parent_id`, `niveau`, `site_id`, `identifiant_qr`, `latitude`, `longitude`, `position` (PostGIS, générée) | QR unique, réservé au niveau LOCAL ; index GiST sur la position | F-ADM-04, US-011 |
| `agent` | personnel, détenteur potentiel | `matricule`, `structure_id`, `date_depart` | matricule unique par entité ; index trigramme sur le nom | RG-ADM-01, US-017, Q-26 |
| `categorie` | nomenclature famille > sous-famille > catégorie | `parent_id`, `niveau`, `type_bien`, `nature_defaut`, `type_etiquette` | FAMILLE sans parent, sinon parent obligatoire ; code unique | F-ADM-05, EF-REF-01, US-012, Q-48 |
| `parametre_comptable_categorie` | seuil et comptes d'une catégorie, versionnés | `date_effet`, `seuil_immobilisation`, `compte_immobilisation` (2…), `compte_amortissement` (28…), `compte_dotation`, `compte_depreciation` (29…), `statut` | SoD ; seuil obligatoire pour valider ; **aucune valeur livrée** | RG-REF-01, RG-BIEN-01, RG-CPT-09, Q-21, Q-42, US-012 |
| `parametre_plan_categorie` | méthode et durée par type de plan | `type_plan`, `methode`, `duree_mois`, `unite_oeuvre_id` | unique (paramètre, type de plan) ; durée obligatoire sauf unités d'œuvre / non amortissable | Q-08, Q-21, US-012 |
| `definition_attribut` | attribut dynamique d'une catégorie | `nom_technique`, `type_attribut`, `obligatoire`, `unique_dans_categorie`, `valeurs_possibles` | unique (catégorie, nom technique) | F-ADM-06, EF-REF-05, D-04, US-013 |
| `fournisseur` | tiers partagé au niveau du groupe | `groupe_id`, `identifiant_fiscal`, `raison_sociale` | identifiant fiscal unique par groupe ; trigrammes | Q-43, US-014 |
| `marque` | marque partagée | `groupe_id`, `libelle` | unique par groupe | Q-43 |
| `modele` | modèle d'une marque | `marque_id`, `libelle` | unique par marque | Q-43 |
| `modele_categorie` | catégories admises pour un modèle | `modele_id`, `categorie_id` | unique | US-014 |
| `contrat` | maintenance, assurance, location | `type_contrat`, dates, `montant` | fin ≥ début | F-MNT-04, EF-REF-04, US-015 |
| `taux_change` | taux par date | `devise`, `date_taux`, `taux` | unique (devise, date) ; aucun taux livré | Q-24, EF-ENT-01 |
| `jour_ferie` | calendrier | `date_jour` | unique (entité, date) | F-ADM-07 |
| `masque_code` | masque du code bien | `masque`, `statut` | doit contenir `{SEQ:n}` ; SoD | F-ADM-08, RG-ADM-04, Q-42 |
| `modele_etiquette` | modèle d'étiquette | `cible`, `format`, `logo_document_id` | unique par entité | F-ADM-08, US-018, Q-14 |

### 4.3 `patrimoine` (V004)

| Table | Rôle | Colonnes clés | Contraintes | Règles |
|-------|------|---------------|-------------|--------|
| `transition_statut` | transitions autorisées | `code`, `statut_origine`, `statut_destination`, `evenement`, `lot`, `active` | **données livrées** : T01 à T22 (T07, T08, T09, T10, T14, T16 inactives, L2) | RG-CYC-01, Q-82 |
| `creation_autorisee` | statuts autorisés à la création selon l'origine | `origine_creation`, `statut_initial` | **données livrées** (7 couples) | RG-BIEN-06, Q-10, Q-82 |
| `immobilisation_en_cours` | agrégat IEC | `numero`, `nature`, `cumul_couts_valides`, `montant_mis_en_service`, `statut` | solde ≥ 0 ; non amortie | Q-10, F-ACQ-06, RG-CPT-06, US-024 |
| `decompte_immobilisation_en_cours` | décompte DIC- | `montant`, `statut` | SoD ; numéro unique | US-024, Q-52 |
| `bien` | fiche bien | `code_bien`, `statut`, `nature`, `categorie_id`, `mode_entree`, dates, `valeur_origine`, `quantite`, situation courante (détenteur, structure, local), `attributs` jsonb, `recherche` tsvector | unique (`entite_id`, `code_bien`) ; `date_mise_en_service ≥ date_acquisition` ; `quantite > 0` ; n° de série unique par catégorie ; triggers : transitions (SG001), code immuable (SG006), lecture seule si SORTI (SG004), pas de suppression (SG005) ; GIN sur `attributs` et `recherche`, trigrammes sur libellé et ancien code | RG-ADM-04, RG-BIEN-02, RG-BIEN-03, RG-BIEN-07, RG-CYC-01, RG-SOR-03, RG-T02 |
| `valeur_attribut_unique` | unicité des attributs dynamiques | `definition_attribut_id`, `valeur_normalisee`, `bien_id` | PK (définition, valeur normalisée) | US-013 |
| `contrat_bien` | biens couverts par un contrat | `contrat_id`, `bien_id` | unique | US-015 |
| `garantie` | garantie constructeur | dates | fin ≥ début | F-BIEN-03, US-015 |
| `mise_en_service_iec` | PV de mise en service PMS- | `iec_id`, `montant`, `statut` | SoD | F-ACQ-06, US-024 |
| `ligne_mise_en_service_iec` | répartition vers les biens créés | `bien_id`, `montant` | montant > 0 | US-024 |
| `piece_patrimoine` | décomposition DCP-, éclatement ECL-, correction de fiche | `type_piece`, `bien_id`, `donnees` jsonb, `statut` | SoD ; numéro à la validation | RG-BIEN-06, US-025, US-029, US-030, Q-31 |
| `ligne_piece_patrimoine` | unités / composants issus | `valeur`, `cumuls_par_plan` | valeur ≥ 0 | Q-31 |
| `impression_etiquette` | historique d'impression | `motif`, `reimpression` | réimpression motivée | F-ACQ-04, US-023 |
| `evenement_bien` | historique complet du bien | `type_evenement`, `donnees` | **insertion seule** (SG002) | EF-MVT-06, F-BIEN-06, US-044 |
| `incident` | incident minimal du lot 1 | `origine`, `piece_type`, `piece_id`, `description`, `statut` | — | Q-55, RG-MVT-03 |

### 4.4 `acquisition` (V005)

| Table | Rôle | Colonnes clés | Contraintes | Règles |
|-------|------|---------------|-------------|--------|
| `commande` | commande, marché | `numero`, `fournisseur_id`, `devise`, `taux_change` | unique (entité, fournisseur, numéro) | F-ACQ-02, EF-ACQ-02, US-020 |
| `ligne_commande` | ligne commandée | `quantite_commandee`, `prix_unitaire_ht`, `quantite_acceptee` | quantité commandée > 0 ; accepté ≤ commandé | RG-ACQ-02 |
| `piece_entree` | PV de réception PVR- / pièce d'entrée PEN- | `type_piece`, `mode_entree`, `statut`, `numero`, `numero_ordre_entree`, `localisation_id`, `devise` | `(type_piece = PV_RECEPTION) = (mode_entree = ACHAT)` ; complétude exigée hors brouillon ; SoD ; numéros uniques | F-ACQ-03, F-ACQ-05, RG-ACQ-03, RG-T04, RG-T07, Q-38, US-021, US-022 |
| `ligne_piece_entree` | quantités et valeur d'origine | `quantite_recue`, `quantite_conforme`, `quantite_non_conforme`, `motif_non_conformite`, `valeur_origine` | quantités > 0 et cohérentes ; motif si non conforme | F-ACQ-03, F-BIEN-03, Q-51 |
| `unite_ligne_entree` | unité à créer | `numero_serie`, `bien_cree_id`, `bien_origine_id` | unique par ligne | RG-ACQ-03, RG-BIEN-07, Q-36 |
| `reprise_plan_entree` | cumul repris d'un transfert entrant | `type_plan`, `cumul`, `duree_restante_mois` | cumul ≥ 0 | Q-36, US-022 |
| `membre_commission_reception` | signataires du PV | `utilisateur_id`, `role` | unique | F-ACQ-03 |

### 4.5 `mouvement` (V006)

| Table | Rôle | Colonnes clés | Contraintes | Règles |
|-------|------|---------------|-------------|--------|
| `piece_mouvement` | PPC- / BTR- / PVD- / ANN- | `type_piece`, `statut`, `entite_destination_id`, `piece_annulee_id`, `date_effet` | SoD (valideur et réceptionnaire ≠ initiateur) ; contre-pièce ⇒ `piece_annulee_id` ; numéro sans trou | F-MVT-01 à 04, RG-T04, RG-T07, RG-DRT-01, US-046, Q-80 |
| `ligne_mouvement` | bien d'une pièce | `date_effet`, `piece_id`, `bien_id`, origine, destination, `etat_physique_id` | **partitionnée** ; PK (`id`, `date_effet`) ; unique (pièce, bien, date) | RG-MVT-03, RG-MVT-04, Q-83 |
| `affectation` | détention datée | `bien_id`, `agent_id` / `structure_id`, `localisation_id`, `date_debut`, `date_fin` | **EXCLUDE gist** (`bien_id` =, `daterange` &&) ; une seule affectation ouverte | RG-BIEN-03, F-MVT-01 |
| `historique_localisation` | localisation datée (y compris stock, transit) | `bien_id`, `localisation_id`, dates | EXCLUDE gist | RG-BIEN-03, F-BIEN-04 |
| `panier` | sélection par scan | `utilisateur_id` | temporaire | F-MVT-05, US-045 |
| `ligne_panier` | bien du panier | `bien_id` | suppression physique autorisée | US-045 |
| `attestation_non_detention` | quitus ATT- | `agent_id`, `demande_par`, `signataire_id`, `jeton_verification` | signataire ≠ demandeur | F-MVT-04, RG-MVT-04, US-042 |

### 4.6 `comptabilite` (V007)

| Table | Rôle | Colonnes clés | Contraintes | Règles |
|-------|------|---------------|-------------|--------|
| `exercice` | exercice annuel | `annee`, dates, `statut` | unique (entité, année) ; EXCLUDE sans chevauchement | Q-06, US-050 |
| `periode` | période mensuelle | `numero`, dates, `statut` | EXCLUDE sans chevauchement | Q-06, RG-T06 |
| `evenement_cloture` | clôtures et réouvertures | `type_evenement`, `motif`, `statut` | SoD ; réouverture motivée ; pas de suppression | F-CPT-06, US-058 |
| `coefficient_degressif` | coefficients par tranche de durée | `type_plan`, `duree_min_mois`, `duree_max_mois`, `coefficient`, `date_effet` | SoD ; EXCLUDE sur `int4range` des tranches validées ; **LIVRÉE VIDE** | F-CPT-02, Q-05 |
| `schema_comptable` | version datée du schéma | `code`, `date_effet`, `statut` | SoD ; une version validée par date ; **LIVRÉE VIDE** | F-CPT-05, RG-CPT-09, US-056 |
| `regle_schema_comptable` | règle événement × catégorie / famille | `evenement_comptable` (21 événements du catalogue), `categorie_id`, `sans_ecriture` | unique NULLS NOT DISTINCT (schéma, catégorie, événement) ; **LIVRÉE VIDE** | RG-CPT-09, US-056, Q-52, Q-66 |
| `ligne_regle_schema` | ligne d'écriture d'une règle | `sens`, `variable_compte` ou `compte_fixe`, `montant_source`, `analytique`, `code_tiers`, `gabarit_libelle` | variable XOR compte fixe ; centre fixe ssi analytique FIXE ; **LIVRÉE VIDE** | US-056 |
| `plan_amortissement` | plan versionné par bien et type | `type_plan`, `numero_version`, `courant`, `methode`, `duree_mois`, `coefficient_degressif`, `base_amortissable`, `cumul_initial`, `convention_prorata`, `mode_arrondi` | un seul plan courant par (bien, type) ; convention et arrondi obligatoires sauf non amortissable ; dégressif ⇒ coefficient ; unités d'œuvre ⇒ unité et total | F-CPT-01, F-CPT-02, Q-08, RG-CPT-06, RG-CPT-07, RG-DATA-01 |
| `traitement_dotation` | traitement simulation / définitif | `numero`, `type_plan`, `periodicite`, `mode`, dates, `cle_idempotence`, `traitement_annule_id`, `complementaire`, `biens_exclus` | **EXCLUDE** : un définitif actif par entité, type de plan et période ; clé d'idempotence unique | F-CPT-04, EF-CPT-10, RG-CPT-05, Q-63, Q-84 |
| `ligne_amortissement` | échéance d'un plan | `date_fin_periode`, `plan_id`, `dotation`, `cumul_debut`, `cumul_fin`, `vnc_fin`, `type_ligne`, `statut`, `traitement_id`, `ligne_extournee_id`, `operation_valorisation_id` | **partitionnée** ; `cumul_fin = cumul_debut + dotation` ; extourne négative liée ; trigger **SG003** si COMPTABILISEE ; idempotence (plan, traitement, type, période) | CDC §16, F-CPT-02, RG-DATA-01, Q-62, Q-65, Q-83, Q-84 |
| `releve_unite_oeuvre` | relevés km / heures | `bien_id`, `date_releve`, `unites` | unique (bien, date) | RG-CPT-08 |
| `ligne_derogatoire` | dérogatoire par bien et période | dotations comptable / fiscale, dotation et reprise dérogatoires, cumul | une seule des deux non nulle ; trigger SG003 | RG-CPT-04, EF-ENT-02, US-060 |
| `operation_valorisation` | révision, dépréciation, réévaluation, dépense ultérieure, révision de base, bien ancien | `type_operation`, `types_plan`, `date_effet`, montants, `statut` | SoD ; motif obligatoire ; numéro à la validation | F-CPT-03, RG-CPT-07, RG-BIEN-04, US-054, US-055, Q-65, Q-66 |
| `lot_export` | lot d'écritures vers l'ERP | `numero`, `cle_idempotence`, `statut`, totaux | totaux équilibrés ; clé unique | F-CPT-05, US-057, Q-16 |
| `ecriture` | écriture générée | `evenement_comptable`, `date_comptable`, `periode_id`, `journal`, `source_type`, `source_id`, `schema_id`, `statut` | numéro unique ; correction par extourne | CDC §16, RG-CPT-09, RG-T04, Q-38 |
| `ligne_ecriture` | débit / crédit analytique | `compte`, `debit`, `credit`, `centre_cout_id` | un seul sens ; **insertion seule** ; trigger différé **SG007** (équilibre) | CDC §16 |
| `accuse_integration` | accusé ERP | `resultat`, `cle_idempotence` | unique (lot, clé) | dossier d'architecture §6.4 |
| `rapprochement_comptable` | rapprochement SIGP / balance | `date_arrete`, `import_lot_id`, `statut` | SoD | F-CPT-07, EF-CPT-09, US-059 |
| `ligne_rapprochement` | écart par compte | `solde_sigp`, `solde_balance`, `ecart` (généré) | unique (rapprochement, compte) | F-CPT-07 |

### 4.7 `inventaire` (V008)

| Table | Rôle | Colonnes clés | Contraintes | Règles |
|-------|------|---------------|-------------|--------|
| `campagne` | campagne | `type_campagne`, `mode_comptage`, `mode_mouvements`, `statut`, `cree_par` / `ouvert_par` / `valide_par` | trois personnes distinctes (SoD) ; une entité par campagne | F-INV-01, RG-INV-02, RG-INV-04, RG-DRT-01, Q-70, Q-76, US-079 |
| `perimetre_campagne` | critères de périmètre | `type_element`, `element_id` | unique | F-INV-01 |
| `membre_commission` | commission signataire | `utilisateur_id`, `role` | unique | F-INV-05, EF-INV-06 |
| `zone` | zone de comptage | `code`, `statut` | motif si retirée | F-INV-01 |
| `zone_localisation` | local d'une zone | `localisation_id` | un local dans une seule zone par campagne | F-INV-01 |
| `equipe` | équipe | `code` | unique | F-INV-01 |
| `membre_equipe` | inventoriste | `utilisateur_id`, `chef` | un chef par équipe | US-075 |
| `comptage_zone` | passage d'une équipe | `passage` (1, 2, arbitrage) | unique (zone, passage) | RG-INV-04 |
| `instantane_theorique` | liste théorique figée | `bien_id`, situation théorique | **insertion seule** + trigger TRUNCATE | RG-INV-01, US-077 |
| `lot_synchronisation` | lot remonté par un terminal | `terminal_id`, `cle_idempotence`, compteurs | unique (campagne, terminal, clé) : rejouable sans doublon | D-07, RG-INV-03 |
| `constat` | constat terrain | `horodatage_constat`, `bien_id`, `mode_identification`, `numero_passage`, `position`, `est_annulation`, `constat_annule_id` | **partitionnée** ; **insertion seule** ; UUID du terminal | F-INV-02, EF-INV-03, RG-INV-03, RG-T02, Q-83 |
| `fiche_provisoire` | bien trouvé non répertorié PROV- | `code_provisoire`, description | code unique | EF-INV-03, US-074, Q-74 |
| `conflit_synchronisation` | conflit / divergence à arbitrer | `type_conflit`, `statut`, `arbitre_par` | arbitrage obligatoire | RG-INV-03, RG-INV-04, US-075 |
| `resultat_rapprochement` | résultat par bien | `resultat` (CONFORME, DEPLACE, MANQUANT, EXCEDENTAIRE, CHANGEMENT_ETAT, DOUBLON_ETIQUETTE) | unique (campagne, bien) ; recalculé | F-INV-04, EF-INV-04, US-077 |
| `lot_decision_ecart` | lot de décisions LRI- | `numero`, `statut`, `initie_par`, `valide_par` | SoD | Q-73, Q-85, US-078 |
| `ecart_inventaire` | écart à décider | `type_ecart`, `decision`, `justification`, `statut` | une décision par écart ; justification obligatoire | F-INV-04, EF-INV-05, RG-INV-05, Q-35, Q-71, Q-72, Q-73 |

### 4.8 `sortie` (V009)

| Table | Rôle | Colonnes clés | Contraintes | Règles |
|-------|------|---------------|-------------|--------|
| `commission_reforme` | commission d'une entité | `quorum`, mandat | commission active ⇒ quorum renseigné (aucune valeur livrée) | F-SOR-02, EF-SOR-02, US-081 |
| `membre_commission_reforme` | membres internes ou externes | `utilisateur_id` ou `nom_externe`, `role` | un président, un secrétaire | US-081 |
| `dossier_sortie` | dossier DSO- | `nature`, `origine`, `statut`, `commission_id`, `numero_pv`, `autorite_approbation`, `piece_mouvement_id` | SoD ; réforme ⇒ commission, PV et autorité à l'approbation ; transfert sortant ⇔ pièce de mouvement | F-SOR-01, F-SOR-02, US-080, Q-32, Q-36 |
| `ligne_dossier_sortie` | bien proposé | `motif`, `mode_souhaite`, `statut_bien_avant`, `avis`, `mode_recommande`, `statut_ligne` | un seul dossier actif par bien (index unique partiel) ; avis justifié | RG-SOR-01, RG-BIEN-05, Q-11, Q-34, Q-41 |
| `declaration_perte_vol` | déclaration DPV- | `nature`, constat, `declarant_id`, `qualifie_par`, imputation, plainte, assurance | qualifiant ≠ déclarant ; acceptation ⇒ dossier ; imputation ⇒ agent ; levée motivée | US-083, RG-MVT-04, Q-55, Q-69 |
| `execution_sortie` | exécution EXS- et ordre OSO- | `mode_sortie`, `date_sortie`, acte, tiers, enchères, `prix_global`, `statut` | SoD ; prix obligatoire pour cession / enchères ; tiers selon le mode | F-SOR-03, EF-SOR-04, RG-CPT-03, Q-39, US-082 |
| `ligne_execution_sortie` | aperçu figé par bien et par plan | `type_plan`, `calcul_resultat`, brut, cumul, dépréciations, VNC, reprise dérogatoire, prix, `resultat_sortie` (généré) | VNC = brut − cumul − dépréciations ; unique (exécution, bien, plan) | RG-SOR-02, EF-CPT-04, Q-68, Q-87 |
| `indemnite_assurance` | indemnité d'assurance | `montant`, `date_indemnite`, `reference_assureur`, `statut` | SoD | Q-67, US-083 |

### 4.9 `workflow`, `document`, `notification` (V010)

| Table | Rôle | Colonnes clés | Contraintes | Règles |
|-------|------|---------------|-------------|--------|
| `workflow.definition_circuit` | circuit versionné | `type_objet`, `numero_version`, `conditions` jsonb, `statut` | SoD sur l'approbation | F-WKF-01, EF-WKF-01, D-12, Q-77 |
| `workflow.etape_circuit` | étape | `ordre`, `profil_id`, `seuil_min`, `seuil_max`, délais | unique (circuit, ordre) ; aucun seuil livré | Q-32 |
| `workflow.instance_circuit` | instance pour un objet | `objet_type`, `objet_id`, `circuit_id`, `montant`, `etape_courante`, `statut` | version figée | US-091, Q-77 |
| `workflow.tache` | tâche de corbeille | `profil_id`, `assigne_a`, `initiateur_id`, `traite_par`, `traite_pour`, `delegation_id`, `statut`, `echeance` | traitant ≠ initiateur ; motif si rejet / renvoi | F-WKF-01, RG-DRT-01, US-091 |
| `document.modele_document` | modèle versionné | `code`, `numero_version`, `gabarit` | SoD | F-WKF-03, EF-WKF-04, US-093 |
| `document.document` | métadonnées GED | `objet_type`, `objet_id`, `recherche` tsvector, `verrouille` | GIN plein texte | F-WKF-02, EF-WKF-02, D-08, Q-29 |
| `document.version_document` | version immuable | `cle_stockage`, `type_mime`, `empreinte_sha256`, `analyse_antivirus` | liste blanche MIME ; **insertion seule** sauf antivirus | ENF-PI-01, RG-T11 |
| `document.signature` | signature | signataire, `mode_signature`, `empreinte_signee` | **insertion seule** | F-WKF-04, EF-WKF-03, Q-18, US-094 |
| `notification.notification` | notification | `type_evenement`, `canal`, `statut` | unique (événement, destinataire, canal) | F-WKF-05, EF-PIL-04, US-095 |
| `notification.preference_notification` | abonnement | `type_evenement`, `canal`, `actif` | unique | US-095 |
| `notification.regle_alerte` | règle d'échéance | `type_alerte`, `delais` | aucun délai livré | EF-PIL-04 |

### 4.10 `audit` et `socle` (V011)

| Table | Rôle | Colonnes clés | Contraintes | Règles |
|-------|------|---------------|-------------|--------|
| `audit.journal_audit` | piste d'audit chaînée | `id` (séquence), `horodatage`, `utilisateur_id`, `agit_pour_id`, `action`, `objet_type`, `objet_id`, `valeur_avant`, `valeur_apres`, `motif`, `poste`, `hash_precedent`, `hash` | **partitionnée** ; **insertion seule** (REVOKE + triggers UPDATE / DELETE / TRUNCATE) ; chaîne SHA-256 par entité | F-ADM-10, ENF-SEC-04, RG-T03, RG-DATA-01, ENF-DON-04, Q-81 |
| `audit.tete_chaine` | dernière empreinte par entité | `entite_id`, `dernier_hash` | accès réservé à la fonction de chaînage | Q-81 |
| `audit.journal_connexion` | connexions, échecs, verrouillages | `evenement`, `adresse_ip` | insertion seule | EF-ADM-05, RG-ADM-02 |
| `audit.journal_traitement` | traitements de masse | `reference_id`, `etape` (DEBUT / FIN), `resultat` | insertion seule ; résultat obligatoire sur FIN | EF-ADM-05 |
| `audit.journal_echange` | échanges externes | `sens`, `partenaire`, `operation`, `statut_http` | insertion seule | EF-ADM-05 |
| `socle.sequence_numerotation` | compteurs sans trou | `entite_id`, `type_numero`, `cle_periode`, `dernier_numero` | PK composite ; `socle.prochain_numero()` | RG-T07, RG-ADM-04 |
| `socle.outbox_evenement` | événements à publier | `type_evenement`, `version_schema`, `charge_utile`, `publie_le` | index partiel des non publiés | D-06 |
| `socle.evenement_traite` | idempotence des consommateurs | `evenement_id`, `consommateur` | PK composite | D-06 |
| `socle.cle_idempotence` | en-tête `Idempotency-Key` | `cle`, `empreinte_requete`, `reponse`, `expire_le` | unique | dossier d'architecture §6.4 |
| `socle.tache_asynchrone` | traitements longs 202 | `type_tache`, `statut`, `progression` | — | ENF-PERF-03 |
| `socle.import_lot` | lot d'import | `type_import`, `empreinte_sha256`, `nb_lignes`, `statut`, `valide_comptable_par`, `valide_metier_par` | taille ≤ 50 000 lignes (100 000 pour la reprise) ; un même fichier intégré une fois ; double validation distincte pour la reprise | EF-REF-07, ENF-DON-02, Q-44, Q-88, US-019, US-031 |
| `socle.import_ligne` | ligne brute de référentiel | `numero_ligne`, `donnees` jsonb | unique (lot, ligne) | US-019 |
| `socle.import_bien` | fiche de reprise en transit | ancien code, valeurs, cumul, durée restante, `statut_cible` | unique (lot, ligne) | ENF-DON-02, ENF-ERG-04, Q-53, US-031 |
| `socle.import_balance` | balance importée | `compte`, soldes, `date_arrete` | unique (lot, ligne) | Q-53, EF-CPT-09 |
| `socle.import_rejet` | rejets ligne par ligne | `code_erreur`, `message` | — | EF-REF-07 |

### 4.11 `reporting` (V013)

| Objet | État | Contenu |
|-------|------|---------|
| `mv_cumul_plan` (vue matérialisée, privée) | — | cumul comptabilisé par plan courant ; rafraîchie par `reporting.rafraichir()` |
| `v_registre_biens` | E01, E07, E08 | registre des biens avec situation, catégorie, valeurs, cumul et VNC |
| `v_lignes_amortissement` | E03 | tableau d'amortissement par bien et plan |
| `v_dotations_periode` | E04 | dotations comptabilisées par période, plan, catégorie, centre de coût |
| `v_acquisitions` | E05 | entrées validées |
| `v_sorties` | E06 | sorties et résultats (plan comptable), indemnités à côté |
| `v_ecarts_inventaire` | E09 | écarts valorisés |
| `v_biens_totalement_amortis` | E10 | biens à VNC nulle encore en service |
| `v_patrimoine_financement` | E16 | patrimoine par source de financement |
| `v_piste_audit` | E18 | piste d'audit consultable |
| `v_indicateurs_entite` | tableau de bord | indicateurs par entité |

---

## 5. Historisation

| Mécanisme | Tables | Principe |
|-----------|--------|----------|
| Versionnement par date d'effet | `parametre_entite`, `parametre_comptable_categorie`, `coefficient_degressif`, `schema_comptable`, `masque_code`, `definition_circuit`, `modele_document` | une nouvelle version validée s'applique à partir de sa date d'effet, sans effet rétroactif (RG-REF-01, Q-42) ; l'ancienne passe `REMPLACE` |
| Versions de plan | `plan_amortissement` | toute révision crée une version (`numero_version`, `plan_precedent_id`, `courant`) ; jamais de modification rétroactive (RG-CPT-07) |
| Périodes de validité | `affectation`, `historique_localisation`, `structure`, `delegation` | intervalles `[date_debut, date_fin]` sans chevauchement (EXCLUDE gist) |
| Insertion seule | `evenement_bien`, `constat`, `instantane_theorique`, `ligne_ecriture`, `version_document`, `signature`, `journal_*` | triggers `socle.tg_interdire_modification` (SG002) |
| Immuabilité conditionnelle | `ligne_amortissement`, `ligne_derogatoire` (COMPTABILISEE), pièces validées (RG-T04) | correction par extourne ou contre-pièce, jamais par modification |
| Pas de suppression | `bien` (trigger SG005), `evenement_cloture` (SG002), pièces et utilisateurs (contrôle applicatif, privilèges) | statut `ANNULE` / `SUSPENDU` |
| Piste d'audit | `audit.journal_audit` | avant / après en JSONB, chaînage SHA-256 (§8.4) |

La situation courante du bien (détenteur, structure, local) est **dénormalisée** dans
`patrimoine.bien` pour la performance (RG-BIEN-03) ; la source de vérité historique reste
`mouvement.affectation` et `mouvement.historique_localisation`, mises à jour dans la même
transaction que la validation de la pièce. Les états « à date » (registre au 31/12 N-1)
sont calculés par l'application à partir de ces historiques (Q-89).

---

## 6. Partitionnement

| Table | Clé | Découpage | Volumétrie annuelle estimée (§7) |
|-------|-----|-----------|---------------------------------:|
| `audit.journal_audit` | `horodatage` (timestamptz) | annuel | 5 à 10 M lignes |
| `comptabilite.ligne_amortissement` | `date_fin_periode` (date) | annuel | 6 à 12 M lignes |
| `inventaire.constat` | `horodatage_constat` (timestamptz) | annuel | 0,6 à 1,2 M lignes |
| `mouvement.ligne_mouvement` | `date_effet` (date) | annuel | 0,1 à 0,3 M lignes |

Règles (décision Q-83) :

- partitions livrées : 2026, 2027 et une partition **par défaut** (`<table>_defaut`) qui doit
  rester vide ; une supervision alerte si elle contient des lignes ;
- création des partitions suivantes par `SELECT socle.creer_partition_annuelle('<table>', <année>)`,
  planifiée chaque année avant le 1er octobre pour N+1 (tâche d'exploitation) ; la
  fonction est idempotente ;
- la clé primaire inclut la clé de partition (`PRIMARY KEY (id, <clé>)`) ; aucune clé
  étrangère ne pointe vers une table partitionnée (ex. `ligne_annulee_id`,
  `ligne_extournee_id`, `constat_annule_id` sans FK, cohérence assurée par l'application) ;
- les partitions ne sont accessibles qu'à travers la table mère (privilèges révoqués,
  §8.3) ;
- archivage : une partition de plus de 10 ans (`journal_audit`, ENF-DON-04) peut être
  détachée (`ALTER TABLE … DETACH PARTITION … CONCURRENTLY`) puis exportée ; jamais
  supprimée avant l'échéance légale.

## 7. Volumétrie à 500 000 biens

Hypothèses : 500 000 biens actifs, 1,3 plan par bien en moyenne (plan comptable + plan
fiscal sur une partie des catégories), lignes d'amortissement **mensuelles** (Q-62),
20 % des biens mouvementés par an, un inventaire général annuel en double comptage partiel,
10 000 utilisateurs nommés dont 1 000 simultanés.

| Table | Lignes (an 1) | Croissance annuelle | Taille estimée données + index |
|-------|--------------:|--------------------:|-------------------------------:|
| `patrimoine.bien` | 500 000 | + 5 à 10 % | 1,0 à 1,5 Go (JSONB, tsvector, trigrammes) |
| `patrimoine.evenement_bien` | 2 M | + 1,5 M | 1 Go |
| `comptabilite.plan_amortissement` | 650 000 | + 100 000 versions | 0,3 Go |
| `comptabilite.ligne_amortissement` | 7,8 M | + 7,8 M (12 × 650 000) | 2,5 à 3,5 Go / an |
| `comptabilite.ligne_derogatoire` | 1,8 M | + 1,8 M | 0,4 Go / an |
| `comptabilite.ecriture` + `ligne_ecriture` | 50 000 / 0,5 M | idem | 0,2 Go / an (écritures agrégées par compte, centre de coût et événement, Q-64) |
| `mouvement.ligne_mouvement` | 100 000 à 300 000 | idem | 0,1 Go / an |
| `mouvement.affectation` + `historique_localisation` | 1,0 M | + 0,2 M | 0,4 Go |
| `inventaire.instantane_theorique` | 500 000 par campagne générale | idem | 0,2 Go / campagne |
| `inventaire.constat` | 0,6 à 1,2 M | idem | 0,5 Go / an |
| `audit.journal_audit` | 5 à 10 M | idem | 5 à 10 Go / an (avant / après JSONB) |
| `document.document` + `version_document` | 1 M | + 0,5 M | 0,5 Go (fichiers en stockage objet, hors base) |
| `socle.outbox_evenement` | — | purgé après publication + 30 jours | < 0,5 Go |

Ordre de grandeur : **15 à 25 Go la première année** (reprise incluse), **10 à 15 Go par
an** ensuite, soit 60 à 80 Go à 5 ans hors fichiers. Conséquences :

- le traitement mensuel de dotation insère ~650 000 lignes : insertion par lots
  (`COPY` / `INSERT … SELECT`) dans une seule transaction par traitement, `work_mem`
  augmenté pour la session du worker ;
- les lignes `PREVISIONNELLE` ne sont pas persistées pour toute la durée de vie : seules
  celles de l'exercice en cours le sont, le reste est recalculé à la demande (tableau
  d'amortissement E03) ; sinon la table dépasserait 50 M de lignes ;
- `mv_cumul_plan` évite de sommer 7,8 M de lignes par an dans le registre ;
- l'audit des traitements de masse se fait au niveau du traitement (`journal_traitement`)
  et non ligne à ligne, ce qui contient `journal_audit`.

## 8. Sécurité : rôles, privilèges et RLS

### 8.1 Rôles

| Rôle | Usage | Droits |
|------|-------|--------|
| `sigp_migration` | propriétaire de tous les objets, utilisé par Flyway | DDL ; propriétaire des vues de reporting |
| `sigp_app` | compte de l'application (pool de connexions) | `SELECT, INSERT, UPDATE, DELETE` sur les tables métier ; `SELECT, INSERT` seulement sur `audit` ; aucun accès à `audit.tete_chaine`, aux partitions, aux vues matérialisées ; `SELECT` sur les vues de reporting |
| `sigp_lecture_bi` | outil décisionnel | `SELECT` sur les vues `reporting.*` uniquement |

Les rôles sont `NOLOGIN` ; les comptes de connexion sont créés au déploiement et en
héritent. `socle.transferer_propriete()` rattache les objets à `sigp_migration` ;
`socle.appliquer_securite()` (idempotente) pose privilèges et politiques ; toutes deux sont
rejouées en fin de V012 et V013 et doivent l'être par toute migration future qui crée une
table métier.

### 8.2 Politiques RLS

Politique générique, posée sur chaque table métier portant `entite_id` :

```sql
CREATE POLICY rls_entite ON <table> FOR ALL TO sigp_app
    USING (entite_id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[]))
    WITH CHECK (entite_id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[]));
```

Les politiques visent `sigp_app`. Le propriétaire `sigp_migration` contourne la RLS : il
n'est jamais utilisé par l'application, seulement par Flyway.

Variantes (décision Q-80) :

| Cas | Tables | Politique |
|-----|--------|-----------|
| Entité elle-même | `referentiel.entite` | filtre sur `id` |
| Référentiels partagés du groupe | `groupe`, `fournisseur`, `marque`, `modele` | filtre sur le `groupe_id` des entités du périmètre |
| Valeurs système | `valeur_referentiel` | lecture : `entite_id IS NULL OR entite_id = ANY(...)` ; écriture : entité du périmètre uniquement (une valeur système ne peut être créée par l'application) |
| Pièces inter-entités | `piece_mouvement` (et tables portant `entite_destination_id`) | visible si l'entité émettrice **ou** destinataire est dans le périmètre |
| Audit | `audit.journal_audit`, `audit.journal_traitement` | `SELECT` filtré ; `INSERT WITH CHECK (true)` (événements plate-forme avec entité nil) ; jamais de modification |
| Hors RLS, par décision | `identite.*` (tables de plateforme), `socle.outbox_evenement`, `socle.cle_idempotence`, `socle.tache_asynchrone` (lues par les workers toutes entités confondues), `audit.tete_chaine`, `audit.journal_connexion`, `audit.journal_echange` (réservées à l'administration) | contrôle applicatif ou accès réservé aux fonctions `SECURITY DEFINER` |
| Hors RLS, sans donnée d'entité | `referentiel.devise`, `patrimoine.transition_statut`, `patrimoine.creation_autorisee`, `socle.evenement_traite` | données de référence ou techniques communes |

Bilan : 111 tables sous RLS sur 128.

### 8.3 Reporting et partitions

- Les vues `reporting.v_*` appartiennent à `sigp_migration`, sont déclarées
  `security_barrier` et filtrent **explicitement** sur `sigp.entites` (le propriétaire
  d'une vue contourne la RLS des tables sous-jacentes) (Q-89).
- `reporting.mv_cumul_plan` n'est accessible à aucun rôle applicatif (une vue matérialisée
  ne supporte pas la RLS) ; elle n'est lue qu'à travers les vues filtrées.
- Les partitions n'ont aucun privilège : l'accès direct `comptabilite.ligne_amortissement_2026`
  est refusé, seule la table mère (soumise à la RLS) est accessible.

### 8.4 Chaîne d'audit

Chaque insertion dans `audit.journal_audit` passe par un trigger `SECURITY DEFINER` qui
verrouille la ligne de l'entité dans `audit.tete_chaine` (`SELECT … FOR UPDATE`), calcule
`hash = SHA-256(hash_precedent ‖ champs canoniques)` et met à jour la tête. La fonction
`audit.verifier_chaine(entite, depuis)` recalcule la chaîne et renvoie la première rupture
(test d'altération réussi, §12). Décision Q-81.

## 9. Stratégie de reprise des données (tables `import_*`)

Flux (US-019 pour les référentiels, US-031 pour le patrimoine) :

| Étape | Statut `import_lot` | Contrôles |
|-------|---------------------|-----------|
| 1. Téléversement | `TELEVERSE` | empreinte SHA-256 du fichier ; refus si le même fichier est déjà intégré ou en cours (index unique) ; taille ≤ 50 000 lignes, 100 000 pour `BIEN_REPRISE` (Q-44) |
| 2. Contrôle | `CONTROLE` | chargement dans `import_ligne` / `import_bien` / `import_balance` ; rejets ligne par ligne dans `import_rejet` (format, référentiels inconnus, doublons d'ancien code ou de n° de série, cumul > valeur d'origine, dates) |
| 3. Simulation | `CONTROLE` (`mode = SIMULATION`) | import à blanc : calcul des totaux de contrôle (`totaux_controle` : nombre de biens, Σ valeur d'origine, Σ cumul repris par compte d'immobilisation) |
| 4. Rapprochement | — | `comptabilite.rapprochement_comptable` entre les totaux simulés et `import_balance` ; écarts justifiés (Q-53) |
| 5. Double validation | `EN_VALIDATION` → `VALIDE` | reprise du patrimoine : validation **comptable** (DAF) et **métier** (directeur du patrimoine) par deux personnes distinctes de l'initiateur (contrainte `ck_import_double_validation`, Q-88) |
| 6. Intégration | `INTEGRE` | une transaction : création des biens (`origine_creation = REPRISE_INITIALE`, statut `EN_SERVICE` ou `EN_STOCK`), plans avec `cumul_initial`, lignes `REPRISE_INITIALE`, affectations ; codes générés par le masque, ancien code conservé et recherchable (ENF-ERG-04) ; **aucune écriture** (Q-53) |
| 7. Purge | — | les tables `import_*` d'un lot intégré sont purgées après 90 jours ; `import_lot` et le fichier (GED) sont conservés |

La reprise est rejouable : un lot rejeté ou annulé libère l'empreinte ; un lot intégré ne
peut pas être réintégré.

## 10. Matrice exigences → tables (vue inverse)

| Exigence / règle | Tables principales |
|------------------|--------------------|
| RG-T01, D-11 (cloisonnement) | toutes les tables (`entite_id` + RLS), `identite.perimetre_attribution` |
| RG-T02 (pas de suppression) | `patrimoine.bien`, `comptabilite.evenement_cloture`, tables en insertion seule |
| RG-T03, ENF-SEC-04 (audit) | `audit.journal_audit`, `audit.tete_chaine` |
| RG-T04 (pièce validée verrouillée) | `acquisition.piece_entree`, `mouvement.piece_mouvement`, `patrimoine.piece_patrimoine`, `comptabilite.ecriture` |
| RG-T05 (arrondi) | `referentiel.devise`, `referentiel.parametre_entite`, `comptabilite.plan_amortissement` |
| RG-T06 (période clôturée) | `comptabilite.periode`, `comptabilite.exercice` |
| RG-T07 (numérotation sans trou) | `socle.sequence_numerotation` |
| RG-T10 (listes paramétrables) | `referentiel.valeur_referentiel` |
| RG-CYC-01 (transitions) | `patrimoine.transition_statut`, `patrimoine.creation_autorisee`, `patrimoine.bien` |
| RG-ADM-04 (code bien) | `patrimoine.bien`, `referentiel.masque_code`, `socle.sequence_numerotation` |
| RG-BIEN-01 (seuil) | `referentiel.parametre_comptable_categorie` |
| RG-BIEN-02 (dates) | `patrimoine.bien` |
| RG-BIEN-03 (une affectation à la fois) | `mouvement.affectation`, `mouvement.historique_localisation` |
| RG-BIEN-06 (éclatement de lot) | `patrimoine.piece_patrimoine`, `patrimoine.ligne_piece_patrimoine` |
| RG-ACQ-02, RG-ACQ-03 | `acquisition.ligne_commande`, `acquisition.piece_entree`, `acquisition.unite_ligne_entree` |
| RG-MVT-03, RG-MVT-04 | `mouvement.ligne_mouvement`, `patrimoine.incident`, `mouvement.attestation_non_detention`, `sortie.declaration_perte_vol` |
| RG-CPT-02 à 09 | `comptabilite.*` (plans, traitements, lignes, dérogatoire, valorisation, schéma) |
| RG-DATA-01 (pas de modification rétroactive) | `comptabilite.ligne_amortissement`, `comptabilite.ligne_derogatoire`, `comptabilite.plan_amortissement`, `audit.journal_audit` |
| RG-INV-01 à 05 | `inventaire.instantane_theorique`, `inventaire.constat`, `inventaire.comptage_zone`, `inventaire.conflit_synchronisation`, `inventaire.ecart_inventaire` |
| RG-SOR-01 à 03 | `sortie.ligne_dossier_sortie`, `sortie.ligne_execution_sortie`, `patrimoine.bien` |
| RG-DRT-01 (SoD) | toutes les tables à `valide_par` / `approuve_par` / `qualifie_par`, `workflow.tache`, `inventaire.campagne` |
| EF-REF-07, ENF-DON-02 (imports, reprise) | `socle.import_*`, `comptabilite.rapprochement_comptable` |
| EF-CPT-09 (rapprochement) | `comptabilite.rapprochement_comptable`, `comptabilite.ligne_rapprochement`, `socle.import_balance` |
| EF-WKF-01 à 04 | `workflow.*`, `document.*` |
| EF-PIL-04 (alertes) | `notification.*` |
| D-06 (outbox) | `socle.outbox_evenement`, `socle.evenement_traite` |
| D-07 (synchronisation hors ligne) | `inventaire.lot_synchronisation`, `inventaire.constat` |
| D-08 (stockage objet) | `document.version_document` |
| États E01 à E18 | `reporting.*` |

## 11. Questions et décisions MOE (Q-80 à Q-89)

| N° | Question | Décision MOE | Effet dans le modèle |
|----|----------|--------------|----------------------|
| Q-80 | Quel est le périmètre exact de la RLS : valeurs système communes, référentiels partagés au niveau du groupe (Q-43), pièces inter-entités, tables de plateforme ? | RLS sur toute table portant `entite_id` ; valeurs système à `entite_id` NULL lisibles par tous, non modifiables ; référentiels partagés filtrés par le groupe ; pièces inter-entités visibles des deux entités ; tables `identite` et techniques hors RLS, protégées par l'application et les privilèges | §8.2 ; V002, V003, V006, V012 |
| Q-81 | Comment garantir l'inaltérabilité de la piste d'audit sous concurrence ? | Chaînage SHA-256 **par entité**, tête de chaîne verrouillée par `FOR UPDATE` dans un trigger `SECURITY DEFINER` ; fonction de vérification | `audit.tete_chaine`, `audit.verifier_chaine` |
| Q-82 | Comment traduire en base la transition T22 proposée par Q-47 et les statuts de création ? | T22 `EN_TRANSIT → SORTI` (événement `TRANSFERT_SORTANT`) ajoutée ; table `creation_autorisee` pour les statuts initiaux par origine | `patrimoine.transition_statut`, `patrimoine.creation_autorisee` |
| Q-83 | Quelles tables partitionner, et comment gérer les références vers elles ? | 4 tables partitionnées par an (§6) ; la PK inclut la clé ; pas de FK vers une table partitionnée ; partitions accessibles via la mère seulement | §6 |
| Q-84 | Comment annuler un traitement de dotation définitif sans supprimer de lignes ? | Nouveau traitement lié (`traitement_annule_id`) produisant des lignes `EXTOURNE` négatives ; le traitement initial passe `ANNULE` ; l'exclusion RG-CPT-05 ne porte que sur les traitements actifs | `comptabilite.traitement_dotation`, `ligne_amortissement` |
| Q-85 | Comment matérialiser l'approbation groupée des écarts d'inventaire et l'avancement par zone ? | Table `lot_decision_ecart` (LRI-) avec SoD ; statuts de zone `A_COMPTER → EN_COMPTAGE → COMPTEE → VALIDEE` ou `RETIREE` | `inventaire.lot_decision_ecart`, `inventaire.zone` |
| Q-86 | Les paramètres comptables d'entité ont-ils une valeur par défaut ? | Non : colonnes NULL, version validée par la DAF obligatoire ; le traitement de dotation et la création de plan sont bloqués tant que convention et arrondi ne sont pas validés | `referentiel.parametre_entite`, `ck_plan_parametres` |
| Q-87 | Comment stocker l'aperçu figé d'une exécution de sortie (« par bien et par plan ») et les sorties sans résultat ? | Une ligne par bien **et par type de plan** ; `calcul_resultat = false` pour `TRANSFERT_SORTANT` et `RESTITUTION` (résultat NULL, exclu de E06) ; indemnité d'assurance dans une table distincte, sans effet sur le résultat (Q-67) | `sortie.ligne_execution_sortie`, `sortie.indemnite_assurance`, `reporting.v_sorties` |
| Q-88 | Quelles garanties pour la reprise initiale ? | Double validation comptable + métier par deux personnes distinctes de l'initiateur ; tailles maximales (Q-44) ; empreinte de fichier unique ; aucune écriture (Q-53) | `socle.import_lot` |
| Q-89 | Comment concilier reporting, RLS et performance ? | Vues propriétaires filtrées explicitement, `security_barrier` ; vues matérialisées privées rafraîchies par `reporting.rafraichir()` ; états « à date » calculés par l'application | `reporting.*` |

## 12. Validation d'exécution

Exécution réelle des scripts V001 à V013 sur une base vierge (conteneur
`postgis/postgis:16-3.4`), chaque fichier en une transaction (`--single-transaction`,
`ON_ERROR_STOP`), puis suppression du conteneur. **Résultat : réussie.**

| Contrôle | Résultat |
|----------|----------|
| Application des 13 migrations | sans erreur |
| Objets créés | 128 tables, 12 partitions, 10 vues, 1 vue matérialisée, 111 tables sous RLS, toutes commentées, propriétaire `sigp_migration` |
| Données livrées | 3 devises, 52 valeurs système, 22 transitions ; 0 coefficient, 0 schéma comptable, 0 règle, 0 paramètre comptable |
| Transitions | transition interdite → SG001 |
| Bien | code modifié → SG006 ; suppression → SG005 ; doublon de code → 23505 ; mise en service < acquisition → 23514 ; quantité ≤ 0 → 23514 |
| Affectation | chevauchement → 23P01 |
| SoD | valideur = initiateur → 23514 (pièces, dossiers, déclarations) |
| Partitions | routage 2026, 2027, défaut ; accès direct à une partition refusé |
| Plans | plan sans convention / arrondi refusé ; ligne comptabilisée modifiée ou supprimée → SG003 |
| Traitements | second définitif même type de plan et période → 23P01 ; comptable + fiscal sur la même période acceptés ; clé d'idempotence réutilisée → 23505 |
| Schéma comptable | compte hors classe 2 / 28 → 23514 ; variable et compte fixe simultanés → 23514 ; règle en double → 23505 |
| Sorties | commission sans quorum, PV approuvé sans numéro ni autorité, transfert sans pièce, cession sans prix, VNC incohérente → 23514 ; bien déjà engagé → 23505 ; résultat = prix − VNC vérifié |
| Numérotation | séquence 1, 2 puis 1 sur une nouvelle clé de période |
| Audit | chaîne intacte vérifiée ; altération détectée ; UPDATE / DELETE / TRUNCATE → SG002 |
| RLS | sans contexte : 0 ligne ; filtrage par entité ; écriture vers une autre entité refusée ; création de valeur système refusée à `sigp_app` ; `sigp_lecture_bi` limité au reporting |

## 13. Incohérences relevées dans les sources

| Sujet | Constat | Traitement dans le modèle |
|-------|---------|---------------------------|
| Bien `EN_TRANSIT` non reçu, bien `EN_STOCK` manquant | Aucune transition vers `MANQUANT` depuis `EN_TRANSIT` ni `EN_STOCK` (Q-47, Q-54, Q-71) ; la sortie est bloquée (Q-69, ouverte) | Non ajoutée : `transition_statut` est une table de données, l'ajout se fera par migration après décision MOA |
| Approbation des écarts d'inventaire | Le modèle du domaine et le CDC divergent sur l'approbateur (Q-73) | Approbation par le directeur du patrimoine via `lot_decision_ecart`, SoD |
| Numérotation des questions | Q-42 à Q-46 du registre et des spécifications portent des sujets différents selon les documents | Le modèle cite la numérotation de la spécification de module concernée |
| Rôle « responsable logistique » | Cité par F-MVT-02 / T20 / T21, absent de la matrice CDC §15 (Q-56) | Aucun rôle codé en base ; étape de circuit paramétrable |
| Incident L2 requis en L1 | RG-MVT-03 (L1) exige un incident relevant de la maintenance (L2) (Q-55) | Table `patrimoine.incident` minimale en L1 |
| Codes de mode de sortie | `VENTE_ENCHERES` (première version du modèle) contre `ENCHERES` (`module-sortie.md` §0.5) | Aligné sur `ENCHERES` |
| Comptes de la catégorie | Le schéma comptable utilise des variables résolues sur la catégorie (US-056) alors que la catégorie ne portait pas de compte dans la première version du modèle | Comptes ajoutés à `parametre_comptable_categorie` (versionnés, validés par la DAF, aucune valeur livrée) |
| SKILL partie 4 | Gabarit générique adapté : le CDC et les spécifications prévalent en cas d'écart | — |
