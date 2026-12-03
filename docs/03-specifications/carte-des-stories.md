# Carte des user stories — SIGP

| Champ | Valeur |
|-------|--------|
| Phase | 3 — Spécifications fonctionnelles |
| Version / date | 0.1 — 30/11/2026 |
| Statut | Brouillon — à valider |
| Entrées | Note de cadrage v1.0 ; glossaire, modèle du domaine, règles de gestion v1.0 |

## 0. Conventions

- Identifiant `US-<n°>` ; numérotation par dizaine et par module pour laisser de la place.
- **État de préparation** :
  - `Identifiée` : story listée, non rédigée ;
  - `Rédigée` : story rédigée au gabarit (annexe B), en attente de validation ;
  - `Bloquée` : rédigée mais dépendante d'une question ouverte (DoR non atteinte) ;
  - `Prête` : validée, Definition of Ready respectée.
- Les exigences non fonctionnelles (sécurité, performance, exploitation) ne font pas
  l'objet de stories métier : elles sont couvertes par l'itération 0 (socle) et par les
  phases 4, 6 et 7. Elles apparaissent ici seulement lorsqu'une story les porte
  directement (ex. ENF-ERG-04 recherche globale).
- Personas utilisés dans les critères d'acceptation : **Kouassi** (gestionnaire
  patrimoine), **Traoré** (directeur du patrimoine), **Bamba** (directeur financier),
  **Yao** (détenteur), **Koné** (administrateur fonctionnel), **Diallo** (inventoriste).

## 1. Ordre de production

Phase 3 livrée module par module, dans l'ordre de réalisation (méthode, partie 7) ; chaque
module est soumis à validation avant le suivant.

| Ordre | Module | Fichier | État |
|------:|--------|---------|------|
| 1 | Socle : identité et administration | `module-identite-administration.md` | **Prête** |
| 2 | Référentiel | `module-referentiel.md` | **Prête** (10 stories ; blocages levés par le registre) |
| 3 | Patrimoine et acquisition | `module-patrimoine-acquisition.md` | **Prête** |
| 4 | Mouvements et portail détenteur | `module-mouvement.md` | **Prête** |
| 5 | Comptabilité | `module-comptabilite.md` | **Prête** |
| 6 | Inventaire et application mobile | `module-inventaire.md` | **Prête** |
| 7 | Sortie et réforme | `module-sortie.md` | **Prête** |
| 8 | Workflow, documents, notifications | `module-workflow-documents.md` | **Prête** |
| 9 | Pilotage et reporting | `module-reporting.md` | **Prête** |

> Le module référentiel est rédigé avant le socle car ses stories conditionnent les
> données de tous les autres modules ; le socle (connexion, rôles, audit) suit
> immédiatement et sera réalisé en itération 0.

## 2. Backlog du lot 1

### 2.1 Socle — identité et administration

| ID | Story (En tant que… je veux…) | Exigences | Règles | État |
|----|-------------------------------|-----------|--------|------|
| US-001 | Utilisateur : me connecter par SSO avec double facteur | ENF-SEC-01, ENF-SEC-10 | RG-ADM-02 | **Prête** (Q-17, Q-45 tranchées) |
| US-002 | Administrateur : gérer les comptes utilisateurs (création, suspension, import AD/CSV) | EF-ADM-01 | RG-ADM-01 | **Prête** |
| US-003 | Administrateur fonctionnel : définir profils, droits objet × action et périmètres (dont seuils de montant) | EF-ADM-02, ENF-SEC-02 | RG-T01 | **Prête** (Q-46, Q-32 tranchées) |
| US-004 | Valideur : déléguer temporairement mes droits | EF-ADM-02 | RG-DRT-01 | **Prête** |
| US-005 | Administrateur fonctionnel : paramétrer l'entité (devise, référentiel comptable, plans actifs, type d'organisation) | EF-ADM-04, EF-ENT-01 | RG-T05 | **Prête** |
| US-006 | Auditeur : consulter et exporter la piste d'audit | EF-ADM-05, ENF-SEC-04 | RG-T03, RG-DATA-01 | **Prête** |
| US-007 | Utilisateur multi-entités : choisir l'entité et l'exercice de travail | EF-ENT-01 (§0.3 CDC) | RG-T01 | **Prête** |

### 2.2 Référentiel

| ID | Story | Exigences | Règles | État |
|----|-------|-----------|--------|------|
| US-010 | Administrateur fonctionnel : gérer l'arborescence organisationnelle | EF-REF-03 | RG-ADM-03, RG-T02 | **Prête** |
| US-011 | Administrateur fonctionnel : gérer les localisations et imprimer les QR de local | EF-REF-02 | RG-T02 | **Prête** |
| US-012 | Administrateur fonctionnel : gérer la nomenclature et les paramètres comptables par catégorie | EF-REF-01, EF-REF-06 | RG-BIEN-01, RG-CPT-06, RG-CPT-09 | **Prête** (Q-21, Q-05 : paramètres sans valeur livrée) |
| US-013 | Administrateur fonctionnel : définir des attributs dynamiques par catégorie | EF-REF-05 | RG-T10 | **Prête** |
| US-014 | Gestionnaire : gérer fournisseurs, fabricants, marques et modèles | EF-REF-04 | RG-T02 | **Prête** |
| US-015 | Gestionnaire : enregistrer contrats et garanties rattachés aux biens | EF-REF-04 | — | **Prête** |
| US-016 | Administrateur fonctionnel : gérer les référentiels secondaires, devises et taux | EF-REF-04 (F-ADM-07), EF-ENT-01 | RG-T10, RG-T05 | **Prête** (Q-24 tranchée) |
| US-017 | Gestionnaire : gérer les agents (référentiel du personnel) | EF-REF-03 | RG-ADM-01 | **Prête** |
| US-018 | Administrateur fonctionnel : paramétrer le masque de code et les modèles d'étiquettes | EF-ADM-03 | RG-ADM-04 | **Prête** (maquette d'étiquette non bloquante) |
| US-019 | Administrateur fonctionnel : importer en masse un référentiel (Excel/CSV) | EF-REF-07 | RG-T09 | **Prête** |

### 2.3 Patrimoine et acquisition

| ID | Story | Exigences | Règles | État |
|----|-------|-----------|--------|------|
| US-020 | Gestionnaire : saisir ou importer une commande / un marché | EF-ACQ-02 | — | **Prête** |
| US-021 | Gestionnaire : réceptionner une commande et établir le PV de réception | EF-ACQ-03 | RG-ACQ-02, RG-ACQ-03, RG-BIEN-01, RG-BIEN-07 | **Prête** |
| US-022 | Gestionnaire : enregistrer une entrée hors achat (don, apport, production, transfert entrant, crédit-bail, mise à disposition, régularisation) | EF-ACQ-05 | RG-ACQ-03 | **Prête** |
| US-023 | Gestionnaire : imprimer les étiquettes et confirmer l'étiquetage par scan | EF-ACQ-04 | RG-ADM-04, RG-ACQ-04 | **Prête** |
| US-024 | Gestionnaire : suivre une immobilisation en cours et la mettre en service | EF-ACQ-06 | RG-CPT-06 | **Prête** |
| US-025 | Gestionnaire : décomposer un bien en composants | EF-ACQ-07 | RG-BIEN-05 | **Prête** |
| US-026 | Gestionnaire : joindre les pièces justificatives | EF-ACQ-08 | RG-T11 | **Prête** |
| US-027 | Utilisateur : rechercher et lister les biens (filtres, vues, export) | EF-BIEN-01, ENF-ERG-04 | RG-T08, RG-T01 | **Prête** |
| US-028 | Utilisateur : consulter la fiche bien à onglets | EF-BIEN-02 | — | **Prête** |
| US-029 | Gestionnaire : modifier les données descriptives d'un bien | EF-BIEN-02 | RG-BIEN-04, RG-BIEN-07 | **Prête** |
| US-030 | Gestionnaire : éclater un lot (regroupement de biens en L2) | EF-BIEN-03 | RG-BIEN-06 | **Prête** (éclatement ; regroupement reporté en L2, R-02) |
| US-031 | Gestionnaire : reprendre le patrimoine existant (import à blanc puis définitif) | EF-REF-07, ENF-DON-02 | RG-T09 | **Prête** |

### 2.4 Mouvements et portail détenteur

| ID | Story | Exigences | Règles | État |
|----|-------|-----------|--------|------|
| US-040 | Gestionnaire : affecter des biens (PV de prise en charge) | EF-MVT-01 | RG-MVT-01, RG-BIEN-03, RG-ACQ-04 | **Prête** |
| US-041 | Gestionnaire : transférer des biens (local, service, site, entité) | EF-MVT-02 | RG-MVT-01 à 03 | **Prête** |
| US-042 | Gestionnaire : enregistrer une restitution et délivrer le quitus | EF-MVT-04 | RG-MVT-04 | **Prête** |
| US-043 | Gestionnaire : consulter la fiche détenteur | EF-MVT-05 | — | **Prête** |
| US-044 | Utilisateur : consulter l'historique complet d'un bien | EF-MVT-06 | RG-T02, RG-CYC-01 | **Prête** |
| US-045 | Gestionnaire : constituer un panier par scan et lancer une opération | EF-MVT-07 | RG-T09 | **Prête** |
| US-046 | Gestionnaire : annuler une pièce validée par contre-pièce | EF-MVT-06 | RG-T04 | **Prête** |
| US-047 | Détenteur : consulter mes biens et signer mes PV en attente | EF-PORT-01 | RG-ADM-01 | **Prête** |

### 2.5 Comptabilité

| ID | Story | Exigences | Règles | État |
|----|-------|-----------|--------|------|
| US-050 | DAF : gérer exercices et périodes | EF-CPT-06 | RG-T06 | **Prête** |
| US-051 | Système : créer les plans comptable et fiscal à la mise en service | EF-CPT-01, EF-CPT-02, EF-ENT-02 | RG-CPT-01, RG-CPT-06, RG-CPT-08 | **Prête** |
| US-052 | Gestionnaire : simuler un plan d'amortissement | EF-CPT-01 | RG-CPT-02, RG-CPT-08 | **Prête** |
| US-053 | DAF : lancer un traitement de dotation (simulation puis définitif) | EF-CPT-10 | RG-CPT-05, RG-CPT-09 | **Prête** |
| US-054 | Gestionnaire / DAF : saisir et valider une opération de valorisation | EF-CPT-03 | RG-CPT-07, RG-BIEN-04 | **Prête** |
| US-055 | Gestionnaire : valoriser un bien ancien sans valeur connue | EF-CPT-08 | — | **Prête** |
| US-056 | DAF : paramétrer le schéma comptable | EF-CPT-05 | RG-CPT-09 | **Prête** |
| US-057 | DAF : générer les écritures et les exporter vers l'ERP | EF-CPT-05 | RG-CPT-09 | **Prête** |
| US-058 | DAF : clôturer une période ou un exercice, et rouvrir exceptionnellement | EF-CPT-06 | RG-T06, RG-DATA-01 | **Prête** |
| US-059 | DAF : rapprocher le fichier des immobilisations avec la balance | EF-CPT-09 | — | **Prête** |
| US-060 | DAF : calculer les amortissements dérogatoires | EF-ENT-02 | RG-CPT-04 | **Prête** |

### 2.6 Inventaire

| ID | Story | Exigences | Règles | État |
|----|-------|-----------|--------|------|
| US-070 | Gestionnaire : créer une campagne, ses zones et ses équipes | EF-INV-01 | — | **Prête** |
| US-071 | Directeur du patrimoine : ouvrir la campagne et figer la photographie théorique | EF-INV-01 | RG-INV-01, RG-INV-02 | **Prête** |
| US-072 | Inventoriste : télécharger ma zone pour travailler hors ligne | EF-INV-02, ENF-MOB-01 | RG-INV-03 | **Prête** |
| US-073 | Inventoriste : scanner un local puis les biens et saisir le constat | EF-INV-02, EF-INV-03 | — | **Prête** |
| US-074 | Inventoriste : créer une fiche provisoire pour un bien sans étiquette | EF-INV-03 | — | **Prête** |
| US-075 | Chef d'équipe : synchroniser et arbitrer les conflits ; valider le double comptage | EF-INV-02 | RG-INV-03, RG-INV-04 | **Prête** |
| US-076 | Superviseur : suivre l'avancement en temps réel | EF-INV-07 | — | **Prête** |
| US-077 | Système : rapprocher théorique et physique | EF-INV-04 | RG-INV-01 | **Prête** |
| US-078 | Superviseur : traiter les écarts | EF-INV-05 | RG-INV-05 | **Prête** |
| US-079 | Commission : valider, signer le PV et clôturer la campagne | EF-INV-06 | RG-INV-05 | **Prête** |

### 2.7 Sortie et réforme

| ID | Story | Exigences | Règles | État |
|----|-------|-----------|--------|------|
| US-080 | Gestionnaire : proposer des biens à la sortie | EF-SOR-01 | RG-SOR-01, RG-BIEN-05 | **Prête** |
| US-081 | Commission : examiner, émettre les avis et signer le PV de réforme | EF-SOR-02 | — | **Prête** |
| US-082 | Gestionnaire / DAF : exécuter la sortie et générer les écritures | EF-SOR-03, EF-SOR-04 | RG-SOR-02, RG-SOR-03, RG-CPT-03 | **Prête** |
| US-083 | Détenteur / gestionnaire : déclarer une perte ou un vol | EF-SOR-01 | RG-MVT-04 | **Prête** (biens en stock / en transit : T23 / T24, R-01) |

### 2.8 Workflow, documents, notifications

| ID | Story | Exigences | Règles | État |
|----|-------|-----------|--------|------|
| US-090 | Administrateur fonctionnel : paramétrer un circuit de validation | EF-WKF-01 | RG-DRT-01 | **Prête** |
| US-091 | Valideur : traiter mes tâches (approuver, rejeter, renvoyer, déléguer) | EF-WKF-01 | RG-DRT-01 | **Prête** |
| US-092 | Utilisateur : classer, versionner et rechercher des documents | EF-WKF-02 | RG-T11 | **Prête** |
| US-093 | Administrateur fonctionnel : personnaliser les modèles de documents | EF-WKF-04 | RG-T04, RG-T07 | **Prête** |
| US-094 | Signataire : signer un PV (signature simple ou sur tablette) | EF-WKF-03, EF-MVT-01 | — | **Prête** |
| US-095 | Utilisateur : recevoir les notifications et choisir mes canaux | EF-PIL-04 | — | **Prête** |

### 2.9 Pilotage et reporting

| ID | Story | Exigences | Règles | État |
|----|-------|-----------|--------|------|
| US-100 | Utilisateur : consulter le tableau de bord de mon profil | EF-PIL-01, EF-PIL-02 | RG-T01 | **Prête** |
| US-101 | Utilisateur : produire les états standards (E01–E10, E16, E18) | EF-PIL-06, EF-CPT-07 | RG-T01 | **Prête** |
| US-102 | Utilisateur : construire, enregistrer et planifier un rapport | EF-PIL-03 | RG-T08 | **Prête** |
| US-103 | Administrateur : exporter l'intégralité des données (réversibilité) | ENF-EXP-04 | — | **Prête** |
| US-104 | DAF groupe : consulter les états consolidés multi-sociétés | EF-ENT-01 | — | **Prête** |

## 3. Couverture des exigences Must du lot 1

| Exigence | Stories | | Exigence | Stories |
|----------|---------|-|----------|---------|
| EF-REF-01 | US-012 | | EF-CPT-01 | US-051, US-052 |
| EF-REF-02 | US-011 | | EF-CPT-02 | US-051 |
| EF-REF-03 | US-010, US-017 | | EF-CPT-03 | US-054 |
| EF-REF-04 | US-014, US-015, US-016 | | EF-CPT-04 | US-082 |
| EF-REF-05 | US-013 | | EF-CPT-05 | US-056, US-057 |
| EF-REF-06 | US-012 | | EF-CPT-06 | US-050, US-058 |
| EF-REF-07 | US-019, US-031 | | EF-CPT-07 | US-101 |
| EF-ACQ-02 | US-020 | | EF-CPT-09 | US-059 |
| EF-ACQ-03 | US-021 | | EF-CPT-10 | US-053 |
| EF-ACQ-04 | US-023 | | EF-SOR-01 | US-080, US-083 |
| EF-ACQ-05 | US-022 | | EF-SOR-02 | US-081 |
| EF-ACQ-06 | US-024 | | EF-SOR-03 / 04 | US-082 |
| EF-ACQ-07 | US-025 | | EF-PIL-01 / 02 | US-100 |
| EF-ACQ-08 | US-026 | | EF-PIL-03 | US-102 |
| EF-MVT-01 | US-040, US-094 | | EF-PIL-04 | US-095 |
| EF-MVT-02 | US-041 | | EF-PIL-06 | US-101 |
| EF-MVT-04 | US-042 | | EF-WKF-01 | US-090, US-091 |
| EF-MVT-05 | US-043 | | EF-WKF-02 | US-092 |
| EF-MVT-06 | US-044, US-046 | | EF-WKF-04 | US-093 |
| EF-MVT-07 | US-045 | | EF-ADM-01 | US-002 |
| EF-INV-01 | US-070, US-071 | | EF-ADM-02 | US-003, US-004 |
| EF-INV-02 | US-072, US-073, US-075 | | EF-ADM-03 | US-018 |
| EF-INV-03 | US-073, US-074 | | EF-ADM-04 | US-005 |
| EF-INV-04 | US-077 | | EF-ADM-05 | US-006 |
| EF-INV-05 | US-078 | | EF-BIEN-01 | US-027 |
| EF-INV-06 | US-079 | | EF-BIEN-02 | US-028, US-029 |
| EF-ENT-01 | US-005, US-007, US-104 | | EF-BIEN-03 | US-030 |
| EF-ENT-02 | US-051, US-060 | | EF-PORT-01 | US-047 |

Toutes les exigences fonctionnelles Must du lot 1 sont couvertes par au moins une story.
Exigences Must **reportées en lot 2** par décision Q-07 (stories à écrire avec le lot 2) :
EF-MNT-02, EF-MNT-03, EF-MNT-04, EF-AUTO-01, EF-AUTO-02, EF-IMMO-01.
Exigences Must **non retenues pour le pilote privé** : EF-PUB-01, EF-PUB-02, EF-PUB-03.

## 4. Écrans du lot 1

| Écran | Stories principales |
|-------|---------------------|
| Tableau de bord par profil | US-100 |
| Liste des biens (filtres, vues, export, carte en L2) | US-027 |
| Fiche bien (onglets identification, acquisition, affectation, valorisation, amortissement, documents, historique ; maintenance en L2) | US-028, US-029, US-044 |
| Assistant d'acquisition (commande → réception → étiquetage) | US-020, US-021, US-023 |
| Pièce de mouvement (affectation, transfert, restitution) + panier | US-040 à US-046 |
| Campagne d'inventaire (web) + application mobile | US-070 à US-079 |
| Dossier de sortie et commission | US-080 à US-083 |
| Comptabilité (exercices, traitements, opérations, écritures, clôtures, rapprochement) | US-050 à US-060 |
| Référentiels | US-010 à US-019 |
| Administration (utilisateurs, profils, paramètres, audit, circuits, modèles) | US-001 à US-007, US-090, US-093 |
| Corbeille de tâches et notifications | US-091, US-095 |
| États et générateur de rapports | US-101, US-102 |
| Portail détenteur | US-047 |
