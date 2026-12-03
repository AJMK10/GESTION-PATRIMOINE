# SKILL COMPLET — Conception et réalisation d'un SIGP (Système d'Information de Gestion du Patrimoine)

> **Consigne pour l'IA**
>
> Tu es un ingénieur logiciel senior chargé de concevoir puis de réaliser, de A à Z, un
> SIGP à partir du cahier des charges que je te fournis. Applique strictement la méthode
> ci-dessous :
>
> 1. Travaille **phase par phase** (1 à 10), dans l'ordre. À la fin de chaque phase,
>    vérifie son « critère de sortie », présente-moi le livrable et attends ma validation
>    avant de passer à la suivante.
> 2. Le **cahier des charges fait foi**. Numérote chaque exigence (`EF-`, `ENF-`, `RG-`)
>    et maintiens la traçabilité exigence → user story → code → test.
> 3. N'invente jamais une règle comptable, fiscale ou réglementaire : marque-la
>    **À CONFIRMER** et pose-moi la question.
> 4. Utilise le vocabulaire du glossaire dans le code, l'API et la base de données.
> 5. Réponds en français.
>
> **Commence maintenant par la phase 1** : analyse le cahier des charges et produis la
> note de cadrage (gabarit en annexe A).

---

# PARTIE 1 — Méthode générale

# Conception d'un SIGP — Système d'Information de Gestion du Patrimoine

Ce skill guide l'agent à travers tout le cycle de vie du logiciel, depuis l'analyse du
cahier des charges jusqu'à l'exploitation en production. Il impose une démarche
d'ingénieur : chaque décision est tracée, chaque exigence est testable, chaque livrable
est vérifiable.

## Principes directeurs (non négociables)

1. **Le cahier des charges fait foi.** Toute exigence du cahier des charges reçoit un
   identifiant (`EF-xxx` fonctionnelle, `ENF-xxx` non fonctionnelle, `RG-xxx` règle de
   gestion) et doit être traçable jusqu'au code et aux tests (matrice de traçabilité).
2. **Le bien est l'agrégat central.** Un bien a une identité unique et immuable
   (code patrimoine), un cycle de vie à états explicites, et un historique complet et
   inaltérable de ses mouvements.
3. **Rien ne se supprime, tout s'historise.** Les biens, mouvements, écritures et
   valorisations ne sont jamais supprimés physiquement : clôture, annulation par
   contre-mouvement, journal d'audit.
4. **La comptabilité est déterministe.** Un plan d'amortissement se recalcule à
   l'identique à partir des mêmes données ; les montants sont en décimal exact
   (jamais de flottant), arrondis selon une règle unique documentée.
5. **Sécurité par défaut.** RBAC + périmètre organisationnel (une structure ne voit que
   ses biens), moindre privilège, séparation des tâches (celui qui saisit ne valide pas).
6. **Livrer par incréments utilisables.** Chaque lot (release) apporte une valeur métier
   complète, testée et déployable.

## Feuille de route — les 10 phases

Suivre les phases dans l'ordre. Ne pas passer à la suivante tant que le
« critère de sortie » de la phase n'est pas atteint.

| # | Phase | Livrable principal | Référence |
|---|-------|--------------------|-----------|
| 1 | Cadrage et analyse du cahier des charges | Note de cadrage + exigences numérotées | ci-dessous |
| 2 | Modélisation du domaine métier | Glossaire, cycle de vie, règles de gestion | la partie 2 (Domaine métier) |
| 3 | Spécifications fonctionnelles | User stories + critères d'acceptation | l'annexe B (user story) |
| 4 | Architecture technique | Dossier d'architecture + ADR | la partie 3 (Architecture technique) |
| 5 | Modèle de données | MCD/MLD + scripts de migration | la partie 4 (Modèle de données) |
| 6 | Contrats d'API | Spécification OpenAPI 3.1 | la partie 5 (Contrats d'API) |
| 7 | Sécurité et conformité | Matrice RBAC, analyse de risques | la partie 6 (Sécurité et habilitations) |
| 8 | Réalisation (développement) | Application fonctionnelle, itération par itération | la partie 7 (Réalisation) |
| 9 | Recette et migration des données | PV de recette, rapport de reprise | la partie 8 (Qualité, tests et exploitation) |
| 10 | Déploiement, exploitation, maintenance | Runbook, supervision, PRA | la partie 8 (Qualité, tests et exploitation) |

---

## Phase 1 — Cadrage et analyse du cahier des charges

**Actions**

1. Lire le cahier des charges intégralement. Extraire dans un tableau :
   contexte, objectifs, périmètre (inclus / exclu), acteurs, contraintes
   (réglementaires, budgétaires, techniques, délais), livrables attendus.
2. Numéroter chaque exigence (`EF-`, `ENF-`, `RG-`) et la classer selon **MoSCoW**
   (Must / Should / Could / Won't).
3. Lister les **ambiguïtés** et **contradictions** sous forme de questions fermées à
   soumettre au maître d'ouvrage. Ne jamais inventer une règle comptable ou
   réglementaire : la marquer `À CONFIRMER`.
4. Identifier les **acteurs** (voir rôles types dans
   la partie 6 (Sécurité et habilitations)) et les **systèmes externes**
   (comptabilité/ERP, GRH/annuaire, SIG/cartographie, messagerie, signature
   électronique).
5. Rédiger la note de cadrage avec l'annexe A (note de cadrage).

**Critère de sortie** : 100 % des exigences numérotées et priorisées, questions ouvertes
transmises, périmètre du lot 1 (MVP) validé.

**Découpage en lots recommandé**

- **Lot 1 (MVP)** : référentiels (structures, sites, localisations, catégories,
  fournisseurs), fiche bien, codification + étiquette QR, affectation, mouvements de
  base, recherche, rôles et authentification, journal d'audit.
- **Lot 2** : immobilisations et amortissements, clôture d'exercice, interface
  comptable, inventaire physique (campagne, application mobile hors ligne, rapprochement).
- **Lot 3** : maintenance (préventive/curative), contrats et garanties, assurances,
  réforme et cession, gestion documentaire.
- **Lot 4** : tableaux de bord avancés, cartographie, workflows paramétrables,
  intégrations avancées.

## Phase 2 — Modélisation du domaine métier

Appliquer la démarche **Domain-Driven Design** :

1. Construire le **glossaire** (langage omniprésent) — base fournie dans
   la partie 2 (Domaine métier). Les noms du code, de l'API et de
   la base de données reprennent exactement ces termes.
2. Définir les **contextes délimités** : Référentiel, Patrimoine (biens), Mouvements,
   Inventaire, Comptabilité des immobilisations, Maintenance, Cession, Documents,
   Identité & accès, Reporting.
3. Modéliser le **cycle de vie du bien** sous forme de machine à états et lister, pour
   chaque transition : déclencheur, rôle autorisé, préconditions, effets (comptables,
   historiques, notifications).
4. Écrire les **règles de gestion** au format « Étant donné / Quand / Alors ».

**Critère de sortie** : glossaire validé par le métier, diagramme d'états validé,
règles de gestion numérotées et rattachées aux exigences.

## Phase 3 — Spécifications fonctionnelles

- Une **user story** par besoin, au format du gabarit
  l'annexe B (user story), avec critères d'acceptation en
  Gherkin, règles de gestion référencées, maquette ou description d'écran, permissions.
- Écrans minimaux : tableau de bord, liste des biens (filtres, export), fiche bien
  (onglets : identification, affectation, valorisation, amortissement, maintenance,
  documents, historique), assistant d'acquisition, mouvement (transfert,
  réaffectation), campagne d'inventaire, réforme/cession, référentiels,
  administration (utilisateurs, rôles, paramètres), états et rapports.
- Spécifier **systématiquement** les états vide, chargement, erreur, droits
  insuffisants, ainsi que le comportement mobile.

**Critère de sortie** : chaque exigence `Must` couverte par au moins une story
« prête » (Definition of Ready respectée).

## Phase 4 — Architecture technique

Suivre la partie 3 (Architecture technique). Par défaut : **monolithe
modulaire** (un module par contexte délimité), API REST, base PostgreSQL, front web
SPA/SSR, application mobile d'inventaire hors ligne. Chaque choix structurant fait
l'objet d'un **ADR** (l'annexe C (ADR)).

**Critère de sortie** : dossier d'architecture (vues C4 niveaux 1 à 3), ADR rédigés,
exigences non fonctionnelles chiffrées (performance, disponibilité, volumétrie, RPO/RTO).

## Phase 5 — Modèle de données

Suivre la partie 4 (Modèle de données) : schéma relationnel de
référence, contraintes d'intégrité, index, historisation, migrations versionnées
(Flyway, Liquibase, Prisma Migrate ou équivalent). Aucune modification de schéma hors
migration.

## Phase 6 — Contrats d'API

Approche **contract-first** : écrire la spécification OpenAPI avant le code, la
valider (lint), générer clients et tests de contrat. Conventions dans
la partie 5 (Contrats d'API).

## Phase 7 — Sécurité et conformité

Appliquer la partie 6 (Sécurité et habilitations) : authentification
(OIDC/SSO, MFA pour les rôles sensibles), RBAC + périmètre organisationnel, séparation
des tâches, OWASP ASVS niveau 2, journal d'audit inaltérable, protection des données
personnelles (loi nationale applicable, par ex. loi ivoirienne n° 2013-450, et RGPD si
concerné).

## Phase 8 — Réalisation

Suivre la partie 7 (Réalisation) : itération 0 (socle technique, CI,
authentification, audit), puis réalisation des modules dans l'ordre des dépendances
(référentiel → patrimoine → mouvement → comptabilité → inventaire → maintenance →
cession → reporting → reprise), avec le code de référence du domaine (machine à états,
calcul d'amortissement, cas d'usage transactionnel).

- Architecture hexagonale par module : `domain` (entités, règles pures, sans
  dépendance framework) → `application` (cas d'usage, transactions) → `infrastructure`
  (persistance, intégrations) → `interface` (contrôleurs REST, UI).
- Les règles de gestion vivent dans le **domaine** et sont testées unitairement.
- Branches courtes, revue de code obligatoire, CI verte obligatoire avant fusion.
- **Definition of Done** : code revu, tests (unitaires + intégration) verts,
  couverture du domaine ≥ 90 %, API documentée, migration fournie, journal d'audit
  alimenté, permissions vérifiées, accessibilité vérifiée, documentation à jour.

## Phase 9 — Recette et reprise des données

- Recette sur un environnement iso-production avec un **cahier de recette** dérivé des
  critères d'acceptation ; anomalies classées (bloquante, majeure, mineure).
- **Reprise de l'existant** (fichiers Excel, ancien logiciel) : cartographier les
  sources, nettoyer, dédoublonner, codifier, charger en mode « à blanc », produire un
  rapport de rejets, faire valider les totaux (nombre de biens, valeur brute, cumul
  des amortissements) par la comptabilité **avant** la bascule.

## Phase 10 — Déploiement, exploitation, maintenance

- Environnements : développement, intégration, recette, préproduction, production.
- Déploiement automatisé et réversible, sauvegardes testées, supervision, alertes.
- Formation par profil, guide utilisateur, guide administrateur, runbook d'exploitation.
- Maintenance corrective, évolutive et préventive gérée dans un backlog unique.

---

## Comment utiliser ce skill dans une tâche

1. Identifier la phase concernée par la demande.
2. Lire la référence correspondante **avant** de produire quoi que ce soit.
3. Produire le livrable avec le gabarit adapté.
4. Vérifier la checklist de la phase (ci-dessous) et la traçabilité vers les exigences.
5. Signaler explicitement toute hypothèse et tout point `À CONFIRMER`.

## Checklist de revue d'une fonctionnalité SIGP

- [ ] Exigences et règles de gestion référencées (`EF-`, `RG-`)
- [ ] Transitions d'état du bien respectées (aucune transition illégale possible)
- [ ] Mouvement historisé, horodaté, signé par l'utilisateur, jamais supprimé
- [ ] Montants en décimal exact, devise explicite, arrondi documenté
- [ ] Impact comptable traité (acquisition, amortissement, cession, réévaluation)
- [ ] Permissions : rôle **et** périmètre organisationnel contrôlés côté serveur
- [ ] Séparation des tâches respectée pour les opérations validées
- [ ] Journal d'audit alimenté (avant/après)
- [ ] Validation des entrées, messages d'erreur clairs en français
- [ ] Pagination, filtres, tri et export sur les listes
- [ ] États vide / chargement / erreur / mobile traités
- [ ] Tests unitaires du domaine, tests d'intégration, test E2E du parcours principal
- [ ] Documentation (API, guide utilisateur) mise à jour

---

# PARTIE 2 — Domaine métier

# Domaine métier du SIGP

## 1. Glossaire (langage omniprésent)

| Terme | Définition | Nom technique |
|-------|-----------|---------------|
| Patrimoine | Ensemble des biens mobiliers, immobiliers et incorporels détenus ou gérés par l'organisation | `patrimoine` |
| Bien | Élément identifiable du patrimoine, suivi individuellement | `Bien` / `asset` |
| Lot | Ensemble de biens identiques suivis globalement (petit mobilier, consommables durables) | `Lot` |
| Code patrimoine | Identifiant unique, immuable, lisible, porté par l'étiquette | `codePatrimoine` |
| Catégorie | Classification hiérarchique (famille > sous-famille > nature) portant les paramètres par défaut (compte, durée, mode d'amortissement) | `Categorie` |
| Structure | Entité organisationnelle (direction, service, agence, projet) | `Structure` |
| Site | Lieu géographique (bâtiment, terrain, agence) | `Site` |
| Localisation | Emplacement précis dans un site (étage, bureau, magasin) | `Localisation` |
| Détenteur | Agent ou structure responsable de l'usage du bien | `Detenteur` |
| Affectation | Rattachement d'un bien à une structure, une localisation et éventuellement un détenteur, à une date | `Affectation` |
| Mouvement | Événement modifiant la situation d'un bien (entrée, transfert, réaffectation, mise en maintenance, sortie…) | `Mouvement` |
| Immobilisation | Bien inscrit à l'actif comptable | `Immobilisation` |
| Valeur d'origine (valeur brute) | Coût d'acquisition ou de production, frais accessoires inclus | `valeurOrigine` |
| Valeur résiduelle | Valeur estimée en fin d'utilisation, déduite de la base amortissable | `valeurResiduelle` |
| Base amortissable | Valeur d'origine − valeur résiduelle | `baseAmortissable` |
| Amortissement | Constatation de la dépréciation irréversible d'un bien sur sa durée d'utilité | `Amortissement` |
| Dotation | Montant de l'amortissement d'un exercice | `dotation` |
| VNC | Valeur nette comptable = valeur d'origine − cumul des amortissements − dépréciations | `vnc` |
| Dépréciation | Perte de valeur réversible constatée lors d'un test | `Depreciation` |
| Inventaire physique | Recensement sur le terrain des biens réellement présents | `CampagneInventaire` |
| Écart d'inventaire | Différence entre l'existant physique et le fichier des immobilisations | `EcartInventaire` |
| Réforme | Décision de retirer un bien de l'usage (obsolète, hors d'usage) | `Reforme` |
| Cession | Sortie du patrimoine par vente, don, destruction ou transfert gratuit | `Cession` |
| Exercice | Période comptable (en général l'année civile) | `Exercice` |

## 2. Typologie des biens

- **Immobilier** : terrains, bâtiments, constructions, aménagements, installations.
  Données spécifiques : titre foncier, superficie, coordonnées GPS, références
  cadastrales, permis, état du bâti.
- **Mobilier** : mobilier de bureau, matériel informatique, matériel technique,
  équipements. Données : marque, modèle, numéro de série, caractéristiques.
- **Matériel roulant** : véhicules, engins. Données : immatriculation, numéro de
  châssis, carte grise, kilométrage, carburant, visite technique, assurance.
- **Incorporel** : logiciels, licences, brevets, droits. Données : éditeur, nombre de
  licences, date d'expiration.
- **Financier** (si inclus dans le périmètre) : titres de participation, dépôts et
  cautionnements.

Modélisation : une table `bien` commune + une table d'extension par type
(`bien_immobilier`, `bien_vehicule`…) ou un champ `attributs` JSONB validé par un
schéma propre à la catégorie. Choisir par ADR.

## 3. Cycle de vie du bien (machine à états)

```mermaid
stateDiagram-v2
    [*] --> EN_COMMANDE : Bon de commande
    EN_COMMANDE --> RECEPTIONNE : Réception
    [*] --> RECEPTIONNE : Entrée directe (don, reprise)
    RECEPTIONNE --> EN_SERVICE : Mise en service + affectation
    EN_SERVICE --> EN_MAINTENANCE : Ordre de travail
    EN_MAINTENANCE --> EN_SERVICE : Clôture intervention
    EN_SERVICE --> EN_STOCK : Retour en magasin
    EN_STOCK --> EN_SERVICE : Réaffectation
    EN_SERVICE --> PROPOSE_REFORME : Proposition
    EN_STOCK --> PROPOSE_REFORME : Proposition
    PROPOSE_REFORME --> EN_SERVICE : Rejet
    PROPOSE_REFORME --> REFORME : Validation commission
    REFORME --> CEDE : Vente / don
    REFORME --> DETRUIT : Destruction
    EN_SERVICE --> PERDU_VOLE : Déclaration de perte/vol
    PERDU_VOLE --> EN_SERVICE : Retrouvé
    PERDU_VOLE --> SORTI : Validation de sortie
    CEDE --> [*]
    DETRUIT --> [*]
    SORTI --> [*]
```

Règles :

- Les transitions sont implémentées dans le domaine (méthode par transition) ; toute
  transition non prévue lève une erreur métier.
- Chaque transition crée un `Mouvement` horodaté avec auteur, motif, pièces
  justificatives, et le cas échéant un statut de validation.
- Les états terminaux (`CEDE`, `DETRUIT`, `SORTI`) rendent le bien en lecture seule.

## 4. Processus métier

### 4.1 Acquisition / entrée en patrimoine
1. Saisie (ou import depuis le bon de commande / la facture) : catégorie, désignation,
   fournisseur, date d'acquisition, date de mise en service, valeur d'origine, devise,
   source de financement, pièces jointes.
2. Génération du **code patrimoine** (cf. RG-001) et de l'étiquette (QR code ou code-barres).
3. Pré-remplissage des paramètres d'amortissement depuis la catégorie.
4. Validation par le gestionnaire du patrimoine (séparation des tâches).
5. Génération du plan d'amortissement et de l'écriture d'acquisition vers la comptabilité.

### 4.2 Affectation et mouvements
- Affectation initiale, transfert entre structures, changement de localisation,
  changement de détenteur, prêt temporaire (avec date de retour prévue).
- Un **bon de mouvement** (PDF) est généré et signé (cédant / receveur).
- Un transfert entre structures ayant des centres de coûts différents produit un
  événement vers la comptabilité analytique.

### 4.3 Inventaire physique
1. Création de la campagne : périmètre (sites, structures, catégories), dates, équipes.
2. Génération des listes de comptage ; synchronisation sur l'application mobile.
3. Comptage hors ligne par scan QR : présent, absent, mauvaise localisation, état
   constaté, photo ; saisie des biens non étiquetés trouvés.
4. Synchronisation, rapprochement automatique, liste des écarts.
5. Traitement des écarts : régularisation de localisation, déclaration de perte,
   intégration de biens trouvés — chacun par mouvement validé.
6. Procès-verbal d'inventaire signé, clôture et gel de la campagne.

### 4.4 Maintenance
- Plans de maintenance préventive (périodicité en jours ou en compteur, ex. km).
- Demandes d'intervention, ordres de travail, coûts (pièces, main-d'œuvre),
  prestataires, durée d'immobilisation.
- Garanties et contrats : alertes d'échéance.
- Distinguer **charge** (entretien) et **dépense immobilisable** (augmente la valeur
  ou la durée d'utilité → composant ou révision du plan).

### 4.5 Réforme et cession
1. Proposition de réforme (motif, état, photos, avis technique).
2. Commission de réforme : séance, décision, procès-verbal.
3. Mode de sortie : vente (prix, acquéreur), don, destruction (certificat), transfert.
4. Calcul de l'amortissement jusqu'à la date de sortie, VNC de sortie, plus ou
   moins-value, écritures de sortie.

### 4.6 Clôture d'exercice
- Calcul et gel des dotations de l'exercice, contrôle de cohérence avec la comptabilité
  générale, édition du tableau des immobilisations et des amortissements, verrouillage
  de l'exercice (plus aucune écriture rétroactive sans procédure de réouverture tracée).

## 5. Règles de gestion de référence

> Toutes ces règles sont à **confirmer** avec le cahier des charges et la direction
> financière. Les références comptables visent le SYSCOHADA révisé (espace OHADA) ;
> adapter si un autre référentiel s'applique (comptabilité publique, IFRS).

| ID | Règle |
|----|-------|
| RG-001 | Le code patrimoine est unique, immuable et généré par le système selon un masque paramétrable, par ex. `{STRUCTURE}-{CATEGORIE}-{ANNEE}-{SEQUENCE:6}`. Une séquence par (structure, catégorie, année), sans trou en cas d'échec de transaction (séquence applicative verrouillée). |
| RG-002 | Un bien en service a exactement une affectation active à tout instant (intervalles d'affectation non chevauchants). |
| RG-003 | Le seuil d'immobilisation est paramétrable par catégorie ; en dessous, le bien est suivi en inventaire sans être immobilisé. |
| RG-004 | L'amortissement démarre à la date de mise en service (et non d'acquisition). |
| RG-005 | Amortissement **linéaire** : dotation annuelle = base amortissable / durée ; première et dernière annuités au prorata temporis (jours réels / 360 jours, convention à paramétrer). |
| RG-006 | Amortissement **dégressif** (si autorisé) : taux = (1 / durée) × coefficient fiscal ; bascule en linéaire quand l'annuité linéaire sur la durée restante devient supérieure. Coefficients usuels 1,5 / 2 / 2,5 selon la durée — à valider avec la réglementation fiscale applicable. |
| RG-007 | La somme des dotations ne peut excéder la base amortissable ; la dernière annuité absorbe les écarts d'arrondi. |
| RG-008 | Les terrains ne s'amortissent pas (sauf gisements/carrières) ; ils peuvent être dépréciés. |
| RG-009 | Approche par composants pour les biens dont les éléments ont des durées d'utilité distinctes (ex. bâtiment : gros œuvre, toiture, installations). |
| RG-010 | Toute sortie (cession, destruction, perte) arrête l'amortissement à la date de sortie et calcule la VNC de sortie. Plus/moins-value = prix de cession − VNC. |
| RG-011 | Un exercice clôturé est verrouillé ; une modification rétroactive passe par une procédure de réouverture tracée et réservée à un rôle habilité. |
| RG-012 | Toute opération à impact comptable (entrée, réévaluation, sortie) requiert une validation par un utilisateur différent de l'initiateur. |
| RG-013 | Un bien en maintenance reste amorti ; un bien en stock reste amorti s'il a été mis en service. |
| RG-014 | Un bien ne peut être proposé à la réforme s'il fait l'objet d'une campagne d'inventaire ouverte non traitée. |
| RG-015 | Les montants sont stockés en `NUMERIC(18,2)` dans la devise de tenue de compte (XOF par défaut) ; la devise d'origine et le taux de change sont conservés pour les acquisitions en devises. |

### Correspondance comptable indicative (SYSCOHADA révisé)

| Classe / compte | Usage |
|-----------------|-------|
| 21 | Immobilisations incorporelles |
| 22 | Terrains |
| 23 | Bâtiments, installations techniques et agencements |
| 24 | Matériel, mobilier et actifs biologiques |
| 25 | Avances et acomptes versés sur immobilisations |
| 26 / 27 | Titres de participation / autres immobilisations financières |
| 28 | Amortissements |
| 29 | Dépréciations des immobilisations |
| 681 | Dotations aux amortissements d'exploitation |
| 812 | Valeurs comptables des cessions d'immobilisations (HAO) |
| 822 | Produits des cessions d'immobilisations (HAO) |

Le compte exact est porté par la **catégorie** (paramétrage), jamais codé en dur.

## 6. Indicateurs et états réglementaires

- Tableau des immobilisations (entrées, sorties, valeur brute début/fin d'exercice).
- Tableau des amortissements (cumul début, dotations, reprises, cumul fin).
- Plan d'amortissement par bien ; fiche d'inventaire par bien ; registre des biens.
- États par structure, site, catégorie, source de financement, détenteur.
- KPI : taux d'étiquetage, taux de couverture de l'inventaire, écarts, biens totalement
  amortis encore en service, coût de maintenance par bien, taux de disponibilité du
  parc, biens sans détenteur, garanties/assurances arrivant à échéance.

---

# PARTIE 3 — Architecture technique

# Architecture technique du SIGP

## 1. Style architectural

**Monolithe modulaire** par défaut : un seul déployable, des modules isolés
correspondant aux contextes délimités, communiquant par interfaces applicatives et
événements internes. Il offre la simplicité d'exploitation d'un monolithe et prépare
une éventuelle extraction en services. Passer en microservices uniquement si une
exigence non fonctionnelle chiffrée le justifie (ADR obligatoire).

```
sigp/
├── apps/
│   ├── api/                 # Backend (monolithe modulaire)
│   ├── web/                 # Front web (back-office)
│   └── mobile/              # Application d'inventaire hors ligne
├── packages/
│   ├── contracts/           # OpenAPI + clients générés
│   └── ui/                  # Composants partagés
├── modules (dans apps/api/src/modules/)
│   ├── referentiel/         # Structures, sites, localisations, catégories, fournisseurs
│   ├── patrimoine/          # Biens, codification, étiquetage
│   ├── mouvement/           # Affectations, transferts, bons de mouvement
│   ├── inventaire/          # Campagnes, comptages, écarts
│   ├── comptabilite/        # Plans d'amortissement, exercices, écritures, export
│   ├── maintenance/         # Plans, ordres de travail, contrats, garanties
│   ├── cession/             # Réformes, commissions, sorties
│   ├── document/            # GED, pièces jointes
│   ├── identite/            # Utilisateurs, rôles, périmètres
│   ├── audit/               # Journal d'audit
│   ├── notification/        # Alertes courriel/SMS/in-app
│   └── reporting/           # États, tableaux de bord, exports
├── infra/                   # IaC, Docker, CI/CD
└── docs/                    # Architecture, ADR, guides
```

Chaque module suit l'architecture hexagonale :

```
modules/patrimoine/
├── domain/          # Entités, objets valeur, règles, événements — aucune dépendance framework
├── application/     # Cas d'usage (commandes/requêtes), ports
├── infrastructure/  # Adaptateurs : repositories, clients externes
└── interface/       # Contrôleurs REST, DTO, mappers
```

Règle d'or : un module n'accède **jamais** directement aux tables d'un autre module ;
il passe par son API applicative ou réagit à ses événements. Vérifier cette règle
automatiquement (ArchUnit, dependency-cruiser, eslint-plugin-boundaries).

## 2. Pile technologique de référence

À adapter aux compétences de l'équipe et aux contraintes du cahier des charges ;
chaque choix fait l'objet d'un ADR.

| Couche | Option A (Java) | Option B (TypeScript) |
|--------|-----------------|-----------------------|
| Backend | Spring Boot 3, Spring Security, Spring Data JPA | NestJS, Prisma ou Drizzle |
| Base de données | PostgreSQL 16 (+ PostGIS si cartographie) | idem |
| Migrations | Flyway | Prisma Migrate / Drizzle Kit |
| Front web | React / Next.js + TypeScript + composants accessibles | idem |
| Mobile inventaire | Flutter ou React Native, base locale SQLite | React Native / Expo |
| Authentification | Keycloak (OIDC) ou annuaire existant (AD/LDAP via OIDC) | idem |
| Fichiers | Stockage objet compatible S3 (MinIO sur site) | idem |
| Tâches planifiées / files | Quartz ou planificateur + RabbitMQ | BullMQ + Redis |
| États PDF | JasperReports | Gotenberg / Puppeteer |
| Recherche | Index plein texte PostgreSQL ; OpenSearch au-delà d'environ 1 M de biens | idem |
| Observabilité | OpenTelemetry, Prometheus, Grafana, Loki | idem |

## 3. Vues C4 à produire

1. **Contexte** : SIGP, acteurs (gestionnaire, comptable, agent d'inventaire,
   technicien, auditeur, direction), systèmes externes (ERP/comptabilité, GRH,
   annuaire, messagerie/SMS, SIG).
2. **Conteneurs** : web, API, mobile, PostgreSQL, stockage objet, file de messages,
   fournisseur d'identité, service de génération d'états.
3. **Composants** : modules de l'API et leurs dépendances autorisées.

Diagrammes en Mermaid ou Structurizr, versionnés dans `docs/architecture/`.

## 4. Choix de conception clés

- **Historisation** : tables d'historique temporelles (`valid_from` / `valid_to`) pour
  les affectations ; journal d'audit append-only pour toutes les entités.
- **Événements de domaine** (`BienAcquis`, `BienAffecte`, `BienTransfere`,
  `BienReforme`, `BienCede`, `ExerciceCloture`) publiés via le patron **outbox
  transactionnelle** : garantit qu'aucune écriture comptable n'est perdue ni dupliquée.
- **Calcul des amortissements** : service de domaine pur et déterministe, plan
  matérialisé en base (une ligne par bien et par exercice), recalculé lors d'une
  révision ; dotations gelées à la clôture.
- **Traitements de masse** (calcul annuel, import, rapprochement d'inventaire) :
  tâches asynchrones par lots, idempotentes, reprenables, avec suivi de progression.
- **Mobile hors ligne** : synchronisation par delta (horodatage + version), résolution
  de conflits côté serveur (le serveur fait foi, les conflits sont présentés au
  superviseur), identifiants client (UUID) pour les saisies hors ligne.
- **Multi-entité** : chaque donnée métier porte `organisation_id` ; filtrage
  systématique par périmètre dans la couche repository (et, en défense en profondeur,
  Row Level Security PostgreSQL).
- **Paramétrage plutôt que code** : masques de codification, catégories, comptes,
  durées, seuils, circuits de validation, modèles d'étiquettes.

## 5. Exigences non fonctionnelles (valeurs cibles à confirmer)

| ID | Exigence | Cible |
|----|----------|-------|
| ENF-PERF-01 | Temps de réponse des écrans courants (p95) | < 1 s |
| ENF-PERF-02 | Recherche de biens sur 500 000 enregistrements (p95) | < 2 s |
| ENF-PERF-03 | Calcul annuel des amortissements pour 500 000 biens | < 30 min |
| ENF-DISP-01 | Disponibilité en heures ouvrées | ≥ 99,5 % |
| ENF-SAUV-01 | RPO / RTO | ≤ 24 h / ≤ 4 h |
| ENF-CHG-01 | Utilisateurs simultanés | 200 (à confirmer) |
| ENF-MOB-01 | Fonctionnement hors ligne de l'inventaire | journée complète, ≥ 10 000 biens embarqués |
| ENF-ACC-01 | Accessibilité | RGAA / WCAG 2.1 AA |
| ENF-NAV-01 | Navigateurs | 2 dernières versions de Chrome, Edge, Firefox |
| ENF-LANG-01 | Langue | Français, internationalisation prévue |
| ENF-RES-01 | Réseau dégradé | Pages légères, compression, mode hors ligne mobile |

## 6. Intégrations

- **Comptabilité/ERP** : export des écritures (fichier normé CSV/XML ou API), avec
  numéro de lot, statut d'intégration et accusé de réception ; jamais de double envoi
  (clé d'idempotence).
- **GRH / annuaire** : synchronisation des agents et des structures (lecture seule
  côté SIGP).
- **Achats** : récupération des bons de commande et factures pour pré-remplir les
  acquisitions.
- **Messagerie / SMS** : notifications (validations en attente, échéances).
- **SIG** : géolocalisation des sites et biens immobiliers (GeoJSON, PostGIS).

---

# PARTIE 4 — Modèle de données

# Modèle de données du SIGP

## 1. Conventions

- PostgreSQL ; noms en `snake_case`, au singulier, en français (cohérents avec le glossaire).
- Clé primaire `id UUID` (générée côté application, compatible avec la saisie hors ligne).
- Colonnes techniques sur toutes les tables métier : `organisation_id`, `created_at`,
  `created_by`, `updated_at`, `updated_by`, `version` (verrouillage optimiste).
- Montants : `NUMERIC(18,2)` ; taux : `NUMERIC(9,6)` ; dates métier : `DATE` ;
  horodatages : `TIMESTAMPTZ` (stockés en UTC).
- Énumérations : type `TEXT` + contrainte `CHECK` (ou table de référence si paramétrable).
- Pas de suppression physique des données métier : colonne `statut` / `actif`.
- Toute évolution du schéma passe par une migration versionnée et relue.

## 2. Modèle conceptuel (simplifié)

```mermaid
erDiagram
    ORGANISATION ||--o{ STRUCTURE : contient
    STRUCTURE ||--o{ STRUCTURE : "parent de"
    SITE ||--o{ LOCALISATION : contient
    CATEGORIE ||--o{ CATEGORIE : "parent de"
    CATEGORIE ||--o{ BIEN : classe
    FOURNISSEUR ||--o{ BIEN : fournit
    BIEN ||--o{ AFFECTATION : "est affecté"
    STRUCTURE ||--o{ AFFECTATION : recoit
    LOCALISATION ||--o{ AFFECTATION : situe
    AGENT ||--o{ AFFECTATION : detient
    BIEN ||--o{ MOUVEMENT : subit
    BIEN ||--o| IMMOBILISATION : "est immobilisé"
    IMMOBILISATION ||--o{ LIGNE_PLAN_AMORTISSEMENT : planifie
    EXERCICE ||--o{ LIGNE_PLAN_AMORTISSEMENT : periode
    BIEN ||--o{ ORDRE_TRAVAIL : maintenance
    CAMPAGNE_INVENTAIRE ||--o{ COMPTAGE : collecte
    BIEN ||--o{ COMPTAGE : "est compté"
    BIEN ||--o{ DOCUMENT : justifie
    REFORME ||--o{ BIEN : concerne
```

## 3. Schéma de référence (DDL extrait)

```sql
CREATE TABLE categorie (
    id                      UUID PRIMARY KEY,
    organisation_id         UUID NOT NULL,
    parent_id               UUID REFERENCES categorie(id),
    code                    TEXT NOT NULL,
    libelle                 TEXT NOT NULL,
    type_bien               TEXT NOT NULL CHECK (type_bien IN
                              ('IMMOBILIER','MOBILIER','VEHICULE','INCORPOREL','FINANCIER')),
    compte_immobilisation   TEXT,
    compte_amortissement    TEXT,
    compte_dotation         TEXT,
    mode_amortissement      TEXT CHECK (mode_amortissement IN
                              ('LINEAIRE','DEGRESSIF','NON_AMORTISSABLE')),
    duree_amortissement_mois INTEGER CHECK (duree_amortissement_mois > 0),
    seuil_immobilisation    NUMERIC(18,2) NOT NULL DEFAULT 0,
    schema_attributs        JSONB,              -- JSON Schema des attributs spécifiques
    actif                   BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (organisation_id, code)
);

CREATE TABLE bien (
    id                   UUID PRIMARY KEY,
    organisation_id      UUID NOT NULL,
    code_patrimoine      TEXT NOT NULL,
    categorie_id         UUID NOT NULL REFERENCES categorie(id),
    designation          TEXT NOT NULL,
    description          TEXT,
    marque               TEXT,
    modele               TEXT,
    numero_serie         TEXT,
    fournisseur_id       UUID REFERENCES fournisseur(id),
    mode_acquisition     TEXT NOT NULL CHECK (mode_acquisition IN
                           ('ACHAT','DON','LEGS','PRODUCTION','TRANSFERT','REPRISE')),
    source_financement   TEXT,
    date_acquisition     DATE NOT NULL,
    date_mise_en_service DATE,
    valeur_origine       NUMERIC(18,2) NOT NULL CHECK (valeur_origine >= 0),
    devise_origine       CHAR(3) NOT NULL DEFAULT 'XOF',
    taux_change          NUMERIC(18,8) NOT NULL DEFAULT 1,
    etat_physique        TEXT CHECK (etat_physique IN ('NEUF','BON','MOYEN','MAUVAIS','HORS_USAGE')),
    statut               TEXT NOT NULL CHECK (statut IN
                           ('EN_COMMANDE','RECEPTIONNE','EN_SERVICE','EN_MAINTENANCE','EN_STOCK',
                            'PROPOSE_REFORME','REFORME','CEDE','DETRUIT','PERDU_VOLE','SORTI')),
    attributs            JSONB NOT NULL DEFAULT '{}',
    bien_parent_id       UUID REFERENCES bien(id),   -- composants
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), created_by UUID NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_by UUID NOT NULL,
    version    INTEGER NOT NULL DEFAULT 0,
    UNIQUE (organisation_id, code_patrimoine),
    CHECK (date_mise_en_service IS NULL OR date_mise_en_service >= date_acquisition)
);
CREATE INDEX ix_bien_categorie ON bien(categorie_id);
CREATE INDEX ix_bien_statut    ON bien(organisation_id, statut);
CREATE INDEX ix_bien_recherche ON bien USING GIN (
    to_tsvector('french', coalesce(designation,'') || ' ' || coalesce(code_patrimoine,'')
                || ' ' || coalesce(numero_serie,'')));

CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE TABLE affectation (
    id               UUID PRIMARY KEY,
    organisation_id  UUID NOT NULL,
    bien_id          UUID NOT NULL REFERENCES bien(id),
    structure_id     UUID NOT NULL REFERENCES structure(id),
    localisation_id  UUID REFERENCES localisation(id),
    detenteur_id     UUID REFERENCES agent(id),
    date_debut       DATE NOT NULL,
    date_fin         DATE,
    mouvement_id     UUID NOT NULL REFERENCES mouvement(id),
    CHECK (date_fin IS NULL OR date_fin >= date_debut),
    -- RG-002 : pas de chevauchement d'affectations pour un même bien
    EXCLUDE USING gist (bien_id WITH =,
        daterange(date_debut, coalesce(date_fin, 'infinity'), '[)') WITH &&)
);

CREATE TABLE mouvement (
    id               UUID PRIMARY KEY,
    organisation_id  UUID NOT NULL,
    numero           TEXT NOT NULL,
    bien_id          UUID NOT NULL REFERENCES bien(id),
    type_mouvement   TEXT NOT NULL CHECK (type_mouvement IN
                       ('ENTREE','AFFECTATION','TRANSFERT','CHANGEMENT_LOCALISATION',
                        'CHANGEMENT_DETENTEUR','PRET','RETOUR','MISE_EN_MAINTENANCE',
                        'FIN_MAINTENANCE','MISE_EN_STOCK','PROPOSITION_REFORME','REFORME',
                        'CESSION','DESTRUCTION','PERTE_VOL','REGULARISATION','ANNULATION')),
    date_mouvement   DATE NOT NULL,
    statut_avant     TEXT,
    statut_apres     TEXT,
    motif            TEXT,
    donnees          JSONB NOT NULL DEFAULT '{}',   -- situation avant/après
    statut_validation TEXT NOT NULL DEFAULT 'BROUILLON' CHECK (statut_validation IN
                       ('BROUILLON','SOUMIS','VALIDE','REJETE','ANNULE')),
    initie_par       UUID NOT NULL,
    valide_par       UUID,
    valide_le        TIMESTAMPTZ,
    mouvement_annule_id UUID REFERENCES mouvement(id),
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (valide_par IS NULL OR valide_par <> initie_par),   -- RG-012
    UNIQUE (organisation_id, numero)
);

CREATE TABLE exercice (
    id              UUID PRIMARY KEY,
    organisation_id UUID NOT NULL,
    annee           INTEGER NOT NULL,
    date_debut      DATE NOT NULL,
    date_fin        DATE NOT NULL,
    statut          TEXT NOT NULL CHECK (statut IN ('OUVERT','EN_CLOTURE','CLOTURE')),
    UNIQUE (organisation_id, annee)
);

CREATE TABLE immobilisation (
    id                     UUID PRIMARY KEY,
    bien_id                UUID NOT NULL UNIQUE REFERENCES bien(id),
    compte_immobilisation  TEXT NOT NULL,
    mode_amortissement     TEXT NOT NULL,
    duree_mois             INTEGER,
    coefficient_degressif  NUMERIC(4,2),
    valeur_residuelle      NUMERIC(18,2) NOT NULL DEFAULT 0,
    date_debut_amortissement DATE,
    date_sortie            DATE,
    version_plan           INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE ligne_plan_amortissement (
    id                 UUID PRIMARY KEY,
    immobilisation_id  UUID NOT NULL REFERENCES immobilisation(id),
    exercice_id        UUID NOT NULL REFERENCES exercice(id),
    version_plan       INTEGER NOT NULL,
    base               NUMERIC(18,2) NOT NULL,
    taux               NUMERIC(9,6) NOT NULL,
    nb_jours           INTEGER NOT NULL,
    dotation           NUMERIC(18,2) NOT NULL CHECK (dotation >= 0),
    cumul_debut        NUMERIC(18,2) NOT NULL,
    cumul_fin          NUMERIC(18,2) NOT NULL,
    vnc_fin            NUMERIC(18,2) NOT NULL CHECK (vnc_fin >= 0),
    gelee              BOOLEAN NOT NULL DEFAULT FALSE,
    UNIQUE (immobilisation_id, exercice_id, version_plan)
);

CREATE TABLE journal_audit (
    id             BIGSERIAL PRIMARY KEY,
    organisation_id UUID NOT NULL,
    horodatage     TIMESTAMPTZ NOT NULL DEFAULT now(),
    utilisateur_id UUID,
    adresse_ip     INET,
    action         TEXT NOT NULL,
    entite         TEXT NOT NULL,
    entite_id      TEXT NOT NULL,
    avant          JSONB,
    apres          JSONB,
    correlation_id TEXT,
    hash_precedent TEXT,          -- chaînage pour détecter toute altération
    hash           TEXT NOT NULL
);
-- Append-only : révoquer UPDATE/DELETE pour le rôle applicatif
REVOKE UPDATE, DELETE ON journal_audit FROM sigp_app;

CREATE TABLE outbox_evenement (
    id            UUID PRIMARY KEY,
    type          TEXT NOT NULL,
    agregat_id    UUID NOT NULL,
    charge        JSONB NOT NULL,
    cree_le       TIMESTAMPTZ NOT NULL DEFAULT now(),
    publie_le     TIMESTAMPTZ
);
```

Tables complémentaires à définir sur le même modèle : `organisation`, `structure`,
`site`, `localisation`, `agent`, `fournisseur`, `sequence_codification`,
`campagne_inventaire`, `equipe_inventaire`, `comptage`, `ecart_inventaire`,
`plan_maintenance`, `ordre_travail`, `contrat`, `garantie`, `police_assurance`,
`reforme`, `commission_reforme`, `cession`, `document`, `ecriture_comptable`,
`lot_export_comptable`, `utilisateur`, `role`, `permission`, `perimetre_utilisateur`,
`parametre`, `notification`.

## 4. Volumétrie et performance

- Estimer : nombre de biens (N), mouvements par an (≈ 2 à 5 × N), lignes de plan
  (N × durée moyenne), pièces jointes (taille moyenne × N).
- Partitionner `journal_audit` et `mouvement` par année au-delà de quelques millions
  de lignes.
- Les états lourds s'appuient sur des vues matérialisées rafraîchies par tâche
  planifiée, ou sur un schéma de reporting dédié.

## 5. Reprise de données (import)

- Tables de transit `import_*` sans contraintes, puis validation ligne à ligne vers
  les tables cibles, avec un rapport de rejets (ligne, champ, motif).
- Mapping des anciens codes vers les nouveaux codes patrimoine conservé dans
  `bien.attributs.ancien_code` (recherche possible par l'ancien code).
- Reprise des cumuls d'amortissement à la date de bascule (ligne de plan « reprise »
  gelée), contrôlés contre la balance comptable.

---

# PARTIE 5 — Contrats d'API

# Contrats d'API du SIGP

## 1. Conventions REST

- Préfixe versionné : `/api/v1`. Ressources au pluriel, en français, en `kebab-case`.
- JSON en `camelCase` ; dates au format ISO 8601 (`2026-11-30`, `2026-11-30T14:00:00Z`) ;
  montants transmis en **chaîne décimale** (`"1250000.00"`) avec la devise.
- Pagination : `?page=1&taille=50` (taille maximale 200) ; réponse
  `{ "donnees": [...], "page": 1, "taille": 50, "total": 1234 }`.
- Filtres explicites (`?statut=EN_SERVICE&structureId=...`), tri `?tri=-dateAcquisition`,
  recherche `?q=`.
- Les **actions métier** sont des sous-ressources explicites, jamais de simples PATCH
  de statut : `POST /biens/{id}/transferts`, `POST /biens/{id}/propositions-reforme`.
- Idempotence : en-tête `Idempotency-Key` obligatoire sur les POST créant un
  mouvement, une acquisition ou un export comptable.
- Concurrence : `ETag` / `If-Match` (champ `version`) ; conflit → `409`.
- Erreurs au format **RFC 9457 (Problem Details)** :

```json
{
  "type": "https://sigp/erreurs/transition-interdite",
  "title": "Transition d'état interdite",
  "status": 422,
  "detail": "Un bien au statut CEDE ne peut pas être transféré.",
  "code": "BIEN_TRANSITION_INTERDITE",
  "regle": "RG-ETAT",
  "correlationId": "c0a8012e-..."
}
```

| Code | Usage |
|------|-------|
| 400 | Requête mal formée / validation de format |
| 401 | Non authentifié |
| 403 | Rôle ou périmètre insuffisant |
| 404 | Ressource inexistante **ou hors périmètre** (ne pas révéler l'existence) |
| 409 | Conflit de version, doublon |
| 422 | Règle de gestion violée |

## 2. Ressources principales

| Méthode | Chemin | Description |
|---------|--------|-------------|
| GET | `/biens` | Liste filtrée et paginée |
| POST | `/biens` | Création (acquisition) — statut brouillon |
| GET | `/biens/{id}` | Fiche complète |
| PATCH | `/biens/{id}` | Modification des données descriptives (hors champs comptables verrouillés) |
| GET | `/biens/par-code/{codePatrimoine}` | Résolution d'un scan QR |
| GET | `/biens/{id}/historique` | Mouvements et audit |
| GET | `/biens/{id}/plan-amortissement` | Plan calculé |
| POST | `/biens/{id}/simulations-amortissement` | Simulation sans enregistrement |
| GET | `/biens/{id}/etiquette` | Étiquette PDF/PNG (QR) |
| POST | `/biens/etiquettes` | Impression d'étiquettes par lot |
| POST | `/biens/{id}/affectations` | Affectation |
| POST | `/biens/{id}/transferts` | Transfert entre structures |
| POST | `/biens/{id}/mises-en-maintenance` | Mise en maintenance |
| POST | `/biens/{id}/propositions-reforme` | Proposition de réforme |
| POST | `/mouvements/{id}/soumission` | Soumission à validation |
| POST | `/mouvements/{id}/validation` | Validation (autre utilisateur que l'initiateur) |
| POST | `/mouvements/{id}/rejet` | Rejet motivé |
| POST | `/mouvements/{id}/annulation` | Contre-mouvement |
| GET/POST | `/campagnes-inventaire` | Campagnes |
| GET | `/campagnes-inventaire/{id}/paquet-synchronisation` | Données embarquées pour le mobile |
| POST | `/campagnes-inventaire/{id}/comptages:synchroniser` | Envoi des comptages (lot, idempotent) |
| GET | `/campagnes-inventaire/{id}/ecarts` | Écarts de rapprochement |
| POST | `/campagnes-inventaire/{id}/cloture` | Clôture et PV |
| GET/POST | `/exercices` ; `POST /exercices/{id}/calcul-dotations` ; `POST /exercices/{id}/cloture` | Comptabilité |
| POST | `/exports-comptables` | Génération d'un lot d'écritures |
| GET/POST | `/ordres-travail`, `/plans-maintenance`, `/contrats` | Maintenance |
| GET/POST | `/reformes`, `/commissions-reforme`, `/cessions` | Sortie |
| GET/POST | `/referentiels/{structures|sites|localisations|categories|fournisseurs}` | Référentiels |
| POST | `/imports` ; `GET /imports/{id}` | Import de masse asynchrone (suivi + rapport de rejets) |
| GET | `/rapports/{code}?format=pdf|xlsx|csv` | États |
| GET | `/tableau-de-bord` | Indicateurs |

Les traitements longs renvoient `202 Accepted` avec un lien `/taches/{id}` permettant
de suivre la progression.

## 3. Exemple de schéma OpenAPI (extrait)

```yaml
openapi: 3.1.0
info: { title: SIGP API, version: 1.0.0 }
paths:
  /api/v1/biens/{id}/transferts:
    post:
      summary: Transférer un bien vers une autre structure
      operationId: transfererBien
      parameters:
        - { name: id, in: path, required: true, schema: { type: string, format: uuid } }
        - { name: Idempotency-Key, in: header, required: true, schema: { type: string } }
      requestBody:
        required: true
        content:
          application/json:
            schema: { $ref: '#/components/schemas/DemandeTransfert' }
      responses:
        '201': { description: Mouvement créé (brouillon ou soumis) }
        '403': { $ref: '#/components/responses/Interdit' }
        '422': { $ref: '#/components/responses/RegleViolee' }
components:
  schemas:
    DemandeTransfert:
      type: object
      required: [structureDestinationId, dateMouvement, motif]
      properties:
        structureDestinationId: { type: string, format: uuid }
        localisationDestinationId: { type: string, format: uuid }
        detenteurDestinationId: { type: string, format: uuid }
        dateMouvement: { type: string, format: date }
        motif: { type: string, minLength: 3, maxLength: 500 }
        soumettreDirectement: { type: boolean, default: false }
```

## 4. Règles de qualité du contrat

- Linting (Spectral) en CI ; rupture de compatibilité détectée (oasdiff) et refusée
  sans montée de version majeure.
- Tests de contrat générés depuis l'OpenAPI ; clients TypeScript générés pour le web
  et le mobile.
- Documentation interactive (Swagger UI / Redoc) disponible hors production.

---

# PARTIE 6 — Sécurité et habilitations

# Sécurité, habilitations et conformité du SIGP

## 1. Rôles types

| Rôle | Responsabilités |
|------|-----------------|
| `ADMIN_SYSTEME` | Utilisateurs, rôles, paramètres techniques ; **aucun** accès en écriture aux données métier |
| `ADMIN_FONCTIONNEL` | Référentiels, catégories, masques de codification, circuits de validation |
| `GESTIONNAIRE_PATRIMOINE` | Saisie des biens et des mouvements, étiquetage, préparation des inventaires |
| `VALIDEUR_PATRIMOINE` | Validation des mouvements et acquisitions |
| `COMPTABLE` | Paramètres comptables, calcul des dotations, exports, clôture d'exercice |
| `CORRESPONDANT_STRUCTURE` | Consultation et demandes de mouvement pour sa structure |
| `AGENT_INVENTAIRE` | Comptage mobile sur les campagnes qui lui sont assignées |
| `SUPERVISEUR_INVENTAIRE` | Pilotage des campagnes, traitement des écarts |
| `TECHNICIEN_MAINTENANCE` | Ordres de travail |
| `MEMBRE_COMMISSION_REFORME` | Avis et décisions de réforme |
| `DIRECTION` | Tableaux de bord et états, lecture seule |
| `AUDITEUR` | Lecture seule globale, y compris le journal d'audit |

## 2. Modèle d'autorisation

Autorisation = **permission** (action sur une ressource) × **périmètre**
(organisation, structure et ses sous-structures, site, catégorie).

- Permissions fines, par exemple `bien:lire`, `bien:creer`, `mouvement:valider`,
  `exercice:cloturer`, `audit:lire`.
- Le contrôle est fait **côté serveur**, à chaque requête, dans la couche applicative ;
  l'interface ne fait que masquer ce qui est interdit.
- Le filtrage par périmètre est appliqué dans les repositories (et par RLS PostgreSQL
  en défense en profondeur), y compris pour les exports et les états.

### Matrice extrait (C = créer, L = lire, M = modifier, V = valider)

| Ressource | Gest. | Valid. | Compta. | Corresp. | Agent inv. | Direction | Auditeur |
|-----------|:----:|:-----:|:------:|:-------:|:---------:|:--------:|:-------:|
| Bien | CLM | L | L | L (périmètre) | L (campagne) | L | L |
| Mouvement | CLM | LV | L | C (demande) | – | L | L |
| Plan d'amortissement | L | L | CLM | – | – | L | L |
| Clôture d'exercice | – | – | V | – | – | – | L |
| Comptage | L | – | – | – | CLM | L | L |
| Journal d'audit | – | – | – | – | – | – | L |

### Séparation des tâches

- L'initiateur d'un mouvement soumis à validation ne peut pas le valider (contrôle
  applicatif **et** contrainte en base).
- Un administrateur système ne peut pas s'attribuer de rôle métier sans une seconde
  approbation.
- Les dérogations sont journalisées et revues périodiquement.

## 3. Authentification et sessions

- OIDC (Keycloak ou fournisseur d'identité existant), flux Authorization Code + PKCE
  pour le web et le mobile.
- MFA obligatoire pour les rôles administrateur, valideur et comptable.
- Jetons d'accès courts (≤ 15 min), jetons de rafraîchissement rotatifs ; cookies
  `HttpOnly`, `Secure`, `SameSite`.
- Verrouillage après plusieurs échecs, expiration de session après inactivité.
- Revue trimestrielle des habilitations ; désactivation automatique au départ d'un
  agent (synchronisation GRH).

## 4. Sécurité applicative (OWASP ASVS niveau 2)

- Validation stricte des entrées (schémas), requêtes paramétrées, encodage des sorties.
- Protection CSRF, en-têtes de sécurité (CSP, HSTS, X-Content-Type-Options).
- Contrôle d'accès objet par objet (prévention des IDOR) testé automatiquement.
- Téléversements : liste blanche des types MIME, taille maximale, antivirus, stockage
  hors racine web, URL signées à durée limitée.
- Limitation de débit sur l'authentification et les exports.
- Secrets dans un coffre (Vault ou gestionnaire de secrets), jamais dans le dépôt.
- Analyse des dépendances (SCA), SAST et DAST en CI ; test d'intrusion avant la mise
  en production.

## 5. Journal d'audit

- Événements tracés : connexion/déconnexion, échecs d'authentification, création,
  modification (avant/après), validation, rejet, annulation, export, impression
  d'étiquettes, changements d'habilitation, clôture/réouverture d'exercice.
- Append-only, chaîné par hash, horodaté en UTC, avec identifiant de corrélation.
- Conservation conforme aux obligations comptables (en général 10 ans pour les
  pièces comptables — à confirmer).

## 6. Données personnelles

- Données concernées : agents détenteurs (nom, matricule, fonction, contact).
- Minimisation, finalité déclarée, durée de conservation définie, droits des personnes.
- Conformité à la loi nationale (Côte d'Ivoire : loi n° 2013-450 relative à la
  protection des données à caractère personnel, autorité ARTCI) et au RGPD si applicable.
- Chiffrement en transit (TLS 1.2+) et au repos (disque/base, sauvegardes).

## 7. Analyse de risques (à compléter)

| Risque | Impact | Mesures |
|--------|--------|---------|
| Détournement de bien masqué par une sortie frauduleuse | Élevé | Séparation des tâches, validation, audit, inventaire contradictoire |
| Altération des valeurs comptables | Élevé | Champs verrouillés après validation, exercice clôturé, audit chaîné |
| Fuite de données par export | Moyen | Périmètre appliqué aux exports, traçage, limitation |
| Perte de données | Élevé | Sauvegardes chiffrées, testées, hors site ; PRA |
| Indisponibilité pendant l'inventaire | Moyen | Mode hors ligne mobile |

---

# PARTIE 7 — Réalisation

# Réalisation du SIGP — de la conception au code livré

Ce guide transforme les livrables de conception (phases 1 à 7) en application
fonctionnelle. Exemples en TypeScript (NestJS + PostgreSQL + React) ; la démarche est
identique avec Spring Boot.

## 1. Mise en place du socle (itération 0)

1. Créer le dépôt (monorepo) selon l'arborescence de la partie 3 (Architecture technique) :
   `apps/api`, `apps/web`, `apps/mobile`, `packages/contracts`, `infra`, `docs`.
2. Initialiser chaque application avec son générateur officiel
   (`nest new`, `create-next-app` ou `vite`, `create-expo-app` / `flutter create`).
3. Ajouter `docker-compose.yml` pour le développement : PostgreSQL, Keycloak, MinIO,
   Redis, Mailpit.
4. Configurer outillage et qualité : lint, formatage, vérification des types,
   hooks de pré-commit, Conventional Commits.
5. Mettre en place la CI décrite dans la partie 8 (Qualité, tests et exploitation)
   **avant** la première fonctionnalité.
6. Brancher l'authentification OIDC et le contrôle des permissions (garde globale),
   le journal d'audit, l'identifiant de corrélation, la gestion des erreurs
   Problem Details et la pagination standard.
7. Écrire la première migration (organisations, utilisateurs, rôles, référentiels).

**Critère de sortie** : un utilisateur se connecte, voit un tableau de bord vide, la CI
est verte, le déploiement en intégration est automatique.

## 2. Ordre de réalisation des modules

Respecter les dépendances : un module n'est commencé que lorsque ceux dont il dépend
sont livrés et testés.

| Itération | Module | Contenu livré | Dépend de |
|-----------|--------|---------------|-----------|
| 1 | Référentiel | Structures (arbre), sites, localisations, catégories, fournisseurs, agents ; import CSV | Socle |
| 2 | Patrimoine | Fiche bien, codification RG-001, attributs par catégorie, recherche, étiquettes QR | Référentiel |
| 3 | Mouvement | Affectation, transfert, circuit soumission/validation, bons PDF, historique | Patrimoine |
| 4 | Comptabilité | Exercices, plans d'amortissement, calcul annuel, clôture, export d'écritures | Patrimoine, Mouvement |
| 5 | Inventaire | Campagnes, application mobile hors ligne, synchronisation, écarts, PV | Mouvement |
| 6 | Maintenance | Plans préventifs, ordres de travail, contrats, garanties, alertes | Patrimoine |
| 7 | Cession | Proposition de réforme, commission, sortie comptable | Mouvement, Comptabilité |
| 8 | Documents et reporting | GED, états réglementaires, tableaux de bord, exports | Tous |
| 9 | Reprise des données | Imports de l'existant, contrôles de totaux, bascule | Tous |

Chaque itération suit le même cycle : user stories prêtes → migration → domaine et tests
→ cas d'usage → API (contrat d'abord) → écrans → tests E2E → démonstration → recette.

## 3. Code de référence du domaine

### 3.1 Machine à états du bien

```ts
export type StatutBien =
  | 'EN_COMMANDE' | 'RECEPTIONNE' | 'EN_SERVICE' | 'EN_MAINTENANCE' | 'EN_STOCK'
  | 'PROPOSE_REFORME' | 'REFORME' | 'CEDE' | 'DETRUIT' | 'PERDU_VOLE' | 'SORTI';

const TRANSITIONS: Record<StatutBien, readonly StatutBien[]> = {
  EN_COMMANDE: ['RECEPTIONNE'],
  RECEPTIONNE: ['EN_SERVICE'],
  EN_SERVICE: ['EN_MAINTENANCE', 'EN_STOCK', 'PROPOSE_REFORME', 'PERDU_VOLE'],
  EN_MAINTENANCE: ['EN_SERVICE'],
  EN_STOCK: ['EN_SERVICE', 'PROPOSE_REFORME'],
  PROPOSE_REFORME: ['EN_SERVICE', 'REFORME'],
  REFORME: ['CEDE', 'DETRUIT'],
  PERDU_VOLE: ['EN_SERVICE', 'SORTI'],
  CEDE: [], DETRUIT: [], SORTI: [],
};

export class TransitionInterditeError extends Error {
  readonly code = 'BIEN_TRANSITION_INTERDITE';
  constructor(de: StatutBien, vers: StatutBien) {
    super(`Transition interdite : ${de} → ${vers}`);
  }
}

export class Bien {
  constructor(
    readonly id: string,
    readonly codePatrimoine: string,
    private _statut: StatutBien,
    private readonly evenements: EvenementDomaine[] = [],
  ) {}

  get statut() { return this._statut; }

  changerStatut(vers: StatutBien, motif: string, auteurId: string, date: Date) {
    if (!TRANSITIONS[this._statut].includes(vers)) {
      throw new TransitionInterditeError(this._statut, vers);
    }
    const de = this._statut;
    this._statut = vers;
    this.evenements.push({ type: 'BienStatutModifie', bienId: this.id, de, vers, motif, auteurId, date });
  }

  extraireEvenements(): EvenementDomaine[] {
    return this.evenements.splice(0);
  }
}
```

### 3.2 Calcul de l'amortissement linéaire (RG-004, RG-005, RG-007)

Montants en décimal exact (`decimal.js`), convention 30/360, arrondi au centime
« demi supérieur », dernière annuité absorbant l'écart.

```ts
import Decimal from 'decimal.js';

export interface ParametresLineaire {
  valeurOrigine: Decimal;
  valeurResiduelle: Decimal;
  dureeMois: number;
  dateMiseEnService: { annee: number; mois: number; jour: number };
}

export interface Annuite {
  exercice: number;
  jours: number;
  dotation: Decimal;
  cumulFin: Decimal;
  vncFin: Decimal;
}

const joursRestantsDansAnnee360 = (mois: number, jour: number) =>
  (12 - mois) * 30 + (30 - Math.min(jour, 30)) + 1;

export function planLineaire(p: ParametresLineaire): Annuite[] {
  const base = p.valeurOrigine.minus(p.valeurResiduelle);
  if (base.lte(0) || p.dureeMois <= 0) return [];

  const annuitePleine = base.times(12).dividedBy(p.dureeMois);
  const plan: Annuite[] = [];
  let cumul = new Decimal(0);
  let exercice = p.dateMiseEnService.annee;
  let jours = joursRestantsDansAnnee360(p.dateMiseEnService.mois, p.dateMiseEnService.jour);

  while (cumul.lt(base)) {
    const theorique = annuitePleine.times(jours).dividedBy(360)
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    const dotation = Decimal.min(theorique, base.minus(cumul));
    cumul = cumul.plus(dotation);
    plan.push({
      exercice, jours, dotation, cumulFin: cumul,
      vncFin: p.valeurOrigine.minus(cumul),
    });
    exercice += 1;
    jours = 360;
  }
  return plan;
}
```

Tests attendus (cas de la partie 8 (Qualité, tests et exploitation)) :

```ts
it('prorata : mise en service le 1er juillet', () => {
  const plan = planLineaire({
    valeurOrigine: new Decimal(1_200_000), valeurResiduelle: new Decimal(0),
    dureeMois: 60, dateMiseEnService: { annee: 2026, mois: 7, jour: 1 },
  });
  expect(plan.map(a => a.dotation.toNumber()))
    .toEqual([120_000, 240_000, 240_000, 240_000, 240_000, 120_000]);
  expect(plan.at(-1)!.vncFin.toNumber()).toBe(0);
});
```

Compléter sur le même modèle : dégressif avec bascule en linéaire (RG-006), arrêt à la
date de sortie (RG-010), révision du plan (nouvelle `version_plan`), composants (RG-009).

### 3.3 Cas d'usage applicatif : transférer un bien

```ts
@Injectable()
export class TransfererBienHandler {
  constructor(
    private readonly uow: UniteDeTravail,
    private readonly biens: BienRepository,
    private readonly mouvements: MouvementRepository,
    private readonly autorisation: ServiceAutorisation,
  ) {}

  async executer(cmd: TransfererBienCommande, acteur: Acteur): Promise<string> {
    return this.uow.transaction(async () => {
      const bien = await this.biens.obtenirDansPerimetre(cmd.bienId, acteur);
      this.autorisation.exiger(acteur, 'mouvement:creer', bien.structureId);
      this.autorisation.exiger(acteur, 'mouvement:creer', cmd.structureDestinationId);

      const mouvement = Mouvement.transfert({
        bien, destination: cmd.structureDestinationId,
        date: cmd.dateMouvement, motif: cmd.motif, initiateur: acteur.id,
      });
      if (cmd.soumettreDirectement) mouvement.soumettre();

      await this.mouvements.enregistrer(mouvement);
      return mouvement.id;
    });
  }
}
```

Le repository enregistre dans la même transaction le mouvement, l'entrée du journal
d'audit et les événements dans la table `outbox_evenement`. La validation
(`ValiderMouvementHandler`) clôture l'affectation courante, crée la nouvelle et refuse
si `valideur === initiateur` (RG-012).

## 4. Réalisation du front web

- Une route par écran de la phase 3 ; client API généré depuis l'OpenAPI.
- Gestion des données serveur avec TanStack Query (cache, invalidation après mutation).
- Formulaires avec React Hook Form + Zod (schémas alignés sur l'OpenAPI).
- Composants accessibles (shadcn/ui ou équivalent), tableaux paginés côté serveur,
  filtres persistés dans l'URL.
- Affichage des actions selon les permissions renvoyées par l'API
  (`GET /moi/permissions`), sans jamais s'y fier pour la sécurité.
- Montants formatés `Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'XOF' })`.
- États vide, chargement (squelettes), erreur (message + identifiant de corrélation)
  et droits insuffisants sur chaque écran.

## 5. Réalisation de l'application mobile d'inventaire

- Téléchargement du paquet de campagne (biens du périmètre, localisations,
  référentiels) dans une base SQLite locale.
- Scan QR ou code-barres via la caméra ; saisie manuelle en secours.
- Comptages identifiés par UUID généré sur l'appareil, file d'envoi persistante,
  synchronisation par lots idempotents dès que le réseau revient.
- Photos compressées et envoyées en arrière-plan.
- Écran de conflits : le serveur fait foi, le superviseur arbitre.

## 6. Livraison d'une itération

1. Démonstration aux utilisateurs clés sur l'environnement de recette.
2. Mise à jour de la matrice de traçabilité (exigence → story → test).
3. Notes de version, guide utilisateur mis à jour.
4. Mise en production via la chaîne de déploiement, contrôle post-déploiement
   (tests de fumée, tableaux de bord de supervision).
5. Rétrospective et ajustement du backlog.

## 7. Définition de « terminé » pour l'application complète

- [ ] Toutes les exigences `Must` du cahier des charges couvertes et recettées
- [ ] Reprise des données validée par la comptabilité (totaux rapprochés)
- [ ] Tests de performance conformes aux ENF
- [ ] Test d'intrusion réalisé, failles critiques et majeures corrigées
- [ ] Sauvegarde et restauration testées, PRA documenté
- [ ] Utilisateurs formés par profil, documentation livrée
- [ ] PV de recette signé, période de garantie et maintenance organisées

---

# PARTIE 8 — Qualité, tests et exploitation

# Qualité, tests, livraison et exploitation du SIGP

## 1. Stratégie de test (pyramide)

| Niveau | Cible | Outils indicatifs | Seuil |
|--------|-------|-------------------|-------|
| Unitaire domaine | Règles de gestion, machine à états, calcul d'amortissement, codification | JUnit 5 / Vitest | ≥ 90 % du domaine |
| Propriétés | Invariants comptables | jqwik / fast-check | Obligatoire sur l'amortissement |
| Intégration | Repositories, migrations, transactions, outbox | Testcontainers (PostgreSQL réel) | Chaque cas d'usage |
| Contrat | Conformité à l'OpenAPI | Schemathesis / Pact | Toutes les routes |
| Sécurité d'accès | Chaque route × chaque rôle × hors périmètre | Tests paramétrés | 100 % des routes |
| E2E | Parcours critiques | Playwright | Parcours ci-dessous |
| Performance | Exigences ENF-PERF | k6 / Gatling | Avant chaque mise en production majeure |
| Accessibilité | WCAG 2.1 AA | axe-core | Écrans principaux |

### Invariants à tester par propriétés (amortissement)

- Σ dotations = base amortissable à la fin du plan (à l'arrondi près absorbé par la
  dernière annuité).
- VNC ≥ valeur résiduelle à tout instant ; VNC décroissante (hors réévaluation).
- Pour un même jeu d'entrées, le plan est strictement identique (déterminisme).
- Une sortie en cours d'exercice produit une dotation au prorata ≤ dotation pleine.

### Jeux de cas de référence (à valider avec la comptabilité)

| Cas | Données | Attendu |
|-----|---------|---------|
| Linéaire, mise en service le 1er janvier | 1 200 000 XOF, 5 ans | 240 000 / an pendant 5 ans |
| Linéaire, prorata | 1 200 000 XOF, 5 ans, mise en service le 1er juillet (convention 360 jours) | An 1 : 120 000 ; ans 2 à 5 : 240 000 ; an 6 : 120 000 |
| Terrain | Non amortissable | Aucune dotation |
| Cession en cours d'exercice | Sortie au 31 mars | Dotation sur 3 mois, VNC de sortie, plus/moins-value |

### Parcours E2E critiques

1. Acquisition → validation → étiquette → affectation → visibilité dans les listes.
2. Transfert soumis puis validé par un autre utilisateur ; refus si même utilisateur.
3. Campagne d'inventaire : synchronisation mobile hors ligne → écarts → régularisation → PV.
4. Calcul des dotations → clôture d'exercice → tentative de modification rétroactive refusée.
5. Proposition de réforme → décision de la commission → cession → sortie comptable.

## 2. Qualité du code

- Formatage et linting automatiques (Spotless/Checkstyle ou ESLint/Prettier).
- Analyse statique et dette technique suivies (SonarQube) avec quality gate bloquante.
- Revue de code obligatoire : lisibilité, respect des frontières de modules, tests,
  sécurité, performance des requêtes (pas de N+1, index présents).
- Conventional Commits, versionnement sémantique, changelog généré.

## 3. Intégration et livraison continues

Pipeline à chaque demande de fusion :

1. Installation, lint, vérification des types.
2. Tests unitaires et de propriétés.
3. Tests d'intégration (Testcontainers) et de migrations (base vierge + base de la
   version précédente).
4. Lint OpenAPI + détection des ruptures de contrat.
5. SAST, SCA, scan des secrets, scan des images de conteneur.
6. Construction des images signées.
7. Déploiement automatique en intégration, puis tests E2E.

Promotion vers recette, préproduction et production sur validation, avec la même
image (build once, deploy many). Migrations de base rétrocompatibles (expand/contract)
pour permettre un retour arrière.

## 4. Recette

- Cahier de recette dérivé des critères d'acceptation ; données de recette
  anonymisées et représentatives.
- Recette fonctionnelle par les utilisateurs clés de chaque profil ; recette comptable
  par la direction financière (rapprochement des états avec la balance).
- Critère d'acceptation : zéro anomalie bloquante, zéro majeure non contournée,
  PV signé.

## 5. Reprise des données

1. Inventaire des sources et cartographie des champs.
2. Nettoyage : doublons, catégories manquantes, valeurs aberrantes, dates incohérentes.
3. Chargements à blanc successifs avec rapports de rejets.
4. Contrôles de totaux : nombre de biens, valeur brute par compte, cumul des
   amortissements par compte, comparés à la balance comptable.
5. Validation formelle, gel des sources, chargement définitif, contrôle post-bascule.

## 6. Exploitation

- **Observabilité** : logs structurés JSON avec `correlationId`, métriques (latence,
  erreurs, files, tâches), traces distribuées, tableaux de bord et alertes.
- **Sauvegardes** : sauvegarde complète quotidienne + archivage continu des WAL,
  chiffrées, copie hors site, test de restauration mensuel documenté.
- **PRA/PCA** : procédure écrite, testée au moins une fois par an, conforme au RPO/RTO.
- **Runbook** : démarrage/arrêt, déploiement, retour arrière, rotation des secrets,
  incidents courants, réouverture d'exercice, relance d'un export comptable.
- **Maintenance** : correctifs de sécurité mensuels, montées de version des
  dépendances, revue des habilitations, purge/archivage selon la politique de
  conservation.

## 7. Documentation livrée

- Dossier de spécifications fonctionnelles et matrice de traçabilité.
- Dossier d'architecture technique et ADR.
- Spécification OpenAPI et guide d'intégration.
- Guide utilisateur par profil, guide administrateur, supports de formation.
- Manuel d'exploitation (runbook), procédure PRA.
- Rapport de tests, PV de recette, rapport de reprise des données.

---

# ANNEXE A — Gabarit

# Note de cadrage — SIGP

| Champ | Valeur |
|-------|--------|
| Maître d'ouvrage | |
| Maître d'œuvre | |
| Version / date | |
| Statut | Brouillon / En revue / Validé |

## 1. Contexte et problématique
<!-- Situation actuelle, outils existants, difficultés constatées -->

## 2. Objectifs mesurables
| ID | Objectif | Indicateur | Cible |
|----|----------|------------|-------|
| OBJ-01 | | | |

## 3. Périmètre
- **Inclus** :
- **Exclu** :
- **Organisations / sites concernés** :
- **Volumétrie estimée** (biens, utilisateurs, sites) :

## 4. Acteurs et systèmes externes
| Acteur / système | Rôle | Interactions |
|------------------|------|--------------|

## 5. Exigences extraites du cahier des charges
| ID | Type (EF/ENF/RG) | Libellé | Source (§ du CDC) | MoSCoW | Lot |
|----|------------------|---------|-------------------|--------|-----|

## 6. Contraintes
Réglementaires (SYSCOHADA, comptabilité publique, protection des données), techniques
(hébergement, SSO existant), budgétaires, calendaires.

## 7. Hypothèses et questions ouvertes
| ID | Question | Hypothèse retenue en attendant | Destinataire | Statut |
|----|----------|-------------------------------|--------------|--------|

## 8. Découpage en lots
| Lot | Contenu | Critère de mise en production |
|-----|---------|-------------------------------|

## 9. Risques projet
| Risque | Probabilité | Impact | Mesure |
|--------|-------------|--------|--------|

## 10. Gouvernance
Comité de pilotage, comité de suivi, circuit de validation des livrables.

---

# ANNEXE B — Gabarit

# US-<numéro> — <titre court>

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-xxx, RG-xxx |
| Module | patrimoine / mouvement / inventaire / comptabilite / ... |
| Priorité | Must / Should / Could |
| Lot | |

## Récit
**En tant que** <rôle>,
**je veux** <action>,
**afin de** <bénéfice métier>.

## Règles de gestion appliquées
- RG-xxx : …

## Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Transfert d'un bien entre structures

  Scénario: Transfert validé par un second utilisateur
    Étant donné un bien "DAF-INF-2026-000123" au statut "EN_SERVICE" affecté à la structure "DAF"
    Et un gestionnaire "Kouassi" ayant le périmètre "DAF"
    Quand "Kouassi" soumet un transfert vers la structure "DRH" au 2026-12-01
    Et que le valideur "Traoré" valide le mouvement
    Alors l'affectation vers "DAF" est clôturée au 2026-11-30
    Et une affectation active vers "DRH" débute le 2026-12-01
    Et un bon de mouvement PDF est disponible
    Et le journal d'audit contient la soumission et la validation

  Scénario: L'initiateur ne peut pas valider son propre mouvement
    Étant donné un transfert soumis par "Kouassi"
    Quand "Kouassi" tente de le valider
    Alors la demande est refusée avec le code "SEPARATION_DES_TACHES"
```

## Interface
- Écran / maquette :
- États : vide, chargement, erreur, droits insuffisants, mobile.

## Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|

## Impacts
- Données (migrations) :
- API (routes) :
- Comptabilité :
- Notifications :

## Definition of Ready
- [ ] Critères d'acceptation testables
- [ ] Règles de gestion validées par le métier
- [ ] Maquette disponible ou non nécessaire
- [ ] Dépendances identifiées

---

# ANNEXE C — Gabarit

# ADR-<numéro> — <titre de la décision>

| Champ | Valeur |
|-------|--------|
| Date | AAAA-MM-JJ |
| Statut | Proposé / Accepté / Remplacé par ADR-xxx / Abandonné |
| Décideurs | |
| Exigences concernées | ENF-xxx, EF-xxx |

## Contexte
<!-- Problème à résoudre, forces en présence, contraintes -->

## Options étudiées
| Option | Avantages | Inconvénients | Coût / risque |
|--------|-----------|---------------|---------------|
| A | | | |
| B | | | |

## Décision
<!-- Option retenue et justification -->

## Conséquences
- Positives :
- Négatives / dette acceptée :
- Actions de suivi :
