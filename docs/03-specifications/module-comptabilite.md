# Spécifications — Module Comptabilité (US-050 à US-060)

| Champ | Valeur |
|-------|--------|
| Phase | 3 — Spécifications fonctionnelles |
| Module | `comptabilite` |
| Lot | L1 (plans IPSAS / IFRS en L3, décision Q-08) |
| Version / date | 0.1 — 30/11/2026 |
| Statut | Rédigé — en attente de validation |
| Entrées | Registre des décisions v1.0 ; note de cadrage v1.0 ; glossaire, modèle du domaine, règles de gestion v1.0 ; CDC Partie II (F-CPT-01 à 07, F-BIEN-05, §15, §17) ; dossier d'architecture v1.0 (§6.3, §6.4, §6.6) ; `module-patrimoine-acquisition.md` v0.1 ; `module-mouvement.md` v0.1 ; `module-identite-administration.md` (US-005) |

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
| Montants | Affichés dans la devise de tenue de l'entité, 0 décimale en XOF, 2 sinon (RG-T05), séparateur de milliers, alignés à droite ; les totaux d'un tableau sont toujours recalculés côté serveur |
| Traitement long | Tout traitement de masse (traitement de dotation, clôture annuelle, lot d'export, rapprochement, opération en masse) est asynchrone : `202` + `/taches-asynchrones/{id}` ; l'écran affiche la progression (biens traités / total, étape) ; l'utilisateur peut quitter la page et reçoit une notification à la fin ; un échec technique est repris sans doublon (idempotence par période, plan et bien — dossier d'architecture §6.3) |
| Période clôturée | Bandeau « Période clôturée le <date> par <utilisateur> » sur tout écran dont la date d'effet tombe dans une période clôturée ; les actions à impact comptable sont désactivées (RG-T06) |
| Paramètre manquant | Si un paramètre comptable requis n'est pas validé (convention de prorata, arrondi, table des coefficients, schéma comptable), l'action est désactivée avec le message « Paramètre <nom> non validé » et un lien vers l'écran de paramétrage (US-005, US-012, US-056) |
| Validation en attente | Bandeau « En attente de validation par <rôle> depuis le <date> » ; l'objet est en lecture seule ; seul l'initiateur peut le retirer tant qu'il n'est pas validé |
| Mobile | Ordinateur et tablette : toutes les fonctions. Smartphone : consultation seule (plans, traitements, écritures, lots, état des périodes), **plus** l'approbation des tâches de validation du directeur financier depuis la corbeille (US-091) (décision MOE) |

### 0.2 Permissions par défaut (CDC §15, lignes « Amortissements et clôtures », « Révision / dépréciation », « Paramétrage »)

| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Consulter plans, lignes, traitements, opérations, écritures, lots, périodes | `DIRECTEUR_FINANCIER`, `COMPTABLE`, `DIRECTEUR_PATRIMOINE`, `GESTIONNAIRE_PATRIMOINE`, `AUDITEUR` (L, CDC §15) ; `DIRECTION` via les tableaux de bord (US-100) | Entités du périmètre |
| Lancer un traitement, créer un exercice, un lot d'export, un rapprochement ; demander une clôture annuelle ou une réouverture | `COMPTABLE`, `DIRECTEUR_FINANCIER` (C) | Entités du périmètre |
| Valider (traitement définitif, annulation de traitement, opération de valorisation, schéma comptable, clôture annuelle, réouverture, rapprochement) | `DIRECTEUR_FINANCIER` (V), toujours ≠ initiateur | Entités du périmètre, seuil de montant du profil (Q-32) |
| Saisir une opération de valorisation | `DIRECTEUR_PATRIMOINE` (C, CDC §15) et `COMPTABLE` : tous types ; `GESTIONNAIRE_PATRIMOINE` : révision de base, dépense ultérieure, valorisation d'un bien ancien (voir US-054) | Entités du périmètre |
| Saisir le schéma comptable | `COMPTABLE`, `ADMIN_FONCTIONNEL` | Entités du périmètre |
| Envoyer un accusé d'intégration | Client technique `SYSTEME_ERP` (OAuth 2.0, identifiants client) ; `COMPTABLE` pour un accusé manuel | Entité de l'ERP |
| Administrer techniquement | `ADMIN_SYSTEME` : **aucun** droit d'écriture métier (Q-23) | — |

**Profil « comptable » (décision MOE, Q-60)** : Ouédraogo, comptable des immobilisations,
porte le profil `COMPTABLE` : droits de création (C) de la ligne « Amortissements et
clôtures » du CDC §15, **sans** droit de validation. Le directeur financier (Bamba) porte
`DIRECTEUR_FINANCIER` (V / C).

**Séparation des tâches (RG-DRT-01, Q-09)** : non désactivable. Aucun valideur ne peut être
l'initiateur de l'objet qu'il valide, même par délégation (`SEPARATION_DES_TACHES`). Si
le directeur financier est lui-même l'initiateur, la validation revient à un autre
titulaire du droit de validation.

### 0.3 Paramètres utilisés par le moteur — aucune valeur livrée

| Paramètre | Porté par | Décision | Valeur livrée |
|-----------|-----------|----------|---------------|
| Plans actifs (`COMPTABLE` toujours, `FISCAL` pour le pilote privé) | Entité (US-005) | Q-08 | — |
| Convention de prorata : jours réels, 30/360, mois entiers | Entité et type de plan (US-005) | Q-04, Q-61 | Aucune ; valeur **proposée** au paramétrage : jours réels |
| Mode d'arrondi (« demi supérieur ») et décimales de la devise | Entité (US-005) | Q-03 | Aucune ; valeur proposée : demi supérieur |
| Table des coefficients dégressifs (durée min., durée max., coefficient) | Entité et type de plan (US-051) | Q-05 | **Aucune** ; le dégressif est indisponible tant que la table n'est pas validée |
| Méthode, durée, valeur résiduelle par défaut | Catégorie (US-012) | Q-21, Q-42 | Aucune |
| Comptes et règles d'écriture par événement | Schéma comptable (US-056) | RG-CPT-09 | Aucun compte ; les comptes du CDC F-CPT-05 sont affichés comme **exemples** non préremplis |
| Règle de ventilation analytique des dotations ; niveau de détail de l'export | Entité (US-053, US-057) | Q-64 | Aucune ; valeurs proposées : situation de fin de période ; export agrégé par compte et centre de coût |
| Journal comptable, gabarit du fichier d'export | Entité (US-057) | Q-16 | Gabarit par défaut décrit en US-057 ; code journal à saisir |

Tout paramètre comptable est soumis à la validation du directeur financier et s'applique
sans effet rétroactif (Q-42).

### 0.4 Règles de calcul communes (moteur d'amortissement, dossier d'architecture §6.3)

Le moteur est un service de domaine pur et déterministe : mêmes paramètres et mêmes
événements ⇒ mêmes lignes. Tous les calculs sont faits en décimal exact (D-10) ; seul le
résultat d'une ligne est arrondi.

**Définitions**

- **Montant amortissable** d'une version de plan = base amortissable − valeur résiduelle.
- **Date de début** = date de mise en service (RG-CPT-01), ou date d'effet de la version.
- **Date de fin théorique** = date de début + durée en mois − 1 jour.
- La VNC d'un plan = valeur d'origine (ajustée des opérations de valorisation) − cumul des
  amortissements − dépréciations cumulées ; elle ne descend jamais sous la valeur
  résiduelle.

**Conventions de prorata (Q-04 ; définition opératoire décidée par la MOE, Q-61)**

| Convention | Unités d'usage d'une période | Durée totale | Dotation théorique de la période |
|------------|------------------------------|--------------|----------------------------------|
| Jours réels | Jours calendaires de la période compris entre la date de début et la plus proche de la fin de période, de la date de sortie et de la date de fin théorique, bornes incluses | Jours calendaires de la date de début à la date de fin théorique, bornes incluses | Montant amortissable ÷ durée en jours × jours d'usage (formule CDC F-CPT-02) |
| 30/360 | Jours en base 30/360 : pour un intervalle inclus [J1/M1/A1 ; J2/M2/A2], (A2 − A1) × 360 + (M2 − M1) × 30 + (J2 − J1) + 1, chaque jour étant plafonné à 30 et le dernier jour de février compté 30 | Durée en mois × 30 | Montant amortissable ÷ (durée en mois × 30) × jours 30/360 |
| Mois entiers | Mois de la période pendant lesquels le bien est amorti ; **tout mois commencé compte pour un mois entier**, y compris le mois de mise en service et le mois de sortie | Durée en mois | Montant amortissable ÷ durée en mois × mois d'usage |

**Grain des lignes et arrondi (Q-03 ; mise en œuvre décidée par la MOE, Q-62)**

- Une `LigneAmortissement` est créée **par plan et par période mensuelle** (Q-06), quel
  que soit le pas du traitement (mois, trimestre, exercice).
- L'**annuité** d'un exercice est arrondie selon le mode de l'entité (0 décimale en XOF).
- La ligne d'un mois = arrondi(annuité théorique de l'exercice × fraction cumulée de
  l'exercice à la fin du mois) − lignes déjà comptabilisées dans l'exercice. Les lignes
  mensuelles d'un exercice totalisent donc exactement l'annuité arrondie.
- Pour le **dernier exercice** du plan, l'annuité est le solde exact : la VNC finale est
  égale à la valeur résiduelle (RG-CPT-02).
- Le tableau **prévisionnel** est recalculé à la demande par le moteur ; il n'est pas
  stocké. Seules les lignes issues d'un traitement définitif, d'une sortie, d'une
  opération de valorisation ou d'une reprise sont enregistrées.

**Méthodes (RG-CPT-08, F-CPT-02)**

| Méthode (`methode`) | Calcul |
|---------------------|--------|
| `LINEAIRE` | Dotation théorique selon la convention (tableau ci-dessus) |
| `DEGRESSIVE` | Annuité = VNC au début de l'exercice × taux linéaire (12 ÷ durée en mois) × coefficient de la table (Q-05) ; le premier exercice est proratisé selon la convention du plan ; bascule définitive en linéaire (VNC ÷ nombre d'années restantes) dès l'exercice où l'annuité linéaire devient supérieure à l'annuité dégressive (à égalité, le résultat est identique) |
| `UNITES_OEUVRE` | Dotation de la période = montant amortissable × unités relevées sur la période ÷ unités totales estimées, plafonnée au montant restant à amortir |
| `NON_AMORTISSABLE` | Aucune dotation (terrains, RG-CPT-06) ; le plan existe pour porter les dépréciations |
| Par composants | Pas une méthode : chaque composant est un bien (US-025) qui porte ses propres plans, avec sa durée ; la structure porte le plan de sa valeur résiduelle de décomposition |

**Statuts et types de lignes (RG-DATA-01)**

| Type de ligne | Origine | Modifiable |
|---------------|---------|------------|
| `DOTATION` | Traitement définitif (US-053) ou exécution de sortie (US-082) | Statut `CALCULEE` jusqu'à la validation ; `COMPTABILISEE` ensuite, **insertion seule** |
| `REPRISE` | Cumul repris (reprise initiale US-031, transfert entrant US-022) | Gelée dès sa création |
| `REGULARISATION` | Rattrapage d'une révision de base (US-054) | Insertion seule |
| `ANNULATION` | Contre-ligne d'un traitement annulé (RG-CPT-05) | Insertion seule |

Une révision crée une **nouvelle version** du plan (numéro, date d'effet, paramètres, motif,
opération source) ; les versions antérieures et leurs lignes restent consultables.

**Statuts d'un plan** : `ACTIF`, `A_COMPLETER` (paramètre manquant, voir US-051), `SOLDE`
(VNC = valeur résiduelle), `CLOS` (bien sorti), `ANNULE` (mise en service annulée, US-046).

### 0.5 Types d'objets numérotés et préfixes (décision MOE)

| Objet | Préfixe | Story |
|-------|---------|-------|
| Traitement de dotation (`TraitementDotation`) | `TDO` | US-053 |
| Opération de valorisation (`OperationValorisation`) | `OVA` | US-054, US-055 |
| Lot d'export (`LotExport`) | `LEX` | US-057 |
| Écriture (`Ecriture`) | Code du journal paramétré (US-057) | US-057 |
| Rapprochement comptable (`RapprochementComptable`) | `RAP` | US-059 |
| Demande de clôture annuelle | `CLA` | US-058 |
| Demande de réouverture | `ROU` | US-058 |

Format : `<PREFIXE>-<code entité>-<exercice>-<séquence sur 6 chiffres>` (RG-T07), numéro
attribué dans la transaction de validation (dossier d'architecture §6.2).

### 0.6 Conventions d'API

Conventions du §0.5 de `module-patrimoine-acquisition.md` : préfixe `/api/v1`, ressources
françaises en `kebab-case` au pluriel, actions métier en sous-ressources `POST`, montants en
chaînes décimales avec la devise (D-10), `ETag` / `If-Match`, erreurs RFC 9457 avec `code`
et `regle`, `404` hors périmètre. **`Idempotency-Key` obligatoire** sur tout `POST` qui crée
un traitement, une opération, une écriture, un lot d'export, un rapprochement ou une
demande ; traitements longs en `202` + `/taches-asynchrones/{id}`. La ressource CDC §17
`/amortissements` est exposée en lecture (`GET /amortissements?periode=&planType=`) ; la
ressource CDC `/ecritures` est conservée.

### 0.7 États comptables

Les états E02 à E06 du CDC F-PIL-02 sont **spécifiés dans US-101** (module reporting) ;
ce module en fournit les données via les vues du schéma `reporting` (dossier
d'architecture §6.6), rafraîchies après chaque traitement de dotation validé :

| Code | État | Données fournies par |
|------|------|----------------------|
| E02 | Tableau des immobilisations et des amortissements (annexe) | US-051, US-053, US-054, US-058 (version figée à la clôture annuelle) |
| E03 | Tableau d'amortissement d'un bien | US-051, US-052 (format repris par la simulation) |
| E04 | Dotations de la période par compte et par centre de coût | US-053, US-056 |
| E05 | Acquisitions de la période | Écritures d'acquisition (US-057, Q-38) |
| E06 | Sorties de la période et résultats de cession | `module-sortie.md` (US-082) |

### 0.8 Codes d'erreur métier du module

`PERIODE_CLOTUREE`, `PERIODE_NON_CLOTUREE`, `PERIODE_PRECEDENTE_OUVERTE`,
`AUCUNE_PERIODE_OUVERTE`, `EXERCICE_CLOTURE`, `EXERCICE_CHEVAUCHEMENT`,
`EXERCICE_DISCONTINU`, `TROP_D_EXERCICES_OUVERTS`, `PARAMETRES_ENTITE_NON_VALIDES`,
`TABLE_COEFFICIENTS_NON_VALIDEE`, `COEFFICIENT_DEGRESSIF_INTROUVABLE`,
`DATE_MISE_EN_SERVICE_ABSENTE`, `RELEVE_UNITES_ABSENT`, `UNITES_TOTALES_DEPASSEES`,
`SCHEMA_COMPTABLE_INCOMPLET`, `TRAITEMENT_DEFINITIF_EXISTANT`,
`ANNULATION_TRAITEMENT_POSTERIEUR`, `CHAMP_COMPTABLE_VERROUILLE`,
`DATE_EFFET_ANTERIEURE_DOTATIONS_COMPTABILISEES`, `DOTATIONS_COMPTABILISEES_POSTERIEURES`,
`REEVALUATION_INFERIEURE_VNC`, `OPERATION_INTERDITE_BIEN_SORTI`, `ECRITURE_DESEQUILIBREE`,
`ECRITURE_NON_MODIFIABLE`, `LOT_DEJA_INTEGRE`, `CLOTURE_ANNUELLE_PREREQUIS`,
`SEPARATION_DES_TACHES`, `SUPPRESSION_INTERDITE`.

---

## US-050 — Gérer les exercices et les périodes

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-CPT-06 (F-CPT-06) |
| Module | comptabilite |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant que** comptable (Ouédraogo), sous le contrôle du directeur financier (Bamba),
**je veux** créer les exercices comptables de chaque société et leurs périodes mensuelles, et voir à tout moment l'état de chaque période,
**afin que** toute pièce, dotation et écriture soit rattachée à une période connue, ouverte ou clôturée.

### Règles de gestion appliquées
- Q-06 : périodes mensuelles ; la clôture mensuelle verrouille les mouvements à impact comptable ; la clôture annuelle gèle les dotations (US-058).
- RG-T06 : aucune date en période clôturée pour un mouvement à impact comptable (`PERIODE_CLOTUREE`).
- RG-T01, RG-T02, RG-T03.
- `modele-domaine.md` §3 : `Exercice` / `Periode` Ouverte → En clôture → Clôturée ; réouverture motivée et tracée (US-058).
- Règles de l'écran (décisions MOE) :
  - le premier exercice commence à la date fixée dans les paramètres de l'entité (US-005) ;
  - un exercice couvre des **mois entiers consécutifs** (du 1er jour d'un mois au dernier jour d'un mois) ; sa durée est saisie par le comptable, sans valeur imposée par le logiciel ; il produit une période par mois ;
  - les exercices se suivent **sans chevauchement ni trou** : un nouvel exercice commence le lendemain de la fin du précédent ;
  - **au plus deux exercices ouverts** en même temps (N et N + 1), pour permettre de travailler sur N + 1 avant la clôture annuelle de N ;
  - un exercice ou une période ne se supprime que s'il n'a jamais été utilisé (aucune pièce, ligne ou écriture datée) ; sinon `SUPPRESSION_INTERDITE` ;
  - toute pièce à impact comptable d'un autre module doit être datée dans une période **existante et ouverte** ; une date hors de tout exercice est refusée (`AUCUNE_PERIODE_OUVERTE`) ;
  - la création d'un exercice est un acte simple tracé (pas de circuit) : elle ne change aucune valeur comptable.

### Champs

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Code de l'exercice | Texte (10) | O | Unique dans l'entité (ex. « 2027 ») ; utilisé dans les numéros de pièce (RG-T07) |
| Date de début | Date | O | 1er jour d'un mois ; lendemain de la fin de l'exercice précédent |
| Date de fin | Date | O | Dernier jour d'un mois ; > date de début |
| Statut de l'exercice | Liste | C | Ouvert, En clôture, Clôturé |
| Périodes : code (AAAA-MM), dates, statut | | C | Générées à la création ; Ouverte, En clôture, Clôturée |
| Périodes : clôturée le / par, réouvertures | | C | Renseignés par US-058 |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Exercices et périodes

  Contexte:
    Étant donné l'entité "ENT01" dont l'exercice "2026" du 01/01/2026 au 31/12/2026 est ouvert

  Scénario: Création de l'exercice suivant
    Quand "Ouédraogo" crée l'exercice "2027" du 01/01/2027 au 31/12/2027
    Alors l'exercice "2027" est au statut "Ouvert"
    Et 12 périodes mensuelles de "2027-01" à "2027-12" sont créées au statut "Ouverte"
    Et la création est tracée dans la piste d'audit

  Scénario: Exercice chevauchant le précédent
    Quand "Ouédraogo" crée un exercice du 01/12/2026 au 30/11/2027
    Alors la création est refusée avec le code "EXERCICE_CHEVAUCHEMENT"

  Scénario: Exercice discontinu
    Quand "Ouédraogo" crée un exercice du 01/02/2027 au 31/01/2028
    Alors la création est refusée avec le code "EXERCICE_DISCONTINU"
    Et le message indique « L'exercice doit commencer le 01/01/2027 »

  Scénario: Pas plus de deux exercices ouverts
    Étant donné les exercices "2026" et "2027" ouverts
    Quand "Ouédraogo" crée l'exercice "2028"
    Alors la création est refusée avec le code "TROP_D_EXERCICES_OUVERTS"
    Et le message indique « Clôturez l'exercice 2026 avant d'ouvrir 2028 »

  Scénario: Premier exercice d'une durée différente de douze mois
    Étant donné l'entité "ENT02" dont la date de début du premier exercice est le 01/07/2026
    Quand "Ouédraogo" crée l'exercice "2026" du 01/07/2026 au 31/12/2026
    Alors 6 périodes mensuelles de "2026-07" à "2026-12" sont créées

  Scénario: Pièce datée hors de tout exercice
    Étant donné qu'aucun exercice ne couvre janvier 2027 pour "ENT01"
    Quand "Kouassi" soumet un PV de prise en charge daté du 05/01/2027
    Alors la soumission est refusée avec le code "AUCUNE_PERIODE_OUVERTE"

  Scénario: Suppression d'un exercice utilisé
    Étant donné l'exercice "2027" portant au moins une pièce validée
    Quand "Ouédraogo" demande sa suppression
    Alors la demande est refusée avec le code "SUPPRESSION_INTERDITE"

  Scénario: Vue de l'état des périodes
    Étant donné les périodes de janvier à octobre 2026 clôturées et novembre 2026 ouverte
    Quand "Bamba" ouvre l'écran « Exercices et périodes »
    Alors chaque période affiche son statut, sa date de clôture, son auteur et l'existence d'un traitement de dotation définitif
```

### Interface
- Écran « Exercices et périodes » : liste des exercices (code, dates, statut) ; pour l'exercice choisi, grille des 12 périodes avec statut, date et auteur de clôture, présence d'un traitement définitif (US-053), nombre de pièces en cours datées de la période ; actions « Clôturer », « Demander la réouverture » (US-058).
- Le sélecteur d'exercice de l'en-tête (US-007) ne propose que les exercices existants.
- États spécifiques : état vide « Aucun exercice : créez le premier exercice à partir du <date de US-005> ».
- Mobile : consultation seule sur smartphone.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Consulter | Rôles de consultation du §0.2 | Entités du périmètre |
| Créer, supprimer un exercice non utilisé | `COMPTABLE`, `DIRECTEUR_FINANCIER` | Entités du périmètre |

### Impacts
- Données : `exercice` (code, dates, statut), `periode` (exercice, mois, dates, statut, clôture, historique des réouvertures).
- API : `GET/POST /exercices` (`Idempotency-Key`), `GET /exercices/{id}`, `DELETE /exercices/{id}` (non utilisé seulement), `GET /exercices/{id}/periodes`, `GET /periodes?date=` (période couvrant une date) ; contrôle `AUCUNE_PERIODE_OUVERTE` / `PERIODE_CLOTUREE` exposé aux autres modules par le port applicatif `comptabilite` (dossier d'architecture §4).
- Comptabilité : référentiel temporel de toutes les lignes et écritures.
- Notifications : aucune.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (Q-06 ; règles d'écran décidées par la MOE)
- [x] Maquette non nécessaire
- [x] Dépendances identifiées : US-005 (date du premier exercice), US-007 (sélecteur), US-058 (clôtures)

---

## US-051 — Créer les plans comptable et fiscal à la mise en service

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-CPT-01, EF-CPT-02 (F-CPT-01, F-CPT-02), EF-ENT-02, F-BIEN-05 (onglet Valorisation) |
| Module | comptabilite |
| Priorité | Must |
| Lot | L1 (plans `COMPTABLE` et `FISCAL` ; `IFRS` en L3) |

### Récit
**En tant que** système, à la première mise en service d'une immobilisation, et pour le compte du directeur financier (Bamba),
**je veux** créer automatiquement un plan d'amortissement par type de plan actif, avec la méthode, la durée et la base issues de la catégorie et de la fiche,
**afin que** chaque bien soit amorti dès sa mise en service, sans ressaisie, selon les règles comptables et fiscales paramétrées.

### Règles de gestion appliquées
- RG-CPT-01 : l'amortissement démarre à la date de mise en service (événement `BienMisEnService`, T03 ou mise en service d'une immobilisation en cours US-024).
- RG-CPT-06 : terrains et immobilisations en cours non amortis ; plan comptable obligatoire pour toute immobilisation amortissable.
- RG-CPT-08, RG-CPT-02, Q-03, Q-04, Q-05 : méthodes, arrondi et conventions du §0.4.
- RG-BIEN-01 : seuls les biens de nature `IMMOBILISATION` reçoivent des plans ; un bien de faible valeur n'en a pas.
- RG-BIEN-04 : après la première dotation comptabilisée, les paramètres du plan ne changent que par une opération de valorisation (US-054).
- Q-08 : plans `COMPTABLE` et `FISCAL` en L1 ; le plan fiscal ne produit pas d'écriture de dotation : il sert au calcul des amortissements dérogatoires (US-060).
- Q-21, Q-42 : méthode et durée portées par la catégorie, surchargeables par bien ; sans effet rétroactif.
- Q-37 : taux de vétusté = cumul des amortissements du plan comptable ÷ base amortissable.
- `modele-domaine.md` §2.2 et US-031 : un bien repris ou reçu par transfert inter-entités porte une ligne « reprise » gelée égale au cumul repris.
- Règles de l'écran (décisions MOE) :
  - un plan est créé pour **chaque type de plan actif** de l'entité ; base amortissable = valeur d'origine ; valeur résiduelle = valeur de la catégorie ou de la fiche (0 par défaut) ; durée et méthode de la catégorie, ou celles surchargées sur la fiche ;
  - si un paramètre requis manque (convention de prorata ou arrondi non validés, `PARAMETRES_ENTITE_NON_VALIDES` ; table des coefficients non validée ; coefficient introuvable pour la durée ; méthode ou durée absente pour le plan fiscal), le plan est créé au statut **« À compléter »** avec l'anomalie correspondante : **la mise en service n'est pas bloquée**, mais le bien apparaît en anomalie bloquante au traitement de dotation (US-053) ;
  - la méthode dégressive n'est proposée (catégorie US-012, modification de plan) que si la table des coefficients du type de plan est **validée** par la DAF ; le coefficient appliqué est celui de la ligne de la table dont l'intervalle [durée min. ; durée max.] contient la durée du plan, sinon `COEFFICIENT_DEGRESSIF_INTROUVABLE` ;
  - méthode par unités d'œuvre : l'unité (km, heures…) et le nombre total d'unités estimé sont obligatoires ; les relevés sont saisis par période (US-053) ;
  - **avant la première dotation comptabilisée**, la méthode, la durée et la valeur résiduelle d'un plan peuvent être modifiées par une demande de modification de paramètres, saisie par le gestionnaire ou le comptable et validée par la DAF ; le plan est recalculé sans nouvelle version. Après, `CHAMP_COMPTABLE_VERROUILLE` et renvoi vers une révision (US-054) ;
  - bien repris ou transfert entrant : le montant restant (montant amortissable − cumul repris) est amorti sur la durée restante à partir du lendemain de la date de reprise ;
  - l'annulation d'une première mise en service sans dotation comptabilisée (US-046) passe les plans au statut « Annulé ».

### Champs (plan d'amortissement, onglet Valorisation)

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Type de plan (`typePlan`) | Liste | C | `COMPTABLE`, `FISCAL` |
| Méthode (`methode`) | Liste | O | `LINEAIRE`, `DEGRESSIVE`, `UNITES_OEUVRE`, `NON_AMORTISSABLE` |
| Durée d'utilité (`dureeMois`) | Entier | O sauf non amortissable | > 0 |
| Coefficient dégressif | Décimal | C | Lu dans la table validée (Q-05) ; jamais saisi |
| Unité d'œuvre, unités totales estimées | Liste / décimal | O si unités d'œuvre | > 0 |
| Date de début | Date | C | Date de mise en service, ou lendemain de la reprise |
| Base amortissable, valeur résiduelle | Montant | C / F | 0 ≤ valeur résiduelle < base |
| Convention de prorata | Liste | C | Celle de l'entité pour ce type de plan (US-005) |
| Cumul des amortissements, dépréciations cumulées, VNC | Montant | C | §0.4 |
| Taux de vétusté | Pourcentage | C | Plan comptable seulement (Q-37) |
| Dernière dotation comptabilisée | Période / montant | C | |
| Version, date d'effet, motif, opération source | | C | §0.4 |
| Statut | Liste | C | Actif, À compléter (avec anomalie), Soldé, Clos, Annulé |
| Table des coefficients (entité, type de plan) : durée min., durée max., coefficient, statut de validation | | O pour activer le dégressif | Aucune ligne livrée (Q-05) |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Création des plans d'amortissement

  Contexte:
    Étant donné l'entité "ENT01" tenue en XOF avec les plans "COMPTABLE" et "FISCAL" actifs
    Et la convention de prorata « mois entiers » validée pour les deux plans (valeur de test)
    Et l'arrondi au franc en mode « demi supérieur »
    Et les périodes de l'exercice 2026 ouvertes

  Scénario: Plans créés à la première mise en service
    Étant donné la catégorie "INF" de plan comptable linéaire sur 60 mois et de plan fiscal linéaire sur 36 mois (valeurs de test)
    Et le bien "ENT01-INF-2026-000100" de nature "IMMOBILISATION", valeur d'origine 1 200 000 XOF, valeur résiduelle 0
    Quand le PV de prise en charge le mettant en service le 01/01/2026 est validé et signé
    Alors un plan "COMPTABLE" linéaire de 60 mois est créé avec une base amortissable de 1 200 000 XOF au 01/01/2026
    Et son tableau prévisionnel présente une annuité de 240 000 XOF pour chaque exercice de 2026 à 2030
    Et un plan "FISCAL" linéaire de 36 mois présente une annuité de 400 000 XOF pour chaque exercice de 2026 à 2028
    Et la VNC finale de chaque plan est 0

  Scénario: Dégressif avec bascule en linéaire
    Étant donné la table des coefficients du plan fiscal de "ENT01" validée par "Bamba"
      avec, pour ce jeu d'essai, le coefficient fictif 1,8 pour les durées de 60 mois (valeur sans portée réglementaire)
    Et la catégorie "MAT" de plan fiscal dégressif sur 60 mois
    Et un bien de 1 200 000 XOF mis en service le 01/01/2026
    Quand le plan fiscal est créé
    Alors le taux appliqué est 36 % (taux linéaire 20 % × 1,8)
    Et le tableau prévisionnel est le suivant :
      | exercice | VNC début | annuité dégressive | annuité linéaire sur la durée restante | annuité retenue |
      | 2026     | 1 200 000 | 432 000            | 240 000                                | 432 000         |
      | 2027     | 768 000   | 276 480            | 192 000                                | 276 480         |
      | 2028     | 491 520   | 176 947            | 163 840                                | 176 947         |
      | 2029     | 314 573   | 113 246            | 157 287                                | 157 287         |
      | 2030     | 157 286   | 56 623             | 157 286                                | 157 286         |
    Et le plan bascule en linéaire à partir de 2029
    Et la VNC au 31/12/2030 est 0

  Scénario: Méthode dégressive indisponible sans table validée
    Étant donné la table des coefficients du plan fiscal de "ENT02" non validée
    Quand "Koné" paramètre le plan fiscal d'une catégorie de "ENT02"
    Alors la méthode « Dégressive » n'est pas proposée
    Et l'information « Table des coefficients non validée par la direction financière » est affichée

  Scénario: Coefficient introuvable pour la durée
    Étant donné une table validée ne contenant aucune ligne pour une durée de 18 mois
    Quand un bien de plan fiscal dégressif sur 18 mois est mis en service
    Alors la mise en service est acceptée
    Et le plan fiscal est créé au statut "À compléter" avec l'anomalie "COEFFICIENT_DEGRESSIF_INTROUVABLE"
    Et le plan comptable est créé normalement

  Scénario: Unités d'œuvre
    Étant donné l'engin "ENT01-ENG-2026-000003" de 10 000 000 XOF amorti par unités d'œuvre sur 10 000 heures,
      mis en service le 01/01/2026
    Quand les relevés de 2026 totalisent 1 200 heures
    Alors la dotation de 2026 est de 1 200 000 XOF
    Et la VNC au 31/12/2026 est de 8 800 000 XOF

  Scénario: Terrain non amortissable
    Étant donné la catégorie "TERNU" de méthode "Non amortissable" pour les deux plans
    Quand un terrain de 50 000 000 XOF est mis en service
    Alors un plan "COMPTABLE" et un plan "FISCAL" de méthode "Non amortissable" sont créés sans aucune dotation
    Et le terrain peut faire l'objet d'une dépréciation (US-054)

  Scénario: Bien de faible valeur
    Quand un bien de nature "FAIBLE_VALEUR" est mis en service
    Alors aucun plan d'amortissement n'est créé

  Scénario: Composants amortis sur leur propre durée
    Étant donné le bâtiment "ENT01-BAT-2026-000002" décomposé en structure 250 000 000 XOF sur 480 mois,
      "Toiture" 30 000 000 XOF sur 240 mois et "Climatisation" 20 000 000 XOF sur 120 mois (valeurs de test, US-025)
    Quand l'ensemble est mis en service le 01/01/2026
    Alors chaque bien porte ses propres plans
    Et les annuités comptables sont de 6 250 000 XOF pour la structure, 1 500 000 XOF pour la toiture et 2 000 000 XOF pour la climatisation

  Scénario: Bien repris avec cumul
    Étant donné un bien repris au 31/12/2026 de valeur d'origine 900 000 XOF, mis en service le 01/01/2026,
      durée comptable totale 36 mois et cumul repris de 300 000 XOF
    Quand la reprise est chargée (US-031)
    Alors le plan comptable porte une ligne "reprise" gelée de 300 000 XOF au 31/12/2026
    Et les annuités prévisionnelles sont de 300 000 XOF en 2027 et en 2028

  Scénario: Entité sans plan fiscal actif
    Étant donné l'entité "ENT03" dont seul le plan "COMPTABLE" est actif
    Quand un bien de "ENT03" est mis en service
    Alors seul un plan "COMPTABLE" est créé

  Scénario: Valeur résiduelle
    Étant donné un bien de 1 200 000 XOF de valeur résiduelle 200 000 XOF amorti en linéaire sur 60 mois depuis le 01/01/2026
    Quand le plan est créé
    Alors l'annuité est de 200 000 XOF de 2026 à 2030
    Et la VNC au 31/12/2030 est de 200 000 XOF

  Scénario: Modification des paramètres avant la première dotation
    Étant donné le plan comptable du bien "ENT01-INF-2026-000100" sans dotation comptabilisée
    Quand "Kouassi" demande une durée de 48 mois au lieu de 60 et que "Bamba" valide la demande
    Alors le plan est recalculé avec une annuité de 300 000 XOF de 2026 à 2029, sans nouvelle version

  Scénario: Modification refusée après une dotation comptabilisée
    Étant donné un plan dont une dotation est comptabilisée
    Quand "Kouassi" demande une modification de sa durée
    Alors la demande est refusée avec le code "CHAMP_COMPTABLE_VERROUILLE"
    Et l'action « Révision de durée » (US-054) est proposée

  Scénario: Paramètres d'entité non validés
    Étant donné l'entité "ENT02" dont la convention de prorata n'est pas validée
    Quand un bien de "ENT02" est mis en service
    Alors ses plans sont créés au statut "À compléter" avec l'anomalie "PARAMETRES_ENTITE_NON_VALIDES"
```

### Interface
- Onglet « Valorisation » de la fiche bien (F-BIEN-05, US-028) : un bloc par plan (méthode, durée, date de début, base, valeur résiduelle, cumul, dépréciations, VNC, taux de vétusté, dernière dotation) ; tableau d'amortissement **prévisionnel et réalisé** par exercice, dépliable par mois ; sélecteur de version ; lien vers les composants ; actions « Simuler » (US-052), « Modifier les paramètres » (avant première dotation), « Opération de valorisation » (US-054).
- Écran « Table des coefficients dégressifs » par type de plan : lignes (durée min., durée max., coefficient), statut de validation, historique ; état vide « Aucun coefficient : la méthode dégressive est indisponible ».
- États spécifiques : plan « À compléter » signalé par un bandeau rouge avec l'anomalie et le lien de correction.
- Mobile : consultation seule sur smartphone.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Consulter les plans | Rôles de consultation du §0.2 ; pas le `DETENTEUR` | Entités du périmètre |
| Demander une modification de paramètres (avant première dotation) | `GESTIONNAIRE_PATRIMOINE`, `COMPTABLE` | Entités du périmètre |
| Valider la modification ; valider la table des coefficients | `DIRECTEUR_FINANCIER` (≠ auteur) | Entités du périmètre |
| Saisir la table des coefficients | `COMPTABLE`, `ADMIN_FONCTIONNEL` | Entités du périmètre |

### Impacts
- Données : `plan_amortissement` (bien, type, version, méthode, durée, base, valeur résiduelle, date de début, statut, anomalie), `ligne_amortissement` (plan, version, période, type, montant, cumul, VNC, statut ; insertion seule après comptabilisation), `table_coefficient_degressif` (entité, type de plan, intervalles, statut de validation), `demande_modification_plan`.
- API : `GET /biens/{id}/plans-amortissement`, `GET /plans-amortissement/{id}?version=`, `GET /plans-amortissement/{id}/lignes`, `GET /plans-amortissement/{id}/previsionnel`, `POST /plans-amortissement/{id}/modifications-parametres` (`Idempotency-Key`), `POST /modifications-plan/{id}/validation|rejet`, `GET/POST /tables-coefficients-degressifs`, `POST /tables-coefficients-degressifs/{id}/validation` ; `GET /amortissements` (CDC §17) ; événement consommé `BienMisEnService`.
- Comptabilité : pas d'écriture à la création du plan ; l'écriture d'acquisition est générée à la validation de la pièce d'entrée (Q-38, US-057).
- Notifications : tâche de validation à la DAF (modification de plan, table des coefficients) ; alerte au comptable pour tout plan « À compléter ».

### Definition of Ready
- [x] Critères d'acceptation testables (calculs vérifiés ; coefficient fictif signalé comme tel)
- [x] Règles de gestion validées : Q-03, Q-04, Q-05, Q-08 tranchés par le registre (valeurs paramétrables, aucune livrée) ; définition opératoire des conventions et grain des lignes décidés par la MOE (Q-61, Q-62)
- [x] Maquette non nécessaire
- [x] Dépendances identifiées : US-005 (convention, arrondi, plans actifs), US-012 (paramètres de catégorie), US-024, US-025, US-031, US-040 (mise en service), US-053, US-054, US-060

---

## US-052 — Simuler un plan d'amortissement

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-CPT-01 (F-CPT-02), F-BIEN-05 (tableau prévisionnel) |
| Module | comptabilite |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant que** gestionnaire patrimoine (Kouassi) ou comptable (Ouédraogo),
**je veux** calculer le tableau d'amortissement d'un bien existant ou d'une hypothèse (valeur, date, méthode, durée, convention) sans rien enregistrer,
**afin de** vérifier un plan, préparer une acquisition ou mesurer l'effet d'une révision avant de la soumettre.

### Règles de gestion appliquées
- RG-CPT-08, RG-CPT-02, Q-03, Q-04, Q-05 : mêmes règles et même moteur que les plans réels (§0.4).
- Q-05 : la méthode dégressive n'est simulable qu'avec une table de coefficients **validée** ; aucun coefficient libre.
- RG-T01 : un bien hors périmètre n'est pas simulable (`404`).
- Règles de l'écran (décisions MOE) :
  - deux modes : **à partir d'un bien** (paramètres du plan préremplis et modifiables pour la simulation) ou **libre** (valeur, date de mise en service, méthode, durée, valeur résiduelle, convention, type de plan) ;
  - une simulation n'est **ni enregistrée ni tracée** comme une pièce ; elle ne crée aucune ligne ; seul son export est tracé ;
  - la simulation d'un bien peut appliquer une opération hypothétique (révision de durée, dépréciation, réévaluation, dépense ultérieure) à une date d'effet ; le bouton « Créer l'opération » ouvre une opération de valorisation en brouillon (US-054) avec ces valeurs ;
  - la comparaison des plans comptable et fiscal affiche les dérogatoires prévisionnels (US-060) ;
  - l'export PDF reprend la mise en page de l'état E03 (US-101) avec le filigrane « Simulation — sans valeur comptable ».

### Champs

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Mode | Liste | O | À partir d'un bien, libre |
| Bien | Lien | O en mode bien | Dans le périmètre |
| Valeur (base), valeur résiduelle | Montant | O / F | Base > 0 ; 0 ≤ VR < base |
| Date de mise en service | Date | O | |
| Méthode, durée (mois), type de plan | Liste / entier | O | Dégressive seulement si table validée |
| Convention de prorata | Liste | O | Jours réels, 30/360, mois entiers ; défaut : celle de l'entité |
| Unités totales et relevés prévus | Décimal | O si unités d'œuvre | |
| Opération hypothétique : type, date d'effet, valeur | | F | Mode bien |
| Résultat : annuités par exercice, lignes mensuelles, cumul, VNC | | C | |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Simulation d'un plan d'amortissement

  Scénario: Simulation libre avec absorption de l'arrondi
    Quand "Kouassi" simule un bien de 1 000 000 XOF amorti en linéaire sur 36 mois depuis le 01/01/2026,
      convention « mois entiers »
    Alors les annuités sont de 333 333 XOF en 2026, 333 333 XOF en 2027 et 333 334 XOF en 2028
    Et la VNC finale est exactement 0
    Et aucune donnée n'est enregistrée

  Plan du scénario: Effet de la convention de prorata sur le premier exercice
    Quand "Ouédraogo" simule un bien de 1 200 000 XOF amorti en linéaire sur 60 mois, mis en service le 16/07/2026,
      avec la convention « <convention> »
    Alors l'unité d'usage retenue pour 2026 est <usage>
    Et la dotation de 2026 est de <dotation> XOF

    Exemples:
      | convention   | usage                          | dotation |
      | mois entiers | 6 mois (juillet à décembre)    | 120 000  |
      | 30/360       | 165 jours sur 1 800            | 110 000  |
      | jours réels  | 169 jours sur 1 826            | 111 062  |

  Scénario: Effet d'une révision de durée avant soumission
    Étant donné le bien "ENT01-INF-2026-000100" (1 200 000 XOF, 60 mois, convention « mois entiers »)
      dont les dotations de 2026 et 2027 sont comptabilisées, soit une VNC de 720 000 XOF au 01/01/2028
    Quand "Ouédraogo" simule une révision portant la durée restante à 48 mois au 01/01/2028
    Alors la simulation présente 180 000 XOF par an de 2028 à 2031
    Et les lignes de 2026 et 2027 sont affichées comme réalisées et inchangées
    Et le bouton « Créer l'opération » ouvre une révision de durée en brouillon avec ces valeurs

  Scénario: Comparaison des plans comptable et fiscal
    Étant donné un bien de 1 200 000 XOF amorti sur 60 mois au plan comptable et sur 36 mois au plan fiscal depuis le 01/01/2026,
      convention « mois entiers »
    Quand "Ouédraogo" affiche la comparaison des plans
    Alors l'écart prévisionnel est une dotation dérogatoire de 160 000 XOF par an de 2026 à 2028
      puis une reprise de 240 000 XOF en 2029 et en 2030

  Scénario: Dégressif non simulable sans table validée
    Étant donné la table des coefficients du plan fiscal de "ENT02" non validée
    Quand "Kouassi" choisit la méthode pour une simulation dans "ENT02"
    Alors la méthode « Dégressive » n'est pas proposée

  Scénario: Export de la simulation
    Quand "Kouassi" exporte la simulation en PDF
    Alors le document reprend la présentation de l'état E03 avec le filigrane « Simulation — sans valeur comptable »
    Et l'export est tracé dans la piste d'audit

  Scénario: Paramètre invalide
    Quand "Kouassi" saisit une durée de 0 mois pour une méthode linéaire
    Alors la simulation est refusée avec le message « La durée doit être supérieure à 0 »
```

### Interface
- Panneau « Simuler » ouvert depuis l'onglet Valorisation d'un bien ou depuis le menu Comptabilité (mode libre) : formulaire à gauche, résultat à droite (annuités par exercice, dépliables par mois ; graphique de la VNC) ; onglet « Comparer comptable / fiscal ».
- Le résultat se recalcule à chaque modification de paramètre ; aucun bouton « Enregistrer ».
- États spécifiques : paramètre manquant signalé sur le champ ; méthode dégressive grisée avec infobulle si la table n'est pas validée.
- Mobile : disponible sur tablette ; consultation du résultat sur smartphone.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Simuler (bien ou libre), exporter | `GESTIONNAIRE_PATRIMOINE`, `COMPTABLE`, `DIRECTEUR_FINANCIER`, `DIRECTEUR_PATRIMOINE`, `AUDITEUR` | Entités du périmètre |
| Créer l'opération depuis la simulation | Selon les droits d'US-054 | Entités du périmètre |

### Impacts
- Données : aucune écriture en base (calcul en mémoire) ; trace de l'export seulement.
- API : `POST /simulations-plan` (paramètres libres ou `bienId` + surcharges + opération hypothétique ; réponse : lignes calculées, sans persistance, donc sans `Idempotency-Key`), `POST /simulations-plan/export?format=pdf|xlsx`.
- Comptabilité : aucun.
- Notifications : aucune.

### Definition of Ready
- [x] Critères d'acceptation testables (calculs vérifiés pour les trois conventions)
- [x] Règles de gestion validées (Q-03, Q-04, Q-05 tranchés ; Q-61 décidée par la MOE)
- [x] Maquette non nécessaire
- [x] Dépendances identifiées : US-051 (moteur), US-054 (création de l'opération), US-060 (dérogatoires), US-101 (gabarit E03)

---

## US-053 — Lancer le traitement de dotation (simulation puis définitif)

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-CPT-10 (F-CPT-04), ENF-PERF-04 |
| Module | comptabilite |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant que** comptable (Ouédraogo),
**je veux** lancer le calcul des dotations d'un mois, d'un trimestre ou d'un exercice, d'abord en simulation, puis en définitif après validation par le directeur financier (Bamba),
**afin de** comptabiliser les dotations de toute l'entité en une fois, avec un contrôle préalable des anomalies et sans doublon.

### Règles de gestion appliquées
- EF-CPT-10 (F-CPT-04) : simulation puis définitif, avec rapport d'anomalies ; le définitif verrouille les lignes.
- RG-CPT-05 : un seul traitement définitif par période et par type de plan (`TRAITEMENT_DEFINITIF_EXISTANT`) ; relance seulement après annulation complète, tracée et motivée, par contre-écritures, jamais par suppression.
- RG-CPT-03 : un bien sorti dans la période n'est amorti que jusqu'à sa date de sortie (ses lignes sont produites par l'exécution de la sortie, US-082).
- RG-CPT-02, Q-03, §0.4 : calcul et arrondi des lignes mensuelles.
- Q-06 : traitement lancé au mois, au trimestre ou à l'année ; une ligne par mois dans tous les cas.
- RG-DRT-01, Q-09 : Ouédraogo initie, Bamba valide (≠ initiateur).
- Q-39 : un bien `MANQUANT` continue d'être amorti jusqu'à la date de sortie retenue.
- Q-10 : les immobilisations en cours ne sont pas amorties.
- Dossier d'architecture §6.3 : lots de 5 000 biens par worker, idempotence par (période, plan, bien), moins de 30 minutes pour 500 000 biens (ENF-PERF-04) ; §6.6 : rafraîchissement des vues `reporting` après validation.
- Décisions MOE (Q-63) :
  - le traitement **définitif** n'est possible que sur des périodes **clôturées** (US-058) : les mouvements de la période sont figés avant le calcul (`PERIODE_NON_CLOTUREE`) ; la simulation est possible sur toute période ;
  - un exercice clôturé n'accepte plus aucun traitement (`EXERCICE_CLOTURE`) ;
  - le traitement porte sur tous les plans du type choisi des biens de l'entité ; les mois déjà dotés d'un bien (sortie, opération de valorisation) sont ignorés pour ce bien ; un bien sorti avant la période est ignoré ;
  - **anomalies bloquantes** (le bien ne peut pas être calculé) : date de mise en service absente, plan « À compléter » (paramètres d'entité non validés, table des coefficients non validée, coefficient introuvable), relevé d'unités d'œuvre absent pour la période (0 accepté), unités totales dépassées, bien « à valoriser » (US-031), schéma comptable incomplet pour l'événement `DOTATION` de la catégorie ;
  - **anomalies non bloquantes** (signalées) : bien `MANQUANT` amorti (Q-39), dotation nulle (plan soldé), dépréciation ou opération en attente de validation ;
  - en cas d'anomalie bloquante, l'initiateur peut soumettre le définitif **en excluant** les biens concernés, après confirmation ; la liste des exclus est visible du valideur ; un traitement **complémentaire** sur la même période ne porte que sur ces biens, une fois corrigés ; la clôture annuelle est refusée tant qu'un bien exclu n'a pas été doté (US-058) ;
  - la ventilation analytique de la dotation suit le paramètre de l'entité (Q-64) : centre de coût de l'affectation active **à la fin de la période** (valeur proposée) ou prorata des jours d'affectation ;
  - le plan fiscal ne produit pas d'écriture : son traitement définitif déclenche le calcul des dérogatoires (US-060) ;
  - la validation du définitif passe les lignes à « Comptabilisée » et génère les écritures `DOTATION` (et dérogatoires) via l'outbox (US-057) ; un rejet passe le traitement au statut « Rejeté » sans aucune écriture ; un nouveau traitement peut alors être lancé.

### Champs

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Numéro | Texte | C | `TDO-ENT01-2026-000011` |
| Entité, type de plan | Liste | O | Plan actif |
| Pas | Liste | O | Mois, trimestre, exercice |
| Périodes couvertes | Liste | O | Périodes de l'exercice ; pour un définitif, toutes clôturées et sans définitif existant |
| Mode | Liste | O | Simulation, Définitif, Complémentaire, Annulation |
| Statut | Liste | C | En cours, Terminé (simulation), À valider, Comptabilisé, Rejeté, Échec |
| Compteurs | Entiers | C | Biens traités, biens dotés, anomalies bloquantes, non bloquantes, exclus |
| Total des dotations | Montant | C | Par compte de dotation et par centre de coût (alimente E04) |
| Biens exclus et motif | Liste | C | |
| Initiateur, valideur, dates, motif de rejet | | C | |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Traitement de dotation

  Contexte:
    Étant donné l'entité "ENT01" avec la convention « mois entiers » (valeur de test) et un schéma comptable complet pour "DOTATION"
    Et le bien A de 1 200 000 XOF linéaire sur 60 mois et le bien B de 2 400 000 XOF linéaire sur 48 mois, mis en service le 01/01/2026
    Et les dotations de janvier à octobre 2026 comptabilisées pour le plan comptable
    Et la période "2026-11" clôturée

  Scénario: Simulation du mois
    Quand "Ouédraogo" lance une simulation du plan "COMPTABLE" pour "2026-11"
    Alors le traitement est accepté en asynchrone avec un suivi de tâche
    Et la dotation calculée est de 20 000 XOF pour A et 50 000 XOF pour B, soit 70 000 XOF au total
    Et les cumuls à fin novembre sont de 220 000 XOF pour A et 550 000 XOF pour B
    Et aucune ligne n'est comptabilisée et aucune écriture n'est générée

  Scénario: Définitif validé
    Étant donné une simulation sans anomalie bloquante pour "2026-11"
    Quand "Ouédraogo" soumet le traitement définitif
    Et que "Bamba" le valide
    Alors le traitement reçoit le numéro "TDO-ENT01-2026-000011" et passe au statut "Comptabilisé"
    Et une ligne de dotation "Comptabilisée" est insérée pour chaque bien sur la période "2026-11"
    Et une écriture "DOTATION" de 70 000 XOF au débit et au crédit est générée au statut "Générée"
    Et les vues de reporting sont rafraîchies

  Scénario: Séparation des tâches
    Étant donné un traitement définitif soumis par "Ouédraogo"
    Quand "Ouédraogo" tente de le valider
    Alors la validation est refusée avec le code "SEPARATION_DES_TACHES"

  Scénario: Définitif sur une période non clôturée
    Étant donné la période "2026-12" ouverte
    Quand "Ouédraogo" soumet un traitement définitif pour "2026-12"
    Alors la soumission est refusée avec le code "PERIODE_NON_CLOTUREE"
    Et la simulation de "2026-12" reste possible

  Scénario: Second définitif sur la même période
    Étant donné un traitement définitif comptabilisé pour "2026-11" et le plan "COMPTABLE"
    Quand "Ouédraogo" soumet un nouveau traitement définitif pour "2026-11" et le plan "COMPTABLE"
    Alors la soumission est refusée avec le code "TRAITEMENT_DEFINITIF_EXISTANT"

  Scénario: Traitement trimestriel
    Étant donné les dotations comptabilisées jusqu'à septembre 2026 et les périodes d'octobre à décembre 2026 clôturées
    Quand "Ouédraogo" lance un définitif du plan "COMPTABLE" sur le quatrième trimestre 2026 et que "Bamba" le valide
    Alors trois lignes mensuelles sont créées pour chaque bien
    Et la dotation du trimestre est de 60 000 XOF pour A et 150 000 XOF pour B, soit 210 000 XOF

  Scénario: Arrondi des lignes mensuelles
    Étant donné un bien C de 1 000 000 XOF linéaire sur 36 mois mis en service le 01/01/2026
    Quand les douze mois de 2026 sont dotés
    Alors la ligne de janvier est de 27 778 XOF et celle de décembre de 27 777 XOF
    Et le total des lignes de 2026 est égal à l'annuité arrondie de 333 333 XOF

  Scénario: Anomalie bloquante et exclusion
    Étant donné le bien D dont le plan est "À compléter" avec l'anomalie "COEFFICIENT_DEGRESSIF_INTROUVABLE"
    Quand "Ouédraogo" lance la simulation de "2026-11"
    Alors le rapport présente le bien D en anomalie bloquante avec le code "COEFFICIENT_DEGRESSIF_INTROUVABLE"
    Et le bouton « Soumettre le définitif » demande la confirmation « 1 bien sera exclu du traitement »
    Quand "Ouédraogo" confirme et que "Bamba" valide
    Alors le bien D n'a aucune ligne pour "2026-11" et figure dans la liste des exclus
    Et un traitement complémentaire de "2026-11" ne portera que sur le bien D

  Scénario: Relevé d'unités d'œuvre manquant
    Étant donné l'engin "ENT01-ENG-2026-000003" amorti par unités d'œuvre sans relevé saisi pour "2026-11"
    Quand "Ouédraogo" lance la simulation de "2026-11"
    Alors l'engin est en anomalie bloquante avec le code "RELEVE_UNITES_ABSENT"

  Scénario: Bien manquant toujours amorti
    Étant donné le bien A au statut "MANQUANT" depuis le 10/11/2026
    Quand le traitement de "2026-11" est validé
    Alors A reçoit sa dotation de 20 000 XOF
    Et le rapport signale A en anomalie non bloquante « Bien manquant — amorti jusqu'à la sortie (Q-39) »

  Scénario: Immobilisation en cours ignorée
    Étant donné une immobilisation en cours "DIC" de 5 000 000 XOF
    Quand le traitement de "2026-11" est validé
    Alors aucune ligne n'est calculée pour cette immobilisation en cours

  Scénario: Rejet du définitif
    Étant donné un traitement définitif soumis pour "2026-11"
    Quand "Bamba" le rejette avec le motif « Dépréciation du bien B à passer d'abord »
    Alors le traitement passe au statut "Rejeté" sans aucune ligne comptabilisée ni écriture
    Et "Ouédraogo" est notifié du motif

  Scénario: Annulation d'un définitif par contre-écritures
    Étant donné le traitement "TDO-ENT01-2026-000011" comptabilisé pour "2026-11" et aucun traitement postérieur
    Quand "Ouédraogo" demande son annulation avec un motif et que "Bamba" la valide
    Alors des lignes "ANNULATION" opposées aux lignes de novembre sont insérées
    Et une écriture d'extourne de 70 000 XOF est générée
    Et les lignes d'origine restent consultables
    Et un nouveau définitif peut être lancé pour "2026-11"

  Scénario: Annulation impossible après un traitement postérieur
    Étant donné un traitement définitif comptabilisé pour "2026-12" après celui de "2026-11"
    Quand "Ouédraogo" demande l'annulation du traitement de "2026-11"
    Alors la demande est refusée avec le code "ANNULATION_TRAITEMENT_POSTERIEUR"

  Scénario: Reprise sans doublon après incident technique
    Étant donné un traitement définitif interrompu après le calcul de 5 000 biens sur 12 000
    Quand le traitement est relancé avec la même clé d'idempotence
    Alors les 7 000 biens restants sont calculés
    Et aucun bien n'a deux lignes pour la même période et le même plan

  Scénario: Exercice clôturé
    Étant donné l'exercice "2025" clôturé
    Quand "Ouédraogo" lance une simulation sur "2025-12"
    Alors le lancement est refusé avec le code "EXERCICE_CLOTURE"
```

### Interface
- Écran « Traitements de dotation » : liste (numéro, plan, périodes, mode, statut, total, anomalies, initiateur, valideur) ; bouton « Nouveau traitement » (plan, pas, périodes, mode).
- Écran de résultat : progression pendant le calcul ; synthèse (biens, total par compte et par centre de coût, comparaison avec la période précédente) ; onglets « Anomalies bloquantes », « Anomalies non bloquantes », « Détail par bien » (filtrable, exportable) ; actions « Soumettre le définitif », « Valider », « Rejeter », « Demander l'annulation », « Traitement complémentaire ».
- Saisie des relevés d'unités d'œuvre par période : grille des biens concernés, import CSV.
- États spécifiques : « Échec » avec bouton « Relancer » (même clé d'idempotence).
- Mobile : consultation et validation sur smartphone (§0.1) ; lancement sur ordinateur ou tablette.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Lancer une simulation, soumettre un définitif, demander une annulation ou un complémentaire | `COMPTABLE`, `DIRECTEUR_FINANCIER` | Entités du périmètre |
| Valider ou rejeter un définitif ou une annulation | `DIRECTEUR_FINANCIER` (≠ initiateur) | Entités du périmètre |
| Saisir les relevés d'unités d'œuvre | `GESTIONNAIRE_PATRIMOINE`, `GESTIONNAIRE_PARC_AUTO`, `RESPONSABLE_MAINTENANCE`, `COMPTABLE` | Biens du périmètre |
| Consulter | Rôles de consultation du §0.2 | Entités du périmètre |

### Impacts
- Données : `traitement_dotation` (numéro, entité, type de plan, périodes, mode, statut, compteurs, totaux, exclus, clé d'idempotence, lien vers le traitement annulé), `anomalie_traitement`, `ligne_amortissement` (statut « Calculée » puis « Comptabilisée »), `releve_unites` (bien, période, unités).
- API : `POST /traitements-dotation` (`Idempotency-Key` ; `202` + `/taches-asynchrones/{id}`), `GET /traitements-dotation/{id}`, `GET /traitements-dotation/{id}/anomalies`, `GET /traitements-dotation/{id}/lignes`, `POST /traitements-dotation/{id}/soumission|validation|rejet` , `POST /traitements-dotation/{id}/annulation` (`Idempotency-Key`), `POST /biens/{id}/releves-unites`, `POST /releves-unites/import`.
- Comptabilité : écritures `DOTATION` (débit {compteDotation}, crédit {compteAmortissement}, ventilées par centre de coût), `DOTATION_DEROGATOIRE` / `REPRISE_DEROGATOIRE` (US-060), extournes en cas d'annulation (US-057).
- Notifications : fin de traitement à l'initiateur ; tâche de validation à la DAF ; rejet à l'initiateur ; alerte au comptable s'il reste des biens exclus à la clôture de l'exercice.

### Definition of Ready
- [x] Critères d'acceptation testables (calculs vérifiés)
- [x] Règles de gestion validées (EF-CPT-10, RG-CPT-03, RG-CPT-05, Q-06, Q-39 ; Q-63, Q-64 décidées par la MOE)
- [x] Maquette non nécessaire
- [x] Dépendances identifiées : US-050, US-051, US-056 (schéma DOTATION), US-057 (écritures), US-058 (clôture des périodes), US-060, US-091 (corbeille de validation)

---

## US-054 — Réviser un plan : durée, dépréciation, réévaluation, dépense ultérieure

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-CPT-03 (F-CPT-03) |
| Module | comptabilite |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant que** comptable (Ouédraogo) ou directeur du patrimoine (Traoré),
**je veux** enregistrer une opération de valorisation (révision de durée, dépréciation et reprise, réévaluation, dépense ultérieure, correction de base) soumise à la validation du directeur financier (Bamba),
**afin que** la valeur et le plan d'un bien reflètent sa réalité économique, sans jamais réécrire les dotations passées.

### Règles de gestion appliquées
- RG-CPT-07 : toute opération de valorisation est validée par la direction financière ; une révision est prospective : nouvelle version du plan à la date d'effet, lignes comptabilisées inchangées, VNC à la date d'effet répartie sur la durée restante (cas de référence : 720 000 XOF sur 48 mois).
- EF-CPT-03 (F-CPT-03) : dépréciation = VNC − valeur recouvrable si elle est positive ; reprise limitée (voir ci-dessous) ; la base amortissable future tient compte de la dépréciation.
- RG-BIEN-04 : après la première dotation, toute modification des paramètres comptables passe par une opération (`CHAMP_COMPTABLE_VERROUILLE` sinon).
- RG-T06 : date d'effet en période ouverte.
- RG-DRT-01, Q-09 ; Q-32 : validation par la DAF selon le seuil de VNC du profil.
- RG-T09 : opérations en masse avec aperçu et rapport.
- Décisions MOE (Q-65) :
  - **types d'opération** : `REVISION_DUREE`, `DEPRECIATION`, `REPRISE_DEPRECIATION`, `REEVALUATION`, `DEPENSE_ULTERIEURE`, `REVISION_BASE` (correction de la valeur d'origine) ; `VALORISATION_BIEN_ANCIEN` est traité par US-055 ;
  - **saisie** : le directeur du patrimoine et le comptable saisissent tous les types ; le gestionnaire ne saisit que `REVISION_BASE`, `DEPENSE_ULTERIEURE` et `VALORISATION_BIEN_ANCIEN` (RG-BIEN-04 « Réviser ») ; dépréciations et réévaluations restent hors de son profil (CDC §15 : « — ») ;
  - **date d'effet** : dans une période ouverte et postérieure à la dernière ligne comptabilisée du plan (`DATE_EFFET_ANTERIEURE_DOTATIONS_COMPTABILISEES`) ; les mois non encore dotés entre la dernière ligne et la date d'effet sont calculés avec l'ancienne version au moment du traitement ;
  - **plan cible** : comptable par défaut ; l'initiateur peut cocher le plan fiscal (révision de durée ou de base) ; dépréciation, reprise et réévaluation ne portent que sur le plan comptable, le plan fiscal restant inchangé ;
  - **reprise de dépréciation** : la VNC après reprise ne dépasse pas la VNC qu'aurait le bien sans dépréciation ; la reprise est donc plafonnée à min(dépréciations cumulées, VNC hors dépréciation − VNC actuelle) ;
  - **réévaluation** : la valeur réévaluée doit être supérieure à la VNC (`REEVALUATION_INFERIEURE_VNC`) ; l'écart (valeur réévaluée − VNC) augmente la valeur brute, le cumul étant conservé ; une autre présentation (réévaluation proportionnelle du brut et du cumul) est un paramètre de l'entité à confirmer par la DAF ; la nouvelle VNC est amortie sur la durée restante ;
  - **dépense ultérieure** : le montant s'ajoute à la base ; la nouvelle VNC est amortie sur la durée restante, sauf nouvelle durée saisie ; un composant distinct se crée par US-025 ;
  - **révision de base** après la première dotation : nouvelle version avec la base corrigée ; le **rattrapage** (cumul recalculé à la date d'effet avec la nouvelle base − cumul comptabilisé) est passé en une ligne `REGULARISATION` sur le mois de la date d'effet, puis le plan continue avec la nouvelle base ;
  - aucune opération sur un bien sorti (`OPERATION_INTERDITE_BIEN_SORTI`) ni sur un bien dont un dossier de sortie est en exécution (`BIEN_DEJA_ENGAGE`) ;
  - le justificatif est obligatoire pour la dépréciation, la reprise et la réévaluation (rapport, expertise) ;
  - une opération validée n'est pas modifiable ; elle s'annule par une opération inverse ou par l'annulation de l'opération tant qu'aucune dotation n'a été comptabilisée après elle.

### Champs

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Numéro | Texte | C | `OVA-ENT01-2028-000004` à la soumission |
| Type | Liste | O | Voir ci-dessus |
| Bien(s) | Lien | O | Un bien ou une sélection (masse) |
| Plan(s) cible(s) | Liste | O | Comptable par défaut |
| Date d'effet | Date | O | Période ouverte, après la dernière ligne comptabilisée |
| Nouvelle durée restante (mois) | Entier | O si révision de durée | > 0 |
| Valeur recouvrable | Montant | O si dépréciation ou reprise | ≥ 0 |
| Valeur réévaluée | Montant | O si réévaluation | > VNC |
| Montant de la dépense, pièce, fournisseur | Montant / lien | O si dépense ultérieure | > 0 |
| Nouvelle valeur d'origine | Montant | O si révision de base | > valeur résiduelle |
| Motif | Texte (500) | O | |
| Justificatifs | Fichiers | O selon le type | Pièces jointes (US-026) |
| Aperçu : VNC avant / après, montant de l'opération, nouvelles annuités, rattrapage | | C | Calculé par le moteur |
| Statut | Liste | C | Brouillon, Soumise, Validée, Rejetée, Renvoyée, Annulée |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Opérations de valorisation

  Contexte:
    Étant donné la convention « mois entiers » (valeur de test)
    Et le bien "ENT01-INF-2026-000100" de 1 200 000 XOF, valeur résiduelle 0, linéaire sur 60 mois depuis le 01/01/2026
    Et ses dotations comptabilisées jusqu'au 31/12/2027, soit un cumul de 480 000 XOF et une VNC de 720 000 XOF au 01/01/2028
    Et la période "2028-01" ouverte

  Scénario: Révision de la durée
    Quand "Ouédraogo" soumet une révision de durée portant la durée restante à 48 mois au 01/01/2028
    Et que "Bamba" la valide
    Alors une version 2 du plan comptable est créée au 01/01/2028
    Et les annuités sont de 180 000 XOF de 2028 à 2031
    Et les lignes de 2026 et 2027 sont inchangées

  Scénario: Dépréciation
    Quand "Traoré" soumet une dépréciation au 01/01/2028 avec une valeur recouvrable de 540 000 XOF et un rapport joint
    Et que "Bamba" la valide
    Alors une dépréciation de 180 000 XOF est enregistrée
    Et une écriture "DEPRECIATION" de 180 000 XOF est générée
    Et les annuités suivantes sont de 180 000 XOF de 2028 à 2030

  Scénario: Reprise de dépréciation
    Étant donné la dépréciation de 180 000 XOF ci-dessus et la dotation de 2028 de 180 000 XOF comptabilisée
    Et une VNC de 360 000 XOF au 01/01/2029, la VNC hors dépréciation étant de 480 000 XOF
    Quand "Traoré" soumet une reprise au 01/01/2029 avec une valeur recouvrable de 420 000 XOF et que "Bamba" la valide
    Alors une reprise de 60 000 XOF est enregistrée
    Et les annuités suivantes sont de 210 000 XOF en 2029 et en 2030

  Scénario: Reprise plafonnée
    Étant donné la même situation au 01/01/2029
    Quand "Traoré" soumet une reprise avec une valeur recouvrable de 500 000 XOF
    Alors l'aperçu limite la reprise à 120 000 XOF avec le message « Reprise limitée à la VNC hors dépréciation (480 000 XOF) »
    Et après validation les annuités sont de 240 000 XOF en 2029 et en 2030

  Scénario: Réévaluation
    Quand "Ouédraogo" soumet une réévaluation au 01/01/2028 à 900 000 XOF et que "Bamba" la valide
    Alors l'écart de réévaluation est de 180 000 XOF
    Et une écriture "REEVALUATION" de 180 000 XOF est générée
    Et les annuités comptables sont de 300 000 XOF de 2028 à 2030
    Et le plan fiscal est inchangé

  Scénario: Réévaluation inférieure à la VNC
    Quand "Ouédraogo" soumet une réévaluation à 700 000 XOF
    Alors la soumission est refusée avec le code "REEVALUATION_INFERIEURE_VNC"

  Scénario: Dépense ultérieure
    Quand "Kouassi" soumet une dépense ultérieure de 360 000 XOF au 01/01/2028 avec la facture jointe et que "Bamba" la valide
    Alors la base portée au plan est de 1 080 000 XOF amortie sur les 36 mois restants
    Et les annuités sont de 360 000 XOF de 2028 à 2030
    Et une écriture "DEPENSE_ULTERIEURE" de 360 000 XOF est générée

  Scénario: Correction de la valeur d'origine après la première dotation
    Étant donné le plan fiscal du bien linéaire sur 36 mois, au cumul de 800 000 XOF au 31/12/2027
    Quand "Kouassi" soumet une révision de base portant la valeur d'origine à 1 260 000 XOF au 01/01/2028 pour les deux plans
    Et que "Bamba" la valide
    Alors une ligne de régularisation de 24 000 XOF est insérée sur "2028-01" pour le plan comptable
    Et les annuités comptables sont ensuite de 252 000 XOF de 2028 à 2030
    Et une ligne de régularisation de 40 000 XOF est insérée sur "2028-01" pour le plan fiscal
    Et l'annuité fiscale de 2028 est de 420 000 XOF

  Scénario: Date d'effet antérieure aux dotations comptabilisées
    Quand "Ouédraogo" soumet une révision de durée au 01/06/2027
    Alors la soumission est refusée avec le code "DATE_EFFET_ANTERIEURE_DOTATIONS_COMPTABILISEES"

  Scénario: Type d'opération hors profil
    Quand "Kouassi" ouvre une nouvelle opération de valorisation
    Alors les types « Dépréciation », « Reprise de dépréciation » et « Réévaluation » ne lui sont pas proposés

  Scénario: Séparation des tâches
    Étant donné une dépréciation soumise par "Bamba"
    Quand "Bamba" tente de la valider
    Alors la validation est refusée avec le code "SEPARATION_DES_TACHES"

  Scénario: Bien sorti
    Étant donné un bien au statut "SORTI"
    Quand "Ouédraogo" soumet une opération de valorisation sur ce bien
    Alors la soumission est refusée avec le code "OPERATION_INTERDITE_BIEN_SORTI"

  Scénario: Révision de durée en masse
    Étant donné 40 biens de la catégorie "INF" sélectionnés dont 2 sont sortis
    Quand "Ouédraogo" prépare une révision de durée en masse
    Alors l'aperçu présente 38 biens recevables et 2 refusés avec leur motif
    Et après validation par "Bamba" un rapport d'exécution est produit (RG-T09)
```

### Interface
- Formulaire « Opération de valorisation » ouvert depuis l'onglet Valorisation du bien ou depuis une sélection : type, date d'effet, plans cibles, valeurs, motif, justificatifs ; **aperçu** obligatoire avant soumission (VNC avant / après, montant, nouvelles annuités, rattrapage) avec lien vers la simulation (US-052).
- Liste « Opérations de valorisation » : filtres par type, statut, bien, période.
- États spécifiques : bandeau « Reprise plafonnée » ; aperçu de masse avec onglets « Recevables » / « Refusés ».
- Mobile : consultation et validation sur smartphone ; saisie sur ordinateur ou tablette.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Saisir et soumettre tous types | `DIRECTEUR_PATRIMOINE`, `COMPTABLE` | Entités du périmètre |
| Saisir révision de base, dépense ultérieure | `GESTIONNAIRE_PATRIMOINE` | Biens du périmètre |
| Valider, rejeter, renvoyer | `DIRECTEUR_FINANCIER` (≠ initiateur, seuil Q-32) | Entités du périmètre |
| Consulter | Rôles de consultation du §0.2 | Entités du périmètre |

### Impacts
- Données : `operation_valorisation` (numéro, type, biens, plans, date d'effet, valeurs, motif, justificatifs, statut, aperçu figé à la soumission), nouvelle version de `plan_amortissement`, `ligne_amortissement` de type `REGULARISATION`, cumul des dépréciations du plan.
- API : `POST /operations-valorisation` (`Idempotency-Key`), `POST /operations-valorisation/apercu`, `GET /operations-valorisation/{id}`, `POST /operations-valorisation/{id}/soumission|validation|rejet|renvoi|annulation`.
- Comptabilité : écritures `DEPRECIATION`, `REPRISE_DEPRECIATION`, `REEVALUATION`, `DEPENSE_ULTERIEURE`, `CORRECTION_ACQUISITION` (révision de base, US-029) et `DOTATION` pour le rattrapage, selon le schéma comptable (US-056) ; aucune écriture pour une révision de durée.
- Notifications : tâche de validation à la DAF ; résultat à l'initiateur ; information au comptable.

### Definition of Ready
- [x] Critères d'acceptation testables (calculs vérifiés)
- [x] Règles de gestion validées (EF-CPT-03, RG-CPT-07, RG-BIEN-04 ; Q-65 décidée par la MOE)
- [x] Maquette non nécessaire
- [x] Dépendances identifiées : US-025, US-026 (pièces jointes), US-029, US-051, US-052, US-056, US-057, US-091

---

## US-055 — Valoriser un bien ancien sans valeur connue

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-CPT-08 (CDC §4.5) |
| Module | comptabilite |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant que** gestionnaire patrimoine (Kouassi) ou comptable (Ouédraogo),
**je veux** attribuer une valeur à un bien ancien recensé sans valeur connue (valeur à neuf moins vétusté, dire d'expert, valeur de marché), validée par le directeur financier (Bamba),
**afin que** les biens repris ou découverts à l'inventaire entrent dans le patrimoine valorisé et soient amortis sur leur durée résiduelle.

### Règles de gestion appliquées
- EF-CPT-08 : méthodes valeur à neuf × (1 − vétusté) (coût de remplacement), dire d'expert, valeur de marché ; justification et validation tracées.
- US-031 : les biens repris « à valoriser » sont exclus du traitement de dotation jusqu'à leur valorisation ; la reprise ne génère pas d'écriture (Q-53).
- RG-BIEN-01 : la nature (immobilisation / faible valeur) est recalculée avec la valeur retenue et le seuil de l'entité.
- RG-DRT-01, Q-09 ; Q-32.
- Décisions MOE (Q-66) :
  - la valeur retenue devient la **valeur d'origine** du bien ; le cumul repris est **0** ; le plan démarre à la date d'effet de la valorisation sur une **durée résiduelle** saisie ; les éléments de calcul (valeur à neuf, taux de vétusté, expert, référence de marché) sont conservés avec l'opération ;
  - méthode « valeur à neuf moins vétusté » : vétusté proposée = âge estimé ÷ durée d'utilité de la catégorie, modifiable avec motif ; durée résiduelle proposée = durée d'utilité − âge, modifiable ;
  - méthode « dire d'expert » : rapport d'expert obligatoire ; méthode « valeur de marché » : référence obligatoire (annonce, cotation, devis) ;
  - date d'effet dans une période ouverte ;
  - l'opération est de type `VALORISATION_BIEN_ANCIEN` ; son traitement comptable (écriture avec un compte de contrepartie à renseigner par la DAF, ou événement déclaré « sans écriture ») est fixé dans le schéma comptable (US-056) ;
  - import en masse d'un fichier de valorisation (bien, méthode, éléments, valeur, durée résiduelle) avec aperçu et rapport (RG-T09) ;
  - un bien qui devient de faible valeur n'a pas de plan d'amortissement.

### Champs

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Bien | Lien | O | Statut de valorisation « à valoriser » ou valeur d'origine nulle |
| Méthode | Liste | O | Valeur à neuf moins vétusté, dire d'expert, valeur de marché |
| Valeur à neuf, âge estimé (mois), taux de vétusté | Montant / entier / % | O si valeur à neuf | Vétusté entre 0 et 100 % |
| Nom de l'expert, rapport | Texte / fichier | O si dire d'expert | |
| Référence de marché | Texte / fichier | O si valeur de marché | |
| Valeur retenue | Montant | O / C | Calculée pour la valeur à neuf ; saisie sinon ; > 0 |
| Durée résiduelle (mois) | Entier | O | > 0 |
| Date d'effet | Date | O | Période ouverte |
| Nature résultante | Liste | C | Selon le seuil de l'entité |
| Motif | Texte (500) | O | |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Valorisation d'un bien ancien

  Contexte:
    Étant donné la convention « mois entiers » (valeur de test) et un seuil d'immobilisation de test de 500 000 XOF pour "ENT01"
    Et le bien "ENT01-MOB-2026-000310" repris « à valoriser » dans la catégorie "MOB" de durée d'utilité 120 mois
    Et la période "2027-01" ouverte

  Scénario: Valeur à neuf moins vétusté
    Quand "Kouassi" saisit une valeur à neuf de 2 000 000 XOF et un âge estimé de 48 mois au 01/01/2027
    Alors la vétusté proposée est de 40 % et la valeur retenue proposée de 1 200 000 XOF
    Et la durée résiduelle proposée est de 72 mois
    Quand "Kouassi" soumet l'opération et que "Bamba" la valide
    Alors la valeur d'origine du bien est de 1 200 000 XOF avec un cumul de 0
    Et le plan comptable présente une annuité de 200 000 XOF de 2027 à 2032
    Et le bien n'est plus « à valoriser » et entre dans le prochain traitement de dotation

  Scénario: Dire d'expert
    Quand "Ouédraogo" saisit une valeur d'expert de 750 000 XOF, une durée résiduelle de 36 mois au 01/01/2027 et joint le rapport
    Et que "Bamba" valide
    Alors l'annuité comptable est de 250 000 XOF de 2027 à 2029

  Scénario: Rapport d'expert manquant
    Quand "Ouédraogo" soumet une valorisation « dire d'expert » sans rapport joint
    Alors la soumission est refusée avec le message « Le rapport d'expert est obligatoire »

  Scénario: Bien devenu de faible valeur
    Quand "Kouassi" soumet une valeur de marché de 300 000 XOF avec sa référence et que "Bamba" valide
    Alors la nature du bien devient "FAIBLE_VALEUR"
    Et aucun plan d'amortissement n'est créé

  Scénario: Événement déclaré sans écriture
    Étant donné l'événement "VALORISATION_BIEN_ANCIEN" déclaré « sans écriture » dans le schéma comptable de "ENT01"
    Quand une valorisation est validée
    Alors aucune écriture n'est générée et le bien figure dans les acquisitions de la période de l'état E05 avec la mention « Valorisation »

  Scénario: Valorisation en masse
    Étant donné un fichier de 200 lignes de valorisation dont 3 sans durée résiduelle
    Quand "Kouassi" importe le fichier
    Alors l'aperçu présente 197 lignes recevables et 3 refusées avec le motif « Durée résiduelle obligatoire »
```

### Interface
- Action « Valoriser » sur la fiche d'un bien « à valoriser » et liste « Biens à valoriser » (filtre par catégorie, site, origine reprise ou inventaire) avec sélection multiple et import.
- Formulaire à méthode conditionnelle ; calcul instantané de la vétusté et de la valeur retenue ; affichage de la nature résultante.
- Mobile : consultation et validation sur smartphone.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Saisir, importer, soumettre | `GESTIONNAIRE_PATRIMOINE`, `COMPTABLE`, `DIRECTEUR_PATRIMOINE` | Biens du périmètre |
| Valider, rejeter | `DIRECTEUR_FINANCIER` (≠ initiateur) | Entités du périmètre |

### Impacts
- Données : `operation_valorisation` de type `VALORISATION_BIEN_ANCIEN` (éléments de méthode), valeur d'origine et nature du bien, `plan_amortissement`.
- API : `POST /operations-valorisation` avec `type=VALORISATION_BIEN_ANCIEN` (`Idempotency-Key`), `POST /operations-valorisation/import` (`202`), circuit identique à US-054 ; `GET /biens?statutValorisation=A_VALORISER`.
- Comptabilité : événement `VALORISATION_BIEN_ANCIEN` selon le schéma comptable (contrepartie à renseigner par la DAF ou « sans écriture »).
- Notifications : tâche de validation à la DAF.

### Definition of Ready
- [x] Critères d'acceptation testables (calculs vérifiés)
- [x] Règles de gestion validées (EF-CPT-08 ; Q-66 décidée par la MOE)
- [x] Maquette non nécessaire
- [x] Dépendances identifiées : US-031 (biens à valoriser), US-012 (durée de catégorie), US-051, US-054 (circuit), US-056, module inventaire (biens découverts régularisés)

---

## US-056 — Paramétrer le schéma comptable

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-CPT-05 (F-CPT-05) |
| Module | comptabilite |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant que** comptable (Ouédraogo), sous la validation du directeur financier (Bamba),
**je veux** définir, pour chaque événement comptable et chaque catégorie, les lignes d'écriture à générer (sens, compte, montant, analytique, libellé),
**afin que** le SIGP produise des écritures conformes au plan de comptes de la société, sans aucun compte codé en dur.

### Règles de gestion appliquées
- RG-CPT-09 : schéma entièrement paramétrable par catégorie et par événement ; une catégorie sans compte requis bloque le traitement définitif pour les biens concernés (`SCHEMA_COMPTABLE_INCOMPLET`).
- Q-42 : pas d'effet rétroactif ; une nouvelle version du schéma s'applique aux écritures dont la date comptable est postérieure ou égale à sa date d'effet.
- RG-DRT-01, Q-09 : saisie par le comptable ou l'administrateur fonctionnel, validation par la DAF.
- **Aucun compte livré** : les comptes cités par le CDC F-CPT-05 (481, 681, 28x, 691, 29x, 81, 485, 82) sont affichés en aide comme **exemples** ; ils ne préremplissent aucun champ. Tout compte dérogatoire, d'indemnité d'assurance, de contrepartie d'un bien ancien ou de liaison inter-sociétés est un paramètre **à renseigner par la DAF**.
- Règles de l'écran (décisions MOE) :
  - une **règle** est définie par (événement × catégorie) ; une règle portée par une famille de catégories est héritée par ses catégories, qui peuvent la surcharger ;
  - une règle se compose de **lignes** : sens (débit / crédit), compte (variable de la catégorie ou compte fixe saisi), montant source, ventilation analytique (centre de coût du bien, aucun, ou fixe), code tiers (fournisseur, acquéreur, aucun), gabarit de libellé ;
  - **variables de compte** résolues sur la catégorie du bien (US-012) : `{compteImmobilisation}`, `{compteAmortissement}`, `{compteDotation}`, `{compteDepreciation}` ; tout autre compte est fixe ;
  - **montants sources** disponibles par événement (tableau ci-dessous) ; le contrôle d'équilibre est **structurel** : pour chaque règle, la somme des montants sources au débit doit être identique à celle du crédit, en tenant compte de l'identité valeur d'origine = cumul + dépréciations + VNC ; sinon la version ne peut pas être soumise ;
  - un événement peut être déclaré explicitement **« sans écriture »** pour une entité (ex. `VALORISATION_BIEN_ANCIEN`, restitution) ; un événement sans règle ni déclaration est **incomplet** ;
  - le schéma est **versionné** (version, date d'effet, statut Brouillon / Soumise / Validée / Rejetée) ; une version validée n'est plus modifiable ;
  - le **contrôle de complétude** liste, pour chaque événement actif et chaque catégorie utilisée, les règles manquantes et les variables non renseignées sur la catégorie.

**Catalogue des événements comptables**

| Événement | Origine | Montants sources |
|-----------|---------|------------------|
| `ACQUISITION`, `ENTREE_DON`, `ENTREE_APPORT`, `PRODUCTION_IMMOBILISEE`, `ENTREE_TRANSFERT`, `ENTREE_REGULARISATION`, `COUT_IMMOBILISATION_EN_COURS`, `MISE_EN_SERVICE_IEC`, `CORRECTION_ACQUISITION` | `module-patrimoine-acquisition.md` §0.6 | Valeur d'origine (ou écart de correction), cumul repris pour `ENTREE_TRANSFERT` |
| `DOTATION` | US-053, US-082 | Montant de la dotation |
| `DEPRECIATION`, `REPRISE_DEPRECIATION` | US-054 | Montant de l'opération |
| `REEVALUATION` | US-054 | Écart de réévaluation |
| `DEPENSE_ULTERIEURE` | US-054 | Montant de la dépense |
| `VALORISATION_BIEN_ANCIEN` | US-055 | Valeur retenue |
| `DOTATION_DEROGATOIRE`, `REPRISE_DEROGATOIRE` | US-060, US-082 | Mouvement dérogatoire |
| `SORTIE` | US-082 | Valeur d'origine, cumul des amortissements, dépréciations cumulées, VNC |
| `PRODUIT_CESSION` | US-082 | Prix de cession hors taxes |
| `INDEMNITE_ASSURANCE` | US-083 | Montant de l'indemnité |
| `TRANSFERT_SORTANT` | US-041, US-082 | Valeur d'origine, cumul, dépréciations, VNC |

### Champs

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Entité, version, date d'effet, statut | | O / C | Date d'effet ≥ date du jour ou début de la première période ouverte |
| Événement | Liste | O | Catalogue ci-dessus |
| Catégorie ou famille | Lien | O | Feuille ou nœud (héritage) |
| Sans écriture | Booléen | F | Exclusif des lignes |
| Ligne : sens | Liste | O | Débit, crédit |
| Ligne : compte | Variable ou texte | O | Compte fixe : format du plan de comptes de l'entité (longueur paramétrée) |
| Ligne : montant source | Liste | O | Selon l'événement |
| Ligne : analytique | Liste | O | Centre de coût du bien, aucun, fixe |
| Ligne : code tiers | Liste | F | Fournisseur, acquéreur, aucun |
| Ligne : libellé | Gabarit | O | Variables `{codeBien}`, `{designation}`, `{periode}`, `{numeroPiece}` |
| Journal | Texte | O | Paramètre de l'entité (US-057) |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Schéma comptable

  Contexte:
    Étant donné l'entité "ENT01" et la catégorie "INF" dont les comptes de catégorie sont renseignés par la DAF

  Scénario: Règle de dotation héritée de la famille
    Étant donné une règle "DOTATION" définie sur la famille "MAT" : débit {compteDotation}, crédit {compteAmortissement}, montant « dotation », analytique « centre de coût du bien »
    Quand "Ouédraogo" consulte la règle "DOTATION" de la catégorie "INF" de la famille "MAT"
    Alors la règle héritée est affichée avec la mention « Héritée de MAT »
    Et "Ouédraogo" peut la surcharger pour "INF"

  Scénario: Règle de sortie équilibrée
    Quand "Ouédraogo" définit la règle "SORTIE" : débit {compteAmortissement} « cumul des amortissements », débit {compteDepreciation} « dépréciations cumulées », débit compte fixe « VNC », crédit {compteImmobilisation} « valeur d'origine »
    Alors le contrôle d'équilibre est satisfait
    Et le compte fixe de la ligne « VNC » est signalé « à renseigner par la DAF » tant qu'il est vide

  Scénario: Règle déséquilibrée
    Quand "Ouédraogo" définit une règle "SORTIE" sans la ligne « dépréciations cumulées »
    Alors la soumission de la version est refusée avec le message « Règle SORTIE déséquilibrée : débit ≠ crédit »

  Scénario: Exemples du cahier des charges sans préremplissage
    Quand "Ouédraogo" ouvre l'aide de la règle "DOTATION"
    Alors les exemples du CDC F-CPT-05 sont affichés avec la mention « Exemple — à adapter au plan de comptes de la société »
    Et aucun compte n'est prérempli dans la règle

  Scénario: Contrôle de complétude
    Étant donné que l'événement "INDEMNITE_ASSURANCE" n'a ni règle ni déclaration « sans écriture » pour "ENT01"
    Quand "Ouédraogo" lance le contrôle de complétude
    Alors l'événement "INDEMNITE_ASSURANCE" est listé « Incomplet » pour toutes les catégories

  Scénario: Événement déclaré sans écriture
    Quand "Ouédraogo" déclare l'événement "VALORISATION_BIEN_ANCIEN" « sans écriture » et que "Bamba" valide la version
    Alors le contrôle de complétude ne signale plus cet événement

  Scénario: Nouvelle version sans effet rétroactif
    Étant donné la version 1 du schéma validée au 01/01/2026
    Quand "Bamba" valide une version 2 au 01/07/2026 modifiant le compte fixe de la règle "PRODUIT_CESSION"
    Alors les écritures datées du 30/06/2026 utilisent la version 1
    Et les écritures datées du 01/07/2026 ou après utilisent la version 2

  Scénario: Séparation des tâches
    Étant donné une version soumise par "Ouédraogo"
    Quand "Ouédraogo" tente de la valider
    Alors la validation est refusée avec le code "SEPARATION_DES_TACHES"

  Scénario: Traitement bloqué par un schéma incomplet
    Étant donné la catégorie "VEH" sans règle "DOTATION" validée
    Quand "Ouédraogo" lance la simulation de "2026-11"
    Alors les biens de "VEH" sont en anomalie bloquante avec le code "SCHEMA_COMPTABLE_INCOMPLET"
```

### Interface
- Écran « Schéma comptable » : matrice événements × catégories (cellule : Défini, Hérité, Sans écriture, Incomplet) ; clic sur une cellule → éditeur de règle (lignes, aperçu d'une écriture type sur un bien choisi) ; panneau d'aide avec les exemples du CDC ; bouton « Contrôle de complétude » ; gestion des versions (comparaison de deux versions).
- États spécifiques : version en brouillon signalée par un bandeau ; cellules incomplètes en rouge.
- Mobile : consultation seule sur smartphone.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Consulter | `DIRECTEUR_FINANCIER`, `COMPTABLE`, `ADMIN_FONCTIONNEL`, `AUDITEUR` | Entités du périmètre |
| Saisir, soumettre une version | `COMPTABLE`, `ADMIN_FONCTIONNEL` | Entités du périmètre |
| Valider, rejeter | `DIRECTEUR_FINANCIER` (≠ auteur) | Entités du périmètre |

### Impacts
- Données : `schema_comptable` (entité, version, date d'effet, statut), `regle_ecriture` (événement, catégorie ou famille, sans écriture), `ligne_regle` (sens, compte, montant source, analytique, tiers, libellé), `evenement_comptable` (catalogue).
- API : `GET/POST /schemas-comptables`, `POST /schemas-comptables/{id}/versions`, `PUT /schemas-comptables/{id}/versions/{v}/regles/{regleId}` (brouillon seulement), `POST /schemas-comptables/{id}/versions/{v}/soumission|validation|rejet`, `POST /schemas-comptables/{id}/controle`, `GET /evenements-comptables`.
- Comptabilité : source unique de toutes les écritures (US-057).
- Notifications : tâche de validation à la DAF ; alerte au comptable si une catégorie utilisée devient incomplète (nouvelle catégorie créée en US-012).

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (RG-CPT-09, Q-42 ; aucun compte livré conformément à la consigne)
- [x] Maquette non nécessaire
- [x] Dépendances identifiées : US-012 (comptes de catégorie), US-057, catalogue des événements des modules acquisition, mouvement et sortie

---

## US-057 — Générer les écritures et les exporter vers l'ERP

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-CPT-05 (F-CPT-05) |
| Module | comptabilite |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant que** comptable (Ouédraogo),
**je veux** que chaque événement validé produise automatiquement son écriture, puis regrouper les écritures dans un lot exporté vers l'ERP et suivi jusqu'à l'accusé d'intégration,
**afin que** la comptabilité générale reflète exactement le fichier des immobilisations, sans ressaisie ni doublon.

### Règles de gestion appliquées
- RG-CPT-09 : statuts d'export Généré / Transmis / Intégré / Rejeté ; retransmission avec la même clé d'idempotence.
- Q-16 : export par fichier CSV normé et API REST d'accusé d'intégration.
- Q-38 : écriture d'acquisition à la validation du PV de réception ou de la pièce d'entrée.
- D-06 : génération via l'outbox transactionnelle (BullMQ) ; D-10 : montants en décimal exact.
- Dossier d'architecture §6.4 : lot d'export avec clé d'idempotence ; statuts Généré → Transmis → Intégré / Rejeté.
- RG-DATA-01 : une écriture n'est jamais modifiée ni supprimée (`ECRITURE_NON_MODIFIABLE`).
- Règles de l'écran (décisions MOE) :
  - l'écriture est générée à la validation de l'objet source, à partir de la version du schéma en vigueur à la date comptable ; la génération est **idempotente** par (événement, objet source) ;
  - **aucune écriture manuelle** dans le SIGP ; une correction passe par l'annulation de l'objet source, qui génère une **extourne** (écriture opposée liée à l'originale) ;
  - toute écriture doit être équilibrée par devise (`ECRITURE_DESEQUILIBREE`) : sinon l'objet source n'est pas validé et l'anomalie est remontée au comptable ;
  - **statuts d'une écriture** : Générée, Transmise, Intégrée, Rejetée, Annulée (remplacée par régénération) ;
  - un **lot** regroupe les écritures « Générées » d'une entité jusqu'à une date comptable, filtrables par journal ou événement ; une écriture n'appartient qu'à un lot actif ;
  - transmission : téléchargement du fichier puis « Marquer transmis », ou dépôt automatique dans un répertoire d'échange paramétré (SFTP) ;
  - l'ERP renvoie un **accusé** par l'API (client `SYSTEME_ERP`) ; à défaut, le comptable saisit un accusé manuel ; l'accusé est **idempotent** ; un lot intégré n'accepte plus d'accusé de rejet (`LOT_DEJA_INTEGRE`) ;
  - intégration **tout ou rien** du lot (décision MOE) : un accusé « Rejeté » rejette tout le lot, avec le détail des écritures en cause ;
  - après un rejet : **retransmission** du même fichier avec la même clé (incident technique côté ERP), ou **régénération** validée par la DAF (paramétrage corrigé) : les écritures du lot sont « Annulées » dans le SIGP, de nouvelles écritures sont générées avec le schéma corrigé dans un nouveau lot de clé nouvelle ;
  - niveau de détail de l'export paramétré par l'entité (Q-64) : agrégé par compte, centre de coût et événement (valeur proposée) ou détaillé par bien ; le détail par bien reste consultable dans le SIGP.

**Fichier d'export par défaut** (gabarit paramétrable par entité) : CSV UTF-8 sans BOM,
séparateur `;`, une ligne d'en-tête, une ligne par ligne d'écriture, montants avec le
point décimal et sans séparateur de milliers, dates au format `AAAA-MM-JJ`.

```text
idLot;cleIdempotence;numeroEcriture;journal;dateComptable;exercice;periode;numeroLigne;compte;codeTiers;centreCout;libelle;debit;credit;devise;evenement;referencePiece;codeBien
```

Un fichier de contrôle JSON accompagne chaque lot : identifiant, clé, nombre d'écritures, nombre de lignes, total débit, total crédit, empreinte SHA-256 du CSV.

**Accusé d'intégration** (`POST /lots-export/{id}/accuses`) : `{ "statut": "INTEGRE" | "REJETE", "referenceErp": "...", "dateIntegration": "AAAA-MM-JJ", "rejets": [ { "numeroEcriture": "...", "motif": "..." } ] }`.

### Champs (lot d'export)

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Numéro | Texte | C | `LEX-ENT01-2026-000007` |
| Clé d'idempotence | Texte | C | Générée à la création ; conservée à la retransmission |
| Entité, journal, date comptable limite, filtres | | O | |
| Nombre d'écritures, de lignes, total débit, total crédit | | C | Totaux égaux |
| Statut | Liste | C | Généré, Transmis, Intégré, Rejeté, Remplacé |
| Transmis le / par / canal | | C | |
| Accusé : statut, référence ERP, date, rejets | | C | |
| Lot remplaçant / remplacé | Lien | C | Régénération |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Écritures et lots d'export

  Contexte:
    Étant donné l'entité "ENT01" dont le schéma comptable est complet et le journal paramétré "IMMO" (valeur de test)

  Scénario: Écriture d'acquisition générée à la validation
    Quand le PV de réception de 5 ordinateurs à 650 000 XOF est validé
    Alors une écriture "ACQUISITION" de 3 250 000 XOF au débit et au crédit est générée au statut "Générée"
    Et elle porte la référence du PV et le code de chaque bien

  Scénario: Génération idempotente
    Étant donné l'écriture de l'acquisition ci-dessus
    Quand l'événement de validation est relu une seconde fois par l'outbox
    Alors aucune seconde écriture n'est créée

  Scénario: Création et contenu du lot
    Étant donné des écritures "Générées" totalisant 3 320 000 XOF au débit et 3 320 000 XOF au crédit au 30/11/2026
    Quand "Ouédraogo" crée un lot d'export jusqu'au 30/11/2026
    Alors le lot "LEX-ENT01-2026-000007" est créé au statut "Généré"
    Et le fichier CSV contient la ligne d'en-tête et une ligne par ligne d'écriture
    Et le fichier de contrôle indique un total débit et un total crédit de 3 320 000 XOF et l'empreinte du fichier

  Scénario: Transmission puis intégration
    Étant donné le lot "LEX-ENT01-2026-000007" téléchargé et marqué transmis par "Ouédraogo"
    Quand l'ERP envoie un accusé "INTEGRE" avec la référence "PIECE-ERP-8812"
    Alors le lot et ses écritures passent au statut "Intégrée"
    Et la référence ERP est enregistrée

  Scénario: Accusé reçu deux fois
    Étant donné le lot intégré
    Quand l'ERP renvoie le même accusé "INTEGRE"
    Alors la réponse est un succès sans nouvel effet

  Scénario: Accusé de rejet sur un lot intégré
    Étant donné le lot intégré
    Quand un accusé "REJETE" est reçu pour ce lot
    Alors il est refusé avec le code "LOT_DEJA_INTEGRE"

  Scénario: Rejet puis retransmission
    Étant donné le lot "LEX-ENT01-2026-000008" au statut "Transmis"
    Quand l'ERP envoie un accusé "REJETE" avec le motif « Service indisponible »
    Alors le lot passe "Rejeté" avec le motif
    Quand "Ouédraogo" le retransmet
    Alors le même fichier est transmis avec la même clé d'idempotence

  Scénario: Rejet puis régénération
    Étant donné le lot "LEX-ENT01-2026-000008" rejeté avec le motif « Compte 999999 inconnu » sur une écriture
    Et le schéma comptable corrigé par une nouvelle version validée
    Quand "Ouédraogo" demande la régénération et que "Bamba" la valide
    Alors les écritures du lot passent au statut "Annulée"
    Et de nouvelles écritures sont générées avec le schéma corrigé dans un nouveau lot de clé différente
    Et le lot d'origine passe au statut "Remplacé"

  Scénario: Écriture non modifiable
    Quand un utilisateur tente de modifier le compte d'une écriture générée
    Alors la modification est refusée avec le code "ECRITURE_NON_MODIFIABLE"
    Et le message invite à annuler la pièce source pour générer une extourne

  Scénario: Écriture déséquilibrée
    Étant donné une règle produisant une écriture dont le débit diffère du crédit
    Quand la pièce source est validée
    Alors la validation est refusée avec le code "ECRITURE_DESEQUILIBREE"

  Scénario: Accusé manuel
    Étant donné un lot transmis par "Ouédraogo" sans accusé de l'ERP
    Quand "Bamba" saisit un accusé manuel "INTEGRE" avec la référence de la pièce ERP
    Alors le lot passe au statut "Intégré" et l'accusé est tracé comme manuel
```

### Interface
- Écran « Écritures » : liste filtrable (période, événement, statut, compte, bien, pièce source) ; détail d'une écriture avec ses lignes, l'objet source, la version du schéma utilisée, l'extourne éventuelle ; aucune action d'édition.
- Écran « Lots d'export » : liste (numéro, date limite, nombre d'écritures, totaux, statut, canal) ; actions « Nouveau lot » (aperçu des écritures incluses), « Télécharger », « Marquer transmis », « Saisir un accusé », « Retransmettre », « Demander la régénération ».
- États spécifiques : alerte « Lot transmis depuis plus de N jours sans accusé » (N paramétrable).
- Mobile : consultation seule sur smartphone.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Consulter écritures et lots | Rôles de consultation du §0.2 | Entités du périmètre |
| Créer, transmettre, retransmettre un lot ; demander une régénération | `COMPTABLE`, `DIRECTEUR_FINANCIER` | Entités du périmètre |
| Saisir un accusé manuel | `COMPTABLE`, `DIRECTEUR_FINANCIER` (≠ créateur du lot) | Entités du périmètre |
| Valider une régénération | `DIRECTEUR_FINANCIER` (≠ demandeur) | Entités du périmètre |
| Envoyer un accusé par API | `SYSTEME_ERP` | Entité du client |

### Impacts
- Données : `ecriture` (numéro, journal, date comptable, période, événement, objet source, version de schéma, statut, extourne de), `ligne_ecriture` (compte, sens, montant, devise, centre de coût, tiers, libellé, bien), `lot_export` (numéro, clé, filtres, totaux, empreinte, statut, accusé, remplacement), `accuse_integration`.
- API : `GET /ecritures`, `GET /ecritures/{id}`, `POST /lots-export` (`Idempotency-Key`), `GET /lots-export/{id}`, `GET /lots-export/{id}/fichier`, `GET /lots-export/{id}/controle`, `POST /lots-export/{id}/transmission`, `POST /lots-export/{id}/accuses` (idempotent), `POST /lots-export/{id}/retransmission`, `POST /lots-export/{id}/regeneration` (`Idempotency-Key`), `POST /regenerations-lot/{id}/validation|rejet`.
- Comptabilité : cœur du module.
- Notifications : accusé de rejet au comptable et à la DAF ; lot sans accusé au-delà du délai paramétré.

### Definition of Ready
- [x] Critères d'acceptation testables (montants vérifiés)
- [x] Règles de gestion validées (RG-CPT-09, Q-16, Q-38, D-06 ; format du fichier et intégration tout ou rien décidés par la MOE, Q-64)
- [x] Maquette non nécessaire
- [x] Dépendances identifiées : US-056, objets sources des modules acquisition, mouvement, comptabilité et sortie ; interface ERP (format à confirmer avec l'éditeur de l'ERP du pilote)

---

## US-058 — Clôturer une période ou un exercice, et rouvrir exceptionnellement

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-CPT-06 (F-CPT-06) |
| Module | comptabilite |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant que** comptable (Ouédraogo), sous le contrôle du directeur financier (Bamba),
**je veux** clôturer chaque mois puis l'exercice, après contrôle des prérequis, et pouvoir rouvrir exceptionnellement une période avec un motif tracé,
**afin que** les données comptables arrêtées ne puissent plus être modifiées et que les états de fin d'exercice soient figés.

### Règles de gestion appliquées
- Q-06 : la clôture mensuelle verrouille les mouvements à impact comptable ; la clôture annuelle gèle les dotations.
- RG-T06 : plus aucune pièce à impact comptable datée d'une période clôturée (`PERIODE_CLOTUREE`).
- RG-DATA-01 : lignes comptabilisées en insertion seule ; la réouverture ne modifie rien de ce qui est comptabilisé.
- Q-23 : l'administrateur système n'a aucun droit métier ; la réouverture prévue par le CDC F-CPT-06 « par l'administrateur » est donc confiée au circuit comptable → DAF (voir incohérences).
- RG-DRT-01, Q-09.
- Règles de l'écran (décisions MOE) :
  - **clôture mensuelle** : action unique du comptable ou de la DAF, tracée (pas de circuit) ; les périodes se clôturent **dans l'ordre** (`PERIODE_PRECEDENTE_OUVERTE`) ; elle est refusée tant qu'une pièce à impact comptable datée de la période est soumise et non validée ; la liste des pièces en cours est fournie ; la clôture mensuelle **précède** le traitement définitif du mois (US-053) ;
  - **clôture annuelle** : demande du comptable (`CLA`), validation par la DAF, traitement asynchrone ; prérequis (`CLOTURE_ANNUELLE_PREREQUIS`, avec la liste des manquants) : toutes les périodes clôturées ; un traitement définitif comptabilisé pour chaque période et chaque type de plan actif, sans bien exclu non doté ; aucune opération de valorisation, aucun dossier de sortie en exécution non validé daté de l'exercice ; tous les lots d'export de l'exercice intégrés ; rapprochement de la date de fin d'exercice validé (US-059) ; exercice suivant créé ;
  - effets de la clôture annuelle : exercice au statut « Clôturé » ; dotations de l'exercice gelées ; situation d'ouverture de N + 1 (valeurs brutes, cumuls, dépréciations, dérogatoires par bien) figée ; version définitive de l'état E02 figée (US-101) ;
  - **réouverture** d'une période : demande motivée du comptable (`ROU`) avec une échéance de reclôture, approuvée par la DAF ; un rappel est envoyé à l'échéance ; pendant la réouverture, les pièces peuvent être datées de la période, mais **un mouvement est refusé sur un bien qui a des lignes comptabilisées postérieures** à la date de la pièce (`DOTATIONS_COMPTABILISEES_POSTERIEURES`) ; les traitements de la période ne sont pas annulés automatiquement ;
  - réouverture d'un **exercice clôturé** : même circuit, possible seulement si l'exercice suivant n'est pas clôturé ; la reclôture produit une **nouvelle version** de E02 et de la situation d'ouverture, l'ancienne restant consultable ;
  - toute clôture et réouverture est tracée (auteur, date, motif, valideur).

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Clôtures et réouverture

  Contexte:
    Étant donné l'entité "ENT01" et l'exercice "2026" ouvert

  Scénario: Clôture mensuelle
    Étant donné la période "2026-10" clôturée et aucune pièce en cours datée de novembre 2026
    Quand "Ouédraogo" clôture la période "2026-11"
    Alors la période passe au statut "Clôturée" avec la date et l'auteur
    Et le traitement définitif de "2026-11" devient possible

  Scénario: Clôture hors séquence
    Étant donné la période "2026-10" ouverte
    Quand "Ouédraogo" clôture la période "2026-11"
    Alors la clôture est refusée avec le code "PERIODE_PRECEDENTE_OUVERTE"

  Scénario: Pièces en cours
    Étant donné un PV de prise en charge soumis non validé daté du 20/11/2026
    Quand "Ouédraogo" clôture la période "2026-11"
    Alors la clôture est refusée et la liste présente ce PV avec son valideur attendu

  Scénario: Mouvement dans une période clôturée
    Étant donné la période "2026-11" clôturée
    Quand "Kouassi" soumet un PV de transfert daté du 25/11/2026 sur un bien à impact comptable
    Alors la soumission est refusée avec le code "PERIODE_CLOTUREE"

  Scénario: Clôture annuelle refusée
    Étant donné les 12 périodes de 2026 clôturées mais le lot d'export de décembre au statut "Transmis"
    Quand "Ouédraogo" demande la clôture annuelle de "2026"
    Alors la demande est refusée avec le code "CLOTURE_ANNUELLE_PREREQUIS"
    Et la liste des prérequis manquants indique « Lot LEX-ENT01-2026-000012 non intégré »

  Scénario: Clôture annuelle validée
    Étant donné tous les prérequis de clôture de "2026" satisfaits
    Quand "Ouédraogo" demande la clôture annuelle et que "Bamba" la valide
    Alors l'exercice "2026" passe au statut "Clôturé"
    Et la situation d'ouverture de "2027" et l'état E02 de 2026 sont figés

  Scénario: Bien exclu non doté
    Étant donné un bien exclu du traitement de "2026-11" et non repris par un traitement complémentaire
    Quand "Ouédraogo" demande la clôture annuelle de "2026"
    Alors la demande est refusée avec le code "CLOTURE_ANNUELLE_PREREQUIS" et le bien est cité

  Scénario: Séparation des tâches
    Étant donné une demande de clôture annuelle créée par "Bamba"
    Quand "Bamba" tente de la valider
    Alors la validation est refusée avec le code "SEPARATION_DES_TACHES"

  Scénario: Réouverture exceptionnelle
    Étant donné la période "2026-11" clôturée
    Quand "Ouédraogo" demande sa réouverture avec le motif « Facture d'acquisition reçue tardivement » et l'échéance du 10/12/2026
    Et que "Bamba" approuve la demande
    Alors la période "2026-11" est à nouveau "Ouverte" et la réouverture est tracée
    Et un rappel est adressé à "Ouédraogo" le 10/12/2026 si la période n'est pas reclôturée

  Scénario: Mouvement sur un bien déjà doté après la date
    Étant donné la période "2026-11" rouverte et le bien "ENT01-PORT-2026-000042" doté pour "2026-11"
    Quand "Kouassi" soumet un PV de transfert daté du 15/11/2026 sur ce bien
    Alors la soumission est refusée avec le code "DOTATIONS_COMPTABILISEES_POSTERIEURES"

  Scénario: Réouverture d'un exercice dont le suivant est clôturé
    Étant donné les exercices "2025" et "2026" clôturés
    Quand "Ouédraogo" demande la réouverture de l'exercice "2025"
    Alors la demande est refusée avec le message « L'exercice suivant est clôturé »

  Scénario: Administrateur système
    Quand l'administrateur système tente de rouvrir une période
    Alors l'action est refusée pour droits insuffisants
```

### Interface
- Écran « Exercices et périodes » (US-050) : actions « Clôturer la période », « Demander la clôture annuelle », « Demander la réouverture » ; panneau « Contrôles de clôture » listant chaque prérequis (vert / rouge) avec lien vers l'objet manquant.
- Bandeau « Période rouverte jusqu'au <échéance> — motif » sur les écrans concernés.
- Mobile : consultation et validation sur smartphone.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Clôturer une période | `COMPTABLE`, `DIRECTEUR_FINANCIER` | Entités du périmètre |
| Demander la clôture annuelle ou une réouverture | `COMPTABLE`, `DIRECTEUR_FINANCIER` | Entités du périmètre |
| Valider la clôture annuelle ou la réouverture | `DIRECTEUR_FINANCIER` (≠ demandeur) | Entités du périmètre |
| Toute action | Interdite à `ADMIN_SYSTEME` (Q-23) | — |

### Impacts
- Données : statut et historique de `periode` et `exercice`, `demande_cloture_annuelle`, `demande_reouverture` (motif, échéance, valideur), `situation_ouverture` (par bien et par plan, versionnée).
- API : `POST /periodes/{id}/cloture`, `GET /periodes/{id}/controles-cloture`, `POST /exercices/{id}/cloture` (`Idempotency-Key`, `202` + `/taches-asynchrones/{id}`), `POST /clotures-annuelles/{id}/validation|rejet`, `POST /periodes/{id}/reouvertures`, `POST /exercices/{id}/reouvertures` (`Idempotency-Key`), `POST /reouvertures/{id}/validation|rejet`.
- Comptabilité : aucune écriture ; verrouillage de la saisie.
- Notifications : tâche de validation à la DAF ; rappel d'échéance de réouverture ; information à tous les gestionnaires de l'entité à la clôture et à la réouverture d'une période.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (Q-06, Q-23, RG-T06, RG-DATA-01 ; prérequis et circuit de réouverture décidés par la MOE)
- [x] Maquette non nécessaire
- [x] Dépendances identifiées : US-050, US-053, US-057, US-059, US-101 (E02)

---

## US-059 — Rapprocher le fichier des immobilisations avec la balance

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-CPT-09 (F-CPT-07) |
| Module | comptabilite |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant que** comptable (Ouédraogo),
**je veux** importer la balance générale à une date d'arrêté et la comparer, compte par compte, aux soldes calculés par le SIGP,
**afin de** justifier tout écart avant la clôture et de garantir la concordance entre le fichier des immobilisations et la comptabilité générale.

### Règles de gestion appliquées
- EF-CPT-09 (F-CPT-07) : rapprochement par compte avec la balance importée.
- RG-DRT-01 : validation par la DAF, différente de l'auteur.
- Règles de l'écran (décisions MOE) :
  - format d'import : CSV ou tableur (compte, libellé, solde débiteur, solde créditeur, date d'arrêté) ; une date d'arrêté différente de celle demandée est refusée ;
  - comptes rapprochés : les comptes de catégorie (US-012) et les comptes fixes du schéma comptable (US-056) ; les comptes de la balance non suivis par le SIGP sont listés pour information ;
  - solde SIGP d'un compte = somme des lignes d'écritures datées jusqu'à la date d'arrêté (hors écritures annulées) ; **écart expliqué** = part de l'écart couverte par les écritures non encore intégrées (Générées, Transmises, Rejetées) ; **écart résiduel** = écart − écart expliqué ;
  - tout écart résiduel non nul exige une justification (texte et pièce) ; la validation par la DAF fige le rapprochement ; il est un prérequis de la clôture annuelle (US-058) ;
  - accès au détail : biens et écritures composant le solde SIGP d'un compte.

### Champs

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Numéro | Texte | C | `RAP-ENT01-2026-000001` |
| Date d'arrêté | Date | O | Fin de période |
| Fichier de balance | Fichier | O | Format ci-dessus |
| Par compte : solde SIGP, solde balance, écart, écart expliqué, écart résiduel | Montant | C | |
| Justification | Texte / fichier | O si écart résiduel ≠ 0 | |
| Statut | Liste | C | En cours, Soumis, Validé, Rejeté |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Rapprochement avec la balance

  Contexte:
    Étant donné l'entité "ENT01" et la date d'arrêté du 31/12/2026

  Scénario: Écart expliqué par des écritures non intégrées
    Étant donné un solde SIGP de 15 600 000 XOF sur le compte d'immobilisation de la catégorie "INF"
    Et un solde de balance de 15 000 000 XOF sur ce compte
    Et une écriture d'acquisition de 600 000 XOF au statut "Transmise"
    Quand "Ouédraogo" importe la balance
    Alors l'écart est de 600 000 XOF, expliqué à hauteur de 600 000 XOF, et l'écart résiduel est nul

  Scénario: Écart résiduel à justifier
    Étant donné un solde SIGP de 3 400 000 XOF sur le compte d'amortissement de "INF" et un solde de balance de 3 450 000 XOF
    Et aucune écriture non intégrée sur ce compte
    Quand "Ouédraogo" importe la balance
    Alors l'écart résiduel est de -50 000 XOF
    Et la soumission est impossible tant qu'une justification n'est pas saisie pour ce compte

  Scénario: Validation
    Étant donné un rapprochement dont tous les écarts résiduels sont justifiés, soumis par "Ouédraogo"
    Quand "Bamba" le valide
    Alors le rapprochement est figé au statut "Validé"

  Scénario: Date d'arrêté différente
    Quand "Ouédraogo" importe une balance arrêtée au 30/11/2026 pour un rapprochement au 31/12/2026
    Alors l'import est refusé avec le message « La date d'arrêté de la balance ne correspond pas »

  Scénario: Compte non suivi
    Étant donné une balance contenant un compte de trésorerie
    Quand "Ouédraogo" importe la balance
    Alors ce compte est listé dans « Comptes non suivis par le SIGP » sans être rapproché
```

### Interface
- Écran « Rapprochement » : import, tableau par compte (soldes, écarts, statut de justification), filtres « Écarts résiduels seulement » ; détail d'un compte (biens, écritures non intégrées) ; export Excel et PDF.
- Mobile : consultation seule sur smartphone.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Importer, justifier, soumettre | `COMPTABLE`, `DIRECTEUR_FINANCIER` | Entités du périmètre |
| Valider, rejeter | `DIRECTEUR_FINANCIER` (≠ auteur) | Entités du périmètre |
| Consulter | `DIRECTEUR_FINANCIER`, `COMPTABLE`, `AUDITEUR` | Entités du périmètre |

### Impacts
- Données : `rapprochement_comptable` (date d'arrêté, fichier, statut), `ligne_rapprochement` (compte, soldes, écarts, justification).
- API : `POST /rapprochements-comptables` (`Idempotency-Key`, `202` + `/taches-asynchrones/{id}`), `GET /rapprochements-comptables/{id}`, `PUT /rapprochements-comptables/{id}/justifications/{compte}`, `POST /rapprochements-comptables/{id}/soumission|validation|rejet`.
- Comptabilité : aucune écriture.
- Notifications : tâche de validation à la DAF.

### Definition of Ready
- [x] Critères d'acceptation testables (montants vérifiés)
- [x] Règles de gestion validées (EF-CPT-09 ; calcul de l'écart expliqué décidé par la MOE)
- [x] Maquette non nécessaire
- [x] Dépendances identifiées : US-012, US-056, US-057, US-058

---

## US-060 — Calculer les amortissements dérogatoires

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-ENT-02, EF-CPT-02 |
| Module | comptabilite |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant que** directeur financier (Bamba),
**je veux** que l'écart entre le plan fiscal et le plan comptable de chaque bien soit calculé et comptabilisé automatiquement en dotation ou en reprise dérogatoire,
**afin de** respecter les règles fiscales sans tenir de suivi parallèle hors du SIGP.

### Règles de gestion appliquées
- RG-CPT-04 : dotation dérogatoire quand la dotation fiscale dépasse la dotation comptable ; reprise dans la limite des dotations dérogatoires antérieures ; comptes du schéma comptable à renseigner par la DAF.
- Q-08 : plans comptable et fiscal dès le L1.
- Décisions MOE (Q-62) :
  - calcul **par bien**, à chaque traitement définitif du plan fiscal et à l'exécution d'une sortie ; méthode **cumulative** : solde dérogatoire cible = max(0, cumul fiscal − cumul comptable) ; mouvement de la période = solde cible − solde dérogatoire existant (positif : dotation ; négatif : reprise) ;
  - si le cumul fiscal devient inférieur au cumul comptable au-delà du solde existant, l'excédent n'est pas comptabilisé : il est signalé dans le rapport du traitement (anomalie non bloquante) ;
  - à la **sortie** d'un bien, le solde dérogatoire est repris en totalité (`REPRISE_DEROGATOIRE`, US-082) ;
  - le traitement définitif du plan fiscal d'une période exige celui du plan comptable de la même période ;
  - les comptes de dotation et de reprise dérogatoires et de provision réglementée sont des paramètres du schéma comptable **à renseigner par la DAF** ; s'ils manquent, le bien est en anomalie bloquante (`SCHEMA_COMPTABLE_INCOMPLET`).

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Amortissements dérogatoires

  Contexte:
    Étant donné la convention « mois entiers » (valeur de test) et les comptes dérogatoires renseignés par la DAF dans le schéma comptable
    Et un bien de 1 200 000 XOF mis en service le 01/01/2026, amorti sur 60 mois au plan comptable et sur 36 mois au plan fiscal

  Scénario: Dotations puis reprises sur la vie du bien
    Quand les traitements définitifs des deux plans sont validés pour chaque exercice de 2026 à 2030
    Alors les mouvements dérogatoires et les soldes sont :
      | exercice | dotation comptable | dotation fiscale | mouvement dérogatoire | solde dérogatoire |
      | 2026     | 240 000            | 400 000          | +160 000              | 160 000           |
      | 2027     | 240 000            | 400 000          | +160 000              | 320 000           |
      | 2028     | 240 000            | 400 000          | +160 000              | 480 000           |
      | 2029     | 240 000            | 0                | -240 000              | 240 000           |
      | 2030     | 240 000            | 0                | -240 000              | 0                 |

  Scénario: Calcul mensuel
    Quand les traitements définitifs de janvier 2026 sont validés pour les deux plans
    Alors la dotation comptable est de 20 000 XOF, la dotation fiscale de 33 333 XOF
    Et une dotation dérogatoire de 13 333 XOF est comptabilisée

  Scénario: Reprise limitée au solde existant
    Étant donné un bien au solde dérogatoire de 50 000 XOF
    Quand l'exercice présente une dotation comptable de 240 000 XOF et une dotation fiscale de 100 000 XOF
    Alors une reprise dérogatoire de 50 000 XOF est comptabilisée
    Et le rapport signale un écart non comptabilisé de 90 000 XOF

  Scénario: Reprise dans la limite des dotations antérieures
    Étant donné un bien au solde dérogatoire de 200 000 XOF
    Quand l'exercice présente une dotation comptable de 240 000 XOF et une dotation fiscale de 100 000 XOF
    Alors une reprise dérogatoire de 140 000 XOF est comptabilisée et le solde devient 60 000 XOF

  Scénario: Reprise totale à la sortie
    Étant donné le bien cédé le 15/12/2027, ses dotations des deux plans étant passées jusqu'à la date de sortie
    Et un solde dérogatoire de 320 000 XOF à cette date
    Quand la sortie est exécutée et validée
    Alors une reprise dérogatoire de 320 000 XOF est comptabilisée et le solde devient 0

  Scénario: Comptes dérogatoires non renseignés
    Étant donné l'événement "DOTATION_DEROGATOIRE" incomplet dans le schéma comptable de "ENT02"
    Quand le traitement définitif du plan fiscal de "ENT02" est simulé
    Alors les biens concernés sont en anomalie bloquante avec le code "SCHEMA_COMPTABLE_INCOMPLET"

  Scénario: Plan fiscal traité avant le plan comptable
    Étant donné aucun traitement définitif du plan comptable pour "2026-11"
    Quand "Ouédraogo" soumet le traitement définitif du plan fiscal pour "2026-11"
    Alors la soumission est refusée avec le message « Traitez d'abord le plan comptable de la période »
```

### Interface
- Onglet « Dérogatoires » de la fiche bien : tableau par exercice (dotations comptable et fiscale, mouvement, solde).
- Écran « Dérogatoires de l'exercice » : liste par bien et totaux par compte, export.
- Mobile : consultation seule sur smartphone.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Consulter | `DIRECTEUR_FINANCIER`, `COMPTABLE`, `AUDITEUR`, `DIRECTEUR_PATRIMOINE` | Entités du périmètre |
| Déclencher (via le traitement du plan fiscal) et valider | Selon US-053 | Entités du périmètre |

### Impacts
- Données : `mouvement_derogatoire` (bien, période, montant, solde, traitement ou sortie source).
- API : `GET /amortissements-derogatoires?exercice=&bienId=`, `GET /biens/{id}/derogatoires`.
- Comptabilité : écritures `DOTATION_DEROGATOIRE` et `REPRISE_DEROGATOIRE` selon le schéma (comptes à renseigner par la DAF).
- Notifications : aucune propre (rapport du traitement).

### Definition of Ready
- [x] Critères d'acceptation testables (calculs vérifiés)
- [x] Règles de gestion validées (RG-CPT-04, Q-08 ; méthode cumulative décidée par la MOE, Q-62)
- [x] Maquette non nécessaire
- [x] Dépendances identifiées : US-051, US-053, US-056, US-082

---

## Synthèse de l'état de préparation

| Story | État | Commentaire |
|-------|------|-------------|
| US-050 | Prête | Règles d'exercice décidées par la MOE |
| US-051 | Prête | Q-04 et Q-05 tranchées (paramétrables, aucune valeur livrée) ; définition opératoire des conventions et grain des lignes : Q-61, Q-62 (hypothèses MOE) |
| US-052 | Prête | Q-03 et Q-04 tranchées ; les trois conventions sont testées |
| US-053 | Prête | Q-63 (définitif sur périodes clôturées, exclusion des biens en anomalie), Q-64 (analytique) |
| US-054 | Prête | Q-65 (réévaluation, plafond de reprise, rattrapage) ; périmètre de saisie du gestionnaire arbitré |
| US-055 | Prête | Q-66 (enregistrement et contrepartie) |
| US-056 | Prête | Aucun compte livré ; comptes à renseigner par la DAF |
| US-057 | Prête | Q-16 tranchée ; format CSV par défaut et intégration tout ou rien décidés par la MOE ; à confirmer avec l'éditeur de l'ERP |
| US-058 | Prête | Réouverture confiée au circuit comptable → DAF (conséquence de Q-23) |
| US-059 | Prête | |
| US-060 | Prête | Méthode cumulative par bien (Q-62) |

## Questions ouvertes

Chaque question porte une hypothèse de la MOE appliquée dans les stories ; aucune ne bloque
le développement.

| ID | Question | Destinataire | Hypothèse / décision MOE appliquée | Stories |
|----|----------|--------------|-------------------------------------|---------|
| Q-60 | Le comptable des immobilisations dispose-t-il d'un profil distinct du directeur financier ? | DAF | Oui : profil `COMPTABLE` avec les droits C de la ligne « Amortissements et clôtures » du CDC §15, sans droit de validation ; toute validation revient à `DIRECTEUR_FINANCIER` | Toutes |
| Q-61 | Définition opératoire des conventions de prorata (bornes incluses, base 30/360, mois commencé) ; même convention pour les plans comptable et fiscal ? ; prorata de l'exercice de sortie en dégressif fiscal ? | DAF, expert-comptable | Définitions du §0.4 ; convention paramétrable par type de plan, celle du plan fiscal valant par défaut celle du plan comptable ; exercice de sortie en dégressif proratisé selon la convention du plan (à confirmer) | US-051, US-052, US-053, US-082 |
| Q-62 | Grain des lignes et méthode d'arrondi infra-annuelle ; méthode de calcul du dérogatoire | DAF, MOE | Lignes mensuelles, arrondi cumulatif dans l'exercice, solde au dernier exercice ; dérogatoire cumulatif par bien à chaque traitement ; volumétrie à réestimer (environ 12 fois l'hypothèse annuelle de la note de cadrage) | US-051, US-053, US-060 |
| Q-63 | Le traitement définitif exige-t-il la clôture préalable des périodes ? Que faire des biens en anomalie bloquante ? | DAF | Oui, clôture préalable ; exclusion confirmée par l'initiateur, visible du valideur, puis traitement complémentaire ; clôture annuelle bloquée tant qu'il reste des exclus | US-053, US-058 |
| Q-64 | Règle de ventilation analytique des dotations d'un bien transféré en cours de mois ; niveau de détail de l'export ERP | DAF | Paramètres d'entité ; valeurs proposées : centre de coût en fin de période ; export agrégé par compte, centre de coût et événement | US-053, US-057 |
| Q-65 | Présentation de la réévaluation, plafond de la reprise de dépréciation, traitement d'une correction de base après la première dotation | DAF, expert-comptable | Écart ajouté au brut, cumul conservé (autre présentation paramétrable), plan fiscal inchangé ; reprise plafonnée à la VNC hors dépréciation ; rattrapage immédiat en ligne de régularisation | US-054 |
| Q-66 | Enregistrement d'un bien ancien valorisé et contrepartie comptable | DAF | Valeur retenue = valeur d'origine, cumul 0, durée résiduelle saisie ; événement `VALORISATION_BIEN_ANCIEN` avec compte de contrepartie à renseigner par la DAF, ou déclaré « sans écriture » | US-055, US-056 |

> Les questions Q-67 à Q-69 sont posées dans `module-sortie.md`.

