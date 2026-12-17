# Note de cadrage — SIGP

| Champ | Valeur |
|-------|--------|
| Projet | Système Intégré de Gestion du Patrimoine (SIGP) |
| Maître d'ouvrage | **À CONFIRMER** (« À compléter » dans le CDC §1) |
| AMOA | **À CONFIRMER** |
| Maître d'œuvre | Prestataire retenu à l'issue de la consultation |
| Document source | Cahier des charges fonctionnel et technique (CCFT) v1.0 du 20/10/2026 — ci-après « CDC » |
| Version / date | 1.0 — 30/11/2026 |
| Statut | **Validé** (décisions Q-01, Q-07, Q-08, Q-09 du 30/11/2026 ; autres questions sous hypothèse) |

---

## 0. Conventions de ce document

- **Le CDC fait foi.** Lorsque le référentiel de méthode SIGP propose une valeur par défaut
  différente du CDC, c'est le CDC qui est retenu ; les écarts sont listés au §6.3.
- **Identifiants.** Pour conserver la traçabilité avec le CDC, chaque exigence garde son
  code d'origine, préfixé par son type :
  - `EF-<code CDC>` : exigence fonctionnelle (ex. `EF-REF-01` ← CDC REF-01) ;
  - `ENF-<domaine>-<n°>` : exigence non fonctionnelle (ex. `ENF-SEC-01` ← CDC SEC-01) ;
  - `RG-<code CDC>` : règle de gestion, code CDC conservé tel quel (ex. `RG-BIEN-01`).
- **Fonctionnalités détaillées.** Les fiches `F-<MODULE>-<n°>` de la Partie II du CDC seront
  rattachées aux exigences en phase 3 (user stories).
- **MoSCoW.** M = Must, S = Should, C = Could, W = Won't (hors lot initial), repris du CDC.
- **Lot.** L1 = lot 1 (MVP), L2 = lot 2, L3 = au-delà, W = non retenu pour le déploiement
  pilote. Le périmètre du lot 1 a été validé le 30/11/2026 (décision Q-07).
- Toute règle comptable, fiscale ou réglementaire non tranchée par le CDC est marquée
  **À CONFIRMER**.

---

## 1. Contexte et problématique

**Situation actuelle (CDC §2.1)** : patrimoine géré sur fichiers Excel dispersés, registres
papier et écritures comptables déconnectées du terrain. Conséquences : écart persistant
entre inventaire physique et fichier des immobilisations, biens « fantômes » (inscrits mais
introuvables) et biens « orphelins » (présents mais non inscrits).

**Contraintes réglementaires motrices** :

- secteur public (UEMOA) : budget-programme, comptabilité patrimoniale en droits constatés,
  bilan d'ouverture de l'État → recensement exhaustif et valorisation fiable des actifs ;
- entreprises (SYSCOHADA révisé) : approche par composants, tests de dépréciation,
  inventaire physique annuel rapproché de la comptabilité.

**Problèmes à résoudre (CDC §2.2)** :

| ID | Problème |
|----|----------|
| PB-01 | Absence de référentiel unique et fiable des biens |
| PB-02 | Inventaires longs, manuels, coûteux et rarement réconciliés |
| PB-03 | Amortissements calculés hors système (erreurs, redressements) |
| PB-04 | Traçabilité insuffisante des affectations, transferts, prêts et sorties |
| PB-05 | Maintenance subie, coûts d'exploitation non maîtrisés |
| PB-06 | Pertes, vols et usages non autorisés difficiles à détecter et imputer |
| PB-07 | Reporting aux organes de contrôle long à produire |

**Particularité structurante** : le produit doit servir **à la fois** une administration
publique (comptabilité-matières, plan comptable de l'État, IPSAS) et une entreprise privée
(SYSCOHADA révisé, IFRS en option), via un paramètre « type d'organisation » qui active
règles, circuits et états propres, **sans développement spécifique** (CDC §5).

---

## 2. Objectifs mesurables

Cibles à 12 mois, **à confirmer par le MOA après l'état des lieux initial** (CDC §2.3).

| ID | Objectif | Indicateur | Cible | Problèmes traités |
|----|----------|------------|-------|-------------------|
| OBJ-01 | Disposer d'un référentiel unique et exhaustif des biens | Part des biens étiquetés et géolocalisés | ≥ 98 % | PB-01 |
| OBJ-02 | Fiabiliser la concordance physique / comptable | Écart d'inventaire en valeur | < 1 % | PB-01, PB-02 |
| OBJ-03 | Automatiser les amortissements et écritures | Écritures générées automatiquement | 100 % | PB-03 |
| OBJ-04 | Réduire la durée d'un inventaire général | Durée vs situation actuelle | − 60 % | PB-02 |
| OBJ-05 | Maîtriser les coûts de maintenance et le TCO | Part de maintenance préventive | ≥ 60 % | PB-05 |
| OBJ-06 | Produire les états réglementaires en temps réel | Délai de production d'un état | < 5 min | PB-07 |
| OBJ-07 | Responsabiliser les détenteurs | Biens affectés avec PV signé | 100 % | PB-04, PB-06 |

> Point d'attention : OBJ-04 et OBJ-02 exigent une **mesure de référence** (durée et écart
> de l'inventaire actuel) qui n'existe pas encore → à produire pendant l'état des lieux.

---

## 3. Périmètre

### 3.1 Périmètre fonctionnel (CDC §3.1)

Cycle de vie complet du bien : planification, acquisition, réception, immatriculation,
affectation, exploitation, maintenance, inventaire, valorisation, réforme, archivage.

| Catégorie de patrimoine | Statut |
|-------------------------|--------|
| Immobilier bâti et non bâti | **Inclus** |
| Mobilier et matériel de bureau | **Inclus** |
| Matériel informatique et télécoms (y compris licences) | **Inclus** |
| Parc automobile et engins | **Inclus** |
| Matériel technique et industriel (groupes électrogènes, équipements médicaux…) | **Inclus** |
| Actifs incorporels (logiciels, brevets, marques, droits d'usage) | **Inclus** |
| Biens de faible valeur (suivi hors bilan) | **Inclus** |
| Stocks consommables (fournitures, pièces détachées) | **Option** — module magasin (Q-28) |
| Patrimoine financier (titres, participations) | **Exclu** |

### 3.2 Exclusions explicites

- Patrimoine financier (titres, participations).
- Module magasin / stocks consommables, sauf levée de l'option (Q-28).
- Fourniture du matériel (terminaux, lecteurs RFID, imprimantes) : chiffrable **en option**
  uniquement (CDC §7.5).

### 3.3 Organisations et sites concernés (CDC §3.2)

- Solution **multi-entités** : groupe, ministère ou collectivité gérant plusieurs entités
  juridiques, directions, sites et services, avec consolidation au niveau supérieur.
- Déploiement initial : **siège + 1 site pilote**, puis généralisation par vagues.
- Entité(s), site pilote et liste des sites : **À CONFIRMER** (Q-19).

### 3.4 Volumétrie estimée (CDC §6.2, « à ajuster par le MOA »)

| Grandeur | Valeur cible |
|----------|--------------|
| Biens | 500 000 |
| Utilisateurs nommés | 2 000 |
| Utilisateurs simultanés | 300 |
| Mouvements / an (estimation méthode : 2 à 5 × N) | 1 à 2,5 millions |
| Lignes de plan d'amortissement (N × durée moyenne ≈ 7 ans) | ≈ 3,5 millions par plan |
| Pièces jointes (hypothèse : 3 × 1 Mo par bien, jusqu'à 10 photos) | ≈ 1,5 à 5 To |

---

## 4. Acteurs et systèmes externes

### 4.1 Acteurs (CDC §3.3 et §15) et rôles techniques proposés

| Acteur (CDC) | Rôle technique proposé | Interactions principales |
|--------------|------------------------|--------------------------|
| Direction générale / Ordonnateur | `DIRECTION` | Tableaux de bord, validation des réformes majeures (seuils) |
| Directeur du patrimoine / Logistique | `DIRECTEUR_PATRIMOINE` (≈ `VALIDEUR_PATRIMOINE`) | Paramétrage, validation acquisitions, transferts, sorties, inventaires |
| Gestionnaire patrimoine / Comptable-matières | `GESTIONNAIRE_PATRIMOINE` (+ qualité `COMPTABLE_MATIERES` en public) | Immatriculation, affectation, registres, préparation des inventaires |
| Directeur financier / Agent comptable | `DIRECTEUR_FINANCIER` (≈ `COMPTABLE`) | Validation amortissements, écritures, clôtures, révisions de valeur |
| Responsable maintenance / services techniques | `RESPONSABLE_MAINTENANCE` | Ordres de travail, plans préventifs, avis technique de réforme |
| Gestionnaire de parc automobile | `GESTIONNAIRE_PARC_AUTO` | Véhicules, carburant, missions, sinistres |
| Agent inventoriste | `AGENT_INVENTAIRE` | Scan, constat, signalement d'anomalies (mobile) |
| Chef d'équipe d'inventaire | `SUPERVISEUR_INVENTAIRE` | Arbitrage des conflits de synchronisation (RG-INV-03) |
| Détenteur / Affectataire | `DETENTEUR` (portail libre-service) | Consultation de ses biens, signature des PV, déclarations |
| Chef de service | `CHEF_SERVICE` (valideur de proximité) | Validation des demandes d'équipement et transferts sous seuil |
| Membres de commissions (réception, inventaire, réforme) | `MEMBRE_COMMISSION` | Avis, signature des PV |
| Auditeur / Contrôleur | `AUDITEUR` | Lecture seule globale + piste d'audit |
| Administrateur fonctionnel | `ADMIN_FONCTIONNEL` | Référentiels, workflows, modèles, droits (CDC §6.4) |
| Administrateur système | `ADMIN_SYSTEME` | Utilisateurs, rôles, sauvegardes, intégrations — sans écriture métier |

> Le rôle `ADMIN_FONCTIONNEL` n'apparaît pas dans la matrice du CDC §15 alors que le §6.4
> l'exige : à confirmer (Q-22). Le CDC §15 donne à l'administrateur système le droit
> « A » sur le paramétrage métier, ce qui contredit le principe de moindre privilège de la
> méthode (Q-23).

### 4.2 Systèmes externes (CDC §7.3)

| Système | Sens | Données échangées | Priorité |
|---------|------|-------------------|----------|
| ERP / logiciel comptable | Sortant | Écritures d'acquisition, amortissement, cession ; accusés d'intégration | M |
| Annuaire AD / LDAP | Entrant | Comptes, authentification unique | M |
| Passerelles SMS et e-mail | Sortant | Alertes et notifications | M |
| ERP / module achats | Entrant | Commandes, réceptions, factures, fournisseurs | S |
| Système de gestion des finances publiques (SIGFiP) | Bidirectionnel | Engagements, mandats, imputations budgétaires | S (public) |
| SIRH | Entrant | Agents, affectations, départs, mutations | S |
| GED existante (ex. Alfresco) | Bidirectionnel | Documents et pièces justificatives | C |
| Télématique véhicules / SIG | Entrant | Positions, kilométrage, cartographie | C |
| Prestataire de signature électronique avancée | Sortant | Signature des PV et bordereaux | S (WKF-03) |
| Outil de BI (ex. Power BI) | Sortant | Vues de données en lecture seule | M (dans F-PIL-03) |

---

## 5. Exigences extraites du cahier des charges

### 5.1 Exigences fonctionnelles (EF)

#### Référentiel et nomenclature (REF)

| ID | Libellé | Source CDC | MoSCoW | Lot |
|----|---------|-----------|--------|-----|
| EF-REF-01 | Nomenclature hiérarchique (famille, sous-famille, catégorie) alignée sur la classe 2 SYSCOHADA et la nomenclature comptabilité-matières | §4.1, F-ADM-05 | M | L1 |
| EF-REF-02 | Localisations multi-niveaux (pays → local) avec coordonnées GPS | §4.1, F-ADM-04 | M | L1 |
| EF-REF-03 | Référentiel organisationnel : entités, directions, services, centres de coût, programmes budgétaires | §4.1, F-ADM-03 | M | L1 |
| EF-REF-04 | Référentiels fournisseurs, marques, modèles, contrats et garanties | §4.1, F-ADM-07 | M | L1 |
| EF-REF-05 | Attributs dynamiques par catégorie | §4.1, F-ADM-06 | M | L1 |
| EF-REF-06 | Paramétrage des seuils d'immobilisation, durées et méthodes d'amortissement par catégorie | §4.1, F-ADM-05 | M | L1 |
| EF-REF-07 | Import en masse (Excel/CSV) des référentiels et du patrimoine existant, avec rapport de contrôle et rejets | §4.1, §7.4 | M | L1 |

#### Acquisition et entrée en patrimoine (ACQ)

| ID | Libellé | Source CDC | MoSCoW | Lot |
|----|---------|-----------|--------|-----|
| EF-ACQ-01 | Expression et validation des besoins d'équipement, circuit paramétrable | §4.2, F-ACQ-01 | S | L2 |
| EF-ACQ-02 | Lien avec bon de commande, marché public ou contrat d'origine | §4.2, F-ACQ-02 | M | L1 |
| EF-ACQ-03 | Réception avec PV, contrôle quantitatif et qualitatif | §4.2, F-ACQ-03 | M | L1 |
| EF-ACQ-04 | Immatriculation automatique et impression d'étiquettes code-barres, QR ou RFID | §4.2, F-ACQ-04, F-ADM-08 | M | L1 (RFID : Q-14) |
| EF-ACQ-05 | Modes d'entrée : achat, production immobilisée, don, legs, transfert, apport, crédit-bail, mise à disposition, régularisation d'inventaire, reprise initiale | §4.2, F-ACQ-05 | M | L1 |
| EF-ACQ-06 | Immobilisations en cours et mise en service à date effective (totale ou partielle) | §4.2, F-ACQ-06 | M | L1 |
| EF-ACQ-07 | Décomposition en composants, biens enfants rattachés à un parent | §4.2 | M | L1 |
| EF-ACQ-08 | Stockage des pièces justificatives en GED | §4.2 | M | L1 |

#### Affectation et mouvements (MVT)

| ID | Libellé | Source CDC | MoSCoW | Lot |
|----|---------|-----------|--------|-----|
| EF-MVT-01 | Affectation à un agent, service, site ou projet avec PV de prise en charge signé électroniquement | §4.3, F-MVT-01 | M | L1 (signature : Q-18) |
| EF-MVT-02 | Transferts inter-services, inter-sites, inter-entités avec circuit de validation et bordereau | §4.3, F-MVT-02 | M | L1 |
| EF-MVT-03 | Prêts temporaires avec date de retour et relances automatiques | §4.3, F-MVT-03 | S | L2 |
| EF-MVT-04 | Restitution (départ, mutation, fin de mission) avec contrôle d'état et PV de décharge, attestation de non-détention | §4.3, F-MVT-04 | M | L1 |
| EF-MVT-05 | Fiche détenteur : biens détenus, historique, attestation de non-détention | §4.3, F-MVT-06 | M | L1 |
| EF-MVT-06 | Historique complet et non modifiable de chaque mouvement | §4.3, F-MVT-06 | M | L1 |
| EF-MVT-07 | Panier de mouvements (ajout par scan successif, opération en une fois) | F-MVT-05 | M (implicite) | L1 |

#### Inventaire physique (INV)

| ID | Libellé | Source CDC | MoSCoW | Lot |
|----|---------|-----------|--------|-----|
| EF-INV-01 | Planification de campagnes (général, tournant, partiel, par site ou catégorie, contradictoire, inopiné) | §4.4, F-INV-01 | M | L1 |
| EF-INV-02 | Application mobile Android/iOS de scan code-barres, QR et RFID hors connexion avec synchronisation | §4.4, F-INV-02 | M | L1 (RFID : Q-14) |
| EF-INV-03 | Constat terrain : présence, état, localisation réelle, photo, géolocalisation | §4.4, F-INV-02 | M | L1 |
| EF-INV-04 | Rapprochement automatique théorique / physique (conforme, déplacé, manquant, excédentaire, changement d'état, doublon d'étiquette) | §4.4, F-INV-04 | M | L1 |
| EF-INV-05 | Traitement des écarts avec circuit de régularisation et justification | §4.4, F-INV-04 | M | L1 |
| EF-INV-06 | PV d'inventaire et registre signé par la commission | §4.4, F-INV-05 | M | L1 |
| EF-INV-07 | Suivi de l'avancement en temps réel par site et par équipe | §4.4, F-INV-03 | S | L1 |

#### Valorisation et comptabilité (CPT)

| ID | Libellé | Source CDC | MoSCoW | Lot |
|----|---------|-----------|--------|-----|
| EF-CPT-01 | Amortissements automatiques : linéaire, dégressif, unités d'œuvre, par composants, prorata temporis | §4.5, F-CPT-02 | M | L1 |
| EF-CPT-02 | Plusieurs plans simultanés (comptable, fiscal, IPSAS/IFRS) | §4.5, F-CPT-01 | S → M (décision Q-08) | L1 (plans comptable et fiscal ; IPSAS/IFRS en L3) |
| EF-CPT-03 | Dépréciations, reprises, réévaluations, révisions de durée d'utilité | §4.5, F-CPT-03 | M | L1 |
| EF-CPT-04 | Calcul des plus ou moins-values de cession | §4.5 | M | L1 |
| EF-CPT-05 | Génération des écritures et export / interface vers l'ERP | §4.5, F-CPT-05 | M | L1 |
| EF-CPT-06 | Clôture mensuelle et annuelle avec verrouillage des périodes, réouverture exceptionnelle tracée | §4.5, F-CPT-06 | M | L1 |
| EF-CPT-07 | États : tableau des immobilisations et des amortissements, état annexé, registre des biens | §4.5, F-PIL-02 | M | L1 |
| EF-CPT-08 | Valorisation des biens anciens sans valeur connue (dire d'expert, coût de remplacement) | §4.5 | S | L1 (nécessaire à la reprise / bilan d'ouverture) |
| EF-CPT-09 | Rapprochement comptable par compte avec la balance générale importée | F-CPT-07 | M (implicite) | L1 |
| EF-CPT-10 | Traitement de dotation périodique en mode simulation puis définitif, avec rapport d'anomalies | F-CPT-04 | M (implicite) | L1 |

#### Maintenance et exploitation (MNT)

| ID | Libellé | Source CDC | MoSCoW | Lot |
|----|---------|-----------|--------|-----|
| EF-MNT-01 | Plans de maintenance préventive (calendrier, compteur, état) | §4.6, F-MNT-03 | S | L2 |
| EF-MNT-02 | Déclaration d'incidents par les détenteurs et création d'ordres de travail | §4.6, F-MNT-01/02 | M | **Q-07** (M mais module en lot 2 au phasage) |
| EF-MNT-03 | Suivi des interventions : prestataire, délais, coûts, pièces, rapport | §4.6, F-MNT-02 | M | **Q-07** |
| EF-MNT-04 | Contrats de maintenance, garanties et alertes d'échéance | §4.6, F-MNT-04 | M | **Q-07** |
| EF-MNT-05 | Calcul du TCO et indicateurs MTBF / MTTR | §4.6, F-MNT-05 | C | L2 |

#### Parc automobile (AUTO)

| ID | Libellé | Source CDC | MoSCoW | Lot |
|----|---------|-----------|--------|-----|
| EF-AUTO-01 | Fiche véhicule (immatriculation, carte grise, assurance, visite technique, vignette) avec alertes | §4.7, F-AUTO-01 | M | **Q-07** |
| EF-AUTO-02 | Suivi carburant, kilométrage et consommation | §4.7, F-AUTO-02 | M | **Q-07** |
| EF-AUTO-03 | Ordres de mission et réservation de véhicules de pool | §4.7, F-AUTO-03 | S | L2 |
| EF-AUTO-04 | Sinistres, infractions, affectation au conducteur | §4.7, F-AUTO-04 | S | L2 |
| EF-AUTO-05 | Intégration optionnelle d'un boîtier de géolocalisation | §4.7 | C | L3 |

#### Immobilier et foncier (IMMO)

| ID | Libellé | Source CDC | MoSCoW | Lot |
|----|---------|-----------|--------|-----|
| EF-IMMO-01 | Fiche immeuble : titre foncier, ACD, lot, surface, plans, statut juridique | §4.8, F-IMMO-01 | M | **Q-07** |
| EF-IMMO-02 | Cartographie SIG des terrains et bâtiments | §4.8, F-IMMO-05 | S | L2 |
| EF-IMMO-03 | Gestion locative : baux, loyers, échéances, révisions | §4.8, F-IMMO-03 | S | L2 |
| EF-IMMO-04 | Occupations, logements administratifs, contentieux fonciers | §4.8, F-IMMO-03/04 | S | L2 |
| EF-IMMO-05 | Travaux, grosses réparations, diagnostics techniques | §4.8, F-IMMO-04 | C | L3 |

#### Sortie et réforme (SOR)

| ID | Libellé | Source CDC | MoSCoW | Lot |
|----|---------|-----------|--------|-----|
| EF-SOR-01 | Proposition de réforme avec motif | §4.9, F-SOR-01 | M | L1 |
| EF-SOR-02 | Circuit de validation par la commission de réforme et PV de réforme | §4.9, F-SOR-02 | M | L1 |
| EF-SOR-03 | Modes de sortie : cession, enchères, don, destruction, mise au rebut, restitution | §4.9, F-SOR-03 | M | L1 |
| EF-SOR-04 | Sortie comptable automatique et résultat de cession | §4.9, F-SOR-03 | M | L1 |
| EF-SOR-05 | Traçabilité DEEE et certificats de destruction | §4.9 | C | L2 |

> Le module SOR n'apparaît dans **aucune** phase du phasage CDC §8.1. Il est proposé en
> lot 1 car ses exigences sont M et la démonstration imposée (CDC §8.7) inclut la réforme.

#### Pilotage et reporting (PIL)

| ID | Libellé | Source CDC | MoSCoW | Lot |
|----|---------|-----------|--------|-----|
| EF-PIL-01 | Tableaux de bord par profil (valeur brute, nette, vétusté, répartition) | §4.10, F-PIL-01 | M | L1 (profils L1) |
| EF-PIL-02 | Indicateurs d'inventaire, de maintenance, de coûts et de disponibilité | §4.10 | M | L1 (inventaire) / L2 (maintenance) |
| EF-PIL-03 | Générateur de rapports à la demande, export Excel, PDF, CSV, connecteur BI | §4.10, F-PIL-03 | M | L1 |
| EF-PIL-04 | Alertes et notifications e-mail, SMS, in-app | §4.10, F-WKF-05 | M | L1 |
| EF-PIL-05 | Plan pluriannuel de renouvellement et projection budgétaire | §4.10, F-PIL-04 | C | L3 |
| EF-PIL-06 | Catalogue des états standards E01 à E18 | F-PIL-02 | M (implicite) | L1 pour E01–E10, E16, E18 ; L2 pour E11–E13, E17 ; E14–E15 (public) : W pour le pilote |

#### Workflow, GED et signature (WKF)

| ID | Libellé | Source CDC | MoSCoW | Lot |
|----|---------|-----------|--------|-----|
| EF-WKF-01 | Moteur de workflow paramétrable sans développement (étapes, valideurs, délais, délégation, escalade) | §4.11, F-WKF-01 | M | L1 |
| EF-WKF-02 | GED intégrée : versionnement, indexation, recherche plein texte (OCR) | §4.11, F-WKF-02 | M | L1 (OCR : Q-29) |
| EF-WKF-03 | Signature électronique des PV et bordereaux | §4.11, F-WKF-04 | S | L1 simple / L2 avancée |
| EF-WKF-04 | Modèles de documents personnalisables, PDF numérotés avec QR d'authenticité | §4.11, F-WKF-03 | M | L1 |

#### Administration (ADM) et portail détenteur (PORT)

| ID | Libellé | Source CDC | MoSCoW | Lot |
|----|---------|-----------|--------|-----|
| EF-ADM-01 | Gestion des utilisateurs (création, suspension, import CSV / AD-LDAP, historique de connexion) | F-ADM-01 | M (implicite) | L1 |
| EF-ADM-02 | Profils et droits objet × action, périmètre, seuil de montant, délégation temporaire | F-ADM-02 | M (implicite) | L1 |
| EF-ADM-03 | Masque de code bien et modèles d'étiquettes paramétrables | F-ADM-08 | M (implicite) | L1 |
| EF-ADM-04 | Paramètres généraux (type d'organisation, devise, référentiel comptable, plans actifs…) | F-ADM-09 | M (implicite) | L1 |
| EF-ADM-05 | Consultation de la piste d'audit, journal des connexions, des traitements et des échanges | F-ADM-10 | M (implicite) | L1 |
| EF-PORT-01 | Portail détenteur libre-service (mes biens, signatures, déclarations, demandes, quitus) | §14 | **Non précisé** (Q-30) | L1 (consultation + signature) |
| EF-BIEN-01 | Liste des biens : filtres avancés, vues enregistrables, affichage liste / cartes / carte | F-BIEN-01 | M (implicite) | L1 (carte : L2) |
| EF-BIEN-02 | Fiche bien à onglets (identification, acquisition, affectation, valorisation, maintenance, documents, historique) | F-BIEN-02 à 06 | M (implicite) | L1 |
| EF-BIEN-03 | Actions sur la fiche : dupliquer, éclater un lot, regrouper, réévaluer, voir sur la carte… | F-BIEN, actions | M (implicite) | L1 (carte : L2) |

#### Spécificités secteur public (PUB) et entreprise (ENT)

| ID | Libellé | Source CDC | MoSCoW | Lot |
|----|---------|-----------|--------|-----|
| EF-PUB-01 | Registres de comptabilité-matières conformes aux modèles du pays (ordres d'entrée/sortie, livre-journal, grand livre, fiches détenteur et de local, compte de gestion-matières) | §5.1, F-CMAT-01 | M (public) | W pour le pilote privé — L2 si une entité publique est déployée |
| EF-PUB-02 | Passation de service entre comptables-matières avec inventaire contradictoire et PV | §5.1, F-CMAT-01 | M (public) | W pour le pilote privé — L2 si une entité publique est déployée |
| EF-PUB-03 | Distinction domaine public / domaine privé | §5.1 | M (public) | W pour le pilote privé — L2 si une entité publique est déployée |
| EF-PUB-04 | Consolidation de l'ensemble des entités pour le bilan patrimonial de l'État | §5.1, F-CMAT-03 | S | L2 |
| EF-PUB-05 | Biens mis à disposition entre administrations et biens de projets financés par bailleurs | §5.1 | S | L2 |
| EF-PUB-06 | Interface avec le SIGFiP du pays | §5.1 | C | L3 |
| EF-ENT-01 | Multi-sociétés et multi-devises avec consolidation de groupe | §5.2 | M | L1 (devises : Q-24) |
| EF-ENT-02 | Plan fiscal distinct du plan comptable, amortissements dérogatoires | §5.2, RG-CPT-04 | M | L1 |
| EF-ENT-03 | Crédit-bail et location (IFRS 16 en option) | §5.2 | S | L2 |
| EF-ENT-04 | Refacturation interne de l'usage des biens | §5.2 | S | L2 |
| EF-ENT-05 | Valorisation des actifs pour assurances, levées de fonds, cessions d'entreprise | §5.2 | C | L3 |

### 5.2 Exigences non fonctionnelles (ENF)

| ID | Libellé | Source CDC | MoSCoW | Lot |
|----|---------|-----------|--------|-----|
| ENF-SEC-01 | Authentification forte : mot de passe robuste + 2FA (OTP, application), SSO SAML 2.0 / OIDC / AD | §6.1 SEC-01 | M | L1 |
| ENF-SEC-02 | RBAC fin : rôle × entité × site × catégorie × action | §6.1 SEC-02 | M | L1 |
| ENF-SEC-03 | Séparation des tâches : celui qui saisit ne valide pas | §6.1 SEC-03, RG-DRT-01 | M | L1 (Q-09) |
| ENF-SEC-04 | Piste d'audit horodatée et inaltérable, avant / après | §6.1 SEC-04 | M | L1 |
| ENF-SEC-05 | Chiffrement TLS ≥ 1.2 (1.3 recommandé) et AES-256 au repos | §6.1 SEC-05 | M | L1 |
| ENF-SEC-06 | Conformité OWASP Top 10 ; test d'intrusion par un tiers avant production | §6.1 SEC-06 | M | L1 |
| ENF-SEC-07 | Conformité données personnelles (déclaration ARTCI ou équivalent) | §6.1 SEC-07 | M | L1 |
| ENF-SEC-08 | Hébergement dans le pays / la zone exigée (souveraineté) | §6.1 SEC-08 | M (public) | L1 (Q-15) |
| ENF-SEC-09 | Sauvegardes : incrémentale quotidienne, complète hebdomadaire, rétention 90 j, copie hors site, test de restauration trimestriel | §6.1 SEC-09 | M | L1 |
| ENF-SEC-10 | Verrouillage après 5 échecs, expiration du mot de passe à 90 jours (paramétrable) | RG-ADM-02 | M | L1 |
| ENF-PERF-01 | Volumétrie : 500 000 biens, 2 000 utilisateurs nommés, 300 simultanés | §6.2 | M | L1 |
| ENF-PERF-02 | Temps de réponse < 2 s pour 95 % des écrans | §6.2 | M | L1 |
| ENF-PERF-03 | États courants < 10 s ; traitements de masse en tâche de fond | §6.2 | M | L1 |
| ENF-PERF-04 | Clôture annuelle de 500 000 biens en moins de 30 minutes | §6.2 | M | L1 |
| ENF-DISP-01 | Disponibilité ≥ 99,5 % en heures ouvrées, maintenance annoncée 72 h à l'avance | §6.2 | M | L1 |
| ENF-PRA-01 | RPO ≤ 24 h ; RTO ≤ 4 h | §6.2 | M | L1 |
| ENF-MOB-01 | Inventaire mobile utilisable sans réseau pendant au moins 5 jours de collecte | §6.2 | M | L1 |
| ENF-EVOL-01 | Montée en charge horizontale sans refonte | §6.2 | M | L1 |
| ENF-ERG-01 | Interface web responsive (ordinateur, tablette, smartphone) | §6.3 | M | L1 |
| ENF-ERG-02 | Français ; anglais en option ; libellés externalisés | §6.3, RG-T12 | M (FR) / C (EN) | L1 / L3 |
| ENF-ERG-03 | Affectation en moins de 3 écrans ; scan + constat en moins de 10 s par bien | §6.3 | M | L1 |
| ENF-ERG-04 | Recherche globale instantanée (code, libellé, détenteur, localisation, n° de série, n° de pièce, scan QR) | §6.3, §0.3 | M | L1 |
| ENF-ACC-01 | WCAG 2.1 niveau AA | §6.3 | M | L1 |
| ENF-ERG-05 | Aide contextuelle en ligne et tutoriels vidéo intégrés | §6.3 | S | L2 |
| ENF-EXP-01 | Paramétrage (référentiels, workflows, modèles, droits) sans intervention du fournisseur | §6.4 | M | L1 |
| ENF-EXP-02 | Supervision (journaux, métriques, alertes) ; environnements dév., recette, préprod., prod. | §6.4 | M | L1 |
| ENF-EXP-03 | Code source documenté ; cession des droits ou dépôt sous séquestre | §6.4 | M | L1 (Q-20) |
| ENF-EXP-04 | Réversibilité : export complet données + documents (CSV, JSON, PDF) à tout moment | §6.4 | M | L1 |
| ENF-ARC-01 | Architecture n-tiers modulaire, API REST documentée OpenAPI 3 | §7.1 | M | L1 |
| ENF-ARC-02 | Technologies éprouvées, choix justifiés | §7.1 | M | L1 |
| ENF-ARC-03 | SGBD relationnel transactionnel | §7.1 | M | L1 |
| ENF-ARC-04 | Conteneurisation, orchestration recommandée, CI/CD | §7.1 | M | L1 |
| ENF-ARC-05 | Multi-entités avec cloisonnement strict des données | §7.1, RG-T01 | M | L1 |
| ENF-ARC-06 | Horodatage serveur synchronisé NTP (valeur probante de l'audit) | §7.1 | M | L1 |
| ENF-ARC-07 | Déployable sur site, cloud souverain ou SaaS | §7, §7.2 | M | L1 |
| ENF-API-01 | API REST JSON `/api/v1`, OAuth 2.0, pagination, filtres, limitation de débit, sandbox, webhooks | §17 | M | L1 (webhooks : L2) |
| ENF-INT-01 | Interface sortante ERP / comptabilité | §7.3 | M | L1 |
| ENF-INT-02 | Interface entrante AD / LDAP | §7.3 | M | L1 |
| ENF-INT-03 | Passerelles SMS et e-mail | §7.3 | M | L1 |
| ENF-INT-04 | Interface entrante ERP / achats | §7.3 | S | L2 |
| ENF-INT-05 | Interface bidirectionnelle SIGFiP | §7.3 | S (public) | L2 |
| ENF-INT-06 | Interface entrante SIRH | §7.3 | S | L2 |
| ENF-INT-07 | Interface GED existante | §7.3 | C | L3 |
| ENF-INT-08 | Télématique véhicules / SIG | §7.3 | C | L3 |
| ENF-DON-01 | Modèle de données documenté et dictionnaire de données livré | §7.4, §16 | M | L1 |
| ENF-DON-02 | Reprise de l'existant avec dédoublonnage, contrôles de cohérence, rapport de rejets | §7.4 | M | L1 |
| ENF-DON-03 | Campagne d'étiquetage et d'inventaire initial (référentiel de départ certifié) | §7.4 | M | L1 |
| ENF-DON-04 | Conservation ≥ 10 ans pour les pièces comptables | §7.4 | M | L1 |
| ENF-MAT-01 | Compatibilité terminaux mobiles, lecteurs code-barres / RFID UHF, imprimantes thermiques (Bluetooth) | §7.5, F-INV-02 | M | L1 (Q-14) |
| ENF-SUP-01 | Support FR 8 h–18 h ; prise en charge bloquant 1 h / contournement 4 h / correction 2 j ouvrés | §8.6 | M | Garantie |
| ENF-PI-01 | Pièces jointes : PDF, JPG, PNG, DOCX, XLSX ; 20 Mo max (paramétrable) | RG-T11 | M | L1 |

### 5.3 Règles de gestion (RG)

Rattachement aux exigences indiqué entre parenthèses. Toutes les règles ci-dessous sont
**reprises du CDC** ; aucune n'a été inventée.

#### Règles transverses

| ID | Règle | Rattachement |
|----|-------|--------------|
| RG-T01 | Toute donnée est rattachée à une entité ; un utilisateur ne voit que son périmètre | ENF-ARC-05, ENF-SEC-02 |
| RG-T02 | Aucune suppression physique d'un enregistrement validé ; annulation ou archivage avec motif | EF-MVT-06 |
| RG-T03 | Traçabilité de toute création, modification, validation, annulation (utilisateur, horodatage serveur, IP, avant/après) | ENF-SEC-04 |
| RG-T04 | Documents validés verrouillés ; correction par document d'annulation ou de régularisation | EF-WKF-04 |
| RG-T05 | Montants dans la devise de l'entité (XOF par défaut) ; 0 décimale en XOF, 2 pour les autres devises | EF-CPT-01, EF-ENT-01 (Q-03) |
| RG-T06 | Aucune date en période clôturée pour un mouvement à impact comptable | EF-CPT-06 |
| RG-T07 | Numéros de pièce séquentiels sans trou, par type de pièce, entité et exercice (ex. `PVR-ENT01-2026-000125`) | EF-WKF-04 |
| RG-T08 | Toute liste : recherche, filtres combinés, tri, pagination, choix des colonnes, export Excel/CSV/PDF, sélection multiple | EF-BIEN-01, EF-PIL-03 |
| RG-T09 | Toute action en masse : aperçu, confirmation, rapport (succès, rejets, motifs) | EF-REF-07, EF-MVT-07 |
| RG-T10 | Les listes de valeurs s'appuient sur des référentiels paramétrables, jamais codés en dur | ENF-EXP-01 |
| RG-T11 | Formats et taille maximale des pièces jointes | ENF-PI-01 |
| RG-T12 | Interface en français, libellés externalisés | ENF-ERG-02 |
| RG-CYC-01 | Le statut d'un bien ne change que par un document validé (PV, bordereau, OT, dossier de réforme), jamais par saisie directe | EF-MVT-06 (CDC p. 16) |
| RG-DRT-01 | Un même utilisateur ne peut créer et valider le même document, quel que soit son profil (sauf mouvements internes et inventaires d'une entité en validation simple, V066) | ENF-SEC-03 (Q-09) |
| RG-DATA-01 | `journal_audit` et lignes d'amortissement comptabilisées en insertion seule | ENF-SEC-04, EF-CPT-06 |

#### Administration et fiche bien

| ID | Règle | Rattachement |
|----|-------|--------------|
| RG-ADM-01 | Un utilisateur est rattaché à un agent ; un agent peut exister sans compte | EF-ADM-01 |
| RG-ADM-02 | Verrouillage après 5 échecs ; expiration du mot de passe tous les 90 jours (paramétrable) | ENF-SEC-10 |
| RG-ADM-03 | Une réorganisation conserve l'historique ; les biens restent sur l'ancien nœud jusqu'à transfert explicite | EF-REF-03 |
| RG-ADM-04 | Code bien unique, non réutilisable même après sortie | EF-ACQ-04 |
| RG-BIEN-01 | Valeur d'origine ≥ seuil de la catégorie **et** durée d'usage > 12 mois → immobilisation ; sinon bien de faible valeur (suivi physique sans amortissement) | EF-REF-06 (Q-21) |
| RG-BIEN-02 | Date de mise en service ≥ date d'acquisition | EF-ACQ-06 |
| RG-BIEN-03 | Un seul détenteur et une seule localisation à un instant donné | EF-MVT-01 |
| RG-BIEN-04 | Après la première dotation comptabilisée, valeur d'origine et date de mise en service modifiables seulement par révision tracée | EF-CPT-03 |
| RG-BIEN-05 | Un bien parent cédé ou réformé entraîne la proposition de sortie de ses composants | EF-ACQ-07, EF-SOR-01 |
| RG-BIEN-06 | Un lot peut être éclaté en biens unitaires avec répartition de la valeur | EF-BIEN-03 (Q-31) |
| RG-BIEN-07 | Doublon : même n° de série dans la même catégorie → blocage ; même libellé + fournisseur + facture → avertissement | EF-BIEN-02 |

#### Acquisition et mouvements

| ID | Règle | Rattachement |
|----|-------|--------------|
| RG-ACQ-01 | Avant achat, proposer les biens disponibles de même catégorie en stock ou non affectés | EF-ACQ-01 |
| RG-ACQ-02 | Quantité reçue cumulée ≤ quantité commandée | EF-ACQ-03 |
| RG-ACQ-03 | La validation du PV de réception crée les fiches biens au statut « Réceptionné » (une par unité ou un lot) | EF-ACQ-03 |
| RG-ACQ-04 | Passage « En service » exige : étiquette posée confirmée par scan, localisation, date de mise en service | EF-ACQ-04 (F-ACQ-04) |
| RG-MVT-01 | Affectation possible si statut « En service » ou « En stock » et aucun autre mouvement en cours | EF-MVT-01 |
| RG-MVT-02 | Transfert inter-sites : statut « En transit », bien à la charge du cédant jusqu'à réception | EF-MVT-02 |
| RG-MVT-03 | Un écart constaté à la réception (manquant, endommagé) ouvre un incident | EF-MVT-02 |
| RG-MVT-04 | Un bien non restitué génère un dossier de perte imputable à l'agent, transmis RH / finances | EF-MVT-04 |

#### Inventaire

| ID | Règle | Rattachement |
|----|-------|--------------|
| RG-INV-01 | À l'ouverture, photographie théorique figée du périmètre (snapshot) | EF-INV-01, EF-INV-04 |
| RG-INV-02 | Pendant la campagne, mouvements du périmètre bloqués ou signalés (paramétrable) | EF-INV-01 |
| RG-INV-03 | Fonctionnement hors connexion ; conflits de synchronisation arbitrés par le chef d'équipe | EF-INV-02, ENF-MOB-01 |
| RG-INV-04 | En double comptage, zone validée seulement si concordance ou écart arbitré | EF-INV-01 |
| RG-INV-05 | Chaque écart reçoit justification et décision avant validation de la campagne | EF-INV-05 |

#### Comptabilité

| ID | Règle | Rattachement |
|----|-------|--------------|
| RG-CPT-01 | L'amortissement démarre à la date de mise en service | EF-CPT-01 |
| RG-CPT-02 | La dernière dotation ramène la VNC exactement à la valeur résiduelle | EF-CPT-01 |
| RG-CPT-03 | Un bien sorti en cours d'exercice est amorti jusqu'à sa date de sortie | EF-CPT-04, EF-SOR-04 |
| RG-CPT-04 | Amortissement dérogatoire = écart entre plan fiscal et plan comptable (entreprises) | EF-ENT-02 |
| RG-CPT-05 | Un traitement définitif ne peut être relancé sur une période qu'après annulation complète tracée | EF-CPT-10 |
| RG-CPT-06 | Terrains et immobilisations en cours non amortis ; plan comptable obligatoire pour toute immobilisation amortissable | EF-CPT-01 (F-CPT-01) |
| RG-CPT-07 | Toute opération de valorisation (révision, dépréciation, réévaluation, dépense ultérieure) est validée par la direction financière | EF-CPT-03 (F-CPT-03) |
| RG-CPT-08 | Méthodes : linéaire = (base − VR) ÷ durée (jours) × jours d'usage ; dégressif = VNC début × taux linéaire × coefficient, bascule en linéaire ; unités d'œuvre ; composants | EF-CPT-01 (Q-04, Q-05) |
| RG-CPT-09 | Schéma comptable entièrement paramétrable par catégorie et par événement ; statut d'export Généré / Transmis / Intégré / Rejeté | EF-CPT-05 |

#### Maintenance, sortie, comptabilité-matières

| ID | Règle | Rattachement |
|----|-------|--------------|
| RG-MNT-01 | Pendant un OT, le bien est « En maintenance » (indisponible) | EF-MNT-02 |
| RG-MNT-02 | Coût d'intervention > seuil (ex. 50 % de la VNC) → alerte de proposition de réforme | EF-MNT-03 (Q-25) |
| RG-MNT-03 | Intervention sous garantie signalée automatiquement, coût interne mis à zéro | EF-MNT-04 |
| RG-SOR-01 | Un bien en dossier de réforme ne peut plus être affecté | EF-SOR-02 (Q-11) |
| RG-SOR-02 | À l'exécution : amortissement jusqu'à la date de sortie, VNC, résultat de cession (prix − VNC), écritures | EF-SOR-04 |
| RG-SOR-03 | Le bien passe « Sorti » ; fiche consultable, code jamais réattribué | EF-SOR-03 |
| RG-CMAT-01 | Aucune entrée ni sortie sans pièce justificative numérotée | EF-PUB-01 |
| RG-CMAT-02 | Compte de gestion-matières équilibré, sinon production définitive bloquée | EF-PUB-01 |
| RG-CMAT-03 | Comptable-matières enregistré avec dates de prise et cessation de fonction ; chaque pièce porte son nom | EF-PUB-02 |

### 5.4 Synthèse

| Type | Nombre | dont M | dont S | dont C | Non précisé |
|------|-------:|-------:|-------:|-------:|------------:|
| EF | 89 | 66 | 15 | 7 | 1 (EF-PORT-01) |
| ENF | 51 | 45 | 4 | 2 | — |
| RG | 57 | — | — | — | — |

Les exigences « M (implicite) » proviennent des fiches de la Partie II sans priorité
explicite ; elles sont classées M car nécessaires à des exigences M explicites.
ENF-ERG-02 est comptée M (français) ; l'anglais reste une option C.

---

## 6. Contraintes

### 6.1 Réglementaires

- SYSCOHADA révisé (2017) : classe 2, composants, dépréciations, inventaire annuel.
- Directives UEMOA (règlement général sur la comptabilité publique, plan comptable de l'État).
- Textes nationaux de comptabilité-matières : **À CONFIRMER** (pays non précisé, Q-02).
- IPSAS 17, 31, 21/26 pour les entités publiques qui s'y réfèrent ; IFRS (IAS 16, 36, 38,
  IFRS 16) en option.
- ISO 55000/55001 (bonnes pratiques).
- Loi ivoirienne n° 2013-450 et ARTCI, ou équivalent du pays de déploiement.
- Code des marchés publics applicable.
- Conservation ≥ 10 ans des pièces comptables.

### 6.2 Techniques, budgétaires, calendaires

- Hébergement : sur site, cloud souverain ou SaaS — **non choisi** (Q-15) ; souveraineté
  obligatoire pour le public.
- SSO : AD/LDAP existant supposé (Q-17).
- Calendrier : ≈ 9 mois jusqu'à généralisation ; lot 1 en **12 semaines** (CDC §8.1).
- Budget et mode d'acquisition (licence, abonnement, développement spécifique) : non
  précisés (Q-20).

### 6.3 Écarts entre le CDC et les valeurs par défaut de la méthode (le CDC prévaut)

| Sujet | Méthode SIGP | CDC (retenu) |
|-------|--------------|--------------|
| Cycle de vie | `EN_COMMANDE`, `PERDU_VOLE`, `CEDE`, `DETRUIT`, `SORTI` | Réceptionné, En stock, En service, **En transit**, **En prêt**, En maintenance, **Manquant**, Proposé à la réforme, Réformé, Sorti de l'actif |
| Réception | Réceptionné → En service | Réceptionné → **En stock** (puis affectation) |
| Proposition de réforme | Depuis En service ou En stock | Depuis En service **ou En maintenance** |
| Arrondi XOF | `NUMERIC(18,2)`, centime | **0 décimale** en XOF (RG-T05) |
| Prorata | Convention 30/360 | Jours ou mois, paramétrable ; formule en jours (RG-CPT-08) |
| Clôture | Annuelle | **Mensuelle et annuelle** |
| Plans d'amortissement | Un seul plan | **Plusieurs plans** (comptable, fiscal, IPSAS/IFRS) |
| Temps de réponse p95 | < 1 s | **< 2 s** |
| Utilisateurs simultanés | 200 | **300** |
| Hors ligne mobile | 1 journée | **5 jours** |
| Sauvegardes | Quotidienne complète + WAL, test mensuel | Incrémentale quotidienne, complète hebdomadaire, rétention 90 j, test **trimestriel** (la méthode reste plus exigeante sur le test : on garde mensuel si le MOA l'accepte) |
| SSO | OIDC | OIDC **et SAML 2.0** et AD |
| Workflows paramétrables | Lot 4 | **M** (WKF-01) |
| Patrimoine financier | Optionnel | **Hors périmètre** |
| Masque de code | `{STRUCTURE}-…` | `{ENTITE}-{CATEGORIE}-{ANNEE}-{SEQ:6}` |
| Écriture de cession | Compte 812 | VCEAC « 81 » donné en exemple ; tout est paramétrable |

---

## 7. Hypothèses et questions ouvertes

Destinataire par défaut : MOA (Directeur du patrimoine) ; « DAF » = direction financière.

> **Mise à jour du 01/12/2026** : toutes les questions de ce tableau sont tranchées. La décision
> applicable (qui peut différer de l'hypothèse ci-dessous, par exemple Q-13 : 50 000 biens et
> 7 jours hors ligne) figure dans `docs/00-pilotage/registre-des-decisions.md`, référence unique.

| ID | Question | Hypothèse retenue en attendant | Destinataire | Statut |
|----|----------|-------------------------------|--------------|--------|
| Q-01 | Le premier déploiement concerne-t-il une organisation **publique**, **privée**, ou les deux ? | Noyau commun ; les deux profils paramétrables ; règles publiques (CMAT) développées en L1 seulement si l'entité pilote est publique | MOA | **Tranchée** : entreprise privée (SYSCOHADA révisé). Noyau public conservé dans le modèle, non développé en L1 |
| Q-02 | Quel est le pays de déploiement et quels textes de comptabilité-matières s'appliquent (modèles de registres) ? | Côte d'Ivoire (loi 2013-450 citée) ; modèles de registres paramétrables, contenu **À CONFIRMER** | MOA | **Tranchée** — voir registre des décisions |
| Q-03 | XOF à 0 décimale : arrondi à chaque dotation (au franc) avec absorption de l'écart sur la dernière annuité ? Mode d'arrondi : demi supérieur ? | Stockage `NUMERIC(18,2)`, arrondi au franc demi supérieur pour XOF, dernière annuité absorbe l'écart | DAF | **Tranchée** — voir registre des décisions |
| Q-04 | Prorata temporis : jours réels (base 365/366), convention 30/360, ou mois entiers ? Quelle valeur par défaut ? | Paramétrable par organisation ; défaut **À CONFIRMER** | DAF | **Tranchée** — voir registre des décisions |
| Q-05 | Coefficients du dégressif fiscal par tranche de durée dans le pays concerné | Table paramétrable, **aucune valeur par défaut livrée** tant que non confirmée | DAF / fiscaliste | **Tranchée** — voir registre des décisions |
| Q-06 | La clôture **mensuelle** est-elle exigée dès le lot 1, et la dotation est-elle mensuelle ou annuelle par défaut ? | Clôture mensuelle de verrouillage des mouvements + dotation annuelle, mensualisable | DAF | **Tranchée** — voir registre des décisions |
| Q-07 | Contradiction : le CDC définit M comme « indispensable au lot 1 », mais place MNT, AUTO, IMMO en lot 2 alors que MNT-02/03/04, AUTO-01/02, IMMO-01 sont M ; SOR et WKF ne figurent dans aucune phase. Quel périmètre pour le lot 1 ? | Lot 1 = REF, ACQ, MVT, INV, CPT, PIL, **SOR, WKF, ADM, sécurité** ; MNT/AUTO/IMMO en lot 2, sauf fiche véhicule et fiche immeuble **en attributs dynamiques** dès L1 | MOA | **Tranchée** : proposition retenue |
| Q-08 | Contradiction : CPT-02 (plans multiples) est S mais ENT-02 (plan fiscal + dérogatoires) est M. Le plan fiscal est-il exigé en lot 1 ? | Modèle de données multi-plans dès L1 ; plan comptable seul actif en L1 ; plan fiscal en L1 uniquement si pilote privé | MOA / DAF | **Tranchée** (conséquence de Q-01) : plans comptable et fiscal + dérogatoires en L1 |
| Q-09 | Contradiction : SEC-03 dit la séparation des tâches « paramétrable » ; RG-DRT-01 l'impose « quel que soit le profil ». Peut-on la désactiver ? | **Non désactivable** pour les documents à impact comptable ou patrimonial ; seul le choix des documents soumis à validation est paramétrable | MOA | **Tranchée** : non désactivable ; assouplie le 17/12/2026 pour les mouvements internes et inventaires, au choix de l'entité (V066) |
| Q-10 | Quel statut porte un bien en « immobilisation en cours » (ACQ-06) ? Le CDC ne le prévoit pas dans le cycle de vie. | Dossier d'immobilisation en cours distinct ; la fiche bien est créée à la mise en service (statut En stock ou En service) | DAF | **Tranchée** — voir registre des décisions |
| Q-11 | RG-SOR-01 parle de « Réformé — en attente de sortie » dès le dossier de réforme, alors que le cycle de vie passe en « Réformé » à l'approbation du PV. Quel statut entre proposition et PV ? | « Proposé à la réforme » (non affectable) jusqu'au PV approuvé, puis « Réformé » | MOA | **Tranchée** — voir registre des décisions |
| Q-12 | Peut-on mettre en service directement à la réception (Réceptionné → En service) sans passer par En stock ? | Non (CDC strict) ; l'interface enchaîne réception, stock et affectation en un parcours | MOA | **Tranchée** — voir registre des décisions |
| Q-13 | Nombre maximal de biens embarqués par terminal pour 5 jours hors ligne ? | ≥ 20 000 biens par terminal | MOA | **Tranchée** — voir registre des décisions |
| Q-14 | Le RFID UHF est-il exigé dès le lot 1 et quels lecteurs sont visés ? | L1 : code 128 et QR ; RFID via SDK lecteur en L2 | MOA / DSI | **Tranchée** — voir registre des décisions |
| Q-15 | Mode d'hébergement retenu (sur site, cloud souverain, SaaS) ? | Conteneurs déployables sur les trois ; cible sur site | DSI | **Tranchée** — voir registre des décisions |
| Q-16 | Quel ERP / logiciel comptable interfacer, et sous quel format (fichier, API) ? | Export fichier CSV normé paramétrable + accusé de réception | DAF / DSI | **Tranchée** — voir registre des décisions |
| Q-17 | Annuaire existant : AD on-premise, Azure AD / Entra, autre ? SAML ou OIDC ? | Fournisseur d'identité OIDC (Keycloak) fédéré avec l'AD | DSI | **Tranchée** — voir registre des décisions |
| Q-18 | Contradiction : MVT-01 (M) exige un PV « signé électroniquement » ; WKF-03 (signature) est S. Une signature simple (validation authentifiée + horodatage) suffit-elle en lot 1 ? | Oui : signature simple + manuscrite sur tablette en L1 ; signature avancée en L2 | MOA | **Tranchée** — voir registre des décisions |
| Q-19 | Volumétrie réelle, entités, site pilote et liste des sites ? | Valeurs cibles du CDC §6.2 | MOA | **Tranchée** — voir registre des décisions |
| Q-20 | Mode d'acquisition (licence, abonnement, développement spécifique) et propriété du code ? | Développement spécifique, cession des droits | MOA | **Tranchée** — voir registre des décisions |
| Q-21 | Comment est déterminée la « durée d'usage > 12 mois » (RG-BIEN-01) : par catégorie ou saisie par bien ? Valeurs des seuils par catégorie ? | Portée par la catégorie (durée d'utilité par défaut), surchargeable par bien | DAF | **Tranchée** — voir registre des décisions |
| Q-22 | Le rôle Administrateur fonctionnel (§6.4) doit-il être ajouté à la matrice des droits §15 ? | Oui, distinct de l'administrateur système | MOA | **Tranchée** — voir registre des décisions |
| Q-23 | L'administrateur système doit-il vraiment administrer le paramétrage métier (comptes, seuils) — droit « A » au §15 ? | Non : paramétrage métier réservé à l'administrateur fonctionnel, comptes validés par la DAF | MOA | **Tranchée** — voir registre des décisions |
| Q-24 | Devises utilisées (ENT-01) et source des taux de change ? | XOF + EUR + USD, taux saisis manuellement par date | DAF | **Tranchée** — voir registre des décisions |
| Q-25 | Seuil d'alerte de réforme sur coût de maintenance (RG-MNT-02) : 50 % de la VNC confirmé ? | 50 %, paramétrable par catégorie | MOA | **Tranchée** — voir registre des décisions |
| Q-26 | Durées de conservation : 10 ans pour les pièces comptables ; quelle durée pour les données personnelles des agents partis ? | 10 ans comptable ; données personnelles **À CONFIRMER** avec le DPO / ARTCI | MOA / DPO | **Tranchée** — voir registre des décisions |
| Q-27 | Identité du MOA, de l'AMOA et des référents métiers ? | — | MOA | **Tranchée** — voir registre des décisions |
| Q-28 | Le module magasin (stocks consommables) est-il levé ? | Non, hors lot 1 et lot 2 | MOA | **Tranchée** — voir registre des décisions |
| Q-29 | L'OCR des documents scannés (F-WKF-02) est-il exigé en lot 1 ? | Recherche plein texte sur PDF natifs en L1, OCR en L2 | MOA | **Tranchée** — voir registre des décisions |
| Q-30 | Priorité du portail détenteur (§14) non indiquée : lot 1 ? | Consultation + signature des PV en L1 ; demandes et déclarations en L2 | MOA | **Tranchée** — voir registre des décisions |
| Q-31 | Répartition de la valeur à l'éclatement d'un lot (RG-BIEN-06) : au prorata égal ou saisie libre ? | Répartition égale avec ajustement de l'arrondi sur la dernière unité, modifiable | DAF | **Tranchée** — voir registre des décisions |
| Q-32 | Le seuil de validation par montant (ex. 5 000 000 XOF pour un chef de service) est-il un exemple ou une règle ? | Exemple ; seuils paramétrables par circuit | MOA | **Tranchée** — voir registre des décisions |

---

## 8. Découpage en lots (proposition, à valider — dépend de Q-07)

Le découpage suit le phasage du CDC §8.1, complété pour les modules non affectés.

| Lot | Contenu | Durée CDC | Critère de mise en production |
|-----|---------|-----------|-------------------------------|
| Socle (itération 0) | Dépôt, CI/CD, environnements, SSO + 2FA, RBAC + périmètre, piste d'audit chaînée, multi-entités, numérotation sans trou, notifications | inclus dans L1 | Connexion, tableau de bord vide, CI verte, déploiement automatique en intégration |
| **Lot 1 (MVP)** | ADM ; REF ; fiche bien ; ACQ (M) ; MVT (M) dont restitution et quitus ; INV + application mobile hors ligne ; CPT (M) : linéaire, dégressif, composants, unités d'œuvre, dépréciation, réévaluation, clôtures, écritures, export ERP, rapprochement ; SOR (M) ; WKF-01/02/04 + signature simple ; PIL (M) ; états E01–E10, E16, E18 ; portail détenteur (consultation + signature) ; multi-sociétés, multi-devises, plan fiscal et amortissements dérogatoires (pilote privé) ; reprise de données | 12 semaines (+ 8 semaines de reprise en parallèle) | Version de recette livrée ; démonstration du scénario imposé (acquisition, affectation, inventaire mobile, amortissement, réforme) ; zéro anomalie bloquante, ≤ 5 majeures (CDC §8.4) ; pilote 30 jours |
| **Lot 2** | MNT ; AUTO ; IMMO (fiches dédiées, SIG, gestion locative) ; prêts (MVT-03) ; demande d'équipement (ACQ-01) ; signature avancée ; RFID ; OCR ; interfaces achats, SIRH, SIGFiP ; consolidation État ; crédit-bail, refacturation ; états E11–E13 ; webhooks | 10 semaines | PV de recette du lot 2 |
| **Lot 3** | Exigences C : PIL-05, AUTO-05, IMMO-05, PUB-06, ENT-05, anglais, GED externe, télématique | à planifier | Au fil de l'eau |

---

## 9. Risques projet

| Risque | Probabilité | Impact | Mesure |
|--------|-------------|--------|--------|
| Périmètre du lot 1 trop large pour 12 semaines (≈ 65 exigences fonctionnelles M, dont workflow paramétrable, mobile hors ligne et comptabilité multi-méthodes) | **Élevée** | Élevé | Trancher Q-07 ; découper le lot 1 en incréments démontrables ; reporter les M non critiques au lot 2 avec accord écrit |
| Règles comptables et fiscales non confirmées (arrondi, prorata, coefficients, comptes) | Élevée | Élevé | Questions Q-03 à Q-06 ; jeux de cas de référence validés par la DAF avant développement du moteur |
| Extension ultérieure au secteur public coûteuse si le modèle est trop « privé » | Faible | Moyen | Paramètre « type d'organisation » et entités publiques prévus dès le modèle de données (phase 5) |
| Données existantes de mauvaise qualité (Excel dispersés, biens fantômes / orphelins) | Élevée | Élevé | Reprise en parallèle dès le début, chargements à blanc, contrôle des totaux par la comptabilité, inventaire initial |
| Absence de référence de mesure pour OBJ-02 et OBJ-04 | Moyenne | Moyen | État des lieux chiffré pendant le cadrage |
| Matériel (RFID, imprimantes Bluetooth, terminaux) non choisi | Moyenne | Moyen | Q-14 ; tests de compatibilité tôt ; QR / code 128 en priorité |
| Contraintes de souveraineté d'hébergement | Moyenne | Moyen | Q-15 ; architecture conteneurisée portable |
| Disponibilité des référents métiers et des commissions | Moyenne | Élevé | Engagement nominatif en comité de pilotage |
| Conduite du changement (comptables-matières, détenteurs) | Moyenne | Élevé | Formation par profil, portail détenteur simple, communication |

---

## 10. Gouvernance (CDC §8.3)

- **Comité de pilotage** (mensuel) : direction générale ou ordonnateur, directeur du
  patrimoine, DAF, DSI, chef de projet prestataire.
- **Comité projet** (hebdomadaire) : chefs de projet MOA et MOE, référents métiers.
- **Circuit de validation des livrables** : livrable MOE → revue des référents métiers →
  validation en comité projet → acceptation formelle en comité de pilotage pour les jalons
  (fin de cadrage, recette provisoire, recette définitive).
- **Validation des règles comptables** : par la DAF, sur jeux de cas de référence signés.

---

## 11. Vérification du critère de sortie de la phase 1

| Critère | État |
|---------|------|
| 100 % des exigences du CDC numérotées et priorisées | **Atteint, sauf une** — 89 EF, 51 ENF, 57 RG ; chaque ligne porte sa source CDC ; seule EF-PORT-01 attend sa priorité (Q-30) |
| Questions ouvertes transmises | **Prêt** — 32 questions (Q-01 à Q-32), dont 6 contradictions internes au CDC (Q-07, Q-08, Q-09, Q-11, Q-18, Q-23) |
| Périmètre du lot 1 (MVP) validé | **Atteint** — validé le 30/11/2026 (pilote privé, proposition de lot 1 retenue) |
