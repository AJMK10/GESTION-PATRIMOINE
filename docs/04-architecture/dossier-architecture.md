# Dossier d'architecture technique — SIGP

| Champ | Valeur |
|-------|--------|
| Phase | 4 — Architecture technique |
| Version / date | 1.0 — 30/11/2026 |
| Statut | Arrêté par la MOE (mandat du 30/11/2026) |
| Entrées | Note de cadrage v1.0 ; modèle du domaine v1.0 ; registre des décisions v1.0 |
| Décisions détaillées | `adr/ADR-001` à `adr/ADR-013` |

---

## 1. Objectifs d'architecture

| Priorité | Objectif | Exigences |
|---------:|----------|-----------|
| 1 | Exactitude et traçabilité : aucune perte ni altération de mouvement, d'écriture ou d'audit | ENF-SEC-04, EF-MVT-06, RG-DATA-01 |
| 2 | Cloisonnement strict entre sociétés et périmètres | ENF-ARC-05, ENF-SEC-02, RG-T01 |
| 3 | Inventaire mobile fiable hors connexion 5 jours | ENF-MOB-01, EF-INV-02 |
| 4 | Paramétrage sans développement (catégories, attributs, circuits, modèles) | ENF-EXP-01, EF-WKF-01, EF-REF-05 |
| 5 | Performance à 500 000 biens / 300 utilisateurs simultanés | ENF-PERF-01 à 04 |
| 6 | Portabilité : sur site ou cloud souverain, réversibilité | ENF-ARC-07, ENF-SEC-08, ENF-EXP-04 |
| 7 | Maintenabilité par une petite équipe, code cédé au MOA | ENF-EXP-03, ENF-ARC-02 |

## 2. Vue de contexte (C4 niveau 1)

```mermaid
flowchart TB
    subgraph Utilisateurs
      DG[Direction générale]
      DPAT[Directeur du patrimoine]
      GEST[Gestionnaire patrimoine]
      DAF[Direction financière]
      INV[Inventoristes - mobile]
      DET[Détenteurs - portail]
      AUD[Auditeurs / CAC]
      ADM[Administrateurs]
    end
    SIGP((SIGP))
    DG & DPAT & GEST & DAF & AUD & ADM -->|Navigateur HTTPS| SIGP
    INV -->|Application mobile, synchro HTTPS| SIGP
    DET -->|Portail web / mobile| SIGP
    AD[(Annuaire Active Directory)] -->|Comptes, authentification| SIGP
    SIGP -->|Écritures CSV / API, accusés| ERP[(ERP / logiciel comptable)]
    SIGP -->|E-mails| SMTP[(Messagerie SMTP)]
    SIGP -->|SMS| SMS[(Passerelle SMS)]
    BI[(Outil BI)] -->|Vues en lecture seule| SIGP
    SIRH[(SIRH - L2)] -.->|Agents, départs| SIGP
    ACH[(ERP achats - L2)] -.->|Commandes, factures| SIGP
```

## 3. Vue des conteneurs (C4 niveau 2)

```mermaid
flowchart LR
    subgraph Clients
      WEB[Application web<br/>React + Vite, SPA]
      MOB[Application mobile<br/>React Native / Expo<br/>SQLite chiffrée]
    end
    subgraph Plateforme SIGP
      RP[Reverse proxy / ingress<br/>TLS 1.3, WAF, limitation de débit]
      API[API SIGP + BFF web<br/>NestJS - monolithe modulaire<br/>cookie de session HttpOnly]
      WRK[Workers<br/>même code, rôle « worker »<br/>BullMQ]
      KC[Keycloak<br/>OIDC, MFA, fédération AD]
      PG[(PostgreSQL 16 + PostGIS<br/>3 VM Patroni hors cluster)]
      RD[(Valkey<br/>files, cache)]
      S3[(Stockage objet S3<br/>MinIO souscrit ou Ceph RGW)]
      GOT[Gotenberg<br/>génération PDF]
      CLAM[ClamAV<br/>antivirus des fichiers]
      OBS[Observabilité<br/>OpenTelemetry, Prometheus,<br/>Grafana, Loki]
    end
    WEB & MOB --> RP --> API
    API -->|OIDC code + PKCE, échange des jetons| KC
    MOB -->|OIDC + PKCE, jetons dans le coffre du terminal| KC
    WEB -.->|redirection navigateur pour la connexion| KC
    API --> PG & RD & S3 & GOT & CLAM
    WRK --> PG & RD & S3 & GOT
    KC -->|LDAP| AD[(AD)]
    WRK -->|SMTP / SMS / fichiers ERP| EXT[(Systèmes externes)]
    API & WRK --> OBS
```

| Conteneur | Rôle | Mise à l'échelle |
|-----------|------|------------------|
| Application web | Back-office, portail détenteur ; client API généré depuis l'OpenAPI | Fichiers statiques derrière le proxy |
| Application mobile | Inventaire hors ligne, scan, photos, déclaration d'incident | Android / iOS ; MDM recommandé |
| API | Toutes les règles métier ; REST `/api/v1` ; sans état | Horizontale (≥ 2 répliques) |
| Workers | Calcul des dotations, imports, rapprochement d'inventaire, génération d'états et de PDF, notifications, publication des événements (outbox), exports ERP | Horizontale, par file |
| Keycloak | Authentification, MFA, sessions, fédération AD | 2 répliques |
| PostgreSQL | Données métier, audit, outbox ; PostGIS pour les coordonnées | 3 VM dédiées hors Kubernetes : Patroni + etcd, primaire, réplica synchrone non strict, réplica asynchrone pour les états lourds (D-14) |
| Valkey (compatible Redis) | Files BullMQ, cache des permissions et des référentiels, limitation de débit ; l'outbox reste la source de vérité (D-15) | Sentinel |
| Stockage objet S3 | Pièces jointes, photos, PDF générés, fichiers d'import / export ; chiffrement côté serveur, *object lock* ; produit : MinIO sous souscription ou Ceph RGW (D-16) | Distribué 4 nœuds (production) |
| Gotenberg | HTML → PDF (PV, bordereaux, étiquettes, états) | Horizontale |

## 4. Vue des composants de l'API (C4 niveau 3)

```mermaid
flowchart TB
    subgraph Transverse
      AUTH[identite]
      AUDIT[audit]
      WKF[workflow]
      DOC[document]
      NOTIF[notification]
    end
    REF[referentiel] --> PAT[patrimoine]
    ACQ[acquisition] --> PAT
    PAT --> MVT[mouvement]
    MVT --> CPT[comptabilite]
    PAT --> CPT
    INV[inventaire] --> MVT
    INV --> SOR[sortie]
    SOR --> CPT
    SOR --> PAT
    REP[reporting] -.lecture.-> PAT & MVT & CPT & INV & SOR
    PORT[portail] --> MVT & PAT
```

Structure de chaque module (hexagonale) :

```
apps/api/src/modules/<module>/
├── domain/          # entités, objets valeur, règles, événements — TypeScript pur
├── application/     # cas d'usage (commandes / requêtes), ports, transactions
├── infrastructure/  # repositories SQL, adaptateurs externes
└── interface/       # contrôleurs REST, DTO, mappers
```

Règles de dépendance, vérifiées en CI par `dependency-cruiser` :

1. `domain` n'importe rien d'autre que `domain` et la bibliothèque partagée `shared-kernel` (types `Montant`, `Periode`, erreurs métier).
2. Un module n'importe jamais l'`infrastructure` ni le `domain` d'un autre module : il utilise son **port applicatif public** (`<module>/application/api.ts`) ou réagit à ses événements.
3. Aucune requête SQL ne traverse les tables d'un autre module, sauf dans `reporting`, qui lit des **vues de reporting** dédiées (schéma `reporting`).
4. `workflow` ne dépend d'aucun module métier ; les modules s'enregistrent auprès de lui (types de pièce, actions de fin).

### 4.1 Flux d'une commande métier (ex. validation d'un transfert)

```mermaid
sequenceDiagram
    participant U as Valideur
    participant C as Contrôleur REST
    participant H as Cas d'usage ValiderPiece
    participant A as Autorisation
    participant D as Domaine (PieceMouvement, Bien)
    participant R as Repositories
    participant O as Outbox
    U->>C: POST /pieces-mouvement/{id}/validation (If-Match, Idempotency-Key)
    C->>H: commande + acteur + entité de travail
    H->>A: exiger(mouvement:valider, périmètre, seuil)
    H->>R: charger pièce et biens (verrou optimiste)
    H->>D: piece.valider(acteur) — RG-DRT-01, transitions
    D-->>H: événements de domaine
    H->>R: enregistrer pièce, biens, affectations
    H->>O: insérer événements + entrée d'audit chaînée
    Note over H,O: une seule transaction PostgreSQL
    H-->>C: 200 + nouvelle version
    O-->>O: worker publie vers comptabilité, notification
```

## 5. Décisions structurantes (résumé des ADR)

| ADR | Décision | Raison principale |
|-----|----------|-------------------|
| ADR-001 | Monolithe modulaire hexagonal | Exploitation simple sur site, transactions ACID entre biens, mouvements et écritures ; extraction possible plus tard |
| ADR-002 | TypeScript de bout en bout (NestJS, React, React Native) | Un seul langage pour web, mobile et API ; types partagés ; vivier de compétences local |
| ADR-003 | Migrations SQL versionnées (Flyway) | Exploite les fonctions PostgreSQL (contraintes d'exclusion, RLS, partitions) que les ORM gèrent mal |
| ADR-004 | Attributs dynamiques en `JSONB` + JSON Schema | Paramétrage sans migration, filtrage indexé (GIN) |
| ADR-005 | Keycloak fédéré à l'AD | OIDC + SAML + MFA + LDAP, open source, hébergeable sur site |
| ADR-006 | Outbox transactionnelle + BullMQ | Aucune écriture comptable perdue ou dupliquée |
| ADR-007 | Mobile : SQLite chiffrée, lots idempotents, serveur maître | 5 jours hors ligne, conflits arbitrés |
| ADR-008 | MinIO + Gotenberg | Stockage objet souverain, PDF fidèles aux modèles HTML |
| ADR-009 | Recherche PostgreSQL (plein texte + trigrammes) | Suffisant à 500 000 biens, un composant de moins |
| ADR-010 | Montants décimaux exacts | Aucune erreur d'arrondi flottant |
| ADR-011 | Cloisonnement `entite_id` + RLS | Défense en profondeur |
| ADR-012 | Moteur de workflow interne | Besoin limité (validation séquentielle / parallèle, seuils, délégation, escalade), BPMN surdimensionné |
| ADR-013 | Kubernetes sur site, Compose en développement | Portabilité, déploiements sans interruption |

## 6. Choix de conception clés

### 6.1 Données et historisation
- Toute table métier porte `id UUID` (généré par l'application, compatible hors ligne), `entite_id`, colonnes de création / modification et `version` (verrouillage optimiste → `409` + `ETag`).
- Pas de suppression physique ; affectations historisées par intervalles (`daterange`, contrainte d'exclusion) ; plans d'amortissement versionnés ; lignes comptabilisées en insertion seule.
- Piste d'audit en insertion seule, chaînée par empreinte SHA-256, partitionnée par année ; le rôle applicatif n'a pas le droit `UPDATE` / `DELETE` sur la table.

### 6.2 Numérotation sans trou (RG-T07, RG-ADM-04)
- Table `sequence_numerotation` (clé = type de pièce, entité, exercice ; ou combinaison des segments du masque) mise à jour par `UPDATE … RETURNING` **dans la transaction de validation** : en cas d'échec, l'incrément est annulé avec la transaction, donc sans trou.
- Les brouillons portent un identifiant provisoire ; le numéro définitif est attribué à la validation.

### 6.3 Moteur d'amortissement
- Service de domaine pur (`comptabilite/domain/moteur`) : entrées = paramètres du plan + paramètres d'entité (convention de prorata, arrondi) + événements du bien (mise en service, révisions, dépréciations, sortie) ; sortie = lignes par période.
- Déterministe : mêmes entrées ⇒ mêmes lignes (tests par propriétés).
- Traitement de masse en lots de 5 000 biens par worker, idempotent par (période, plan, bien), reprise sur incident ; objectif < 30 min pour 500 000 biens avec 4 workers.

### 6.4 Événements et intégrations
- Événements de domaine écrits dans `outbox_evenement` dans la transaction métier ; un worker les publie (BullMQ) puis marque `publie_le`.
- Consommateurs idempotents (table `evenement_traite`).
- Export ERP : lots d'écritures avec clé d'idempotence ; statut Généré → Transmis → Intégré / Rejeté ; l'ERP accuse réception par `POST /lots-export/{id}/accuses`.
- Webhooks sortants (L2) alimentés par la même outbox.

### 6.5 Mobile hors ligne
- Paquet de zone téléchargé (biens attendus, locaux, référentiels utiles), chiffré au repos (SQLCipher), clé protégée par le magasin sécurisé du terminal ; déverrouillage hors ligne par code PIN.
- Constats identifiés par UUID générés sur le terminal ; file d'envoi persistante ; synchronisation par lots de 500 constats, idempotente ; photos envoyées en arrière-plan (compression à 1 600 px, JPEG 80 %).
- Le serveur fait foi : un conflit (même bien dans deux zones, bien déplacé entre-temps) est enregistré et présenté au chef d'équipe.

### 6.6 Reporting
- Schéma `reporting` : vues et vues matérialisées (situation des biens, tableau des immobilisations par compte, dotations par période) rafraîchies après chaque traitement de dotation et chaque nuit.
- États lourds générés par les workers en asynchrone (`202` + suivi), servis depuis le réplica en lecture.
- Accès BI : rôle PostgreSQL en lecture seule sur le schéma `reporting`, avec RLS par entité.

### 6.7 Sécurité (détail en phase 7)
- Jetons d'accès de 10 minutes, rafraîchissement rotatif ; web : modèle « BFF léger » — jetons conservés côté serveur, cookie `HttpOnly`, `Secure`, `SameSite=Strict`.
- Contrôle d'autorisation dans chaque cas d'usage (permission × périmètre × seuil) ; filtrage des lectures dans les repositories ; RLS en défense en profondeur.
- Fichiers : liste blanche MIME, 20 Mo, antivirus, URL signées de 5 minutes.

### 6.8 Langue et libellés (ENF-ERG-02, RG-T12)
- Aucun libellé en dur : web et mobile utilisent `i18next` avec des catalogues JSON par langue (`fr` livré en L1, `en` en L3) ; les modèles de PDF (Handlebars) lisent les mêmes catalogues.
- Les messages d'erreur de l'API portent un code stable (`BIEN_TRANSITION_INTERDITE`…) et un libellé résolu selon l'en-tête `Accept-Language` (français par défaut).
- Les libellés des référentiels paramétrables (catégories, motifs…) sont des données : une colonne de traduction pourra être ajoutée en L3 sans changer le modèle des clés.
- Formats localisés : dates `JJ/MM/AAAA`, séparateur des milliers espace insécable, montants XOF sans décimale (Q-03).

## 7. Exigences non fonctionnelles chiffrées

| ID | Exigence | Cible retenue | Mesure / vérification |
|----|----------|---------------|-----------------------|
| ENF-PERF-01 | Volumétrie | 500 000 biens, 2 000 nommés, 300 simultanés ; jeu de test à 600 000 biens | Test de charge k6, 300 utilisateurs virtuels, 30 min |
| ENF-PERF-02 | Écrans | p95 < 2 s (objectif interne < 1 s pour les fiches et listes paginées) | k6 + traces OpenTelemetry |
| ENF-PERF-03 | États courants | p95 < 10 s ; états lourds en asynchrone avec notification | Mesure par état E01–E18 |
| ENF-PERF-04 | Calcul annuel | < 30 min pour 500 000 biens × 2 plans | Test sur le jeu de 600 000 biens |
| ENF-ERG-03 | Scan + constat | < 10 s par bien ; réponse locale du scan < 300 ms | Test terrain sur terminal cible |
| ENF-ERG-04 | Recherche globale | p95 < 1 s sur 500 000 biens | Index GIN plein texte + trigrammes |
| ENF-DISP-01 | Disponibilité | ≥ 99,5 % en heures ouvrées | Sonde externe, tableau de bord Grafana |
| ENF-PRA-01 | RPO / RTO | RPO ≤ 15 min (archivage WAL continu) ≤ 24 h exigé ; RTO ≤ 4 h | Test de restauration trimestriel (SEC-09) |
| ENF-SEC-09 | Sauvegardes | Base : complète hebdomadaire + incrémentale quotidienne + WAL continu (pgBackRest) ; MinIO : réplication vers site distant ; rétention 90 jours ; chiffrées | Rapport de test de restauration |
| ENF-MOB-01 | Hors ligne | 5 jours, 50 000 biens, 5 000 photos par terminal | Test d'endurance |
| ENF-EVOL-01 | Montée en charge | API et workers sans état, horizontaux | Test à 2× la charge |

### Dimensionnement de production (hypothèse à 500 000 biens)

| Composant | Ressources | Volume estimé à 5 ans |
|-----------|-----------|------------------------|
| API | 3 répliques × 2 vCPU / 4 Go | — |
| Workers | 4 répliques × 2 vCPU / 4 Go | — |
| PostgreSQL | 3 VM (primaire + 2 réplicas), 8 vCPU / 32 Go chacune, SSD | ≈ 170 Go à 5 ans (biens 3 Go, mouvements 10 Go, lignes d'amortissement mensuelles ≈ 120 M lignes pour 2 plans soit ≈ 40 Go, audit 80 Go, index) — D-18 |
| MinIO | 4 nœuds, 2 To utiles au départ | ≈ 3 à 5 To (photos, PDF, pièces) |
| Keycloak, Valkey, Gotenberg, observabilité | 6 vCPU / 12 Go au total | — |

## 8. Environnements et déploiement

| Environnement | Usage | Données |
|---------------|-------|---------|
| Développement | Poste développeur, Docker Compose (PostgreSQL, Keycloak, MinIO, Valkey, Mailpit, Gotenberg) | Jeu de démonstration |
| Intégration | Déploiement automatique à chaque fusion, tests E2E | Jeu de démonstration |
| Recette | Recette utilisateur et comptable | Données de reprise anonymisées |
| Préproduction | Iso-production, tests de charge, d'intrusion, répétitions de bascule | Copie anonymisée de production |
| Production | Exploitation | Réelles |

- Une seule image par version, promue d'environnement en environnement (build once, deploy many) ; images signées.
- Migrations rétrocompatibles (expand / contract) pour permettre un retour arrière applicatif sans restauration.
- Déploiement progressif (rolling), contrôles de santé, tests de fumée post-déploiement.

## 9. Arborescence du dépôt

```
sigp/
├── apps/
│   ├── api/            # NestJS — modules métier, rôle « api » ou « worker »
│   ├── web/            # React + Vite
│   └── mobile/         # React Native / Expo
├── packages/
│   ├── contracts/      # OpenAPI 3.1 + clients TypeScript générés
│   ├── shared-kernel/  # Montant, Periode, erreurs métier, utilitaires de dates
│   └── ui/             # composants accessibles partagés
├── db/
│   └── migrations/     # V001__*.sql … (Flyway)
├── infra/              # Compose, Helm, CI/CD
└── docs/               # présent dossier
```

## 10. Critère de sortie de la phase 4

| Critère | État |
|---------|------|
| Vues C4 niveaux 1 à 3 | Atteint (§2 à §4) |
| ADR rédigés | Atteint (`adr/ADR-001` à `ADR-013`) |
| ENF chiffrées (performance, disponibilité, volumétrie, RPO/RTO) | Atteint (§7) |
