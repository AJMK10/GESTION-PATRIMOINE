# Spécifications — Module Patrimoine et acquisition (US-020 à US-031)

| Champ | Valeur |
|-------|--------|
| Phase | 3 — Spécifications fonctionnelles |
| Modules | `acquisition`, `patrimoine` |
| Lot | L1 |
| Version / date | 0.1 — 30/11/2026 |
| Statut | Rédigé — en attente de validation |
| Entrées | Registre des décisions v1.0 ; note de cadrage v1.0 ; glossaire, modèle du domaine, règles de gestion v1.0 ; CDC Partie II (F-BIEN, F-ACQ, §15) ; dossier d'architecture v1.0 |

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
| Mobile | Ordinateur et tablette : toutes les fonctions. Smartphone : consultation, **plus** trois exceptions utiles sur le terrain — confirmation d'étiquetage par scan (US-023), recherche par scan de QR (US-027), prise de photo d'un bien (US-026). La saisie d'une pièce d'entrée n'est pas proposée sur smartphone (décision MOE) |
| Pièce en cours de validation | Bandeau « En validation — étape <n> : <valideur> » ; le formulaire est en lecture seule ; seul l'initiateur peut la retirer (retour au statut Annulée sans numéro) tant qu'aucune étape n'est approuvée |
| Pièce validée | Lecture seule, numéro définitif affiché, PDF téléchargeable avec QR d'authenticité (EF-WKF-04) ; aucune action « Modifier » (RG-T04) |
| Suppression | Une pièce au statut Brouillon peut être abandonnée par son auteur (statut Annulée, tracé) ; une pièce validée ne l'est jamais (RG-T02, code `SUPPRESSION_INTERDITE`) |

### 0.2 Permissions par défaut (CDC §15, lignes « Réception et entrée » et « Fiche bien »)

| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Consulter les pièces d'entrée et les fiches biens | `GESTIONNAIRE_PATRIMOINE`, `DIRECTEUR_PATRIMOINE`, `DIRECTEUR_FINANCIER`, `AUDITEUR` ; fiche bien également `RESPONSABLE_MAINTENANCE`, `AGENT_INVENTAIRE`, `CHEF_SERVICE`, `DIRECTION`, `ADMIN_SYSTEME` (lecture, CDC §15) | Entités et sites du périmètre |
| Consulter ses propres biens | `DETENTEUR` (via le portail, US-047) | Biens dont il est détenteur |
| Créer / modifier (saisie) | `GESTIONNAIRE_PATRIMOINE` ; `GESTIONNAIRE_PARC_AUTO` pour les biens de type véhicule (fiche bien uniquement) | Entités et sites du périmètre |
| Valider une pièce d'entrée | `DIRECTEUR_PATRIMOINE` ; `DIRECTEUR_FINANCIER` en plus pour la **valeur** des entrées hors achat, des immobilisations en cours et des opérations à impact sur les plans (voir chaque story) | Entités du périmètre, dans la limite du seuil de montant du profil (Q-32 : montant de référence = VNC, ou valeur d'origine si le bien n'est pas encore amorti) |
| Administrer techniquement | `ADMIN_SYSTEME` : aucun droit d'écriture métier (Q-23) | — |

**Séparation des tâches (RG-DRT-01, Q-09)** : non désactivable. Pour toute pièce de ce
module, aucun valideur d'une étape ne peut être l'initiateur de la pièce, y compris au
titre d'une délégation. Le refus renvoie le code `SEPARATION_DES_TACHES`.

### 0.3 Cycle de vie des pièces d'entrée (`PieceEntree`)

Brouillon → Soumise → En validation → **Validée** ; ou Rejetée (motif obligatoire) ; ou
Annulée (abandon d'un brouillon ou retrait avant toute approbation). L'action « Renvoyer
pour correction » d'un valideur (F-WKF-01) ramène la pièce au statut Brouillon.

- **Numérotation (RG-T07)** : le numéro définitif est attribué dans la transaction de
  validation (dossier d'architecture §6.2) ; un brouillon porte un identifiant provisoire ;
  un échec de validation ne consomme aucun numéro. Il en va de même des codes biens
  générés (RG-ADM-04, séquence du masque US-018).
- **Statut des biens** : seuls les effets d'une pièce validée modifient le statut d'un bien
  (RG-CYC-01) ; toute autre transition que celles du `modele-domaine.md` §2.1 renvoie
  `BIEN_TRANSITION_INTERDITE`.
- **Période** : la date comptable d'une pièce à impact comptable doit appartenir à une
  période ouverte (RG-T06, code `PERIODE_CLOTUREE`).

### 0.4 Types de pièces et préfixes de numérotation (décision MOE)

| Type de pièce (`typePiece`) | Préfixe | Story |
|-----------------------------|---------|-------|
| `PV_RECEPTION` | `PVR` (CDC RG-T07) | US-021 |
| `ORDRE_ENTREE` (généré à toute entrée validée, RG-ACQ-03) | `OEN` | US-021, US-022 |
| `PV_ACCEPTATION_DON`, `ACTE_APPORT`, `FICHE_PRODUCTION`, `BORDEREAU_TRANSFERT_ENTRANT`, `CONTRAT_CREDIT_BAIL`, `CONVENTION_MISE_A_DISPOSITION`, `PV_REGULARISATION` | `PEN` (pièce d'entrée hors achat, une séquence commune) | US-022 |
| `DECOMPTE_IMMOBILISATION_EN_COURS` | `DIC` | US-024 |
| `PV_MISE_EN_SERVICE_IEC` | `PMS` | US-024 |
| `PIECE_DECOMPOSITION` | `DCP` | US-025 |
| `PIECE_ECLATEMENT` | `ECL` | US-030 |
| `RAPPORT_REPRISE` | `REP` | US-031 |

Format : `<PREFIXE>-<code entité>-<exercice>-<séquence sur 6 chiffres>`, ex.
`PVR-ENT01-2026-000125`.

### 0.5 Conventions d'API

- Préfixe `/api/v1` ; ressources en français, `kebab-case`, au pluriel ; JSON en
  `camelCase` ; montants en chaînes décimales avec la devise (D-10).
- Actions métier en sous-ressources `POST` (jamais de `PATCH` de statut) :
  `POST /pieces-entree/{id}/soumission|validation|rejet|renvoi|annulation`.
- En-tête `Idempotency-Key` **obligatoire** sur tout `POST` créant une pièce
  (`/pieces-entree`, `/immobilisations-en-cours/{id}/decomptes`, `/biens/{id}/eclatements`,
  `/biens/{id}/decompositions`, `/reprises`…).
- Verrouillage optimiste `ETag` / `If-Match` sur les `PATCH` et les validations (`409` en
  cas de conflit) ; erreurs RFC 9457 avec `code` et `regle` ; `404` pour une ressource
  hors périmètre (RG-T01) ; traitements longs en `202` + `/taches-asynchrones/{id}`.

### 0.6 Comptabilité : principes communs

- **Aucun compte, seuil ou coefficient n'est codé en dur** : les écritures sont produites
  par le schéma comptable paramétré par catégorie et par événement (RG-CPT-09, US-056).
  Les comptes cités par le CDC (classe 2, 481…) ne sont que des exemples.
- **Écriture d'acquisition générée à la validation du PV de réception ou de la pièce
  d'entrée** (décision Q-38), pour la valeur d'origine, et pour les seuls biens de nature
  `IMMOBILISATION` dont le mode d'entrée est inscrit à l'actif.
- Codes d'événement comptable utilisés par ce module (décision MOE ; comptes définis en
  US-056) : `ACQUISITION`, `ENTREE_DON`, `ENTREE_APPORT`, `PRODUCTION_IMMOBILISEE`,
  `ENTREE_TRANSFERT`, `ENTREE_REGULARISATION`, `COUT_IMMOBILISATION_EN_COURS`,
  `MISE_EN_SERVICE_IEC`, `CORRECTION_ACQUISITION`. Un événement sans compte paramétré
  bloque la validation de la pièce avec le code `SCHEMA_COMPTABLE_INCOMPLET`.
- Les montants des exemples Gherkin sont des **valeurs de test**, pas des règles.

---

## US-020 — Saisir ou importer une commande / un marché

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-ACQ-02 (F-ACQ-02) ; EF-REF-07 (import) ; ENF-INT-04 en L2 (récupération automatique depuis l'ERP achats, Q-16) |
| Module | acquisition |
| Priorité | Must |
| Lot | L1 (saisie et import de fichier) ; interface ERP achats en L2 |

### Récit
**En tant que** gestionnaire patrimoine (Kouassi),
**je veux** enregistrer ou importer la commande, le marché ou le contrat d'origine avec ses lignes,
**afin de** rattacher chaque réception à son engagement d'achat et d'empêcher toute réception au-delà de la quantité commandée.

### Règles de gestion appliquées
- RG-ACQ-02 : la quantité commandée de chaque ligne est le plafond des réceptions (contrôle en US-021).
- RG-T05 : montants dans la devise de la commande ; décimales selon la devise.
- RG-T09 : import en masse avec aperçu, confirmation et rapport (mécanisme de US-019).
- RG-T10 : type d'engagement (commande, marché, contrat) issu d'un référentiel secondaire.
- RG-T02, RG-T03 : pas de suppression d'une commande réceptionnée ; modifications tracées.
- Règles de l'écran (décisions MOE) :
  - le numéro de commande est unique par entité et par fournisseur ;
  - la commande est un **engagement de référence** : elle n'a ni circuit de validation ni impact comptable dans le SIGP (sa validation relève du processus achats) ;
  - tant qu'aucune réception n'est validée, tout est modifiable ; ensuite on peut seulement ajouter une ligne, augmenter une quantité, ou **solder** le reliquat d'une ligne avec motif ; réduire une quantité sous la quantité déjà acceptée est refusé ;
  - le statut est calculé : Ouverte, Partiellement réceptionnée, Réceptionnée, Soldée (reliquat clos), Annulée (uniquement si aucune réception) ;
  - aucun taux de change n'est figé à la commande : le taux est retenu à la réception, à la date de facture (Q-24, US-021) ;
  - à l'import, une ligne du fichier = une ligne de commande ; les lignes sont regroupées par numéro de commande ; fournisseur et catégorie sont désignés par leur code.

### Champs

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Type d'engagement | Liste (référentiel) | O | Commande, marché, contrat |
| N° de commande / marché | Texte (40) | O | Unique par entité et fournisseur |
| Date | Date | O | |
| Fournisseur | Lien `Fournisseur` | O | Actif (US-014) |
| Devise | Liste | O | Devises actives de l'entité ; défaut : devise de tenue |
| Centre de coût / projet | Lien | F | Imputation reprise par défaut sur les biens reçus |
| Source de financement | Liste (référentiel) | F | Reprise par défaut sur les biens reçus |
| Lignes : désignation | Texte (150) | O | |
| Lignes : catégorie | Lien `Categorie` | O | Catégorie active, paramètres comptables validés |
| Lignes : quantité commandée | Décimal > 0 | O | Entier si la catégorie est gérée à l'unité |
| Lignes : prix unitaire HT | Montant | O | ≥ 0, devise de la commande |
| Lignes : quantité acceptée / reliquat | Décimal | C | Mis à jour par les PV de réception validés |
| Statut | Liste | C | Voir règles de l'écran |
| Pièces jointes | Fichiers | F | Bon de commande, marché signé (US-026) |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Commandes et marchés

  Scénario: Saisie d'une commande
    Étant donné le fournisseur "BUREAU-PLUS" et la catégorie "PORT" actifs dans l'entité "ENT01"
    Quand "Kouassi" saisit la commande "BC-2026-0310" du 02/11/2026 avec une ligne
      de 10 ordinateurs portables à 650 000 XOF HT l'unité (valeurs de test)
    Alors la commande est enregistrée au statut "Ouverte"
    Et le reliquat de la ligne est de 10 unités

  Scénario: Numéro en double chez le même fournisseur
    Étant donné la commande "BC-2026-0310" du fournisseur "BUREAU-PLUS" dans "ENT01"
    Quand "Kouassi" saisit une autre commande "BC-2026-0310" pour "BUREAU-PLUS"
    Alors l'enregistrement est refusé avec le message « Cette commande existe déjà pour ce fournisseur »

  Scénario: Réduction de quantité sous la quantité déjà acceptée
    Étant donné la ligne de 10 ordinateurs dont 8 déjà acceptés par un PV validé
    Quand "Kouassi" ramène la quantité commandée à 6
    Alors la modification est refusée avec le message « La quantité ne peut être inférieure à la quantité déjà reçue (8) »

  Scénario: Solde du reliquat
    Étant donné la ligne de 10 ordinateurs dont 8 acceptés
    Quand "Kouassi" solde le reliquat avec le motif "Fin de marché"
    Alors la ligne est soldée et plus aucune réception n'est acceptée sur elle
    Et la commande passe au statut "Soldée"

  Scénario: Import de commandes avec rejets
    Étant donné un fichier de 300 lignes de commande dont 4 désignent une catégorie inconnue
    Quand "Kouassi" lance le contrôle à blanc
    Alors aucune commande n'est créée
    Et le rapport indique 296 lignes valides et 4 rejets avec la ligne, la colonne et le motif

  Scénario: Catégorie sans paramètres comptables validés
    Étant donné la catégorie "SERV" dont les paramètres comptables sont en attente de validation
    Quand "Kouassi" l'utilise sur une ligne de commande
    Alors la ligne est refusée avec le code "CATEGORIE_NON_UTILISABLE"
```

### Interface
- Liste des commandes (filtres : fournisseur, statut, période, catégorie, avec reliquat) ; fiche commande à onglets Lignes, Réceptions (PV liés et quantités), Documents, Historique.
- Bouton « Réceptionner » sur la fiche (ouvre US-021 préremplie) ; bouton « Importer » (assistant de US-019, type « Commandes »).
- État vide : « Aucune commande enregistrée » + boutons « Saisir une commande » et « Importer ».

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Consulter | `GESTIONNAIRE_PATRIMOINE`, `DIRECTEUR_PATRIMOINE`, `DIRECTEUR_FINANCIER`, `AUDITEUR` | Entités du périmètre |
| Créer, modifier, solder, annuler, importer | `GESTIONNAIRE_PATRIMOINE` | Entités du périmètre |

### Impacts
- Données : `commande`, `ligne_commande` (quantité commandée, acceptée, soldée).
- API : `GET/POST /commandes`, `GET/PATCH /commandes/{id}` (`If-Match`), `POST /commandes/{id}/lignes`, `POST /commandes/{id}/lignes/{ligneId}/solde`, `POST /commandes/{id}/annulation` ; import : `POST /imports` (type `COMMANDE`) → `202` + `/taches-asynchrones/{id}`.
- Comptabilité : aucun (l'écriture naît de la réception, Q-38).
- Notifications : aucune.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (CDC F-ACQ-02 ; règles d'écran décidées par la MOE, ci-dessus)
- [x] Maquette non nécessaire
- [x] Dépendances identifiées : US-012 (catégories), US-014 (fournisseurs), US-016 (devises), US-019 (mécanisme d'import), US-026 (documents)

---

## US-021 — Réceptionner une commande et établir le PV de réception

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-ACQ-03 (F-ACQ-03), EF-ACQ-04 (génération des codes), EF-ACQ-05 (mode Achat), EF-CPT-05 (écriture d'acquisition) |
| Module | acquisition |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant que** gestionnaire patrimoine (Kouassi), avec validation du directeur du patrimoine (Traoré),
**je veux** enregistrer une réception totale ou partielle avec contrôle quantitatif et qualitatif, et faire valider le PV,
**afin que** les fiches biens soient créées automatiquement, codifiées et inscrites en comptabilité dès la validation.

### Règles de gestion appliquées
- RG-ACQ-02 : quantité reçue cumulée ≤ quantité commandée (code `RECEPTION_SUPERIEURE_A_COMMANDE`).
- RG-ACQ-03 : la validation du PV crée les fiches au statut `RECEPTIONNE`, une par unité ou un lot selon la gestion de la catégorie (transition T01).
- RG-BIEN-01 : nature calculée (valeur d'origine ≥ seuil de la catégorie **et** durée d'utilité > 12 mois → `IMMOBILISATION`, sinon `FAIBLE_VALEUR`) ; seuils saisis par la DAF (Q-21), aucun seuil livré.
- RG-BIEN-07 : n° de série en double dans la catégorie → blocage (`DOUBLON_NUMERO_SERIE`) ; même libellé + fournisseur + n° de facture → avertissement confirmable.
- RG-ADM-04 : code bien généré selon le masque en vigueur, unique, jamais réattribué.
- RG-T05 / Q-24 : facture en devise convertie au taux proposé (dernier taux connu à la date de facture), modifiable, **copié dans la pièce**.
- RG-T06, RG-T07, RG-T04, RG-DRT-01 (§0.3).
- Q-38 : écriture d'acquisition générée à la validation du PV (§0.6).
- Q-12 : pas de passage direct en service ; l'interface enchaîne réception → étiquetage (US-023) → affectation (US-040).
- Règles de l'écran (décisions MOE) :
  - le contrôle RG-ACQ-02 porte sur la **quantité acceptée** (conforme) : les unités non conformes refusées ne consomment pas la ligne, ce qui permet leur remplacement par une livraison ultérieure ;
  - seules les unités **conformes** donnent lieu à une fiche bien ; les non-conformes sont décrites (quantité, motif) et restent hors patrimoine ;
  - un PV **sans commande** est admis (achat direct) : fournisseur et n° de facture deviennent obligatoires, RG-ACQ-02 est sans objet ;
  - `dateAcquisition` = date de réception par défaut, modifiable, jamais postérieure à la date du PV ;
  - valeur d'origine = valeur d'acquisition HT + frais accessoires (CDC F-BIEN-03) ; la TVA est saisie à titre informatif et n'entre pas dans la valeur d'origine (voir Q-51) ;
  - des frais accessoires communs (transport, douane) sont répartis entre lignes **au prorata de la valeur HT** par défaut, répartition modifiable avant soumission ; l'écart d'arrondi est porté par la dernière ligne (décision MOE, À CONFIRMER DAF) ;
  - le local de réception (magasin) est obligatoire : il devient la localisation des biens créés ;
  - la commission de réception (membres, signatures) est **facultative** pour une entité privée et paramétrée dans le circuit (US-090) ;
  - pour une catégorie gérée en lot, la nature est calculée sur la valeur d'origine de la fiche, conformément à la lettre de RG-BIEN-01 (voir Q-49) ;
  - un rejet est définitif (pièce conservée au statut Rejetée) ; « Renvoyer pour correction » ramène la pièce en brouillon ;
  - l'annulation d'un PV de réception validé (réception saisie par erreur, retour fournisseur) **n'est pas couverte en L1** : elle suppose une sortie technique de biens `RECEPTIONNE` / `EN_STOCK` absente du modèle du domaine (Q-47). Les corrections de données passent par US-029.

### Champs

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| N° de PV | Texte | C | `PVR-…` attribué à la validation (RG-T07) |
| Commande | Lien `Commande` | F | Ouverte ou partiellement réceptionnée |
| Fournisseur | Lien | O | Repris de la commande |
| N° et date de facture | Texte / date | F (O sans commande) | La date de facture détermine le taux proposé |
| Date de réception | Date | O | ≤ date du jour ; période ouverte (RG-T06) |
| Date d'acquisition | Date | O | Défaut : date de réception |
| Local de réception | Lien `Localisation` (local) | O | Magasin ou local de stockage actif |
| Devise / taux de change | Liste / décimal | C | Taux proposé modifiable, copié dans la pièce |
| Membres de la commission | Liens agents | F | Selon circuit |
| Ligne : ligne de commande | Lien | C | |
| Ligne : catégorie, libellé | Lien / texte (150) | O | Catégorie active ; libellé repris de la désignation |
| Ligne : quantité reçue / conforme / non conforme | Décimal | O / O / C | Non conforme = reçue − conforme ; motif O si > 0 |
| Ligne : prix unitaire HT, TVA | Montant | O / F | |
| Ligne : frais accessoires | Montant | F | Saisis ou répartis |
| Ligne : valeur d'origine | Montant | C | HT + frais, en devise de tenue |
| Ligne : marque, modèle | Liens | F | Modèle restreint à la catégorie (US-014) |
| Ligne : n° de série (par unité) | Texte | F | Saisie en masse par scan successif ; unicité RG-BIEN-07 |
| Ligne : garantie (date de fin, conditions) | Date / texte | F | US-015 |
| Ligne : source de financement, centre de coût, projet | Listes | F | Repris de la commande |
| Ligne : durée d'utilité | Entier (mois) | C | Celle de la catégorie, surchargeable (Q-21) |
| Ligne : attributs dynamiques | Selon catégorie | Selon définition | US-013 |
| Ligne : nature | Liste | C | RG-BIEN-01, affichée avant soumission |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Réception et PV de réception

  Contexte:
    Étant donné l'entité "ENT01" tenue en XOF, l'exercice 2026 ouvert
    Et la catégorie "PORT" gérée à l'unité, de seuil 300 000 XOF et de durée 36 mois (valeurs de test)
    Et le masque "{ENTITE}-{CATEGORIE}-{ANNEE}-{SEQ:6}" dont le dernier code est "ENT01-PORT-2026-000041"
    Et la commande "BC-2026-0310" de 10 ordinateurs à 650 000 XOF HT (valeurs de test)

  Scénario: Réception partielle validée
    Quand "Kouassi" établit un PV de 5 ordinateurs conformes reçus le 20/11/2026 au local "MAG-01"
    Et le soumet
    Et que "Traoré" le valide
    Alors le PV reçoit le numéro "PVR-ENT01-2026-000125" si le dernier numéro était "PVR-ENT01-2026-000124"
    Et 5 fiches biens sont créées au statut "Réceptionné", codes "ENT01-PORT-2026-000042" à "ENT01-PORT-2026-000046"
    Et chaque fiche a une valeur d'origine de 650 000 XOF, la nature "IMMOBILISATION" et la localisation "MAG-01"
    Et un ordre d'entrée "OEN-ENT01-2026-…" est généré
    Et une écriture d'acquisition de 3 250 000 XOF est générée selon le schéma comptable de "PORT" pour l'événement "ACQUISITION"
    Et la commande passe au statut "Partiellement réceptionnée" avec un reliquat de 5

  Scénario: Réception excédentaire refusée
    Étant donné 8 ordinateurs déjà acceptés sur la ligne de 10
    Quand "Kouassi" saisit une réception de 3 ordinateurs conformes
    Alors la saisie est refusée avec le code "RECEPTION_SUPERIEURE_A_COMMANDE"

  Scénario: Unités non conformes
    Quand "Kouassi" saisit 5 ordinateurs reçus dont 1 non conforme avec le motif "Écran fissuré"
    Et que le PV est validé
    Alors 4 fiches biens sont créées
    Et le reliquat de la ligne reste de 6 unités

  Scénario: Catégorie gérée en lot
    Étant donné la catégorie "CHAIS" gérée en lot et une ligne de 50 chaises à 25 000 XOF HT (valeurs de test)
    Quand le PV est validé
    Alors une seule fiche est créée avec la quantité 50 et une valeur d'origine de 1 250 000 XOF

  Scénario: Bien de faible valeur
    Étant donné la catégorie "SOUR" de seuil 100 000 XOF (valeur de test)
    Quand un PV de 20 souris à 8 000 XOF HT est validé
    Alors les 20 fiches ont la nature "FAIBLE_VALEUR"
    Et aucune écriture d'acquisition d'immobilisation n'est générée pour elles

  Scénario: Facture en devise
    Étant donné une facture de 1 000,00 EUR datée du 15/11/2026 et le taux EUR→XOF 655,957
    Quand "Kouassi" saisit la ligne correspondante
    Alors le taux 655,957 est proposé et modifiable
    Et après validation la valeur d'origine est 655 957 XOF, avec la devise, le montant et le taux d'origine conservés

  Scénario: Numéro de série déjà connu
    Étant donné un bien de la catégorie "PORT" de n° de série "SN123"
    Quand "Kouassi" saisit une ligne de "PORT" avec le n° de série "SN123"
    Alors la ligne est bloquée avec le code "DOUBLON_NUMERO_SERIE"

  Scénario: Doublon probable par facture
    Étant donné un bien "Ordinateur portable" du fournisseur "BUREAU-PLUS" sur la facture "F-889"
    Quand "Kouassi" soumet un PV contenant le même libellé, le même fournisseur et la même facture
    Alors l'avertissement « Doublon probable : ENT01-PORT-2026-000042 » est affiché
    Et "Kouassi" peut confirmer la soumission

  Scénario: L'initiateur ne peut pas valider
    Étant donné un PV soumis par "Kouassi", qui possède aussi le droit de valider les réceptions
    Quand "Kouassi" tente de le valider
    Alors la validation est refusée avec le code "SEPARATION_DES_TACHES"

  Scénario: Pas de trou de numérotation
    Étant donné que la validation d'un PV échoue sur une erreur technique et est annulée
    Quand un autre PV est ensuite validé
    Alors il reçoit le numéro qui suit immédiatement le dernier PV validé
    Et aucun code bien n'a été consommé par la validation échouée

  Scénario: Période clôturée
    Étant donné la période "octobre 2026" clôturée
    Quand "Kouassi" saisit une réception datée du 28/10/2026
    Alors la saisie est refusée avec le code "PERIODE_CLOTUREE"

  Scénario: Schéma comptable incomplet
    Étant donné la catégorie "PORT" sans compte paramétré pour l'événement "ACQUISITION"
    Quand "Traoré" valide un PV de biens "PORT" de nature "IMMOBILISATION"
    Alors la validation est refusée avec le code "SCHEMA_COMPTABLE_INCOMPLET"
    Et aucune fiche n'est créée

  Scénario: Parcours enchaîné après validation
    Quand "Traoré" valide le PV
    Alors "Kouassi" reçoit une notification avec le lien « Imprimer les étiquettes des 5 biens »
```

### Interface
- Assistant « Réception » en 3 étapes : choix de la commande (ou « sans commande ») → saisie des lignes (quantités, contrôle qualitatif, n° de série par scan successif dans une grille, frais) → récapitulatif (nature calculée, valeur d'origine par ligne, avertissements de doublon) puis « Soumettre ».
- Fiche PV : onglets Lignes, Biens créés (après validation), Documents (facture, bon de livraison), Circuit (étapes et signatures), Historique.
- PDF du PV généré depuis le modèle (US-093), numéroté, avec QR d'authenticité ; signature simple des valideurs (Q-18).
- Mobile : saisie des n° de série par scan possible sur tablette ; pas de saisie de PV sur smartphone (§0.1).

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Consulter | Rôles du §0.2 | Entités du périmètre |
| Créer, modifier un brouillon, soumettre | `GESTIONNAIRE_PATRIMOINE` | Entités et sites du périmètre |
| Valider, rejeter, renvoyer | `DIRECTEUR_PATRIMOINE` (≠ initiateur), dans la limite de son seuil ; membres de commission s'ils sont prévus au circuit | Entités du périmètre |

### Impacts
- Données : `piece_entree`, `ligne_piece_entree`, `bien` (créés à la validation), `sequence_numerotation`, lien `ligne_commande`.
- API : `POST /pieces-entree` (`typePiece = PV_RECEPTION`, `Idempotency-Key`), `PATCH /pieces-entree/{id}` (brouillon, `If-Match`), `POST /pieces-entree/{id}/soumission|validation|rejet|renvoi|annulation`, `GET /pieces-entree/{id}/document` (PDF) ; événement `BienReceptionne`.
- Comptabilité : écriture d'acquisition par bien de nature `IMMOBILISATION` à la validation (Q-38), événement `ACQUISITION`, montant = valeur d'origine en devise de tenue, analytique = centre de coût de la ligne ; comptes issus du schéma comptable (US-056) ; export vers l'ERP (US-057).
- Notifications : tâche de validation au valideur ; validation / rejet à l'initiateur ; lien vers l'impression des étiquettes.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (CDC F-ACQ-03, Q-12, Q-21, Q-24, Q-38 ; règles d'écran décidées par la MOE)
- [x] Maquette non nécessaire (assistant décrit)
- [x] Dépendances identifiées : US-020, US-012 (seuils et durées), US-016 (taux), US-018 (masque), US-056 (schéma comptable), US-090 / US-091 (circuit), US-093 (modèle de PV), US-094 (signature) ; point ouvert non bloquant : Q-47 (annulation d'un PV validé, hors L1), Q-49, Q-51

---

## US-022 — Enregistrer une entrée hors achat

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-ACQ-05 (F-ACQ-05) |
| Module | acquisition |
| Priorité | Must |
| Lot | L1 (crédit-bail au bilan : voir Q-50 ; EF-ENT-03 en L2) |

### Récit
**En tant que** gestionnaire patrimoine (Kouassi),
**je veux** enregistrer un bien entré par don, legs, apport, production immobilisée, transfert entrant, crédit-bail, mise à disposition ou régularisation d'inventaire, avec la pièce propre à chaque mode,
**afin que** tout bien détenu soit inscrit au patrimoine avec une valeur et une justification conformes à son mode d'entrée.

### Règles de gestion appliquées
- RG-ACQ-03 : la validation de la pièce crée les fiches au statut `RECEPTIONNE` (T01), une par unité ou un lot.
- RG-BIEN-01, RG-BIEN-07, RG-ADM-04, RG-T06, RG-T07, RG-DRT-01 : comme en US-021.
- Q-38 : écriture générée à la validation de la pièce d'entrée, pour les modes inscrits à l'actif.
- Q-36 : le transfert entrant depuis une autre entité du groupe reprend valeur brute et cumul des amortissements, avec lien `bienOrigineId` vers la fiche du cédant.
- F-ACQ-05 : pièce et règle de valeur propres à chaque mode (tableau ci-dessous).
- RG-T10 : la liste des modes est un référentiel à valeurs système (US-016) ; `REPRISE_INITIALE` n'est utilisable que par US-031.
- Règles de l'écran (décisions MOE) :
  - toute entrée dont la valeur est **estimée ou reprise** (don, legs, apport, production, transfert entrant, régularisation) est validée en deux étapes : directeur du patrimoine (réalité de l'entrée) puis directeur financier (valeur), conformément au CDC §15 « Régularisation d'écarts : V (valeur) » ;
  - la méthode d'estimation (valeur vénale, dire d'expert, coût de remplacement, acte) et sa pièce justificative sont obligatoires pour une valeur estimée ;
  - une **mise à disposition** crée une fiche suivie physiquement, sans plan d'amortissement ni écriture (non inscrite à l'actif) ; ce traitement découle du `modeEntree` ;
  - le **crédit-bail** reste indisponible tant que l'entité n'a pas de traitement comptable validé par la DAF (Q-50) ; aucune valeur par défaut n'est livrée ;
  - un transfert entrant issu d'un bordereau inter-entités du SIGP (US-041) est créé automatiquement en brouillon chez le receveur ; un transfert depuis une entité hors SIGP est saisi manuellement avec le bordereau du cédant en pièce jointe ;
  - une régularisation d'inventaire est créée en brouillon par la décision sur un écart « excédentaire » ou une fiche provisoire (US-078, US-074) ; elle peut aussi être saisie directement.

| Mode (`modeEntree`) | Pièce (`typePiece`) | Valeur d'origine | Inscrit à l'actif | Événement comptable | Validation |
|---------------------|---------------------|------------------|:-----------------:|---------------------|------------|
| `DON`, `LEGS` | `PV_ACCEPTATION_DON` | Valeur estimée (valeur vénale) | Oui si `IMMOBILISATION` | `ENTREE_DON` (contrepartie subvention / dotation selon schéma) | DPAT puis DAF |
| `APPORT` | `ACTE_APPORT` | Valeur d'apport figurant à l'acte | Oui si `IMMOBILISATION` | `ENTREE_APPORT` | DPAT puis DAF |
| `PRODUCTION_IMMOBILISEE` | `FICHE_PRODUCTION` | Coût de production cumulé (production étalée : US-024) | Oui si `IMMOBILISATION` | `PRODUCTION_IMMOBILISEE` | DPAT puis DAF |
| `TRANSFERT_ENTRANT` | `BORDEREAU_TRANSFERT_ENTRANT` | Valeur brute et cumul des amortissements repris du cédant | Oui si `IMMOBILISATION` | `ENTREE_TRANSFERT` (écritures de liaison, US-041) | DPAT receveur puis DAF receveur |
| `CREDIT_BAIL` | `CONTRAT_CREDIT_BAIL` | Selon le traitement comptable paramétré (Q-50) | Selon paramètre | Selon paramètre | DPAT puis DAF |
| `MISE_A_DISPOSITION` | `CONVENTION_MISE_A_DISPOSITION` | Valeur indicative facultative | Non | Aucun | DPAT |
| `REGULARISATION_INVENTAIRE` | `PV_REGULARISATION` | Valeur estimée | Oui si `IMMOBILISATION` | `ENTREE_REGULARISATION` | DPAT puis DAF |

### Champs

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Mode d'entrée | Liste (valeurs système) | O | Détermine la pièce, les champs et le circuit |
| Date d'entrée (= `dateAcquisition`) | Date | O | Période ouverte |
| Tiers (donateur, apporteur, entité cédante, bailleur, administration prêteuse) | Lien `Fournisseur` ou entité | O sauf production et régularisation | |
| Références de l'acte (n°, date) | Texte / date | O sauf régularisation | Acte de don, acte d'apport, contrat, convention, bordereau |
| Méthode d'estimation | Liste (référentiel) | O si valeur estimée | Valeur vénale, dire d'expert, coût de remplacement, acte |
| Bien d'origine (`bienOrigineId`) | Lien bien | C | Transfert entrant interne au SIGP |
| Cumul des amortissements repris, par plan | Montant | O si transfert entrant | ≤ valeur d'origine |
| Durée restante, par plan | Entier (mois) | O si transfert entrant | |
| Écart d'inventaire d'origine | Lien | C | Régularisation issue de l'inventaire |
| Lignes : catégorie, libellé, quantité, valeur, n° de série, attributs | Comme US-021 | | |
| Local d'entrée | Lien local | O | |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Entrées hors achat

  Scénario: Don d'un véhicule
    Étant donné la catégorie "VEHSRV" de seuil 1 000 000 XOF et de durée 60 mois (valeurs de test)
    Quand "Kouassi" enregistre un PV d'acceptation de don d'un véhicule estimé à 12 000 000 XOF
      par la méthode "Valeur vénale", avec le rapport d'estimation joint
    Et que "Traoré" valide l'entrée puis que "Bamba" valide la valeur
    Alors la pièce reçoit un numéro "PEN-ENT01-2026-…"
    Et une fiche "Réceptionné" de mode d'entrée "DON" et de valeur d'origine 12 000 000 XOF est créée
    Et une écriture est générée selon le schéma comptable pour l'événement "ENTREE_DON"

  Scénario: Valeur estimée sans justificatif
    Quand "Kouassi" soumet un don sans méthode d'estimation ni pièce jointe
    Alors la soumission est refusée avec le message « Indiquez la méthode d'estimation et joignez le justificatif »

  Scénario: Mise à disposition
    Quand une convention de mise à disposition d'un groupe électrogène est validée par "Traoré"
    Alors une fiche "Réceptionné" de mode "MISE_A_DISPOSITION" est créée
    Et aucun plan d'amortissement ni aucune écriture n'est créé pour ce bien

  Scénario: Transfert entrant depuis une autre entité du groupe
    Étant donné un bordereau inter-entités de "ENT01" vers "ENT02" réceptionné, portant le bien
      "ENT01-PORT-2025-000010" de valeur brute 900 000 XOF et de cumul 300 000 XOF (valeurs de test)
    Quand la pièce de transfert entrant créée en brouillon dans "ENT02" est validée par le DPAT puis la DAF de "ENT02"
    Alors une fiche "ENT02-PORT-2026-…" est créée au statut "Réceptionné"
    Et elle reprend la valeur brute de 900 000 XOF et le cumul de 300 000 XOF
    Et elle est liée à "ENT01-PORT-2025-000010" par son bien d'origine

  Scénario: Crédit-bail sans traitement comptable validé
    Étant donné l'entité "ENT01" sans traitement comptable du crédit-bail validé par la DAF
    Quand "Kouassi" choisit le mode d'entrée "CREDIT_BAIL"
    Alors le mode est indisponible avec le message « Le traitement comptable du crédit-bail n'est pas paramétré »

  Scénario: Régularisation issue de l'inventaire
    Étant donné un écart "excédentaire" décidé en régularisation d'entrée dans la campagne "INV-2026-01"
    Quand la décision est validée
    Alors une pièce de régularisation est créée en brouillon, préremplie depuis la fiche provisoire
    Et elle est liée à l'écart d'origine

  Scénario: Reprise initiale interdite dans ce formulaire
    Quand "Kouassi" cherche le mode d'entrée "REPRISE_INITIALE" dans le formulaire d'entrée
    Alors il n'est pas proposé
```

### Interface
- Écran « Nouvelle entrée » : choix du mode (cartes illustrées), puis formulaire adapté (champs propres au mode, lignes comme US-021), récapitulatif avec circuit prévu.
- Fiche de la pièce identique à US-021 ; mention du mode et de la méthode d'estimation sur le PDF.
- Mobile : comme §0.1.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Créer, soumettre | `GESTIONNAIRE_PATRIMOINE` | Entités du périmètre |
| Valider l'entrée | `DIRECTEUR_PATRIMOINE` (≠ initiateur) | Entités du périmètre |
| Valider la valeur | `DIRECTEUR_FINANCIER` (≠ initiateur) | Entités du périmètre |

### Impacts
- Données : `piece_entree` (mode, tiers, acte, méthode d'estimation), `ligne_piece_entree`, `bien` (`modeEntree`, `bienOrigineId`), reprise de cumul transmise au module `comptabilite`.
- API : `POST /pieces-entree` (`typePiece` selon le mode, `Idempotency-Key`), mêmes actions qu'en US-021.
- Comptabilité : événements `ENTREE_DON`, `ENTREE_APPORT`, `PRODUCTION_IMMOBILISEE`, `ENTREE_TRANSFERT`, `ENTREE_REGULARISATION` (comptes US-056) ; transfert entrant : plans créés avec le cumul repris et la durée restante (US-051).
- Notifications : tâches de validation (DPAT, puis DAF).

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (CDC F-ACQ-05, Q-36, Q-38 ; règles d'écran décidées par la MOE)
- [x] Maquette non nécessaire
- [x] Dépendances identifiées : US-021 (socle commun), US-041 (transfert inter-entités), US-074 / US-078 (régularisation), US-056 (événements comptables), paramètre « traitement du crédit-bail » à créer dans US-005 / US-056 (Q-50 — seul le mode crédit-bail en dépend)

---

## US-023 — Imprimer les étiquettes et confirmer l'étiquetage par scan

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-ACQ-04 (F-ACQ-04), EF-ADM-03, ENF-DON-03 (campagne d'étiquetage initiale) |
| Module | patrimoine |
| Priorité | Must |
| Lot | L1 (code 128 et QR) ; RFID UHF en L2 (Q-14) |

### Récit
**En tant que** gestionnaire patrimoine (Kouassi),
**je veux** imprimer par lot les étiquettes des biens réceptionnés puis confirmer, par un scan, que chaque étiquette est posée sur le bon bien,
**afin que** le bien passe en stock et puisse être inventorié et affecté de façon fiable.

### Règles de gestion appliquées
- RG-ADM-04 : l'étiquette porte le code bien, unique et immuable.
- RG-ACQ-04 : l'étiquette posée confirmée par scan est une condition du passage en service.
- T02 : `RECEPTIONNE` → `EN_STOCK` à la confirmation d'étiquetage (acte technique, sans valideur).
- RG-T03 : impressions, réimpressions et confirmations tracées.
- RG-T09 : impression et confirmation en masse avec rapport.
- Règles de l'écran (décisions MOE) :
  - l'`identifiantEtiquette` encode le `codeBien` (code 128) et, pour le QR, le `codeBien` précédé de l'adresse de vérification de l'entité ; il est identique à chaque réimpression ;
  - la confirmation n'est acceptée que si le code lu correspond au bien attendu dans la liste en cours ; un code d'un autre bien renvoie `ETIQUETTE_NE_CORRESPOND_PAS` ;
  - une réimpression (étiquette abîmée ou perdue) exige un motif ; elle ne remet pas en cause la confirmation, sauf si l'utilisateur coche « étiquette remplacée », auquel cas une nouvelle confirmation est demandée ;
  - pour un bien créé par la reprise (US-031) ou une entrée déjà en service, la confirmation d'étiquetage met à jour `identifiantEtiquette` **sans changer le statut** ; elle est alors ouverte aussi à l'inventoriste (Diallo) pendant la campagne d'étiquetage initiale (ENF-DON-03) ;
  - un bien de type **incorporel** (logiciel, brevet, droit d'usage) ne peut porter d'étiquette physique : sa « confirmation d'immatriculation » est un acte du gestionnaire, sans scan, tracé, qui vaut confirmation pour RG-ACQ-04 (décision MOE, À CONFIRMER MOA — Q-48) ;
  - la saisie des n° de série en masse par scan successif est proposée dans le même écran pour les biens qui n'en ont pas encore (F-ACQ-04).

### Champs

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Sélection de biens | Liste | O | Depuis un PV, une pièce d'entrée, la liste des biens ou le panier |
| Modèle d'étiquette | Lien | O | Modèle actif d'usage « bien » (US-018) ; défaut : modèle de la catégorie |
| Imprimante cible | Liste | F | |
| Motif de réimpression | Texte | O si réimpression | |
| Code scanné | Texte | O (confirmation) | Lecture douchette ou caméra |
| N° de série scanné | Texte | F | Unicité RG-BIEN-07 |
| Statut d'étiquetage | Liste | C | Non imprimée, imprimée, confirmée |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Étiquetage

  Scénario: Impression par lot à l'issue d'une réception
    Étant donné le PV "PVR-ENT01-2026-000125" ayant créé 5 biens "Réceptionné"
    Quand "Kouassi" lance « Imprimer les étiquettes » avec le modèle "50x25 QR"
    Alors un PDF de 5 étiquettes est produit dans l'ordre des codes
    Et le statut d'étiquetage des 5 biens passe à "imprimée"

  Scénario: Confirmation par scan
    Étant donné le bien "ENT01-PORT-2026-000042" au statut "Réceptionné" dont l'étiquette est imprimée
    Quand "Kouassi" scanne l'étiquette posée sur le bien dans l'écran de confirmation du PV
    Alors l'étiquetage est confirmé
    Et le bien passe au statut "En stock"
    Et la confirmation est tracée avec l'utilisateur, l'heure serveur et le terminal

  Scénario: Mauvaise étiquette
    Étant donné la liste de confirmation du PV "PVR-ENT01-2026-000125"
    Quand "Kouassi" scanne le code "ENT01-PORT-2026-000099" qui n'appartient pas à la liste
    Alors la confirmation est refusée avec le code "ETIQUETTE_NE_CORRESPOND_PAS"
    Et un signal sonore et visuel distinct est émis

  Scénario: Réimpression avec remplacement
    Étant donné le bien "ENT01-PORT-2026-000042" confirmé "En stock"
    Quand "Kouassi" réimprime son étiquette avec le motif "Étiquette arrachée" et coche « étiquette remplacée »
    Alors une nouvelle confirmation par scan est demandée
    Et le statut du bien reste "En stock"

  Scénario: Étiquetage d'un bien repris
    Étant donné le bien repris "ENT01-MOB-2026-000310" au statut "En service" sans étiquette confirmée
    Quand l'inventoriste "Diallo" confirme son étiquette par scan pendant la campagne d'étiquetage initiale
    Alors l'étiquette est confirmée
    Et le statut reste "En service"

  Scénario: Bien incorporel
    Étant donné la licence logicielle "ENT01-LOG-2026-000003" au statut "Réceptionné"
    Quand "Kouassi" confirme son immatriculation sans scan
    Alors le bien passe au statut "En stock"
    Et la confirmation est tracée avec la mention « sans étiquette physique (incorporel) »

  Scénario: Saisie des numéros de série par scan successif
    Étant donné 5 biens confirmés sans numéro de série
    Quand "Kouassi" scanne successivement 5 numéros de série
    Alors chaque numéro est affecté au bien suivant de la liste
    Et un numéro déjà connu dans la catégorie est refusé avec le code "DOUBLON_NUMERO_SERIE"
```

### Interface
- Écran « Étiquetage » : liste des biens à étiqueter (filtres : PV, statut d'étiquetage, site), bouton « Imprimer », mode « Confirmation » plein écran avec champ de scan toujours actif, compteur « confirmés / attendus », signal sonore et vibration différenciés (attendu, inconnu, déjà confirmé).
- Lien « Affecter les biens confirmés » en fin de confirmation (parcours enchaîné Q-12 vers US-040).
- Mobile : le mode « Confirmation » est disponible sur smartphone et tablette (caméra ou lecteur Bluetooth) ; connexion réseau requise en L1 (le hors-ligne est réservé à l'inventaire, US-072).

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Imprimer, réimprimer | `GESTIONNAIRE_PATRIMOINE` | Sites du périmètre |
| Confirmer l'étiquetage (transition T02) | `GESTIONNAIRE_PATRIMOINE` | Sites du périmètre |
| Confirmer l'étiquetage d'un bien déjà en service ou en stock (sans transition) | `GESTIONNAIRE_PATRIMOINE`, `AGENT_INVENTAIRE` | Zones / sites du périmètre |

### Impacts
- Données : `bien` (`identifiantEtiquette`, statut d'étiquetage, date de confirmation), `impression_etiquette` (lot, modèle, motif).
- API : `POST /biens/etiquettes` (lot → PDF, `202` au-delà de 500 étiquettes), `POST /biens/{id}/confirmation-etiquetage` (`Idempotency-Key`), `POST /biens/confirmations-etiquetage` (lot de scans, idempotent), `GET /biens/par-etiquette/{identifiantEtiquette}` ; événement `BienEtiquete`.
- Comptabilité : aucun.
- Notifications : aucune.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (CDC F-ACQ-04, T02, Q-14 ; règles d'écran décidées par la MOE ; Q-48 applicable en conception)
- [ ] Maquette de l'étiquette dépendante du matériel d'impression (même réserve que US-018) — non bloquante pour la logique
- [x] Dépendances identifiées : US-018 (modèles d'étiquettes), US-021 / US-022 (biens à étiqueter), US-031 (biens repris), valeur « Aucune (incorporel) » à ajouter au type d'étiquette de la catégorie (US-012)

---

## US-024 — Suivre une immobilisation en cours et la mettre en service

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-ACQ-06 (F-ACQ-06), EF-CPT-01 (RG-CPT-06) |
| Module | patrimoine |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant que** gestionnaire patrimoine (Kouassi), avec validation du directeur financier (Bamba),
**je veux** ouvrir un dossier d'immobilisation en cours, y cumuler factures et décomptes, puis le mettre en service totalement ou partiellement vers une ou plusieurs fiches biens,
**afin que** les travaux et développements soient suivis à leur coût réel et amortis à partir de leur date effective de mise en service.

### Règles de gestion appliquées
- Q-10 : agrégat `ImmobilisationEnCours` distinct du bien ; les fiches biens sont créées à la mise en service (totale ou partielle) ; l'immobilisation en cours n'est pas amortie (RG-CPT-06).
- T01 : la pièce de mise en service est une pièce d'entrée ; sa validation crée les fiches au statut `RECEPTIONNE` ; elles suivent ensuite T02 (étiquetage) et T03 (PV de prise en charge).
- RG-CPT-01, RG-BIEN-02 : l'amortissement part de la date de mise en service ; celle-ci est ≥ date d'acquisition.
- RG-CPT-07 : les montants (coûts, mise en service) sont validés par la direction financière.
- RG-T05, RG-T06, RG-T07, RG-DRT-01.
- Règles de l'écran (décisions MOE) :
  - chaque facture ou décompte est enregistré par une pièce `DECOMPTE_IMMOBILISATION_EN_COURS`, saisie par le gestionnaire et validée par la DAF ; sa comptabilisation suit l'événement `COUT_IMMOBILISATION_EN_COURS` du schéma comptable (Q-52) ;
  - la mise en service est une pièce `PV_MISE_EN_SERVICE_IEC` portant : montant transféré (≤ solde), catégorie et lignes des fiches à créer, **date effective de mise en service** ; elle est validée par le DPAT puis la DAF ; le virement comptable suit l'événement `MISE_EN_SERVICE_IEC` (Q-52) ;
  - la date effective est portée par la fiche créée et reprise comme `dateMiseEnService` à la validation du PV de prise en charge (US-040) ; elle doit appartenir à une période ouverte à cette date (RG-T06) ;
  - mise en service **partielle** : le dossier reste ouvert avec son solde ; la mise en service qui ramène le solde à zéro le passe au statut « Mis en service » ; un solde négatif est impossible ;
  - un dossier abandonné (travaux arrêtés) n'est clôturé qu'avec la décision de la DAF ; son traitement comptable relève du schéma comptable (Q-52) ;
  - le mode d'entrée des fiches créées est `PRODUCTION_IMMOBILISEE` (production interne) ou `ACHAT` (travaux confiés), choisi à l'ouverture du dossier.

### Champs

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| N° de dossier | Texte | C | `IEC-…` attribué à l'ouverture (séquence sans trou) |
| Libellé, nature | Texte / liste | O | Travaux, développement logiciel, autre |
| Catégorie cible prévisionnelle | Lien | F | |
| Mode d'entrée des fiches | Liste | O | `PRODUCTION_IMMOBILISEE` ou `ACHAT` |
| Date d'ouverture | Date | O | |
| Budget prévisionnel | Montant | F | Alerte de dépassement à titre informatif |
| Décomptes : date, fournisseur, n° de facture / décompte, montant HT, devise / taux, frais | | O | Pièce `DIC-…` validée par la DAF |
| Cumul des coûts validés / montant mis en service / solde | Montant | C | Solde = cumul − mis en service ≥ 0 |
| Mise en service : montant, date effective, lignes (catégorie, libellé, quantité, part de montant, local) | | O | Σ des parts = montant transféré |
| Statut | Liste | C | Ouvert, Partiellement mis en service, Mis en service, Clôturé (abandon) |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Immobilisations en cours

  Scénario: Cumul de décomptes
    Étant donné le dossier "IEC-ENT01-2026-000004" « Extension du bâtiment B2 » ouvert par "Kouassi"
    Quand "Kouassi" enregistre deux décomptes de 40 000 000 et 25 000 000 XOF (valeurs de test)
    Et que "Bamba" les valide
    Alors le cumul des coûts du dossier est de 65 000 000 XOF
    Et le dossier ne porte aucun plan d'amortissement

  Scénario: Mise en service partielle
    Étant donné le dossier "IEC-ENT01-2026-000004" de cumul 65 000 000 XOF
    Quand "Kouassi" établit un PV de mise en service de 50 000 000 XOF vers la fiche « Extension B2 — gros œuvre »
      avec la date effective du 01/12/2026
    Et que "Traoré" puis "Bamba" le valident
    Alors une fiche est créée au statut "Réceptionné" avec une valeur d'origine de 50 000 000 XOF
    Et le dossier passe au statut "Partiellement mis en service" avec un solde de 15 000 000 XOF
    Et le virement est comptabilisé selon l'événement "MISE_EN_SERVICE_IEC" du schéma comptable

  Scénario: Date effective reprise à la prise en charge
    Étant donné la fiche créée ci-dessus, étiquetée puis affectée par un PV de prise en charge validé le 05/12/2026
    Alors sa date de mise en service est le 01/12/2026
    Et son amortissement démarre le 01/12/2026

  Scénario: Mise en service supérieure au solde
    Étant donné un dossier de solde 15 000 000 XOF
    Quand "Kouassi" saisit une mise en service de 20 000 000 XOF
    Alors la saisie est refusée avec le message « Le montant dépasse le solde du dossier (15 000 000 XOF) »

  Scénario: Mise en service totale
    Quand une mise en service de 15 000 000 XOF est validée sur ce dossier
    Alors le dossier passe au statut "Mis en service" avec un solde nul
    Et aucun nouveau décompte ne peut y être enregistré

  Scénario: L'auteur du décompte ne peut pas le valider
    Étant donné un décompte saisi par "Bamba"
    Quand "Bamba" tente de le valider
    Alors la validation est refusée avec le code "SEPARATION_DES_TACHES"
```

### Interface
- Liste des dossiers (filtres : statut, nature, site) ; fiche dossier à onglets Décomptes, Mises en service (fiches créées), Documents, Historique ; jauge cumul / budget / mis en service.
- Bouton « Mettre en service » ouvrant la saisie de la répartition en lignes ; le récapitulatif affiche le solde après opération.
- Mobile : consultation seule.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Consulter | Rôles du §0.2 | Entités du périmètre |
| Ouvrir un dossier, saisir décomptes et mises en service | `GESTIONNAIRE_PATRIMOINE` | Entités du périmètre |
| Valider un décompte | `DIRECTEUR_FINANCIER` (≠ auteur) | Entités du périmètre |
| Valider une mise en service | `DIRECTEUR_PATRIMOINE` puis `DIRECTEUR_FINANCIER` (≠ auteur) | Entités du périmètre |
| Clôturer un dossier abandonné | `DIRECTEUR_FINANCIER` | Entités du périmètre |

### Impacts
- Données : `immobilisation_en_cours`, `decompte_immobilisation_en_cours`, `piece_entree` (`PV_MISE_EN_SERVICE_IEC`) liée au dossier, `bien` (date effective de mise en service).
- API : `GET/POST /immobilisations-en-cours` (`Idempotency-Key`), `POST /immobilisations-en-cours/{id}/decomptes` (`Idempotency-Key`), `POST /immobilisations-en-cours/{id}/mises-en-service` (`Idempotency-Key`), validation par `POST /pieces-entree/{id}/validation` ; `POST /immobilisations-en-cours/{id}/cloture`.
- Comptabilité : événements `COUT_IMMOBILISATION_EN_COURS` et `MISE_EN_SERVICE_IEC` (comptes US-056, Q-52) ; aucun plan sur le dossier (RG-CPT-06) ; plans créés à la mise en service effective du bien (US-051).
- Notifications : tâches de validation ; alerte informative de dépassement du budget prévisionnel au gestionnaire.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (Q-10 tranchée ; règles d'écran décidées par la MOE ; Q-52 applicable en conception, comptes paramétrés)
- [x] Maquette non nécessaire
- [x] Dépendances identifiées : US-021 / US-022 (pièce d'entrée), US-023, US-040 (date effective reprise), US-051 (plans), US-056 (événements comptables)

---

## US-025 — Décomposer un bien en composants

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-ACQ-07 ; EF-CPT-01 (amortissement par composants) |
| Module | patrimoine |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant que** gestionnaire patrimoine (Kouassi),
**je veux** rattacher des biens enfants (composants ou accessoires) à un bien parent, ou décomposer un bien en composants à durées d'utilité distinctes,
**afin d'**appliquer l'approche par composants du SYSCOHADA révisé et de suivre les éléments d'un même ensemble.

### Règles de gestion appliquées
- EF-ACQ-07 : un composant est un `Bien` portant `bienParentId` ; il suit son propre cycle de vie.
- RG-BIEN-05 : la sortie du parent propose celle de ses composants (exécution en US-080).
- RG-BIEN-04 : après la première dotation comptabilisée du parent, une décomposition qui modifie sa valeur d'origine passe par une opération de valorisation (US-054).
- RG-CPT-07 : une décomposition qui répartit la valeur est validée par la direction financière.
- RG-ADM-04 : chaque composant reçoit son propre code bien.
- Règles de l'écran (décisions MOE) :
  - **rattachement** d'un bien existant comme composant ou accessoire : modification tracée sans effet sur les valeurs ni sur les plans, sans pièce ; parent et enfant de la même entité, aucun des deux au statut `SORTI` ;
  - profondeur limitée à un niveau : un composant ne peut pas avoir lui-même de composants ; un bien ne peut pas être son propre ascendant ;
  - **décomposition** d'un bien (création de composants à partir de sa valeur) : pièce `PIECE_DECOMPOSITION` validée par la DAF ; la somme des valeurs (structure résiduelle + composants) est égale à la valeur d'origine ; autorisée seulement avant la première dotation comptabilisée du parent, sinon `CHAMP_COMPTABLE_VERROUILLE` et renvoi vers US-054 ;
  - les composants créés par décomposition héritent du statut, de l'affectation et de la localisation du parent : c'est une création par succession, comme la reprise (`modele-domaine.md` §2.2), sans transition T01 ;
  - des composants peuvent aussi être déclarés dans un PV de réception (US-021) en désignant le parent (autre ligne du même PV ou bien existant) ;
  - un mouvement du parent propose d'inclure ses composants dans la même pièce, chacun pouvant être exclu (cohérent avec RG-BIEN-05) ;
  - **détachement** : le composant devient autonome, tracé, sans effet sur les valeurs.

### Champs

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Bien parent | Lien bien | O | Même entité, non `SORTI`, sans parent lui-même |
| Type de lien | Liste | O | Composant (amorti séparément), accessoire (suivi physique) |
| Composants : catégorie, libellé, valeur, durée d'utilité | | O (décomposition) | Σ valeurs + valeur résiduelle de la structure = valeur d'origine du parent |
| Valeur de la structure après décomposition | Montant | C | |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Composants

  Scénario: Décomposition d'un bâtiment avant toute dotation
    Étant donné le bâtiment "ENT01-BAT-2026-000002" de valeur d'origine 300 000 000 XOF, sans dotation comptabilisée
    Quand "Kouassi" le décompose en "Toiture" 30 000 000 XOF sur 240 mois et "Climatisation" 20 000 000 XOF
      sur 120 mois (valeurs de test)
    Et que "Bamba" valide la pièce de décomposition
    Alors deux composants sont créés avec leur propre code, rattachés au bâtiment
    Et la valeur de la structure devient 250 000 000 XOF
    Et la somme des trois valeurs reste égale à 300 000 000 XOF

  Scénario: Répartition incohérente
    Quand la somme des composants dépasse la valeur d'origine du parent
    Alors la soumission est refusée avec le message « La somme des composants dépasse la valeur du bien »

  Scénario: Décomposition après la première dotation
    Étant donné un bien dont une dotation a été comptabilisée
    Quand "Kouassi" lance une décomposition
    Alors elle est refusée avec le code "CHAMP_COMPTABLE_VERROUILLE"
    Et l'action « Dépense ultérieure / opération de valorisation » est proposée

  Scénario: Rattachement d'un accessoire
    Étant donné l'ordinateur "ENT01-PORT-2026-000042" et la station d'accueil "ENT01-ACC-2026-000007"
    Quand "Kouassi" rattache la station comme accessoire de l'ordinateur
    Alors la fiche de l'ordinateur liste la station dans ses composants
    Et ni les valeurs ni les plans ne sont modifiés

  Scénario: Profondeur limitée
    Étant donné le composant "Toiture" rattaché au bâtiment
    Quand "Kouassi" tente de lui rattacher un composant
    Alors l'action est refusée avec le message « Un composant ne peut pas avoir de composants »

  Scénario: Mouvement du parent
    Étant donné l'ordinateur et son accessoire au statut "En stock"
    Quand "Kouassi" ajoute l'ordinateur à un PV de prise en charge
    Alors l'accessoire est proposé dans la même pièce et peut être exclu
```

### Interface
- Onglet « Composants » de la fiche bien (US-028) : arbre parent → enfants avec valeur, durée, statut ; boutons « Rattacher », « Décomposer », « Détacher ».
- Assistant de décomposition : grille de répartition avec contrôle en direct de la somme.
- Mobile : consultation seule.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Rattacher, détacher | `GESTIONNAIRE_PATRIMOINE` | Entités du périmètre |
| Saisir une décomposition | `GESTIONNAIRE_PATRIMOINE` | Entités du périmètre |
| Valider une décomposition | `DIRECTEUR_FINANCIER` (≠ auteur) | Entités du périmètre |

### Impacts
- Données : `bien.bien_parent_id`, type de lien ; `piece_decomposition` et ses lignes.
- API : `POST /biens/{id}/composants` (rattachement), `POST /biens/{id}/detachement`, `POST /biens/{id}/decompositions` (`Idempotency-Key`), `POST /decompositions/{id}/soumission|validation|rejet`.
- Comptabilité : plans propres à chaque composant et plan de la structure recalculé sur sa valeur (US-051) ; pas d'écriture de bilan si les composants restent dans le même compte d'immobilisation, sinon reclassement selon le schéma comptable (US-056).
- Notifications : tâche de validation à la DAF.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (CDC EF-ACQ-07, RG-BIEN-04, RG-BIEN-05 ; règles d'écran décidées par la MOE)
- [x] Maquette non nécessaire
- [x] Dépendances identifiées : US-021, US-028, US-051, US-054 (décomposition après dotation), US-080 (RG-BIEN-05)

---

## US-026 — Joindre les pièces justificatives

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-ACQ-08, EF-WKF-02 (GED), ENF-PI-01, ENF-DON-04 |
| Module | patrimoine (documents gérés par le module `document`) |
| Priorité | Must |
| Lot | L1 (recherche plein texte sur PDF natifs ; OCR en L2, Q-29) |

### Récit
**En tant que** gestionnaire patrimoine (Kouassi),
**je veux** joindre factures, PV, titres, contrats et photos à un bien, une commande, une pièce d'entrée ou un dossier d'immobilisation en cours,
**afin que** chaque entrée en patrimoine soit justifiée et que les justificatifs soient retrouvés sans recherche papier.

### Règles de gestion appliquées
- RG-T11 : formats PDF, JPG, PNG, DOCX, XLSX ; 20 Mo par fichier (paramétrable).
- RG-T04 : les documents d'une pièce validée sont verrouillés.
- RG-T02, RG-T03 : aucun document n'est physiquement supprimé ; ajouts et retraits tracés.
- RG-T10 : types de documents paramétrables (US-016).
- Q-26 : conservation 10 ans des pièces comptables.
- Règles de l'écran (décisions MOE) :
  - chaque dépôt est contrôlé par antivirus et reçoit une empreinte SHA-256 ; un fichier identique (même empreinte) déjà rattaché au même objet est signalé ;
  - un document peut être **versionné** (nouvelle version, anciennes conservées et consultables) ;
  - un document rattaché à une pièce **validée** ne peut être ni remplacé ni retiré ; on peut seulement ajouter un document complémentaire ;
  - un document rattaché à un brouillon ou directement au bien peut être **retiré** avec motif : il disparaît de l'affichage courant, reste dans l'historique et dans le stockage ;
  - un bien porte au plus 10 photos (F-BIEN-02), dont une photo principale ;
  - les droits de lecture d'un document sont ceux de l'objet rattaché ;
  - certains types de pièces peuvent être rendus obligatoires à la soumission par type de pièce (ex. facture pour un PV sans commande, rapport d'estimation pour un don) — paramétrage US-090.

### Champs

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Fichier | Fichier | O | RG-T11 |
| Type de document | Liste (référentiel) | O | Facture, PV, titre, contrat, photo, rapport, autre… |
| Objet rattaché | Lien | C | Bien, commande, pièce d'entrée, dossier d'immobilisation en cours |
| Libellé, date du document, référence | Texte / date | F | Métadonnées indexées |
| Version | Entier | C | |
| Empreinte | Texte | C | SHA-256 |
| Photo principale | Booléen | F | Photos uniquement |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Pièces justificatives

  Scénario: Ajout d'une facture à un PV en brouillon
    Quand "Kouassi" joint la facture "F-889.pdf" de 2 Mo au PV en brouillon
    Alors le document est enregistré avec son empreinte et le type "Facture"
    Et il apparaît dans l'onglet Documents des biens créés après validation

  Scénario: Fichier refusé
    Quand "Kouassi" joint un fichier ".exe" ou un PDF de 25 Mo (limite paramétrée à 20 Mo)
    Alors le fichier est refusé avec un message indiquant les formats et la taille admis

  Scénario: Fichier infecté
    Quand l'antivirus détecte une menace dans le fichier déposé
    Alors le dépôt est refusé avec le message « Fichier refusé par le contrôle antivirus »
    Et l'événement est tracé

  Scénario: Document d'une pièce validée verrouillé
    Étant donné le PV "PVR-ENT01-2026-000125" validé avec sa facture
    Quand "Kouassi" tente de retirer ou de remplacer la facture
    Alors l'action est refusée
    Et seule l'action « Ajouter un document complémentaire » est proposée

  Scénario: Nouvelle version d'un titre
    Étant donné le titre foncier joint au bâtiment "ENT01-BAT-2026-000002"
    Quand "Kouassi" dépose une nouvelle version
    Alors la version 2 devient la version courante
    Et la version 1 reste consultable dans l'historique du document

  Scénario: Limite de photos
    Étant donné un bien portant 10 photos
    Quand "Kouassi" ajoute une 11e photo
    Alors l'ajout est refusé avec le message « 10 photos au maximum par bien »

  Scénario: Recherche plein texte
    Étant donné une facture PDF native contenant « EliteBook 840 »
    Quand un utilisateur recherche « EliteBook 840 » dans les documents
    Alors la facture est trouvée, si l'utilisateur a accès à l'objet rattaché
```

### Interface
- Panneau « Documents » commun à tous les objets du module : dépôt par glisser-déposer, liste par type, aperçu PDF / image, versions, téléchargement.
- Galerie photos sur la fiche bien avec choix de la photo principale.
- Mobile : sur smartphone, prise de photo par la caméra et ajout à un bien (exception §0.1) ; consultation des documents.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Consulter, télécharger | Rôles autorisés à consulter l'objet rattaché | Périmètre de l'objet |
| Déposer, versionner, retirer | `GESTIONNAIRE_PATRIMOINE` ; valideurs sur la pièce qu'ils instruisent (ajout seulement) | Périmètre de l'objet |
| Ajouter une photo d'un véhicule | `GESTIONNAIRE_PARC_AUTO` | Véhicules du périmètre |

### Impacts
- Données : `document` (type, objet, version, empreinte, métadonnées, statut retiré), fichiers dans le stockage objet chiffré (D-08).
- API : `POST /documents` (multipart, `objetType`, `objetId`), `POST /documents/{id}/versions`, `POST /documents/{id}/retrait`, `GET /documents/{id}/contenu` (URL signée de 5 minutes), `GET /biens/{id}/documents`, `GET /documents?q=`.
- Comptabilité : aucun.
- Notifications : aucune.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (RG-T11, Q-26, Q-29 ; règles d'écran décidées par la MOE)
- [x] Maquette non nécessaire
- [x] Dépendances identifiées : US-016 (types de documents), US-092 (GED transverse), US-090 (pièces obligatoires par circuit)

---

## US-027 — Rechercher et lister les biens

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-BIEN-01 (F-BIEN-01), ENF-ERG-04 (recherche globale), EF-PIL-03 (export) |
| Module | patrimoine |
| Priorité | Must |
| Lot | L1 (affichage carte géographique en L2) |

### Récit
**En tant qu'**utilisateur (Kouassi, Traoré, Bamba, Diallo…),
**je veux** retrouver instantanément un bien par son code, son libellé, son n° de série, son détenteur, sa localisation ou un scan, et filtrer la liste des biens selon de nombreux critères,
**afin de** répondre à toute question sur le patrimoine et lancer des actions sur une sélection.

### Règles de gestion appliquées
- RG-T01 : seuls les biens du périmètre sont visibles ; un bien hors périmètre n'est jamais révélé (`404`).
- RG-T08 : recherche, filtres combinés, tri, pagination serveur, choix des colonnes, export Excel / CSV / PDF tracé, sélection multiple.
- RG-T09 : les actions en masse lancées depuis la sélection suivent aperçu, confirmation, rapport.
- ENF-ERG-04 : recherche globale sur code bien, ancien code, libellé, n° de série, détenteur, localisation, n° de pièce, scan de QR ; réponse p95 < 1 s sur 500 000 biens (dossier d'architecture §7).
- Règles de l'écran (décisions MOE) :
  - les filtres du CDC F-BIEN-01 sont tous proposés, plus les attributs dynamiques déclarés filtrables (US-013) ;
  - les vues (filtres + colonnes + tri) sont enregistrables par utilisateur ; une vue peut être marquée « par défaut » ; le partage d'une vue à d'autres profils est réservé à l'administrateur fonctionnel ;
  - les colonnes financières (valeur d'origine, VNC) ne sont affichées qu'aux rôles qui ont la lecture de la valorisation (CDC §15 : tous sauf `DETENTEUR`) ;
  - au-delà de 10 000 lignes, l'export est produit en tâche de fond et notifié ;
  - « Sans étiquette » = étiquetage non confirmé ; « Sans détenteur » = aucune affectation active ;
  - le scan d'un code inconnu ou hors périmètre affiche « Aucun bien ne correspond à ce code ».

### Champs (filtres)

| Filtre | Type | Règle |
|--------|------|-------|
| Entité, site, bâtiment, local | Arborescence | Limitée au périmètre |
| Structure (service), détenteur | Arborescence / agent | |
| Famille / sous-famille / catégorie | Arborescence | |
| Statut | Liste multiple | Statuts du `modele-domaine.md` §2 |
| Nature | Liste | `IMMOBILISATION`, `FAIBLE_VALEUR` |
| État physique, mode d'entrée, source de financement | Listes | Référentiels |
| Date d'acquisition, valeur d'origine | Plages | |
| Garantie échue, sans étiquette, sans détenteur, sans photo, engagé dans une pièce | Booléens | |
| Attributs dynamiques filtrables | Selon type | US-013 |
| Recherche libre | Texte | Plein texte + trigrammes (D-09) |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Recherche et liste des biens

  Scénario: Recherche globale par numéro de série partiel
    Étant donné le bien "ENT01-PORT-2026-000042" de n° de série "5CG1234XYZ"
    Quand "Kouassi" saisit "1234XY" dans la barre de recherche globale
    Alors le bien est proposé dans les premiers résultats en moins d'une seconde

  Scénario: Recherche par scan de QR
    Quand "Diallo" scanne avec la caméra le QR du bien "ENT01-PORT-2026-000042"
    Alors la fiche du bien s'ouvre

  Scénario: Bien hors périmètre
    Étant donné "Kouassi" limité à l'entité "ENT01"
    Quand il recherche le code "ENT02-PORT-2026-000010"
    Alors le message « Aucun bien ne correspond à ce code » est affiché
    Et la tentative est tracée

  Scénario: Filtres combinés et vue enregistrée
    Quand "Traoré" filtre sur le site "Siège", le statut "En service" et « garantie échue »
    Et enregistre la vue « Garanties échues siège »
    Alors la vue est proposée à "Traoré" lors de ses prochaines connexions
    Et elle n'est pas visible des autres utilisateurs

  Scénario: Export d'une liste filtrée
    Étant donné la liste filtrée sur le site "Siège" et le statut "En service"
    Quand "Bamba" l'exporte au format Excel
    Alors le fichier contient uniquement les biens filtrés de son périmètre avec les colonnes choisies
    Et l'export est tracé dans la piste d'audit

  Scénario: Filtre sur un attribut dynamique
    Étant donné l'attribut filtrable "Numéro de châssis (VIN)" de la sous-famille "VEHSRV"
    Quand "Kouassi" filtre sur un VIN
    Alors seul le véhicule correspondant est listé

  Scénario: Sélection multiple vers le panier
    Quand "Kouassi" sélectionne 12 biens et choisit « Ajouter au panier »
    Alors les 12 biens sont ajoutés à son panier de mouvements (US-045)
```

### Interface
- Barre de recherche globale dans l'en-tête de toutes les pages (CDC §0.3), avec bouton de scan caméra ; résultats groupés (biens, pièces, agents, localisations).
- Écran « Biens » : panneau de filtres repliable, liste ou cartes (photo, code, libellé, statut, détenteur, local), compteur de résultats, choix des colonnes, vues enregistrées, sélection multiple et barre d'actions (ajouter au panier, imprimer les étiquettes, exporter).
- État vide : « Aucun bien ne correspond à ces critères » + bouton « Effacer les filtres » ; si l'entité n'a aucun bien : liens « Réceptionner » (US-021) et « Reprendre le patrimoine existant » (US-031).
- Mobile : sur smartphone, liste en cartes, recherche et scan disponibles ; filtres simplifiés (site, statut, catégorie).

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Rechercher, lister, exporter | Tous les rôles métier, `AUDITEUR`, `ADMIN_SYSTEME` (lecture, CDC §15) | Entités, sites, catégories du périmètre |
| Lister ses biens | `DETENTEUR` (portail, US-047) | Ses biens |
| Partager une vue | `ADMIN_FONCTIONNEL` | Entités du périmètre |

### Impacts
- Données : index plein texte et trigrammes sur les champs de recherche, index GIN sur les attributs dynamiques (D-04, D-09) ; `vue_liste` (vues enregistrées).
- API : `GET /biens?q=&statut=&categorieId=&…&page=&taille=&tri=`, `GET /biens/par-code/{codeBien}`, `GET /biens/par-etiquette/{identifiantEtiquette}`, `GET /recherche?q=` (recherche globale), `GET/POST /vues-liste`, `POST /biens/exports` (`202` au-delà de 10 000 lignes).
- Comptabilité : aucun.
- Notifications : fin d'export asynchrone.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (CDC F-BIEN-01, §0.3, §6.3 ; règles d'écran décidées par la MOE)
- [x] Maquette non nécessaire (description d'écran suffisante)
- [x] Dépendances identifiées : US-013 (attributs filtrables), US-028 (fiche), US-045 (panier), socle RBAC (US-003)

---

## US-028 — Consulter la fiche bien à onglets

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-BIEN-02 (F-BIEN-02 à 06), EF-BIEN-03 (actions de la fiche) |
| Module | patrimoine |
| Priorité | Must |
| Lot | L1 (onglet Maintenance : contrats et garanties en L1, interventions en L2 ; « Voir sur la carte » en L2) |

### Récit
**En tant qu'**utilisateur,
**je veux** consulter sur une seule fiche toutes les informations d'un bien — identification, acquisition, localisation et affectation, valorisation, composants, maintenance, documents, historique — et y trouver les actions possibles,
**afin de** disposer du dossier unique du bien et d'agir sans changer d'écran.

### Règles de gestion appliquées
- RG-T01 : fiche hors périmètre → `404`.
- RG-CYC-01 : le statut est affiché, jamais modifiable depuis la fiche (`STATUT_NON_MODIFIABLE`).
- RG-SOR-03 : un bien `SORTI` est consultable intégralement, sans aucune action de modification ni de mouvement.
- RG-BIEN-03 : une seule affectation et une seule localisation actives affichées.
- Q-37 : taux de vétusté = cumul des amortissements (plan comptable) ÷ base amortissable.
- Règles de l'écran (décisions MOE) :
  - l'en-tête affiche : photo principale, code bien, libellé, statut, nature, détenteur et local actuels, QR, et les alertes : « Engagé dans <n° de pièce> », « Étiquette non confirmée », « Attributs obligatoires manquants », « Campagne d'inventaire ouverte » ;
  - les actions affichées dépendent du statut (table ci-dessous) **et** des droits de l'utilisateur ; une action indisponible n'est pas affichée ;
  - « Dupliquer » ne crée pas de bien : il préremplit une nouvelle ligne de pièce d'entrée avec les données descriptives (RG-CYC-01, T01) ;
  - l'onglet Valorisation est fourni par le module `comptabilite` (un sous-onglet par plan) ; il est masqué au `DETENTEUR` ;
  - l'onglet Composants n'apparaît que si le bien a un parent ou des enfants.

| Action | Statuts où elle est proposée | Story |
|--------|------------------------------|-------|
| Modifier les données descriptives | Tous sauf `SORTI` | US-029 |
| Imprimer l'étiquette | Tous sauf `SORTI` | US-023 |
| Imprimer la fiche (PDF) | Tous | — |
| Dupliquer | Tous | US-021 / US-022 |
| Affecter | `EN_STOCK`, `EN_SERVICE` (réaffectation) | US-040 |
| Transférer | `EN_STOCK`, `EN_SERVICE` | US-041 |
| Restituer | `EN_SERVICE` | US-042 |
| Éclater un lot | Lot (`quantite > 1`) non engagé, hors `SORTI` | US-030 |
| Rattacher / décomposer | Tous sauf `SORTI` | US-025 |
| Proposer à la réforme | `EN_SERVICE`, `EN_MAINTENANCE` (T13 / T14) | US-080 |
| Réévaluer, réviser | Immobilisation hors `SORTI` | US-054 |
| Déclarer une perte ou un vol | `EN_SERVICE` | US-083 |
| Joindre un document | Tous (ajout seulement si `SORTI`) | US-026 |
| Ajouter au panier | `EN_STOCK`, `EN_SERVICE` | US-045 |

### Champs (contenu des onglets, CDC F-BIEN-02 à 06)

| Onglet | Contenu |
|--------|---------|
| Identification | Code bien (C), ancien code, libellé, description, famille / sous-famille / catégorie, nature (C), marque, modèle, n° de série, quantité, unité, bien parent, photos, `identifiantEtiquette` et statut d'étiquetage, attributs dynamiques |
| Acquisition | Mode d'entrée, date d'acquisition, date de mise en service, fournisseur, n° de commande / marché, n° de facture, valeur d'acquisition HT, TVA, frais accessoires, valeur d'origine (C), devise, taux, source de financement, projet, centre de coût, garantie, pièce d'entrée (lien), bien d'origine (transfert entrant) |
| Localisation et affectation | Entité, site, bâtiment, local, structure, détenteur actuel, date et type d'affectation, PV de prise en charge (lien), historique des affectations et localisations (non modifiable) |
| Valorisation | Par plan : méthode, durée, date de début, base amortissable, valeur résiduelle, cumul (C), VNC (C), dépréciations, taux de vétusté (C), dernière dotation, tableau prévisionnel et réalisé |
| Composants | Parent, enfants, valeurs, statuts |
| Maintenance | Contrats et garanties (US-015) ; interventions, plan préventif et TCO en L2 |
| Documents | Pièces jointes classées par type (US-026) |
| Historique | Fil chronologique de tous les événements (US-044) |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Fiche bien

  Scénario: Consultation complète
    Étant donné le bien "ENT01-PORT-2026-000042" affecté à "Yao" au local "B2-104"
    Quand "Kouassi" ouvre sa fiche
    Alors les onglets Identification, Acquisition, Localisation et affectation, Valorisation, Maintenance,
      Documents et Historique sont affichés
    Et l'en-tête indique le statut "En service", le détenteur "Yao" et le local "B2-104"

  Scénario: Actions selon le statut
    Étant donné un bien au statut "En stock"
    Quand "Kouassi" ouvre sa fiche
    Alors les actions « Affecter » et « Transférer » sont proposées
    Et l'action « Restituer » ne l'est pas

  Scénario: Bien sorti en lecture seule
    Étant donné un bien au statut "Sorti"
    Quand un utilisateur ouvre sa fiche
    Alors toutes les informations et l'historique sont consultables
    Et aucune action de modification ni de mouvement n'est proposée

  Scénario: Bien engagé
    Étant donné un bien inclus dans le bordereau "BTR-ENT01-2026-000031" au statut "Soumis"
    Quand "Kouassi" ouvre sa fiche
    Alors l'alerte « Engagé dans BTR-ENT01-2026-000031 » est affichée avec le lien vers la pièce
    Et les actions de mouvement ne sont pas proposées

  Scénario: Taux de vétusté
    Étant donné un bien de base amortissable 1 200 000 XOF dont le cumul comptable est 720 000 XOF (valeurs de test)
    Quand "Bamba" ouvre l'onglet Valorisation
    Alors le taux de vétusté affiché est 60 %

  Scénario: Fiche hors périmètre
    Quand "Kouassi", limité à "ENT01", ouvre l'adresse de la fiche d'un bien de "ENT02"
    Alors la réponse est « ressource introuvable » et l'existence du bien n'est pas révélée

  Scénario: Inventoriste en lecture
    Quand "Diallo" ouvre une fiche bien
    Alors aucune action de modification ni de mouvement ne lui est proposée
```

### Interface
- Fiche plein écran : en-tête fixe, onglets, panneau latéral « Fil d'activité » et commentaires internes (CDC §0.3), barre d'actions contextuelle.
- Chargement : en-tête affiché d'abord, onglets chargés à la demande (squelettes) ; objectif < 2 s (ENF-PERF-02).
- Mobile : sur smartphone, onglets en accordéon, actions masquées sauf « Imprimer l'étiquette » (vers une imprimante Bluetooth) et « Ajouter au panier ».

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Consulter la fiche | Rôles du §0.2 | Périmètre |
| Consulter l'onglet Valorisation | Tous sauf `DETENTEUR` | Périmètre |
| Actions | Selon la story de chaque action | Périmètre |

### Impacts
- Données : lecture seule (agrégat `Bien`, affectations, documents ; valorisation lue via le port public du module `comptabilite`).
- API : `GET /biens/{id}` (avec `ETag`), `GET /biens/{id}/affectations`, `GET /biens/{id}/valorisation`, `GET /biens/{id}/composants`, `GET /biens/{id}/actions-disponibles`, `GET /biens/{id}/fiche.pdf`.
- Comptabilité : lecture des plans et lignes (US-051).
- Notifications : aucune.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (CDC F-BIEN-02 à 06, Q-37 ; règles d'écran décidées par la MOE)
- [x] Maquette non nécessaire (contenu des onglets décrit ; disposition à valider sur prototype)
- [x] Dépendances identifiées : US-015, US-026, US-029, US-044, US-051 (onglet Valorisation)

---

## US-029 — Modifier les données descriptives d'un bien

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-BIEN-02 |
| Module | patrimoine |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant que** gestionnaire patrimoine (Kouassi),
**je veux** corriger ou compléter les données descriptives d'un bien,
**afin que** la fiche reste exacte, sans jamais modifier par ce biais sa situation (statut, détenteur, localisation) ni, après la première dotation, ses données comptables.

### Règles de gestion appliquées
- F-MVT (préambule) et RG-CYC-01 : détenteur, localisation, structure, entité et statut ne sont jamais modifiés par la fiche ; ils changent par une pièce de mouvement (`STATUT_NON_MODIFIABLE`).
- RG-BIEN-04 : après la première dotation comptabilisée, valeur d'origine et date de mise en service ne changent que par une révision (`CHAMP_COMPTABLE_VERROUILLE`, renvoi vers US-054).
- RG-BIEN-07 : contrôle de doublon sur le n° de série.
- RG-BIEN-02 : date de mise en service ≥ date d'acquisition.
- RG-ADM-04 : le code bien n'est jamais modifiable.
- RG-T03 : chaque modification est tracée avant / après ; verrouillage optimiste (§0.2 de `module-referentiel.md`).
- US-013 : un attribut devenu obligatoire est exigé à la prochaine modification.
- Règles de l'écran (décisions MOE) :
  - champs **libres** (enregistrés immédiatement, tracés) : libellé, description, marque, modèle, n° de série, unité, attributs dynamiques, garantie, source de financement, projet, photos, ancien code ;
  - champs **à impact comptable** avant la première dotation comptabilisée (valeur d'acquisition HT, frais accessoires, date d'acquisition, date de mise en service, catégorie) : modification par une demande de correction `CORRECTION_ACQUISITION` validée par la DAF, qui génère une écriture d'ajustement selon le schéma comptable (Q-52) et recalcule la nature (RG-BIEN-01) ;
  - après la première dotation comptabilisée, ces champs sont verrouillés ; un changement de catégorie relève alors d'un reclassement à traiter dans le module comptabilité (US-054) ;
  - un bien engagé dans une pièce reste modifiable sur ses champs libres ;
  - un bien `SORTI` n'est pas modifiable (RG-SOR-03) ;
  - modification en masse des champs libres (ex. marque) depuis la liste : aperçu, confirmation, rapport (RG-T09).

### Champs

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Champs libres | Selon F-BIEN-02 / 03 | Selon catégorie | Enregistrement direct, tracé |
| Champs à impact comptable | Montant / date / lien | — | Demande de correction validée par la DAF, avant la première dotation seulement |
| Motif de correction | Texte | O (correction) | |
| Version | Entier | C | `If-Match` |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Modification des données descriptives

  Scénario: Modification tracée d'un libellé
    Étant donné un bien dont le libellé est "Ordinateur portable"
    Quand "Kouassi" modifie le libellé en "Ordinateur portable 14 pouces"
    Alors la piste d'audit contient l'utilisateur, l'horodatage serveur, l'adresse IP, l'avant et l'après

  Scénario: Détenteur non modifiable par la fiche
    Quand "Kouassi" tente de modifier directement le détenteur d'un bien
    Alors la demande est refusée avec le code "STATUT_NON_MODIFIABLE"
    Et l'action « Affecter » est proposée

  Scénario: Valeur d'origine verrouillée après la première dotation
    Étant donné un bien dont une dotation a été comptabilisée
    Quand "Kouassi" modifie sa valeur d'origine
    Alors la modification est refusée avec le code "CHAMP_COMPTABLE_VERROUILLE"
    Et l'action « Réviser » est proposée

  Scénario: Correction de valeur avant toute dotation
    Étant donné un bien réceptionné à 650 000 XOF, sans dotation comptabilisée (valeur de test)
    Quand "Kouassi" demande la correction de sa valeur HT à 620 000 XOF avec le motif "Avoir fournisseur"
    Et que "Bamba" valide la correction
    Alors la valeur d'origine devient 620 000 XOF
    Et une écriture d'ajustement est générée selon le schéma comptable pour l'événement "CORRECTION_ACQUISITION"

  Scénario: Numéro de série en double
    Quand "Kouassi" saisit sur un ordinateur "PORT" le n° de série "SN123" déjà porté par un autre "PORT"
    Alors l'enregistrement est refusé avec le code "DOUBLON_NUMERO_SERIE"

  Scénario: Conflit de modification
    Étant donné "Kouassi" et "Koné" ouvrant la même fiche
    Quand "Koné" enregistre une modification puis "Kouassi" enregistre la sienne
    Alors "Kouassi" reçoit le message « Cet élément a été modifié par Koné à <heure> » avec les différences

  Scénario: Attribut devenu obligatoire
    Étant donné un véhicule sans "Carte grise", attribut rendu obligatoire après sa création
    Quand "Kouassi" modifie sa couleur
    Alors l'enregistrement exige la saisie de "Carte grise"
```

### Interface
- Mode « Modifier » de la fiche (US-028) : champs libres éditables ; champs comptables affichés avec un cadenas et, avant la première dotation, un bouton « Demander une correction ».
- Mobile : non disponible sur smartphone (consultation seule).

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Modifier les champs libres | `GESTIONNAIRE_PATRIMOINE` ; `GESTIONNAIRE_PARC_AUTO` pour les véhicules | Périmètre |
| Demander une correction d'acquisition | `GESTIONNAIRE_PATRIMOINE` | Périmètre |
| Valider une correction d'acquisition | `DIRECTEUR_FINANCIER` (≠ demandeur) | Périmètre |

### Impacts
- Données : `bien` (version), `correction_acquisition`, audit.
- API : `PATCH /biens/{id}` (`If-Match`, champs libres uniquement ; tout autre champ → `422`), `POST /biens/{id}/corrections-acquisition` (`Idempotency-Key`), `POST /corrections-acquisition/{id}/validation|rejet`, `POST /biens/modifications-en-masse`.
- Comptabilité : écriture d'ajustement (événement `CORRECTION_ACQUISITION`, comptes US-056, Q-52) ; plans recalculés s'ils existent sans dotation comptabilisée.
- Notifications : tâche de validation à la DAF.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (RG-BIEN-04, RG-BIEN-07, RG-CYC-01 ; règles d'écran décidées par la MOE ; Q-52 applicable en conception)
- [x] Maquette non nécessaire
- [x] Dépendances identifiées : US-028, US-013, US-054 (révision, reclassement), US-056

---

## US-030 — Éclater un lot ou regrouper des biens

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-BIEN-03 (actions « éclater un lot », « regrouper ») |
| Module | patrimoine |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant que** gestionnaire patrimoine (Kouassi),
**je veux** éclater un lot en biens unitaires (en tout ou en partie), ou regrouper des biens identiques en un lot,
**afin de** pouvoir affecter ou transférer une partie d'un lot, et de suivre au bon niveau de détail les biens homogènes.

### Règles de gestion appliquées
- RG-BIEN-06 / Q-31 : répartition **égale** de la valeur et des cumuls d'amortissement ; écart d'arrondi sur la dernière unité ; répartition modifiable avant validation ; la somme des valeurs et des cumuls est conservée.
- Q-41 : un mouvement partiel d'un lot est interdit ; l'éclatement préalable est obligatoire.
- RG-T05 : arrondi selon la devise (0 décimale en XOF).
- RG-ADM-04 : chaque unité nouvelle reçoit son propre code bien.
- RG-DATA-01 : les lignes d'amortissement déjà comptabilisées du lot ne sont jamais modifiées.
- RG-DRT-01, RG-T07.
- Règles de l'écran (décisions MOE) :
  - l'éclatement est une pièce `PIECE_ECLATEMENT` ; validée par le DPAT, et en plus par la DAF si le lot est une immobilisation (impact sur les plans) ;
  - **le lot conserve son code** et devient la première unité (quantité 1) ; les n − 1 autres unités sont créées par succession avec le statut, l'affectation, la localisation et les paramètres de plan du lot (création sans transition T01, comme la reprise, `modele-domaine.md` §2.2) et un lien vers le lot d'origine ; cette lecture concrétise RG-BIEN-06 sans créer d'état terminal pour le lot ;
  - **éclatement partiel** : extraire k unités d'un lot de n ; le lot résiduel garde son code avec la quantité n − k et absorbe l'écart d'arrondi ;
  - chaque nouvelle unité reçoit un plan de même méthode, durée et date de début, avec une base et un cumul repris égaux à sa part ; le plan du lot est versionné à sa nouvelle base (RG-DATA-01) ;
  - pas d'écriture générale (même compte, même valeur totale) ;
  - un lot engagé dans une pièce ne peut pas être éclaté (`BIEN_DEJA_ENGAGE`) ; un lot `SORTI` non plus ;
  - les nouvelles unités doivent être étiquetées (US-023) ; leur étiquetage est confirmé sans changement de statut s'il n'est plus `RECEPTIONNE` ;
  - **regroupement** : le sort des fiches absorbées (leurs codes ne peuvent être ni supprimés ni réutilisés, RG-ADM-04, RG-T02) suppose une sortie technique **absente** des transitions du modèle du domaine — **non spécifié tant que Q-47 n'est pas tranchée**.

### Champs

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Lot | Lien bien | O | `quantite > 1`, non engagé, non `SORTI` |
| Nombre d'unités à extraire (k) | Entier | O | 1 ≤ k ≤ n ; k = n − 1 ou n pour un éclatement total |
| Répartition par unité : valeur d'origine, cumul par plan | Montant | C, modifiable | Égale ; écart sur la dernière unité / le lot résiduel ; Σ conservée |
| N° de série par unité | Texte | F | RG-BIEN-07 |
| Motif | Texte | O | |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Éclatement de lot

  Scénario: Éclatement total de 3 chaises
    Étant donné le lot "ENT01-CHAIS-2026-000005" de 3 chaises, valeur d'origine 100 000 XOF, sans dotation (valeurs de test)
    Quand "Kouassi" éclate le lot et que "Traoré" valide la pièce
    Alors le lot devient l'unité "ENT01-CHAIS-2026-000005" de quantité 1
    Et 2 nouvelles unités sont créées avec leur propre code
    Et les valeurs d'origine sont 33 333, 33 333 et 33 334 XOF
    Et les 3 unités ont le statut, le détenteur et le local du lot

  Scénario: Répartition des cumuls d'un lot amorti
    Étant donné un lot de 4 tables, valeur 1 000 000 XOF, cumul comptable 250 001 XOF (valeurs de test)
    Quand le lot est éclaté et que "Traoré" puis "Bamba" valident la pièce
    Alors les valeurs sont 250 000 XOF par unité
    Et les cumuls sont 62 500, 62 500, 62 500 et 62 501 XOF
    Et les lignes d'amortissement déjà comptabilisées du lot sont inchangées

  Scénario: Éclatement partiel avant transfert
    Étant donné le lot de 50 chaises "ENT01-CHAIS-2026-000005" au statut "En service"
    Quand "Kouassi" extrait 10 unités et que la pièce est validée
    Alors 10 unités sont créées et le lot résiduel compte 40 chaises
    Et la somme des valeurs des 11 fiches est égale à la valeur du lot avant éclatement

  Scénario: Répartition modifiée avant validation
    Quand "Kouassi" modifie la répartition proposée de sorte que la somme diffère de la valeur du lot
    Alors la soumission est refusée avec le message « La répartition doit totaliser <valeur du lot> »

  Scénario: Lot engagé
    Étant donné un lot inclus dans un bordereau de transfert soumis
    Quand "Kouassi" demande son éclatement
    Alors la demande est refusée avec le code "BIEN_DEJA_ENGAGE"

  Scénario: Mouvement partiel sans éclatement
    Quand "Kouassi" tente d'affecter 10 chaises du lot de 50 sans l'éclater
    Alors l'opération est refusée avec le code "MOUVEMENT_PARTIEL_LOT_INTERDIT"
    Et l'action « Éclater le lot » est proposée
```

### Interface
- Action « Éclater le lot » sur la fiche (US-028) : saisie de k, grille de répartition proposée (modifiable), contrôle de somme en direct, récapitulatif avant soumission ; après validation, lien « Imprimer les étiquettes des nouvelles unités ».
- Action « Regrouper » : non affichée tant que Q-47 n'est pas tranchée.
- Mobile : consultation seule.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Saisir, soumettre un éclatement | `GESTIONNAIRE_PATRIMOINE` | Périmètre |
| Valider | `DIRECTEUR_PATRIMOINE` ; plus `DIRECTEUR_FINANCIER` si immobilisation (≠ initiateur) | Périmètre |

### Impacts
- Données : `piece_eclatement`, `bien` (quantité du lot, nouvelles unités, lien vers le lot d'origine), versions des plans.
- API : `POST /biens/{id}/eclatements` (`Idempotency-Key`), `POST /eclatements/{id}/soumission|validation|rejet|renvoi`.
- Comptabilité : nouveaux plans avec cumul repris par unité, nouvelle version du plan du lot (US-051) ; aucune écriture générale.
- Notifications : tâches de validation.

### Definition of Ready
- [x] Critères d'acceptation testables (éclatement)
- [ ] Règles de gestion validées — **bloquant pour le regroupement** : sortie technique des fiches absorbées non prévue au modèle du domaine (Q-47). L'éclatement est entièrement spécifié (Q-31, Q-41 tranchées) et peut être réalisé séparément
- [x] Maquette non nécessaire
- [x] Dépendances identifiées : US-023, US-028, US-040 / US-041 (Q-41), US-051

---

## US-031 — Reprendre le patrimoine existant

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-REF-07, ENF-DON-02, ENF-DON-03, EF-ACQ-05 (mode « reprise initiale ») ; EF-CPT-08 (valeurs inconnues, via US-055) |
| Module | patrimoine (mécanisme d'import du module `referentiel`, US-019) |
| Priorité | Must |
| Lot | L1 (8 semaines de reprise en parallèle du lot 1) |

### Récit
**En tant que** gestionnaire patrimoine (Kouassi), avec le contrôle des totaux par le directeur financier (Bamba) et l'autorisation du directeur du patrimoine (Traoré),
**je veux** importer les biens existants avec leur affectation, leur localisation et leurs cumuls d'amortissement, d'abord à blanc puis en définitif,
**afin de** démarrer le SIGP avec un référentiel complet dont les totaux concordent avec la comptabilité.

### Règles de gestion appliquées
- RG-T09 : aperçu, confirmation, rapport (succès, rejets, motifs).
- ENF-DON-02 : dédoublonnage et contrôles de cohérence ; RG-BIEN-07 appliqué dans le fichier et contre la base.
- `modele-domaine.md` §2.2 : le bien repris est créé directement dans son statut constaté (`EN_SERVICE` ou `EN_STOCK`) avec son affectation et son cumul ; pièce « rapport d'import » (`RAPPORT_REPRISE`).
- F-ACQ-05 : la reprise initiale est utilisée une seule fois au démarrage.
- Q-44 : 100 000 lignes au plus par fichier.
- RG-ADM-04 : nouveau code bien selon le masque ; l'ancien code est conservé (`ancienCode`) et recherchable.
- RG-BIEN-02, RG-BIEN-03, RG-T01, RG-T05.
- Q-08 : plans comptable et fiscal repris (cumul et durée restante par plan).
- RG-DATA-01 : la reprise des cumuls crée une ligne de plan « reprise » gelée, jamais recalculée.
- RG-DRT-01 : l'auteur de l'import ne valide ni les totaux ni le chargement.
- Règles de l'écran (décisions MOE) :
  - déroulé : **contrôle à blanc** (aucune écriture) → **rapprochement des totaux** par compte d'immobilisation et d'amortissement avec la balance de la date de bascule (fichier de balance importé) → **validation des totaux** par la DAF (écart nul, ou écarts justifiés ligne par ligne) → **chargement définitif** autorisé par le DPAT → rapport `REP-…` ;
  - le chargement n'est possible que sur un fichier contrôlé et inchangé (empreinte, comme US-019) ; il est **tout ou rien** pour la reprise (pas d'option « lignes valides seulement ») afin de garantir la concordance des totaux validés ;
  - la **date de bascule** est fixée par la DAF ; les cumuls sont arrêtés à cette date ; le SIGP calcule les dotations à partir du lendemain ; la date de bascule doit être une fin de période et la période suivante ouverte ;
  - **aucune écriture d'acquisition** n'est générée pour les biens repris (déjà comptabilisés dans la balance) — décision MOE, À CONFIRMER DAF (Q-53) ;
  - la nature est **reprise du fichier** (classement comptable existant) ; une incohérence avec le seuil de la catégorie (RG-BIEN-01) produit un avertissement, pas un rejet ;
  - un bien sans valeur connue est importé avec une valeur à 0 et le marqueur « à valoriser », puis traité en US-055 (EF-CPT-08) ; il est exclu du total contrôlé et listé à part ;
  - les biens repris n'ont pas d'étiquette confirmée : la campagne d'étiquetage initiale (US-023) les confirme sans changer leur statut ;
  - la reprise peut se faire **en plusieurs lots** (par site, pour les vagues de déploiement) tant que la DAF n'a pas **clôturé la reprise** de l'entité ; après clôture, le mode `REPRISE_INITIALE` n'est plus utilisable et une découverte ultérieure passe par une régularisation d'inventaire (US-022) ;
  - le même mécanisme permet, sur décision de la DAF, une **reprise de plans** pour des biens déjà présents (activation d'un plan après mise en service, cf. US-005).

### Champs (colonnes du fichier)

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Ancien code | Texte | O | Unique dans le fichier ; conservé en `ancienCode` |
| Libellé, catégorie (code), quantité, unité | | O | Catégorie active |
| N° de série, marque, modèle, attributs | | F / selon catégorie | RG-BIEN-07 |
| Statut constaté | Liste | O | `EN_SERVICE` ou `EN_STOCK` |
| Local (code), structure (code) | | O | Actifs, dans le périmètre |
| Détenteur (matricule) | | O si `EN_SERVICE` | Agent actif ou structure |
| Date d'acquisition, date de mise en service | Dates | O / O si déjà en service | RG-BIEN-02 ; ≤ date de bascule |
| Valeur d'origine | Montant | O (0 si « à valoriser ») | Devise de tenue |
| Nature | Liste | O | Contrôle de cohérence avec RG-BIEN-01 (avertissement) |
| Par plan (comptable, fiscal) : méthode, durée totale, cumul à la date de bascule, valeur résiduelle | | O si immobilisation amortissable | Cumul ≤ base − valeur résiduelle |
| Fournisseur, n° de facture, source de financement | | F | |
| Fichier de balance (par compte) | Fichier | O pour le rapprochement | Comptes d'immobilisation et d'amortissement |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Reprise du patrimoine existant

  Scénario: Contrôle à blanc avec rejets
    Étant donné un fichier de 12 000 biens dont 25 ont un local inconnu et 6 un n° de série en double
    Quand "Kouassi" lance le contrôle à blanc
    Alors aucun bien n'est créé
    Et le rapport indique 11 969 lignes valides et 31 rejets avec la ligne, la colonne et le motif

  Scénario: Rapprochement des totaux avec la balance
    Étant donné un fichier contrôlé sans rejet et la balance au 31/12/2026, date de bascule
    Quand "Kouassi" lance le rapprochement
    Alors un tableau compare, par compte, la valeur brute et le cumul des amortissements du fichier
      aux soldes de la balance
    Et chaque écart est affiché avec son montant

  Scénario: Validation des totaux par la DAF
    Étant donné un rapprochement présentant un écart de 1 500 000 XOF sur un compte (valeur de test)
    Quand "Bamba" justifie l'écart par le motif "Biens cédés non sortis du fichier Excel" et valide les totaux
    Alors les totaux sont « validés » avec la justification tracée
    Et le chargement définitif devient possible

  Scénario: Chargement refusé sans validation des totaux
    Étant donné un contrôle à blanc réussi mais des totaux non validés
    Quand "Traoré" demande le chargement définitif
    Alors il est refusé avec le message « Les totaux doivent être validés par la direction financière »

  Scénario: L'auteur de l'import ne valide pas
    Étant donné une reprise lancée par "Kouassi"
    Quand "Kouassi" tente de valider les totaux ou d'autoriser le chargement
    Alors l'action est refusée avec le code "SEPARATION_DES_TACHES"

  Scénario: Chargement définitif
    Étant donné des totaux validés par "Bamba"
    Quand "Traoré" autorise le chargement
    Alors 11 969 biens sont créés dans leur statut constaté avec un nouveau code et leur ancien code
    Et les biens "En service" ont une affectation active à leur détenteur
    Et chaque plan porte une ligne « reprise » gelée égale au cumul au 31/12/2026
    Et aucune écriture d'acquisition n'est générée
    Et le rapport "REP-ENT01-2026-…" est produit

  Scénario: Recherche par ancien code
    Quand "Kouassi" recherche l'ancien code "MOB-0457"
    Alors la fiche du bien repris correspondant s'ouvre

  Scénario: Bien sans valeur connue
    Étant donné une ligne de valeur "à valoriser"
    Quand la reprise est chargée
    Alors le bien est créé avec le marqueur « à valoriser »
    Et il figure dans la liste de travail de la valorisation des biens anciens (US-055)

  Scénario: Reprise clôturée
    Étant donné la reprise de "ENT01" clôturée par "Bamba"
    Quand "Kouassi" lance un nouvel import de patrimoine
    Alors il est refusé avec le message « La reprise de l'entité est clôturée : utilisez une régularisation d'inventaire »

  Scénario: Fichier trop volumineux
    Quand "Kouassi" dépose un fichier de 120 000 lignes
    Alors le dépôt est refusé avec le message « 100 000 lignes au maximum par fichier »
```

### Interface
- Assistant « Reprise du patrimoine » en 6 étapes : modèle de fichier → dépôt et correspondance des colonnes → contrôle à blanc et rapport → rapprochement avec la balance → validation des totaux (DAF) → chargement (DPAT) et rapport final.
- Tableau de rapprochement par compte : fichier, balance, écart, justification, statut.
- Tableau de bord de la reprise : lots chargés par site, biens à valoriser, biens à étiqueter, état « reprise clôturée ».
- Mobile : non disponible.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Déposer, contrôler à blanc, lancer le rapprochement | `GESTIONNAIRE_PATRIMOINE` | Entités du périmètre ; toute ligne hors périmètre est rejetée |
| Valider les totaux, fixer la date de bascule, clôturer la reprise | `DIRECTEUR_FINANCIER` (≠ auteur) | Entités du périmètre |
| Autoriser le chargement définitif | `DIRECTEUR_PATRIMOINE` (≠ auteur) | Entités du périmètre |
| Consulter les reprises | `AUDITEUR`, rôles ci-dessus | Entités du périmètre |

### Impacts
- Données : `import_lot` (type `PATRIMOINE`, empreinte, statut), tables de transit `import_*`, `rapprochement_reprise` (par compte), `bien` (`modeEntree = REPRISE_INITIALE`, `ancienCode`), `affectation`, plans avec ligne « reprise ».
- API : `POST /reprises` (`Idempotency-Key`, fichier) → `202` + `/taches-asynchrones/{id}` ; `POST /reprises/{id}/controle-a-blanc`, `POST /reprises/{id}/rapprochement` (avec la balance), `POST /reprises/{id}/validation-totaux`, `POST /reprises/{id}/chargement`, `POST /entites/{id}/reprise/cloture` ; `GET /reprises/{id}/rapport`.
- Comptabilité : lignes « reprise » des plans comptable et fiscal ; dotations calculées à partir du lendemain de la date de bascule (US-051, US-053) ; aucune écriture d'acquisition (Q-53) ; le rapprochement initial sert de référence à US-059.
- Notifications : fin de traitement à l'auteur ; tâche de validation des totaux à la DAF ; tâche d'autorisation au DPAT.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (Q-08, Q-44, cas particulier §2.2 du modèle ; règles d'écran décidées par la MOE ; Q-53 applicable en conception)
- [x] Maquette non nécessaire (assistant décrit)
- [x] Dépendances identifiées : US-019 (mécanisme d'import), US-010 à US-017 (référentiels chargés avant), US-023 (étiquetage initial), US-050 (périodes), US-051 (lignes de reprise), US-055 (biens à valoriser), US-059 (rapprochement)

---

## Synthèse de l'état de préparation

| Story | État | Motif |
|-------|------|-------|
| US-020 | **Prête** | — |
| US-021 | **Prête** | — (annulation d'un PV validé hors L1, Q-47) |
| US-022 | **Prête** | Seul le mode crédit-bail attend le paramètre de traitement comptable (Q-50) |
| US-023 | **Prête** | Maquette d'étiquette liée au matériel (non bloquante) |
| US-024 | **Prête** | Q-10 tranchée |
| US-025 | **Prête** | — |
| US-026 | **Prête** | — |
| US-027 | **Prête** | — |
| US-028 | **Prête** | — |
| US-029 | **Prête** | — |
| US-030 | **Prête** | Éclatement en L1 ; regroupement reporté en L2 (R-02, registre des décisions) |
| US-031 | **Prête** | — |

## Questions ouvertes issues du module Patrimoine et acquisition

Numérotation proposée à la suite du registre (à y inscrire) ; l'hypothèse indiquée est
appliquée pour la conception.

| ID | Question | Hypothèse retenue en attendant | Destinataire |
|----|----------|-------------------------------|--------------|
| Q-47 | Le modèle du domaine ne prévoit aucune transition vers `SORTI` depuis `EN_STOCK`, `EN_SERVICE`, `RECEPTIONNE` ou `EN_TRANSIT` hors réforme (T18) et perte (T19). Or Q-36 impose la sortie chez le cédant d'un transfert inter-entités, et le regroupement de biens comme l'annulation d'un PV de réception exigent une sortie technique. Faut-il ajouter une transition « T22 — sortie technique » (modes `TRANSFERT_SORTANT`, `REGROUPEMENT`, `ANNULATION_RECEPTION`), sans résultat de cession et exclue de l'état E06 ? | T22 appliquée au seul transfert inter-entités (conséquence de Q-36, US-041) ; regroupement non spécifié ; annulation de réception hors L1 | MOA / DAF |
| Q-48 | RG-ACQ-04 exige une étiquette confirmée par scan avant la mise en service : impossible pour un bien incorporel. Une confirmation d'immatriculation sans scan est-elle acceptée pour les incorporels ? | Oui, acte tracé du gestionnaire ; valeur « Aucune (incorporel) » à ajouter au type d'étiquette de la catégorie (US-012) | MOA |
| Q-49 | Pour un bien géré en lot, le seuil d'immobilisation (RG-BIEN-01) s'apprécie-t-il sur la valeur de la fiche (lot) ou sur la valeur unitaire ? | Valeur de la fiche, lettre de RG-BIEN-01 | DAF |
| Q-50 | Traitement comptable du crédit-bail en L1 (au bilan ou hors bilan) en attendant EF-ENT-03 (L2) ? | Paramètre d'entité à créer, sans valeur livrée ; mode crédit-bail indisponible tant qu'il n'est pas validé | DAF |
| Q-51 | La TVA non récupérable doit-elle entrer dans la valeur d'origine ? Les biens de faible valeur donnent-ils lieu à une écriture produite par le SIGP ? | Valeur d'origine = HT + frais (CDC F-BIEN-03) ; écriture « faible valeur » seulement si le schéma comptable de l'entité la définit | DAF |
| Q-52 | Événements comptables des immobilisations en cours (comptabilisation de chaque décompte, virement à la mise en service, abandon) et de la correction de valeur avant la première dotation | Événements `COUT_IMMOBILISATION_EN_COURS`, `MISE_EN_SERVICE_IEC`, `CORRECTION_ACQUISITION` paramétrés dans le schéma comptable, sans compte livré | DAF |
| Q-53 | La reprise du patrimoine génère-t-elle une écriture (ex. à-nouveaux) ou aucune ? | Aucune écriture ; concordance assurée par le rapprochement des totaux validé par la DAF | DAF |
