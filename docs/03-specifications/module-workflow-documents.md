# Spécifications — Module Workflow, documents, signature et notifications (US-090 à US-095)

| Champ | Valeur |
|-------|--------|
| Phase | 3 — Spécifications fonctionnelles |
| Modules | `workflow`, `document`, `notification` |
| Lot | L1 (signature avancée en L2, Q-18 ; OCR des documents scannés en L2, Q-29 ; connecteur vers une GED existante en L3, ENF-INT-07) |
| Version / date | 0.1 — 30/11/2026 |
| Statut | Rédigé — en attente de validation |
| Entrées | Registre des décisions v1.0 (dont Q-09, Q-18, Q-29, Q-32, D-08, D-12) ; note de cadrage v1.0 ; glossaire, modèle du domaine, règles de gestion v1.0 ; CDC Partie II (§0.3, F-WKF-01 à 05, §15, §16) ; dossier d'architecture v1.0 (§4, §6.4) ; `module-referentiel.md`, `module-identite-administration.md`, `module-patrimoine-acquisition.md`, `module-mouvement.md`, `module-inventaire.md` v0.1 |

---

## 0. Dispositions communes aux écrans du module

Ces dispositions s'appliquent à toutes les stories du module ; chaque story ne précise que
ce qui en diffère.

### 0.1 Comportement standard des écrans

Les dispositions du §0.2 de `module-referentiel.md` s'appliquent (liste, chargement, état
vide, erreur, droits insuffisants, conflit de modification, suppression, historique,
accessibilité). Différences propres au module :

| Situation | Comportement attendu |
|-----------|----------------------|
| Mobile | Ordinateur et tablette : toutes les fonctions. Smartphone : corbeille de tâches complète (approuver, rejeter, renvoyer, demander un avis, déléguer, signer), centre de notifications, préférences, consultation des documents ; l'éditeur de circuits et l'éditeur de modèles ne sont pas proposés sur smartphone (décision MOE) |
| Tâche traitée entre-temps | Si une autre personne a traité la tâche (tâche de rôle, étape parallèle « un seul »), message « Cette tâche a été traitée par <utilisateur> à <heure> » ; aucune action n'est appliquée |
| Pièce modifiée entre-temps | Toute action d'un valideur ou d'un signataire porte sur la version affichée (`If-Match` / empreinte) ; si la pièce a changé, l'action est refusée et la nouvelle version est présentée |
| Indicateur de délai | Chaque tâche affiche son échéance ; « en retard » en rouge avec icône et texte |

### 0.2 Principe de généricité (dossier d'architecture §4, `modele-domaine.md` §1.1)

- Le module `workflow` **ne connaît aucune règle métier**. Chaque module propriétaire
  enregistre auprès de lui ses **types de pièce** avec : les variables disponibles pour les
  conditions (montant de référence, catégorie, entité, site, type de transfert…), les
  **acteurs contextuels** qu'il sait résoudre (ex. `chefServiceCedant`,
  `responsableSiteReceveur`, `detenteurDestination`, `membresCommission`), et le modèle de
  document à présenter au valideur.
- À la soumission, le module propriétaire demande le démarrage d'une `InstanceCircuit` ; le
  workflow résout les valideurs, crée les `Tache`, gère délais, relances, escalades et
  délégations, puis publie `PieceValidee`, `PieceRejetee` ou `PieceRenvoyee`. **Seul le
  module propriétaire applique les effets** (statut, numérotation, écritures).
- Le montant de référence est fourni par le module propriétaire (Q-32 : VNC, ou valeur
  d'origine si le bien n'est pas encore amorti) ; il est figé dans l'instance à la soumission.
- Les actions de validation exposées par les modules (ex.
  `POST /pieces-mouvement/{id}/validation|rejet|renvoi|signatures`) sont des **façades** :
  elles traitent la tâche ouverte de l'utilisateur sur cette pièce, avec exactement les mêmes
  contrôles que `/taches/{id}/…` (décision MOE).

### 0.3 Séparation des tâches (RG-DRT-01, Q-09) — non désactivable

Règle appliquée par le moteur à **chaque** résolution de valideur, délégation, escalade,
réaffectation et action, pour toute pièce à impact patrimonial ou comptable ; aucun écran,
paramètre ou profil ne permet de la lever :

1. l'initiateur d'une pièce ne peut être ni valideur ni destinataire d'une escalade ou d'une
   délégation de tâche sur cette pièce, y compris au titre d'une délégation de droits
   (US-004) ;
2. un même utilisateur n'approuve pas deux étapes de validation d'une même instance
   (décision MOE, Q-77) ;
3. si la résolution d'une étape ne donne que des personnes exclues, le moteur passe au
   **valideur de repli** de l'étape ; à défaut, la tâche est créée « sans valideur
   possible », signalée à l'administrateur fonctionnel et au directeur du patrimoine ;
4. la signature d'un détenteur n'est pas une validation : un détenteur initiateur d'une
   demande peut la signer (`module-mouvement.md` §0.2).

Code d'erreur : `SEPARATION_DES_TACHES`.

### 0.4 Permissions par défaut (CDC §6.4, §15)

Le CDC §15 ne comporte pas de ligne « workflow, modèles, notifications » ; la répartition
ci-dessous applique le §6.4 (paramétrage par l'administrateur fonctionnel) et la ligne
« Paramétrage » (validation par le directeur du patrimoine).

| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Paramétrer circuits et modèles de documents | `ADMIN_FONCTIONNEL` | Entités du périmètre |
| Approuver une version de circuit ou de modèle | `DIRECTEUR_PATRIMOINE` ; `DIRECTEUR_FINANCIER` pour les circuits et modèles des pièces du module comptabilité (≠ auteur) | Entités du périmètre |
| Traiter ses tâches | Tout utilisateur destinataire d'une tâche | Pièces de son périmètre |
| Consulter les instances et l'historique des circuits | Rôles qui consultent la pièce, `AUDITEUR` | Périmètre de la pièce |
| Déposer, consulter des documents | Selon l'objet rattaché (droits hérités) | Périmètre de l'objet |
| Gérer ses préférences de notification | Tout utilisateur | Lui-même |
| Configurer les passerelles e-mail et SMS, consulter le journal des envois | `ADMIN_SYSTEME` (configuration technique, aucune écriture métier, Q-23) | — |

### 0.5 Conventions d'API

Conventions du §0.5 de `module-patrimoine-acquisition.md`, avec une différence : `/taches`
désigne **exclusivement** les tâches de workflow ; les traitements longs répondent `202` +
`/taches-asynchrones/{id}`.

- Circuits : `GET/POST /definitions-circuit`, `GET/PATCH /definitions-circuit/{id}`,
  `POST /definitions-circuit/{id}/soumission|approbation|rejet|simulation`,
  `GET /types-piece` (registre des types, variables et acteurs contextuels) ;
- Instances et tâches : `GET /instances-circuit/{id}`, `GET /taches`, `GET /taches/{id}`,
  `POST /taches/{id}/prise-en-charge|approbation|rejet|renvoi|demande-avis|delegation|reponse-avis|signature` ;
- Documents : `/documents`, `/modeles-document`, `GET /verification/{jeton}` (public) ;
- Notifications : `/notifications`, `/moi/preferences-notification`.

### 0.6 Comptabilité

Aucun impact comptable direct : le module publie des événements ; les écritures sont
produites par les modules propriétaires des pièces validées.

---

## US-090 — Paramétrer un circuit de validation

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-WKF-01 (F-WKF-01, éditeur de circuits), ENF-EXP-01, ENF-SEC-03 |
| Module | workflow |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant qu'**administrateur fonctionnel (Koné),
**je veux** composer sans développement le circuit de validation de chaque type de pièce — étapes séquentielles ou parallèles, valideurs, conditions, délais, escalade —,
**afin que** l'organisation applique ses règles de délégation de pouvoir et qu'aucune pièce ne reste bloquée.

### Règles de gestion appliquées
- F-WKF-01 : éditeur visuel ; valideur = personne, rôle, responsable hiérarchique du demandeur, responsable du site ; conditions (montant, catégorie, entité) ; étapes parallèles ou séquentielles ; délai par étape ; escalade automatique ; délégation en cas d'absence.
- F-WKF-01 : circuits pour demande d'équipement (L2), réception, affectation, transfert, prêt (L2), restitution, réforme, régularisation d'inventaire, révision de valeur, ordre de travail (L2) ; plus, en L1, les types déclarés par les modules (pièces d'entrée hors achat, immobilisation en cours, contre-pièce, attestation, ouverture de campagne, paramètres comptables, masque de code…).
- Q-32 : seuils de validation par circuit et par profil ; montant de référence = VNC (valeur d'origine si pas encore amorti).
- RG-DRT-01 / Q-09 : §0.3, non paramétrable.
- D-12 : moteur interne, définitions en base, pas de BPMN.
- RG-T03 : toute modification de circuit est tracée.
- Règles de l'écran (décisions MOE, Q-77) :
  - un circuit est défini **par type de pièce et par entité** ; un type de pièce sans circuit en vigueur ne peut pas être soumis (`CIRCUIT_ABSENT`) ; les circuits par défaut décrits dans les modules (ex. `module-mouvement.md` §0.3) sont livrés à l'installation ;
  - une **étape** a une nature (validation, signature, avis obligatoire), un mode (séquentielle, ou groupe parallèle avec règle « tous » ou « un seul »), un valideur, une condition facultative (l'étape est sautée si la condition est fausse), un délai, une escalade ;
  - **types de valideur** : personne nommée ; rôle (tout utilisateur ayant le rôle avec un périmètre couvrant la pièce **et** un seuil couvrant le montant) ; responsable hiérarchique du demandeur (responsable de sa structure, ou de la structure parente si le demandeur est lui-même responsable) ; responsable du site (site désigné par le type de pièce : origine ou destination) ; acteur contextuel fourni par le module propriétaire ;
  - **repli** : chaque étape peut chaîner des valideurs « sinon » (ex. « chef du service receveur sous son seuil, sinon directeur du patrimoine ») ; un repli est **obligatoire** pour une étape à personne nommée (pour couvrir le cas où cette personne est l'initiatrice) ;
  - **conditions** : montant de référence (`<`, `≤`, `≥`, `>`, entre), catégorie ∈ liste (avec ses sous-niveaux), entité ∈ liste, variables déclarées par le module ; combinables par « et » ;
  - **délais** en jours ouvrés (samedi, dimanche et jours fériés du référentiel US-016 exclus), échéance à 18 h heure locale ; relance automatique à l'échéance ; **escalade** après un délai supplémentaire vers une cible (responsable hiérarchique du valideur par défaut, ou rôle / personne) ; la cible d'escalade **s'ajoute** au valideur initial (les deux peuvent traiter), dans le respect du §0.3 ; délais par défaut repris des paramètres de l'entité (US-005) ;
  - **documents requis** : types de pièces jointes obligatoires à la soumission, éventuellement sous condition (ex. rapport d'estimation pour un don, US-026) ;
  - **versions** : un circuit modifié devient une nouvelle version en brouillon ; elle entre en vigueur après approbation par le directeur du patrimoine (ou le directeur financier pour les pièces comptables), auteur exclu ; ce mécanisme d'approbation est fixe et non paramétrable ; les instances déjà démarrées terminent sur leur version d'origine ;
  - **simulation** : « Tester le circuit » avec un initiateur, un montant, une catégorie et une entité montre, sans rien créer, les valideurs résolus étape par étape, les étapes sautées et les exclusions dues au §0.3 ;
  - l'éditeur refuse une version dont une étape ne peut jamais être résolue (rôle sans titulaire dans l'entité, personne inactive) et avertit si une condition rend une étape inatteignable.

### Champs

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Type de pièce | Liste (registre des types) | O | Unique par entité pour une version en vigueur |
| Entité | Lien | O | Entité du périmètre |
| Libellé, description | Texte | O / F | |
| Version, statut | Entier / liste | C | Brouillon, en attente d'approbation, en vigueur, remplacée |
| Date d'effet | Date | C | Date d'approbation |
| Étapes : ordre, libellé, nature, mode, règle du groupe parallèle | | O | |
| Étapes : type de valideur, valeur (personne, rôle, acteur contextuel, site d'origine / de destination) | | O | Repli obligatoire si personne nommée |
| Étapes : valideurs de repli (ordonnés) | Liste | F | |
| Étapes : condition | Expression guidée | F | Variables du type de pièce |
| Étapes : délai (jours ouvrés), escalade (délai, cible) | Entier / lien | F | Défaut : paramètres de l'entité |
| Documents requis à la soumission | Liste de types (+ condition) | F | Types de documents US-016 |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Éditeur de circuits

  Contexte:
    Étant donné l'entité "ENT01" et le type de pièce "BORDEREAU_TRANSFERT — inter-services"
    Et "Koné" administrateur fonctionnel, "Traoré" directeur du patrimoine

  Scénario: Circuit séquentiel avec seuil et repli
    Quand "Koné" définit les étapes « chef du service cédant », « chef du service receveur sous son seuil,
      sinon directeur du patrimoine », puis « directeur du patrimoine »
    Et soumet la version à l'approbation
    Et que "Traoré" l'approuve
    Alors le circuit est « en vigueur » à la date de l'approbation
    Et la création, la soumission et l'approbation sont tracées

  Scénario: Simulation au-delà du seuil
    Étant donné le seuil de "Coulibaly", chef du service receveur, fixé à 5 000 000 XOF (valeur de test)
    Quand "Koné" simule une pièce de 7 200 000 XOF initiée par "Kouassi"
    Alors la simulation affiche "Traoré" à l'étape 2 avec la mention « seuil du chef de service dépassé »

  Scénario: Simulation avec l'initiateur valideur désigné
    Étant donné une étape « personne nommée : Traoré » avec le repli « rôle DIRECTEUR_PATRIMOINE »
    Quand "Koné" simule une pièce initiée par "Traoré"
    Alors l'étape est attribuée au repli, en excluant "Traoré", avec la mention « séparation des tâches »

  Scénario: Personne nommée sans repli
    Quand "Koné" enregistre une étape « personne nommée : Traoré » sans valideur de repli
    Alors l'enregistrement est refusé avec le message « Définissez un valideur de repli pour une personne nommée »

  Scénario: Condition sur la catégorie
    Étant donné une étape « avis du responsable informatique » conditionnée à la famille "MATINF"
    Quand une pièce portant uniquement des biens de la famille "MOBIL" est soumise
    Alors l'étape est sautée et l'historique du circuit l'indique

  Scénario: Étapes parallèles « un seul »
    Étant donné une étape parallèle « un seul » entre les rôles "Responsable logistique" et "DIRECTEUR_PATRIMOINE"
    Quand l'un des destinataires approuve
    Alors les autres tâches du groupe sont closes avec la mention « traitée par <utilisateur> »

  Scénario: Instances en cours non affectées par une nouvelle version
    Étant donné 12 bordereaux en validation sur la version 3 du circuit
    Quand la version 4 entre en vigueur
    Alors les 12 bordereaux terminent sur la version 3
    Et les pièces soumises ensuite suivent la version 4

  Scénario: L'auteur d'une version ne l'approuve pas
    Étant donné une version de circuit rédigée par "Traoré"
    Quand "Traoré" tente de l'approuver
    Alors l'approbation est refusée avec le code "SEPARATION_DES_TACHES"

  Scénario: Type de pièce sans circuit
    Étant donné le type "PV_REGULARISATION" sans circuit en vigueur dans "ENT02"
    Quand un gestionnaire soumet une telle pièce dans "ENT02"
    Alors la soumission est refusée avec le code "CIRCUIT_ABSENT"

  Scénario: Séparation des tâches non paramétrable
    Quand "Koné" cherche une option pour autoriser l'initiateur à valider
    Alors aucune option de ce type n'existe dans l'éditeur ni dans l'API
```

### Interface
- Écran « Circuits » : liste par type de pièce (version en vigueur, version en préparation, nombre d'instances en cours, date d'effet), filtres par module et par entité.
- Éditeur visuel en colonnes (pas de dessin libre) : une carte par étape, empilées de haut en bas ; les étapes parallèles côte à côte dans un cadre « groupe » ; panneau de propriétés à droite (valideur, repli, condition, délai, escalade) ; badges « sautée si… », « seuil » ; documents requis en pied de circuit.
- Panneau « Tester le circuit » (simulation) et comparaison avec la version en vigueur (différences surlignées).
- États spécifiques : version en attente d'approbation → bandeau et éditeur en lecture seule ; étape non résoluble → carte en rouge avec la raison.
- Mobile : consultation des circuits sur tablette ; édition sur ordinateur ou tablette en paysage ; non disponible sur smartphone.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Créer, modifier, simuler, soumettre une version | `ADMIN_FONCTIONNEL` | Entités du périmètre |
| Approuver ou rejeter une version | `DIRECTEUR_PATRIMOINE` ; `DIRECTEUR_FINANCIER` pour les pièces comptables (≠ auteur) | Entités du périmètre |
| Consulter | `ADMIN_FONCTIONNEL`, `DIRECTEUR_PATRIMOINE`, `DIRECTEUR_FINANCIER`, `AUDITEUR` | Entités du périmètre |

### Impacts
- Données : `type_piece` (enregistré par les modules : variables, acteurs contextuels), `definition_circuit` (type, entité, version, statut, date d'effet), `etape_circuit`, `valideur_etape` (type, valeur, ordre de repli), `condition_etape`, `document_requis`.
- API : `GET /types-piece`, `GET/POST /definitions-circuit`, `PATCH /definitions-circuit/{id}` (brouillon, `If-Match`), `POST /definitions-circuit/{id}/soumission|approbation|rejet`, `POST /definitions-circuit/{id}/simulation` (sans écriture) ; port applicatif `workflow.demarrerInstance(typePiece, pieceId, entite, initiateur, variables, empreinteDocument)`.
- Comptabilité : aucun.
- Notifications : tâche d'approbation de la version (directeur du patrimoine ou financier) ; information de l'auteur à l'approbation ou au rejet ; alerte « étape sans valideur possible » à l'administrateur fonctionnel et au directeur du patrimoine.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (CDC F-WKF-01, Q-09, Q-32, D-12 ; repli, versions, simulation et règle « une étape par personne et par instance » décidés par la MOE — Q-77)
- [x] Maquette non nécessaire (éditeur en colonnes décrit)
- [x] Dépendances identifiées : US-003 (rôles, seuils), US-004 (délégations), US-005 (délais par défaut), US-010 / US-011 (responsables de structure et de site), US-016 (jours fériés, types de documents), enregistrement des types de pièce par chaque module

---

## US-091 — Traiter mes tâches (approuver, rejeter, renvoyer, demander un avis, déléguer)

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-WKF-01 (F-WKF-01, actions du valideur), CDC §0.3 (centre de tâches), ENF-SEC-03 |
| Module | workflow |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant que** valideur (Traoré, Bamba, Coulibaly),
**je veux** retrouver dans une corbeille unique toutes les tâches qui m'attendent et les traiter en connaissance de cause,
**afin que** les pièces avancent dans les délais, avec une décision motivée et tracée.

### Règles de gestion appliquées
- F-WKF-01 : approuver, rejeter (motif obligatoire), renvoyer pour correction, demander un avis, déléguer.
- RG-DRT-01 (§0.3) : contrôle à chaque action, y compris au titre d'une délégation ou d'une escalade.
- US-004 : les délégations de droits actives font apparaître les tâches du délégant chez le délégataire ; pas de redélégation (`REDELEGATION_INTERDITE`).
- RG-T03 : chaque action est tracée (utilisateur, horodatage serveur, IP, « au titre de la délégation de … » le cas échéant).
- RG-T09 : actions en masse avec aperçu, confirmation, rapport.
- Règles de l'écran (décisions MOE) :
  - la corbeille rassemble : tâches nominatives, tâches de rôle (pool), tâches reçues par délégation de droits, tâches d'avis, tâches de signature, tâches escaladées vers moi ;
  - une tâche de rôle se **prend en charge** avant d'être traitée (elle disparaît alors des corbeilles des autres titulaires) ; elle peut être relâchée ;
  - **approuver** : commentaire facultatif ; l'action porte sur la version affichée de la pièce (`If-Match`) ;
  - **rejeter** : motif obligatoire ; l'instance se termine ; le module propriétaire est notifié (`PieceRejetee`) ;
  - **renvoyer pour correction** : motif obligatoire ; l'instance se termine « renvoyée » et la pièce revient en brouillon chez l'initiateur ; à la nouvelle soumission, une **nouvelle instance** repart de la première étape (les approbations antérieures portaient sur un autre contenu) et l'historique relie les deux instances (Q-77) ;
  - **demander un avis** : à un ou plusieurs utilisateurs ayant la lecture de la pièce ; l'avis est consultatif, ne bloque pas la tâche, a son propre délai ; il est versé à l'historique du circuit ;
  - **déléguer** la tâche (une seule tâche, à ne pas confondre avec la délégation de droits US-004) : vers un utilisateur ayant le droit, le périmètre et le seuil requis, autre que l'initiateur et que les approbateurs des étapes précédentes ; une tâche reçue par délégation ne peut pas être redéléguée ;
  - **approbation en masse** : permise pour des tâches de validation d'un même type de pièce, avec aperçu ; interdite pour les tâches de signature et d'avis ; chaque tâche reste contrôlée individuellement ;
  - une tâche déjà traitée par un autre (pool, groupe parallèle, escalade) renvoie `409` avec le code `TACHE_DEJA_TRAITEE`.

### Champs (tâche)

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Type de tâche | Liste | C | Validation, signature, avis, ouverture de campagne… |
| Pièce | Lien | C | Type, numéro (provisoire ou définitif), entité, montant de référence, initiateur |
| Étape, circuit, version | | C | |
| Reçue le, échéance, état du délai | Date-heure | C | À l'heure, à échéance, en retard, escaladée |
| Origine | Liste | C | Directe, rôle, délégation de droits (de qui), délégation de tâche (de qui), escalade |
| Commentaire / motif | Texte (1 000) | O pour rejet, renvoi, délégation | |
| Destinataires de l'avis | Liens utilisateurs | O pour demande d'avis | Lecture de la pièce |
| Délégataire | Lien utilisateur | O pour délégation | Habilité, ≠ initiateur |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Corbeille de tâches

  Contexte:
    Étant donné un bordereau de transfert "BTR" soumis par "Kouassi", à l'étape « directeur du patrimoine »

  Scénario: Approbation
    Quand "Traoré" ouvre la tâche, consulte la pièce et approuve
    Alors l'étape est approuvée et l'instance passe à l'étape suivante ou se termine
    Et le module mouvement reçoit l'événement « pièce validée » si c'était la dernière étape

  Scénario: Rejet sans motif
    Quand "Traoré" rejette la tâche sans motif
    Alors le rejet est refusé avec le message « Le motif est obligatoire »

  Scénario: Renvoi pour correction
    Quand "Traoré" renvoie la pièce avec le motif "Local de destination erroné"
    Alors la pièce revient en brouillon chez "Kouassi" avec ce motif
    Et à sa nouvelle soumission, une nouvelle instance démarre à la première étape, liée à la précédente

  Scénario: Demande d'avis
    Quand "Traoré" demande l'avis de "Bamba" avec la question "Impact analytique ?"
    Alors "Bamba" reçoit une tâche d'avis
    Et la tâche de "Traoré" reste ouverte
    Et la réponse de "Bamba" apparaît dans l'historique du circuit

  Scénario: Délégation d'une tâche
    Quand "Traoré" délègue la tâche à "Diabaté", directeur du patrimoine adjoint habilité, avec le motif "Dossier suivi par Diabaté"
    Alors la tâche apparaît chez "Diabaté" avec l'origine « déléguée par Traoré »
    Et l'action de "Diabaté" est tracée « par Diabaté, tâche déléguée par Traoré »

  Scénario: Délégation vers l'initiateur refusée
    Quand "Traoré" délègue la tâche à "Kouassi", initiateur du bordereau
    Alors la délégation est refusée avec le code "SEPARATION_DES_TACHES"

  Scénario: Délégation de droits ne contournant pas la règle
    Étant donné "Traoré" ayant délégué ses droits de validation à "Kouassi"
    Quand "Kouassi" tente d'approuver le bordereau qu'il a soumis, au titre de la délégation
    Alors l'approbation est refusée avec le code "SEPARATION_DES_TACHES"

  Scénario: Escalade ne contournant pas la règle
    Étant donné une étape dont la cible d'escalade est le responsable hiérarchique du valideur
    Et ce responsable est "Kouassi", initiateur de la pièce
    Quand le délai d'escalade expire
    Alors la tâche est escaladée au niveau hiérarchique supérieur, et non à "Kouassi"

  Scénario: Une personne, une étape
    Étant donné "Traoré" ayant approuvé l'étape 1 de l'instance
    Quand l'étape 3 se résout par le rôle "DIRECTEUR_PATRIMOINE" dont "Traoré" est titulaire
    Alors la tâche de l'étape 3 n'est pas proposée à "Traoré"

  Scénario: Tâche de rôle déjà prise en charge
    Étant donné une tâche du rôle "DIRECTEUR_PATRIMOINE" prise en charge par "Diabaté"
    Quand "Traoré" tente de l'approuver
    Alors l'action est refusée avec le code "TACHE_DEJA_TRAITEE" et le nom de "Diabaté"

  Scénario: Relance et escalade
    Étant donné une tâche à échéance le 03/12/2026 à 18 h et une escalade à 2 jours ouvrés
    Quand la tâche n'est pas traitée le 03/12/2026 à 18 h
    Alors "Traoré" reçoit une relance
    Et le 07/12/2026 à 18 h, la tâche est escaladée à son responsable hiérarchique, en plus de "Traoré"

  Scénario: Approbation en masse
    Étant donné 15 PV de prise en charge à l'étape de "Coulibaly", dont 1 modifié depuis l'affichage
    Quand "Coulibaly" les approuve en masse
    Alors le rapport indique 14 approbations et 1 rejet avec le motif « pièce modifiée : relisez la nouvelle version »
```

### Interface
- Corbeille de tâches (CDC §0.3, « centre de notifications avec tâches à valider ») : compteur dans l'en-tête ; onglets « À traiter », « Prises en charge », « Avis demandés », « Déléguées », « Traitées » ; filtres (type de pièce, entité, échéance, origine) ; tri par échéance par défaut ; badges « en retard », « escaladée », « par délégation de … ».
- Écran de traitement : à gauche le document de la pièce (PDF ou vue détaillée) et ses pièces jointes ; à droite l'historique du circuit (étapes passées, avis, prochaines étapes prévues) et les boutons d'action ; motif obligatoire dans une fenêtre pour rejet, renvoi et délégation.
- Bandeau « Tâches reçues par délégation de Traoré jusqu'au 15/12 » (US-004).
- États spécifiques : corbeille vide → « Aucune tâche en attente » ; tâche traitée entre-temps → §0.1 ; pièce annulée par l'initiateur → tâche close « pièce retirée ».
- Mobile : corbeille complète sur smartphone ; écran de traitement simplifié (résumé de la pièce, lien vers le PDF, actions) ; notifications push si l'application mobile est installée, sinon e-mail.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Consulter et traiter ses tâches | Destinataire de la tâche (direct, rôle, délégation, escalade) | Périmètre de la pièce, seuil |
| Répondre à une demande d'avis | Destinataire de l'avis | Lecture de la pièce |
| Consulter l'historique d'une instance | Rôles qui consultent la pièce, `AUDITEUR` | Périmètre de la pièce |
| Réaffecter une tâche « sans valideur possible » | `DIRECTEUR_PATRIMOINE` (vers un utilisateur habilité, contrôles §0.3) | Entités du périmètre |

### Impacts
- Données : `instance_circuit` (version, variables figées, statut, instance précédente), `tache` (type, étape, destinataires, origine, statut, échéance), `action_tache` (insertion seule), `avis`.
- API : `GET /taches?statut=&type=&echeance=`, `GET /taches/{id}`, `POST /taches/{id}/prise-en-charge`, `POST /taches/{id}/approbation|rejet|renvoi|demande-avis|delegation|reponse-avis` (`If-Match` sur la version de la pièce, `Idempotency-Key`), `POST /taches/approbations` (en masse), `GET /instances-circuit/{id}` ; événements `PieceValidee`, `PieceRejetee`, `PieceRenvoyee`, `TacheEscaladee`.
- Comptabilité : aucun.
- Notifications : nouvelle tâche (application, e-mail) ; validation / rejet / renvoi au demandeur ; relance ; escalade (au valideur et à la cible) ; demande et réponse d'avis ; délégation de tâche (au délégataire).

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (CDC F-WKF-01, RG-DRT-01, US-004 ; prise en charge, renvoi en nouvelle instance, approbation en masse décidés par la MOE — Q-77)
- [x] Maquette non nécessaire
- [x] Dépendances identifiées : US-004 (délégations de droits), US-090 (circuits), US-095 (notifications), modules propriétaires (façades d'actions)

---

## US-092 — Classer, versionner et rechercher des documents (GED)

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-WKF-02 (F-WKF-02), EF-ACQ-08, ENF-PI-01, ENF-DON-04, CDC §0.3 (panneau de pièces jointes et commentaires internes) |
| Module | document |
| Priorité | Must |
| Lot | L1 (recherche plein texte sur documents natifs et métadonnées) ; OCR des documents scannés en L2 (Q-29) ; connecteur GED existante en L3 |

### Récit
**En tant qu'**utilisateur (Kouassi, Bamba, auditeur),
**je veux** déposer, classer, versionner et retrouver par leur contenu tous les documents rattachés aux biens et aux pièces,
**afin que** chaque justificatif soit accessible en quelques secondes, intact et conservé le temps exigé.

### Règles de gestion appliquées
- F-WKF-02 : types paramétrables, métadonnées, versionnement, recherche plein texte, droits hérités de l'objet rattaché, conservation selon la durée légale.
- Q-29 : L1 = recherche plein texte sur PDF natifs et métadonnées ; OCR en L2.
- RG-T11 : formats PDF, JPG, PNG, DOCX, XLSX ; 20 Mo par fichier (paramétrable).
- RG-T04, RG-T02, RG-T03 : document d'une pièce validée verrouillé ; aucune suppression physique ; actions tracées.
- Q-26 / ENF-DON-04 : conservation 10 ans des pièces comptables.
- D-08 : stockage objet (MinIO) chiffré ; D-09 : recherche PostgreSQL plein texte + trigrammes.
- Règles de dépôt, de version et de retrait de US-026 (`module-patrimoine-acquisition.md`), généralisées à tous les objets.
- Règles de l'écran (décisions MOE) :
  - tout document est **rattaché** à un objet (bien, pièce, campagne, dossier, contrat, agent, structure, entité pour les documents généraux) ; ses droits de lecture sont ceux de l'objet ;
  - métadonnées : type (O), libellé, date du document, référence, mots-clés, objet rattaché, auteur du dépôt, empreinte SHA-256, version, durée de conservation (portée par le type), état d'indexation ;
  - indexation du texte : PDF natifs, DOCX et XLSX ; les images et les PDF scannés sans couche texte sont marqués « Contenu non indexé (OCR en lot 2) » et restent trouvables par leurs métadonnées ;
  - les **documents générés** par le SIGP (PV, bordereaux, attestations, états, US-093) sont versés automatiquement, immuables, de type « document généré » ;
  - **conservation** : la durée est portée par le type de document (10 ans pour les pièces comptables, Q-26) ; aucune destruction automatique en L1 : une liste « documents ayant dépassé leur durée de conservation » est produite pour décision ;
  - **commentaires internes** (CDC §0.3) : fil de commentaires sur chaque objet, visible des utilisateurs qui lisent l'objet, non modifiable après 15 minutes, jamais supprimé (masquage tracé) ; ils ne sont pas reproduits dans les documents générés ;
  - la recherche ne renvoie que des documents dont l'utilisateur peut lire l'objet ; un document hors périmètre n'est jamais révélé (RG-T01).

### Champs

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Fichier | Fichier | O | RG-T11, antivirus |
| Type de document | Liste (référentiel US-016) | O | Porte la durée de conservation |
| Objet rattaché (type, identifiant) | Lien | O | |
| Libellé, date du document, référence, mots-clés | Texte / date | F | Indexés |
| Version, version courante | Entier / booléen | C | |
| Empreinte | Texte | C | SHA-256 |
| État d'indexation | Liste | C | Indexé, non indexable (OCR L2), en cours |
| Statut | Liste | C | Actif, retiré (motif), verrouillé (pièce validée) |
| Conservation jusqu'au | Date | C | Date du document + durée du type |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: GED

  Scénario: Recherche plein texte dans un PDF natif
    Étant donné une facture PDF native contenant « EliteBook 840 » rattachée au PV "PVR-ENT01-2026-000125"
    Quand "Kouassi" recherche « EliteBook 840 » dans les documents
    Alors la facture est trouvée avec l'extrait surligné et le lien vers le PV

  Scénario: Document scanné non indexé en lot 1
    Étant donné un PDF scanné sans couche texte, de type "Titre foncier", référence "TF-1234"
    Quand "Kouassi" recherche « TF-1234 »
    Alors le document est trouvé par sa référence
    Et il porte la mention « Contenu non indexé (OCR en lot 2) »

  Scénario: Document hors périmètre
    Étant donné une facture rattachée à un bien de "ENT02" contenant « EliteBook 840 »
    Quand "Kouassi", limité à "ENT01", recherche « EliteBook 840 »
    Alors cette facture n'apparaît pas dans les résultats

  Scénario: Nouvelle version
    Étant donné le contrat "CTR-2026-014" en version 1, rattaché à un contrat non verrouillé
    Quand "Kouassi" dépose une version 2
    Alors la version 2 devient courante et la version 1 reste consultable

  Scénario: Document d'une pièce validée verrouillé
    Étant donné le PV "PVR-ENT01-2026-000125" validé avec sa facture
    Quand "Kouassi" tente de remplacer la facture
    Alors l'action est refusée
    Et seule « Ajouter un document complémentaire » est proposée

  Scénario: Document généré immuable
    Étant donné le PDF du PV "PPC-ENT01-2026-000012" généré à la validation
    Quand un utilisateur tente de lui déposer une nouvelle version
    Alors l'action est refusée avec le code "DOCUMENT_GENERE_IMMUABLE"

  Scénario: Durée de conservation dépassée
    Étant donné des documents de type "Facture" (conservation 10 ans) datés de 2015
    Quand l'archiviste désigné consulte la liste des documents à durée dépassée en 2026
    Alors ces documents y figurent
    Et aucun n'est supprimé automatiquement

  Scénario: Commentaire interne
    Quand "Bamba" ajoute le commentaire « Facture à rapprocher du bon 4521 » sur le PV
    Alors le commentaire est visible des utilisateurs qui lisent le PV
    Et il n'apparaît pas dans le PDF du PV
```

### Interface
- Panneau « Documents et commentaires » commun à tous les objets (US-026) : dépôt par glisser-déposer, liste par type, aperçu PDF / image, versions, empreinte, téléchargement ; onglet « Commentaires ».
- Écran « Recherche de documents » (aussi accessible par la recherche globale) : champ de recherche, filtres (type, date, objet, entité, état d'indexation), résultats avec extrait surligné et objet rattaché.
- État vide : « Aucun document » + zone de dépôt si l'utilisateur en a le droit.
- Mobile : consultation et téléchargement sur smartphone ; prise de photo et dépôt sur un bien (US-026) ; commentaires.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Consulter, rechercher, télécharger | Rôles qui lisent l'objet rattaché, `AUDITEUR` | Périmètre de l'objet |
| Déposer, versionner, retirer | Rôles qui modifient l'objet (ex. `GESTIONNAIRE_PATRIMOINE`) ; valideurs : ajout seulement sur la pièce qu'ils instruisent | Périmètre de l'objet |
| Commenter | Rôles qui lisent l'objet | Périmètre de l'objet |
| Consulter la liste des durées dépassées | `ADMIN_FONCTIONNEL`, `AUDITEUR` | Entités du périmètre |

### Impacts
- Données : `document` (objet, type, version, empreinte, métadonnées, état d'indexation, statut), `contenu_indexe` (texte extrait, vecteur plein texte), `commentaire` ; fichiers dans MinIO chiffré.
- API : `POST /documents` (multipart, `objetType`, `objetId`, `Idempotency-Key`), `POST /documents/{id}/versions`, `POST /documents/{id}/retrait`, `GET /documents/{id}`, `GET /documents/{id}/contenu` (URL signée de 5 minutes), `GET /documents?q=&type=&objetType=&du=&au=`, `GET /documents/conservation-depassee`, `GET/POST /{objetType}/{objetId}/commentaires`.
- Comptabilité : aucun.
- Notifications : aucune (mention d'un utilisateur dans un commentaire : notification application, décision MOE).

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (CDC F-WKF-02, RG-T11, Q-26, Q-29 ; indexation, conservation sans destruction et commentaires internes décidés par la MOE)
- [x] Maquette non nécessaire
- [x] Dépendances identifiées : US-016 (types de documents et durées), US-026 (règles de dépôt), US-093 (documents générés)

---

## US-093 — Personnaliser les modèles de documents

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-WKF-04 (F-WKF-03, modèles et PDF numérotés avec QR d'authenticité), RG-T04, RG-T07 |
| Module | document |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant qu'**administrateur fonctionnel (Koné),
**je veux** adapter les modèles des PV, bordereaux, attestations, fiches et états aux couleurs et mentions de chaque société, avec des variables de fusion,
**afin que** tous les documents produits soient conformes, numérotés et vérifiables par un QR code d'authenticité.

### Règles de gestion appliquées
- F-WKF-03 : modèles éditables avec variables de fusion, logo et mentions ; sortie PDF numérotée avec QR de vérification d'authenticité.
- RG-T07 : le numéro imprimé est le numéro de pièce, attribué à la validation.
- RG-T04 : un document généré pour une pièce validée est figé ; modifier le modèle ne le change pas.
- US-005 : logo, charte et mentions légales issus des paramètres de l'entité.
- D-08 : génération HTML → PDF (Gotenberg).
- Règles de l'écran (décisions MOE) :
  - un modèle est défini par **type de document** et par entité ; un modèle par défaut en français est livré pour chaque type ; les étiquettes restent paramétrées par US-018 ;
  - types L1 : PV de réception, ordre d'entrée, pièces d'entrée hors achat, PV de prise en charge, bordereau de transfert (expédition, réception), PV de décharge, attestation de non-détention, contre-pièce, lot de régularisation, PV d'inventaire, registre d'inventaire, état des écarts valorisés, PV de réforme et documents de sortie, fiche bien, en-tête et pied de page des états (US-101), gabarits d'e-mail et de SMS des notifications (US-095) ;
  - les **variables** disponibles sont déclarées par le module propriétaire du type (ex. `{{piece.numero}}`, `{{entite.raisonSociale}}`, `{{detenteur.nomComplet}}`, boucle `{{#lignes}}…{{/lignes}}`) ; une variable inconnue bloque l'enregistrement (`VARIABLE_INCONNUE`) ;
  - le langage de gabarit n'autorise ni script, ni ressource externe : images uniquement depuis les ressources déposées (logo, cachet), polices embarquées ;
  - **aperçu** avec des données fictives ou une pièce réelle choisie (aperçu marqué « Projet ») ;
  - versions : une nouvelle version entre en vigueur après approbation (directeur du patrimoine ; directeur financier pour les documents comptables), auteur exclu ;
  - éléments **imposés**, non retirables du modèle : numéro de pièce (pour une pièce), date de génération, QR d'authenticité, mention « Page x / y » ; pour une pièce non encore validée, le PDF porte le filigrane « Projet — sans valeur » et aucun numéro définitif ;
  - le **QR** encode l'adresse `/verification/{jeton}` ; le jeton est aléatoire (au moins 128 bits), distinct de l'identifiant interne ; la page publique affiche type, numéro, entité, date, statut (valide, annulé par <n°>, signé / en attente de signature) et l'empreinte ; elle permet de déposer un PDF pour comparer son empreinte (calcul dans le navigateur) ; aucune autre donnée personnelle que celles déjà portées en clair par le document (ex. nom de l'agent sur une attestation) ; consultation limitée en débit et tracée ;
  - une **réédition** restitue le PDF stocké (jamais regénéré) ; une copie porte la mention « Duplicata du <date> ».

### Champs

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Type de document | Liste | O | Types déclarés par les modules |
| Entité | Lien | O | |
| Nom, description | Texte | O / F | |
| Corps du modèle | HTML + variables | O | Variables déclarées, sans script |
| Format de page, orientation, marges | Liste / mm | O | A4 par défaut |
| Ressources (logo, cachet, polices) | Fichiers | F | PNG, JPG, SVG sans script ; TTF / WOFF |
| Version, statut, date d'effet | | C | Brouillon, en attente, en vigueur, remplacé |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Modèles de documents et authenticité

  Scénario: Personnalisation du PV de prise en charge
    Quand "Koné" ajoute au modèle du PV de prise en charge de "ENT01" le cachet de la direction et
      la mention « Le détenteur est responsable de la garde du bien »
    Et que "Traoré" approuve la version
    Alors les PV générés ensuite portent le cachet et la mention
    Et les PV déjà générés ne sont pas modifiés

  Scénario: Variable inconnue
    Quand "Koné" insère la variable "{{piece.montantTTC}}" non déclarée pour ce type
    Alors l'enregistrement est refusé avec le code "VARIABLE_INCONNUE"

  Scénario: Script interdit
    Quand "Koné" insère une balise de script dans un modèle
    Alors l'enregistrement est refusé avec le message « Les scripts ne sont pas autorisés dans un modèle »

  Scénario: PDF numéroté avec QR
    Étant donné le PV de prise en charge validé "PPC-ENT01-2026-000012"
    Quand le PDF est généré
    Alors il porte le numéro "PPC-ENT01-2026-000012", la date de génération et un QR de vérification
    Et il est versé en GED comme document généré

  Scénario: Projet avant validation
    Étant donné un PV de prise en charge en brouillon
    Quand "Kouassi" en télécharge le PDF
    Alors le document porte le filigrane « Projet — sans valeur » et aucun numéro définitif

  Scénario: Vérification d'authenticité
    Quand un tiers scanne le QR du PV "PPC-ENT01-2026-000012"
    Alors la page de vérification affiche le type, le numéro, l'entité, la date, le statut et l'empreinte
    Et aucun identifiant interne n'apparaît dans l'adresse

  Scénario: Document falsifié
    Étant donné un PDF du PV "PPC-ENT01-2026-000012" modifié après génération
    Quand un tiers le dépose sur la page de vérification
    Alors la page indique « Ce fichier ne correspond pas au document enregistré »

  Scénario: Pièce annulée
    Étant donné le bordereau "BTR-ENT01-2026-000031" annulé par "ANN-ENT01-2026-000002"
    Quand un tiers vérifie le bordereau
    Alors la page indique le statut « Annulé par ANN-ENT01-2026-000002 »

  Scénario: Réédition
    Quand "Kouassi" réédite le PV "PPC-ENT01-2026-000012" après un changement de modèle
    Alors le PDF restitué est identique à l'original, avec la mention « Duplicata du <date> »
```

### Interface
- Écran « Modèles de documents » : liste par type (version en vigueur, en préparation, entité) ; éditeur à deux volets (édition du gabarit avec palette des variables insérables par clic, aperçu PDF en direct) ; dépôt des ressources ; comparaison de versions.
- Page publique « Vérification d'un document » : sans authentification, sobre, aux couleurs de l'entité, en français ; zone de dépôt du PDF à comparer.
- États spécifiques : génération en échec (modèle invalide détecté à l'exécution) → la validation de la pièce n'est pas bloquée : le PDF est généré avec le modèle par défaut livré et l'administrateur fonctionnel est alerté (décision MOE) ; jeton inconnu → « Document introuvable ».
- Mobile : édition non disponible sur smartphone ; la page de vérification est adaptée au smartphone.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Créer, modifier, prévisualiser, soumettre un modèle | `ADMIN_FONCTIONNEL` | Entités du périmètre |
| Approuver une version | `DIRECTEUR_PATRIMOINE` ; `DIRECTEUR_FINANCIER` (documents comptables) — ≠ auteur | Entités du périmètre |
| Vérifier un document | Public (sans authentification), débit limité | — |
| Rééditer un document | Rôles qui lisent la pièce | Périmètre de la pièce |

### Impacts
- Données : `modele_document` (type, entité, version, statut, corps, ressources), `variable_modele` (déclarée par les modules), `document` (documents générés), `jeton_verification` (jeton, document, statut).
- API : `GET/POST /modeles-document`, `PATCH /modeles-document/{id}`, `POST /modeles-document/{id}/apercu`, `POST /modeles-document/{id}/soumission|approbation|rejet`, `GET /types-document/{type}/variables`, `GET /verification/{jeton}` (public), `POST /verification/{jeton}/comparaison` (empreinte calculée côté client), `GET /documents/{id}/reedition` ; port applicatif `document.generer(type, pieceId, donnees)` appelé par les modules dans leur transaction de validation (la génération elle-même est asynchrone, D-08).
- Comptabilité : aucun.
- Notifications : tâche d'approbation de la version ; alerte « modèle en échec » à l'administrateur fonctionnel.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (CDC F-WKF-03, RG-T04, RG-T07, D-08 ; éléments imposés, jeton de vérification et repli sur le modèle livré décidés par la MOE)
- [x] Maquette non nécessaire
- [x] Dépendances identifiées : US-005 (logo, mentions), US-018 (étiquettes, hors de ce module), US-092 (versement en GED), déclaration des variables par chaque module

---

## US-094 — Signer un PV (signature simple ou sur tablette)

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-WKF-03 (F-WKF-04), EF-MVT-01 (PV signé), EF-INV-06 (PV et registre signés), EF-SOR-02 (PV de réforme) |
| Module | document (signature) ; tâches de signature portées par `workflow` |
| Priorité | Should (CDC) — nécessaire aux exigences Must EF-MVT-01 et EF-INV-06 |
| Lot | L1 : signature simple et manuscrite sur tablette ; signature avancée via prestataire en L2 (Q-18) |

### Récit
**En tant que** signataire (Yao détenteur, membre de commission, Traoré pour une attestation),
**je veux** signer un document par une validation authentifiée et horodatée, ou à la main sur une tablette,
**afin que** mon engagement soit attaché sans ambiguïté à la version exacte du document que j'ai lue.

### Règles de gestion appliquées
- F-WKF-04 et Q-18 : signature simple (validation authentifiée + horodatage) ; signature manuscrite sur tablette ; signature avancée en L2.
- RG-ADM-01 : un agent sans compte signe sur tablette ou sur papier scanné.
- RG-T03, ENF-ARC-06 : horodatage serveur synchronisé NTP, traçabilité.
- RG-DRT-01 : une signature d'approbation (ex. attestation) n'est pas apposée par l'initiateur ; la signature d'un détenteur n'est pas une validation (§0.3).
- Règles de l'écran (décisions MOE) :
  - la signature porte sur une **version figée** : l'empreinte SHA-256 du document présenté est enregistrée avec la signature ; si le document a changé depuis sa présentation, la signature est refusée (`DOCUMENT_MODIFIE`) et la nouvelle version est présentée (règle de US-047 généralisée) ;
  - **signature simple** : utilisateur authentifié (session de l'application), case de confirmation explicite propre au document (ex. « J'ai vérifié la présence et l'état des biens »), horodatage serveur, adresse IP, empreinte ; le second facteur n'est pas redemandé (US-001) ;
  - **signature manuscrite sur tablette** : pavé plein écran ; le signataire attendu est sélectionné parmi les signataires de la tâche (il ne peut pas être choisi librement) ; trace = image vectorielle du tracé, nom du signataire, **opérateur** authentifié qui tient la tablette (ex. Kouassi), horodatage serveur, empreinte ; un tracé trop court (moins de 20 points) est refusé ;
  - **papier scanné** : le gestionnaire joint le PV papier signé ; la tâche est close « signée sur papier », le scan est versé en GED (US-092) ;
  - un signataire peut **refuser** (motif obligatoire), ce qui rejette la pièce, sauf pour la commission d'inventaire, qui signe avec ou sans **réserves** (US-079) ;
  - plusieurs signataires : chaque signature est une tâche ; l'ordre est celui du circuit ;
  - à la dernière signature, une **version signée** est produite : document d'origine + page « Signatures » (signataire, mode, date et heure, réserves, empreinte de la version signée) + QR d'authenticité ; les deux versions sont conservées ;
  - l'image de signature scannée du compte utilisateur (F-ADM-01, facultative) peut être apposée visuellement sur le PDF lors d'une signature simple ; la valeur probante repose sur la trace, non sur l'image.

### Champs

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Document à signer (version) | Lien + empreinte | C | Figé à la présentation |
| Mode | Liste | O | Simple, manuscrite sur tablette, papier scanné (avancée : L2) |
| Confirmation explicite | Case | O (simple) | Libellé propre au type de document |
| Signataire | Lien utilisateur ou agent | C / O (tablette) | Signataire attendu de la tâche |
| Opérateur | Lien utilisateur | C (tablette, papier) | Utilisateur authentifié |
| Tracé | Image vectorielle | O (tablette) | ≥ 20 points |
| Réserves | Texte | F | Commission d'inventaire |
| Motif de refus | Texte | O si refus | |
| Horodatage serveur, IP | | C | |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Signature des documents

  Scénario: Signature simple d'un PV de prise en charge
    Étant donné un PV de prise en charge approuvé en attente de la signature de "Yao"
    Quand "Yao" ouvre le PV, coche « J'ai vérifié la présence et l'état des biens » et signe
    Alors la signature est enregistrée avec l'horodatage serveur, l'adresse IP et l'empreinte du document
    Et une version signée comportant la page « Signatures » est produite et versée en GED

  Scénario: Document modifié entre-temps
    Étant donné un PV présenté à "Yao" puis renvoyé pour correction et modifié
    Quand "Yao" valide sa signature sur la version affichée précédemment
    Alors la signature est refusée avec le code "DOCUMENT_MODIFIE"
    Et la nouvelle version lui est présentée

  Scénario: Signature manuscrite d'un agent sans compte
    Étant donné l'agent "M0457" sans compte, signataire attendu d'un PV approuvé
    Quand "Kouassi" ouvre le pavé de signature sur sa tablette, sélectionne "M0457" et que l'agent signe
    Alors la signature manuscrite est enregistrée avec le nom de "M0457", l'opérateur "Kouassi" et l'horodatage serveur

  Scénario: Signataire non attendu sur tablette
    Quand "Kouassi" tente de choisir sur la tablette un agent qui n'est pas signataire de la pièce
    Alors cet agent n'est pas proposé

  Scénario: Tracé insuffisant
    Quand le signataire trace un simple point sur le pavé
    Alors la signature est refusée avec le message « Signature illisible : recommencez »

  Scénario: PV papier scanné
    Quand "Kouassi" joint le PV papier signé par "M0457" en mode « papier scanné »
    Alors la tâche de signature est close « signée sur papier »
    Et le scan est versé en GED avec la pièce

  Scénario: Refus de signer
    Quand "Yao" refuse de signer avec le motif "Le bien livré n'est pas celui du PV"
    Alors la pièce est rejetée et le module propriétaire en est notifié avec le motif

  Scénario: Attestation signée par son demandeur
    Étant donné une attestation de non-détention demandée par "Traoré"
    Quand "Traoré" tente de la signer
    Alors la signature est refusée avec le code "SEPARATION_DES_TACHES"

  Scénario: Signature avancée non disponible en lot 1
    Quand un signataire cherche le mode « signature avancée »
    Alors ce mode n'est pas proposé
```

### Interface
- Écran de signature : document PDF en pleine largeur (zoom, défilement obligatoire jusqu'à la fin avant d'activer « Signer » pour les PV), case de confirmation, boutons « Signer » et « Refuser » ; pour la commission, champ « Réserves ».
- Pavé de signature tablette : plein écran paysage, bouton « Effacer », rappel du nom du signataire et du document ; verrouillage de l'écran derrière le pavé (l'opérateur ne peut pas naviguer pendant la signature).
- Page « Signatures » de la version signée : tableau des signatures, mentions des réserves et remplacements, QR.
- États spécifiques : session expirée pendant la lecture → reconnexion, puis retour au document (même version si inchangée) ; échec de production de la version signée → signature conservée, production relancée automatiquement.
- Mobile : signature simple sur smartphone (portail, corbeille) ; signature manuscrite sur tablette (application web en plein écran) ; pas de signature hors ligne en L1.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Signer, refuser | Signataire attendu de la tâche (`DETENTEUR`, `MEMBRE_COMMISSION`, `DIRECTEUR_PATRIMOINE`…) | Ses tâches |
| Recueillir une signature sur tablette, joindre un PV papier | `GESTIONNAIRE_PATRIMOINE` (opérateur) | Pièces du périmètre |
| Consulter les signatures | Rôles qui lisent la pièce, `AUDITEUR` | Périmètre de la pièce |

### Impacts
- Données : `signature_simple` (utilisateur, empreinte, horodatage, IP, confirmation), `signature_manuscrite` (agent signataire, opérateur, tracé, empreinte, horodatage), `refus_signature`, `document` (version à signer, version signée).
- API : `POST /taches/{id}/signature` (`Idempotency-Key` ; `empreinteDocument`, `mode`, `confirmation`, `signataireAgentId` et `trace` pour la tablette, `reserves`), refus par `POST /taches/{id}/rejet` ; façades des modules (ex. `POST /pieces-mouvement/{id}/signatures`) ; `GET /documents/{id}/signatures` ; événement `DocumentSigne`.
- Comptabilité : aucun (les effets de la signature sont ceux de la pièce).
- Notifications : demande de signature (application, e-mail ; e-mail professionnel de l'agent sans compte s'il est renseigné) ; relance selon le délai d'étape ; confirmation de signature au signataire ; refus au gestionnaire.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (CDC F-WKF-04, Q-18, RG-ADM-01 ; version figée, opérateur de tablette et version signée décidés par la MOE)
- [x] Maquette non nécessaire
- [x] Dépendances identifiées : US-040, US-042, US-047, US-079, US-081 (pièces signées), US-091 (tâches), US-092, US-093

---

## US-095 — Recevoir les notifications et choisir mes canaux

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-PIL-04 (F-WKF-05), ENF-INT-03 (passerelles e-mail et SMS), CDC §0.3 (centre de notifications) |
| Module | notification |
| Priorité | Must |
| Lot | L1 (événements des modules L2 — garanties, assurances, prêts — activés avec ces modules) |

### Récit
**En tant qu'**utilisateur (Traoré, Yao, Kouassi),
**je veux** être averti des tâches, décisions et échéances qui me concernent, dans l'application, par e-mail ou par SMS selon mes préférences, avec un récapitulatif quotidien si je le souhaite,
**afin de** réagir à temps sans être submergé de messages.

### Règles de gestion appliquées
- F-WKF-05 : tableau événement → destinataire → canal ; chaque utilisateur choisit ses canaux ; un récapitulatif quotidien peut remplacer les envois unitaires.
- RG-T12 : textes externalisés ; gabarits d'e-mail et de SMS paramétrables (US-093).
- RG-T01 : une notification ne contient que des informations que le destinataire peut lire.
- ENF-SEC-07 : données personnelles minimales dans les e-mails et SMS.
- Règles de l'écran (décisions MOE) :
  - **catalogue des événements L1** et canaux par défaut :

    | Événement | Destinataire | Canaux par défaut | Désactivable |
    |-----------|--------------|-------------------|--------------|
    | Tâche de validation ou de signature en attente | Valideur / signataire | Application, e-mail | E-mail seulement |
    | Relance, escalade de tâche | Valideur, cible d'escalade | Application, e-mail | Non (critique) |
    | Validation, rejet, renvoi d'une pièce | Demandeur | Application, e-mail | Oui |
    | Bien affecté / retiré | Détenteur | Application, e-mail | E-mail seulement |
    | Campagne d'inventaire ouverte | Inventoristes, chefs d'équipe, détenteurs (sauf inopinée) | Application, e-mail | Oui |
    | Conflit de synchronisation, terminal muet | Chef d'équipe | Application | Oui |
    | Fin de traitement asynchrone (import, export, état, rapprochement) | Demandeur | Application | Oui |
    | Rapport planifié disponible | Destinataires (US-102) | E-mail | Non (abonnement) |
    | Délégation de droits : début, fin | Délégataire, délégant | Application, e-mail | Oui |
    | Échec d'interface (ERP, SMTP, SMS) | `ADMIN_SYSTEME` | E-mail | Non |
    | Rupture de la chaîne d'audit (US-006) | `ADMIN_SYSTEME`, `AUDITEUR` | E-mail, application | Non |
    | Échéance garantie, contrat, assurance, visite technique ; retour de prêt dépassé | Gestionnaire, emprunteur | Application, e-mail, SMS | **L2** |

  - **SMS** : canal facultatif, activable par l'utilisateur pour les événements le permettant, si un téléphone professionnel est renseigné ; texte court sans donnée financière ni lien porteur de jeton ; envoi entre 7 h et 20 h (heure de l'entité), sinon différé au matin, sauf événements critiques ;
  - **récapitulatif quotidien** : remplace les e-mails unitaires des événements non critiques ; envoyé à l'heure choisie (défaut 7 h) ; n'est pas envoyé s'il est vide ; les notifications dans l'application restent unitaires ;
  - un **agent sans compte** reçoit par e-mail professionnel (s'il est renseigné) les notifications qui le concernent comme détenteur (bien affecté / retiré, demande de signature sur tablette à venir) ;
  - envois : 3 nouvelles tentatives espacées en cas d'échec de la passerelle ; échec définitif journalisé et signalé à l'administrateur système ; aucune notification n'est perdue (outbox, D-06) ;
  - conservation des notifications dans l'application : 12 mois ;
  - la mention d'un utilisateur dans un commentaire (US-092) produit une notification dans l'application.

### Champs (préférences)

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Événement | Liste | C | Catalogue ci-dessus |
| Canaux | Cases | O | Application (toujours actif), e-mail, SMS selon l'événement |
| Récapitulatif quotidien | Booléen + heure | F | Défaut : non, 7 h |
| Téléphone pour SMS | Texte | C | Téléphone professionnel de l'agent (US-017), non modifiable ici |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Notifications et préférences

  Scénario: Tâche de validation notifiée
    Quand un bordereau est soumis et que l'étape revient à "Traoré"
    Alors "Traoré" reçoit une notification dans l'application et un e-mail avec le lien vers la tâche
    Et l'e-mail ne contient aucun montant

  Scénario: Choix des canaux
    Quand "Kouassi" désactive l'e-mail pour « Validation, rejet, renvoi d'une pièce »
    Alors il ne reçoit plus que la notification dans l'application pour cet événement

  Scénario: Événement critique non désactivable
    Quand "Traoré" tente de désactiver l'e-mail pour « Relance, escalade de tâche »
    Alors l'option est grisée avec la mention « Notification obligatoire »

  Scénario: Récapitulatif quotidien
    Étant donné "Bamba" ayant activé le récapitulatif quotidien à 7 h
    Quand 6 pièces qu'il a soumises sont validées dans la journée
    Alors il reçoit le lendemain à 7 h un seul e-mail récapitulant les 6 validations
    Et les 6 notifications figurent dans l'application

  Scénario: Escalade envoyée immédiatement malgré le récapitulatif
    Étant donné "Bamba" ayant activé le récapitulatif quotidien
    Quand une tâche lui est escaladée
    Alors l'e-mail d'escalade est envoyé immédiatement

  Scénario: SMS hors plage horaire
    Étant donné "Kouassi" ayant activé le SMS pour un événement non critique
    Quand l'événement survient à 22 h
    Alors le SMS est envoyé le lendemain à 7 h

  Scénario: Agent sans compte
    Étant donné l'agent "M0457" sans compte, avec un e-mail professionnel
    Quand un bien lui est affecté
    Alors il reçoit l'e-mail « Bien affecté »

  Scénario: Campagne inopinée
    Étant donné une campagne d'inventaire inopinée
    Quand elle est ouverte
    Alors aucun détenteur n'est notifié
    Et les inventoristes et chefs d'équipe le sont

  Scénario: Échec de la passerelle e-mail
    Étant donné la passerelle e-mail indisponible
    Quand une notification e-mail échoue 4 fois
    Alors l'échec est journalisé
    Et l'administrateur système est averti par le canal de secours paramétré

  Scénario: Notification hors périmètre
    Étant donné un utilisateur dont le périmètre ne couvre plus une pièce
    Quand un événement de cette pièce survient
    Alors il ne reçoit aucune notification à son sujet
```

### Interface
- Centre de notifications (CDC §0.3) : icône cloche avec compteur de non-lues dans l'en-tête ; panneau listant notifications et alertes (date, type, résumé, lien) ; « Tout marquer comme lu » ; filtres par type.
- Écran « Mes préférences de notification » : tableau événements × canaux (cases), récapitulatif quotidien et heure, aperçu d'un e-mail type.
- Écran « Journal des envois » (`ADMIN_SYSTEME`) : envois e-mail et SMS, statut (envoyé, en échec, différé), tentatives, sans contenu métier détaillé.
- États spécifiques : aucune notification → « Vous êtes à jour » ; e-mail non renseigné → avertissement dans les préférences.
- Mobile : centre de notifications et préférences sur smartphone ; notifications push via l'application mobile pour les inventoristes (US-072).

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Consulter ses notifications, gérer ses préférences | Tout utilisateur | Lui-même |
| Modifier les gabarits d'e-mail et de SMS | `ADMIN_FONCTIONNEL` (US-093) | Entités du périmètre |
| Configurer les passerelles, consulter le journal des envois | `ADMIN_SYSTEME` | — |

### Impacts
- Données : `notification` (destinataire, événement, objet, lue, date), `preference_notification`, `envoi_notification` (canal, statut, tentatives), `recapitulatif_quotidien`.
- API : `GET /notifications?nonLues=true`, `POST /notifications/{id}/lecture`, `POST /notifications/lecture-globale`, `GET/PUT /moi/preferences-notification`, `GET /notifications/envois` (`ADMIN_SYSTEME`) ; abonnement interne aux événements de l'outbox (D-06).
- Comptabilité : aucun.
- Notifications : objet même de la story.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (CDC F-WKF-05 ; catalogue L1, événements critiques, plage horaire SMS et récapitulatif décidés par la MOE)
- [x] Maquette non nécessaire
- [x] Dépendances identifiées : US-005 (expéditeur, passerelle), US-017 (e-mail et téléphone professionnels), US-093 (gabarits), passerelle SMS retenue (ENF-INT-03)

---

## Synthèse de l'état de préparation

| Story | État | Motif |
|-------|------|-------|
| US-090 | **Prête** | — |
| US-091 | **Prête** | — |
| US-092 | **Prête** | OCR en L2 (Q-29) |
| US-093 | **Prête** | — |
| US-094 | **Prête** | Signature avancée en L2 (Q-18) |
| US-095 | **Prête** | Passerelle SMS à retenir (non bloquant pour la logique) |

## Questions issues du module Workflow, documents, notifications

| ID | Question | Décision MOE | À confirmer par |
|----|----------|--------------|-----------------|
| Q-77 | Le CDC (F-WKF-01) ne dit pas : (a) qui approuve la modification d'un circuit, (b) ce que deviennent les instances en cours quand un circuit change, (c) si un renvoi pour correction relance tout le circuit, (d) si une même personne peut approuver deux étapes d'une même pièce | (a) Approbation par le directeur du patrimoine (directeur financier pour les pièces comptables), mécanisme fixe ; (b) les instances en cours terminent sur leur version ; (c) le renvoi termine l'instance, la nouvelle soumission repart de la première étape ; (d) non, une personne approuve au plus une étape par instance (renforcement de RG-DRT-01) | MOA |
