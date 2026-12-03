# Spécifications — Module Sortie et réforme (US-080 à US-083)

| Champ | Valeur |
|-------|--------|
| Phase | 3 — Spécifications fonctionnelles |
| Module | `sortie` |
| Lot | L1 (traçabilité DEEE EF-SOR-05 en L2) |
| Version / date | 0.1 — 30/11/2026 |
| Statut | Rédigé — en attente de validation |
| Entrées | Registre des décisions v1.0 ; note de cadrage v1.0 ; glossaire, modèle du domaine (T11 à T19), règles de gestion v1.0 ; CDC Partie II (F-SOR-01 à 03, §15, §16) ; `module-mouvement.md` v0.1 ; `module-comptabilite.md` v0.1 |

---

## 0. Dispositions communes aux écrans du module

### 0.1 Comportement standard des écrans

Les dispositions du §0.2 de `module-referentiel.md` s'appliquent, ainsi que le §0.1 de
`module-comptabilite.md` pour l'affichage des montants et la période clôturée. Différences
propres au module :

| Situation | Comportement attendu |
|-----------|----------------------|
| Dossier en circuit | Bandeau d'étape (Proposé, En examen, Approuvé / Rejeté, Exécuté, Clôturé) et frise des étapes avec auteur et date |
| Bien engagé | Un bien présent dans un dossier de sortie non clos est signalé sur sa fiche (« Dossier DSO-… en cours ») ; il ne peut entrer dans aucune autre pièce de mouvement (`BIEN_DEJA_ENGAGE`, `BIEN_EN_REFORME`) |
| Montants de sortie | Les VNC et résultats affichés avant l'exécution sont des **aperçus** recalculés à la date de sortie saisie ; seuls ceux figés à la validation de l'exécution font foi |
| Mobile | Ordinateur et tablette : toutes les fonctions. Tablette : saisie des avis et signature du PV en séance. Smartphone : consultation, déclaration de perte ou de vol par le détenteur (portail, US-047), approbation depuis la corbeille (US-091) |

### 0.2 Permissions par défaut (CDC §15, ligne « Réforme et sortie »)

| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Consulter les dossiers | `GESTIONNAIRE_PATRIMOINE`, `DIRECTEUR_PATRIMOINE`, `DIRECTEUR_FINANCIER`, `COMPTABLE`, `AUDITEUR`, `DIRECTION` ; `MEMBRE_COMMISSION` pour les dossiers de sa commission | Entités du périmètre |
| Proposer à la sortie | `GESTIONNAIRE_PATRIMOINE` (C) ; `RESPONSABLE_MAINTENANCE` (C, avis technique) ; `GESTIONNAIRE_PARC_AUTO` (C, véhicules) | Biens du périmètre |
| Approuver le PV de réforme | `DIRECTEUR_PATRIMOINE` (V) ou `DIRECTION` selon le seuil (Q-32) | Entités du périmètre |
| Exécuter la sortie | `GESTIONNAIRE_PATRIMOINE` (C) ; validation `DIRECTEUR_FINANCIER` (V) | Entités du périmètre |
| Déclarer une perte ou un vol | `DETENTEUR` (ses biens), `GESTIONNAIRE_PATRIMOINE`, `CHEF_SERVICE` | Biens détenus ou du périmètre |
| Administrer techniquement | `ADMIN_SYSTEME` : aucun droit métier (Q-23) | — |

Séparation des tâches RG-DRT-01 non désactivable : l'approbateur d'un PV ou le valideur
d'une exécution n'est jamais l'initiateur du dossier ni le secrétaire de séance
(`SEPARATION_DES_TACHES`).

### 0.3 Cycle de vie du dossier de sortie (`DossierSortie`, `modele-domaine.md` §3)

| Statut du dossier | Statut des biens | Transition |
|-------------------|------------------|------------|
| Brouillon | Inchangé | — |
| Proposé (soumis) | `PROPOSE_REFORME` ; statut antérieur mémorisé | T13 (T14 en L2) |
| En examen (séance convoquée) | `PROPOSE_REFORME` | — |
| Approuvé (PV approuvé) | `REFORME` pour les biens d'avis « réformer » ; retour au statut antérieur pour les autres | T17, T15 (Q-11) |
| Rejeté | Retour au statut antérieur de tous les biens | T15 (Q-11) |
| Exécuté (partiellement ou totalement) | `SORTI` pour les lignes exécutées | T18, T19 |
| Clôturé | — | Toutes les lignes exécutées ou retirées |
| Annulé | Retour au statut antérieur | Retrait avant approbation, bien retrouvé (T12) |

Un dossier de **perte ou de vol** (US-083) ne passe pas par la commission : Proposé →
Exécuté → Clôturé, les biens étant `MANQUANT` (T11, T19).

### 0.4 Types d'objets numérotés et préfixes (décision MOE)

| Objet | Préfixe | Story |
|-------|---------|-------|
| Dossier de sortie (`DossierSortie`), y compris perte ou vol | `DSO` | US-080, US-083 |
| PV de réforme | `PRF` | US-081 |
| Acte d'exécution de la sortie | `EXS` | US-082 |
| Ordre de sortie | `OSO` | US-082 |
| Déclaration de perte ou de vol | `DPV` | US-083 |

Format `<PREFIXE>-<code entité>-<exercice>-<séquence>` (RG-T07), attribué dans la transaction
de soumission ou de validation (dossier d'architecture §6.2).

### 0.5 Modes de sortie (`modeSortie`, CDC F-SOR-03)

| Mode | Acte requis | Prix | Écritures (schéma comptable, US-056) |
|------|-------------|------|----------------------------------------|
| `CESSION` (vente de gré à gré) | Acte de cession, acquéreur | Prix hors taxes > 0 | `SORTIE`, `PRODUIT_CESSION` |
| `ENCHERES` | PV d'adjudication : lot, mise à prix, adjudicataire, prix adjugé | Prix adjugé hors taxes | `SORTIE`, `PRODUIT_CESSION` |
| `DON` | Acte de don, bénéficiaire | 0 | `SORTIE` |
| `DESTRUCTION` / mise au rebut | Certificat de destruction (prestataire) | 0 | `SORTIE` |
| `PERTE`, `VOL` | Déclaration (`DPV`), plainte pour un vol, déclaration d'assurance si applicable | 0 ; indemnité éventuelle | `SORTIE`, `INDEMNITE_ASSURANCE` |
| `RESTITUTION` (bien mis à disposition ou en crédit-bail) | PV de restitution au propriétaire | 0 | Aucune si le bien n'est pas immobilisé ; `SORTIE` sinon |
| `TRANSFERT_SORTANT` (inter-sociétés, Q-36) | Dossier technique créé par US-041 | Sans résultat | `TRANSFERT_SORTANT` |

Les comptes de produit de cession, de valeur comptable des éléments cédés, d'indemnité
d'assurance et de liaison inter-sociétés sont des **paramètres du schéma comptable à
renseigner par la DAF** ; aucun n'est livré.

### 0.6 Conventions d'API

Conventions du §0.5 de `module-patrimoine-acquisition.md` et du §0.6 de
`module-comptabilite.md`. Ressource principale : `/api/v1/dossiers-sortie` ; actions
métier en sous-ressources `POST` (`/soumission`, `/examen`, `/approbation`, `/rejet`,
`/execution`, `/cloture`, `/annulation`) ; `Idempotency-Key` sur tout `POST` qui crée un
dossier, une déclaration ou une exécution.

### 0.7 Codes d'erreur métier du module

`BIEN_TRANSITION_INTERDITE`, `BIEN_DEJA_ENGAGE`, `BIEN_EN_REFORME`,
`MOUVEMENT_PARTIEL_LOT_INTERDIT`, `CAMPAGNE_INVENTAIRE_OUVERTE`, `PERIODE_CLOTUREE`,
`QUORUM_NON_ATTEINT`, `AVIS_MANQUANT`, `SEUIL_APPROBATION_DEPASSE`, `ACTE_SORTIE_MANQUANT`,
`PLAINTE_OBLIGATOIRE`, `DATE_SORTIE_ANTERIEURE_CONSTAT`, `SCHEMA_COMPTABLE_INCOMPLET`,
`SEPARATION_DES_TACHES`.

---

## US-080 — Proposer des biens à la sortie

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-SOR-01 (F-SOR-01) |
| Module | sortie |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant que** gestionnaire patrimoine (Kouassi),
**je veux** constituer un dossier de sortie regroupant un ou plusieurs biens avec leur motif, depuis la fiche d'un bien, une liste, un écart d'inventaire ou un avis de maintenance,
**afin de** soumettre ces biens à la commission de réforme et de les retirer immédiatement de toute nouvelle affectation.

### Règles de gestion appliquées
- RG-SOR-01 : un bien en dossier de réforme ne peut plus être affecté (`BIEN_EN_REFORME`).
- RG-BIEN-05 : la proposition d'un bien parent entraîne la proposition de ses composants.
- Q-11 : le bien est « Proposé à la réforme » de la soumission jusqu'au PV approuvé ; le statut antérieur est mémorisé.
- Q-34 : un bien en stock n'est pas proposable à la réforme (`BIEN_TRANSITION_INTERDITE`).
- Q-40 : une proposition sur un bien d'une campagne d'inventaire ouverte donne un avertissement (blocage si la campagne est paramétrée en mode bloquant : `CAMPAGNE_INVENTAIRE_OUVERTE`).
- Q-41 : pas de proposition partielle d'un lot (`MOUVEMENT_PARTIEL_LOT_INTERDIT`).
- RG-T09 : proposition en masse avec aperçu et rapport.
- Règles de l'écran (décisions MOE) :
  - motifs (F-SOR-01) : obsolescence, hors d'usage, irréparable, sinistre, cession souhaitée, don souhaité, fin de mise à disposition ; les motifs **vol et perte** redirigent vers la déclaration (US-083), car le bien passe d'abord `MANQUANT` (T11) ;
  - statuts proposables : `EN_SERVICE` (T13) ; `EN_MAINTENANCE` en L2 (T14) ;
  - l'affectation en cours **reste active** jusqu'à l'exécution (le détenteur reste responsable du bien) ;
  - chaque ligne porte un motif, un état constaté, un mode de sortie souhaité (indicatif) et des pièces (photos, rapport technique) ;
  - depuis l'inventaire, un écart « changement d'état » décidé « proposer à la réforme » crée un dossier en brouillon prérempli (motif hors d'usage, constat, photos) ;
  - un dossier en brouillon est modifiable par son auteur ; un dossier soumis ne peut être que **retiré** par son initiateur tant que la séance n'est pas convoquée : les biens reviennent à leur statut antérieur et le dossier est « Annulé » ;
  - le numéro est attribué à la soumission.

### Champs

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Numéro | Texte | C | `DSO-ENT01-2026-000015` à la soumission |
| Entité, origine | Liste | C | Fiche, liste, inventaire, maintenance |
| Commission destinataire | Lien | O | Commission active de l'entité (US-081) |
| Lignes : bien | Lien | O | Statut proposable, non engagé |
| Lignes : motif, état constaté | Liste | O | |
| Lignes : mode de sortie souhaité | Liste | F | Indicatif |
| Lignes : VNC à la date du jour | Montant | C | Aperçu (plan comptable) |
| Pièces jointes | Fichiers | F | Photos, rapport technique |
| Statut antérieur mémorisé | Liste | C | Par ligne |
| Statut du dossier | Liste | C | §0.3 |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Proposition de sortie

  Contexte:
    Étant donné l'entité "ENT01" et la commission de réforme "COM-ENT01" active
    Et le bien "ENT01-PORT-2026-000042" au statut "EN_SERVICE" affecté à "Yao"

  Scénario: Proposition d'un bien
    Quand "Kouassi" crée un dossier de sortie pour "ENT01-PORT-2026-000042" avec le motif « Hors d'usage » et le soumet
    Alors le dossier reçoit le numéro "DSO-ENT01-2026-000015" au statut "Proposé"
    Et le bien passe au statut "PROPOSE_REFORME" avec le statut antérieur "EN_SERVICE" mémorisé
    Et l'affectation à "Yao" reste active
    Et la commission "COM-ENT01" est notifiée

  Scénario: Bien proposé non affectable
    Étant donné le bien au statut "PROPOSE_REFORME"
    Quand "Kouassi" l'ajoute à un PV de prise en charge
    Alors l'ajout est refusé avec le code "BIEN_EN_REFORME"

  Scénario: Bien en stock
    Étant donné le bien "ENT01-PORT-2026-000050" au statut "EN_STOCK"
    Quand "Kouassi" l'ajoute à un dossier de sortie
    Alors l'ajout est refusé avec le code "BIEN_TRANSITION_INTERDITE"
    Et le message indique « Un bien en stock ne peut pas être proposé à la réforme (Q-34) »

  Scénario: Motif vol redirigé
    Quand "Kouassi" choisit le motif « Vol » pour un bien
    Alors le motif n'est pas proposé dans le dossier de sortie
    Et le lien « Déclarer une perte ou un vol » ouvre la déclaration (US-083)

  Scénario: Composants proposés avec le parent
    Étant donné le bâtiment "ENT01-BAT-2026-000002" et ses composants "Toiture" et "Climatisation"
    Quand "Kouassi" ajoute le bâtiment à un dossier de sortie
    Alors les deux composants sont ajoutés au dossier avec le même motif
    Et "Kouassi" peut en retirer un avec une justification

  Scénario: Bien déjà engagé
    Étant donné le bien inclus dans un PV de transfert soumis
    Quand "Kouassi" l'ajoute à un dossier de sortie
    Alors l'ajout est refusé avec le code "BIEN_DEJA_ENGAGE"

  Scénario: Lot partiel
    Étant donné le lot "ENT01-MOB-2026-000200" de 20 chaises géré en lot
    Quand "Kouassi" propose 5 chaises du lot à la sortie
    Alors la proposition est refusée avec le code "MOUVEMENT_PARTIEL_LOT_INTERDIT"
    Et le message invite à éclater le lot au préalable

  Scénario: Campagne d'inventaire ouverte
    Étant donné une campagne d'inventaire ouverte incluant le bien, en mode avertissement
    Quand "Kouassi" soumet le dossier
    Alors l'avertissement « Bien inclus dans la campagne INV-ENT01-2026-000002 » est affiché
    Et la soumission est acceptée après confirmation

  Scénario: Proposition en masse
    Étant donné 30 biens sélectionnés dont 2 en stock
    Quand "Kouassi" crée un dossier en masse
    Alors l'aperçu présente 28 biens recevables et 2 refusés avec le motif « Bien en stock »

  Scénario: Proposition depuis un écart d'inventaire
    Étant donné un écart « changement d'état » sur le bien "ENT01-PORT-2026-000042" décidé « proposer à la réforme »
    Quand la décision est validée
    Alors un dossier en brouillon est créé avec le motif « Hors d'usage », le constat et les photos de l'inventaire

  Scénario: Retrait du dossier
    Étant donné le dossier "DSO-ENT01-2026-000015" proposé sans séance convoquée
    Quand "Kouassi" retire le dossier avec un motif
    Alors le dossier passe au statut "Annulé"
    Et le bien revient au statut "EN_SERVICE"
```

### Interface
- Action « Proposer à la sortie » sur la fiche bien et sur une sélection de la liste des biens ; assistant : biens (avec composants ajoutés automatiquement), motifs par ligne, pièces, commission, aperçu des VNC, soumission.
- Liste « Dossiers de sortie » : filtres par statut, motif, commission, mode ; badge du nombre de biens.
- États spécifiques : lignes refusées en rouge avec le motif ; avertissement de campagne en orange.
- Mobile : consultation seule sur smartphone.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Créer, soumettre, retirer | `GESTIONNAIRE_PATRIMOINE` ; `RESPONSABLE_MAINTENANCE` ; `GESTIONNAIRE_PARC_AUTO` (véhicules) | Biens du périmètre |
| Consulter | Rôles du §0.2 | Entités du périmètre |

### Impacts
- Données : `dossier_sortie` (numéro, entité, origine, commission, statut), `ligne_dossier_sortie` (bien, motif, état, mode souhaité, statut antérieur, avis, statut de ligne), statut du bien.
- API : `POST /dossiers-sortie` (`Idempotency-Key`), `POST /dossiers-sortie/{id}/lignes`, `DELETE /dossiers-sortie/{id}/lignes/{ligneId}` (brouillon), `POST /dossiers-sortie/{id}/soumission`, `POST /dossiers-sortie/{id}/annulation`, `POST /dossiers-sortie/apercu-masse` ; événement `BienProposeALaReforme`.
- Comptabilité : aucune écriture ; l'amortissement continue jusqu'à la sortie.
- Notifications : commission (président, secrétaire) ; détenteur informé que son bien est proposé à la réforme.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (RG-SOR-01, RG-BIEN-05, Q-11, Q-34, Q-40, Q-41)
- [x] Maquette non nécessaire
- [x] Dépendances identifiées : US-027 (sélection), US-030 (éclatement de lot), US-078 (écarts d'inventaire), US-081, US-083

---

## US-081 — Examiner en commission, émettre les avis et approuver le PV de réforme

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-SOR-02 (F-SOR-02) |
| Module | sortie |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant que** membre d'une commission de réforme (président Koffi, secrétaire N'Guessan, membres Diabaté et Konan),
**je veux** examiner en séance les biens proposés, émettre un avis par bien et signer le PV de réforme, approuvé ensuite par l'autorité compétente selon le montant,
**afin que** chaque réforme soit décidée collégialement, tracée et opposable.

### Règles de gestion appliquées
- Q-11 : avis « réformer » → `REFORME` après approbation du PV (T17) ; avis « réparer » ou « réaffecter », ou rejet → retour au **statut antérieur mémorisé** (T15).
- Q-32 : seuils d'approbation paramétrables par entité ; montant de référence = **VNC** des biens à réformer ; aucune valeur livrée.
- RG-DRT-01 : l'approbateur n'est ni l'initiateur du dossier ni le secrétaire de séance.
- `modele-domaine.md` T17 : approbation par le DPAT ou la direction générale selon le seuil.
- Règles de l'écran (décisions MOE) :
  - une **commission de réforme** (`CommissionReforme`) est définie par entité : président, secrétaire, membres (utilisateurs ou personnes externes nommées), **quorum** paramétré (aucune valeur livrée), date de début et de fin de mandat ;
  - le secrétaire **convoque une séance** (date, lieu, ordre du jour = un ou plusieurs dossiers « Proposé ») ; les dossiers passent « En examen » ; les membres sont notifiés ;
  - en séance, le secrétaire saisit les **présents** et, pour **chaque bien**, l'avis (réformer, réparer, réaffecter), le mode de sortie recommandé et la justification ; un avis par bien est obligatoire (`AVIS_MANQUANT`) ;
  - le PV de réforme (`PRF`) est généré à partir du modèle (US-093) et **signé** par le président et les membres présents (US-094) ; il n'est soumis à l'approbation que si le nombre de signataires atteint le quorum (`QUORUM_NON_ATTEINT`) ;
  - **approbation** : l'autorité compétente est déterminée par la somme des VNC des biens d'avis « réformer », comparée aux seuils de l'entité (DPAT jusqu'au seuil, `DIRECTION` au-delà) ; un approbateur dont le seuil est dépassé ne peut pas approuver (`SEUIL_APPROBATION_DEPASSE`) ;
  - effets de l'approbation : biens « réformer » → `REFORME` (bien en attente de sortie) ; biens « réparer » → statut antérieur et création d'un **incident** à traiter (module mouvement, Q-55) ; biens « réaffecter » → statut antérieur et **tâche** au gestionnaire pour une réaffectation ;
  - **rejet** du PV par l'approbateur (motif obligatoire) : tous les biens reviennent à leur statut antérieur, le dossier est « Rejeté » ; l'approbateur peut aussi **renvoyer** le PV à la commission pour un nouvel examen (le dossier reste « En examen »).

### Champs

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Commission : président, secrétaire, membres, quorum, mandat | | O | Quorum ≥ 1 ; président et secrétaire distincts |
| Séance : date, lieu, dossiers, présents | | O | Dossiers au statut « Proposé » |
| Avis par bien : avis, mode recommandé, justification | | O | Réformer, réparer, réaffecter |
| PV : numéro, document, signataires, date | | C | `PRF-ENT01-2026-000004` |
| VNC totale des biens à réformer | Montant | C | Aperçu à la date du PV |
| Autorité d'approbation | Liste | C | Selon les seuils (Q-32) |
| Décision : approuvé, rejeté, renvoyé ; motif | | O | Motif obligatoire sauf approbation |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Commission de réforme

  Contexte:
    Étant donné la commission "COM-ENT01" présidée par "Koffi", de secrétaire "N'Guessan", de membres "Diabaté" et "Konan", avec un quorum de 3 (valeur de test)
    Et un seuil d'approbation de test de 10 000 000 XOF de VNC pour le directeur du patrimoine, la direction générale ("Assi") au-delà
    Et le dossier "DSO-ENT01-2026-000015" proposé par "Kouassi" avec trois biens A, B et C

  Scénario: Convocation de la séance
    Quand "N'Guessan" convoque une séance le 10/12/2026 avec le dossier "DSO-ENT01-2026-000015"
    Alors le dossier passe au statut "En examen"
    Et les membres de la commission sont notifiés

  Scénario: Avis manquant
    Étant donné la séance tenue avec les avis saisis pour A et B seulement
    Quand "N'Guessan" génère le PV
    Alors la génération est refusée avec le code "AVIS_MANQUANT" et le bien C est cité

  Scénario: Quorum non atteint
    Étant donné le PV signé par "Koffi" et "Diabaté" seulement
    Quand "N'Guessan" soumet le PV à l'approbation
    Alors la soumission est refusée avec le code "QUORUM_NON_ATTEINT"
    Et le message indique « Quorum non atteint : 2 signatures sur 3 requises »

  Scénario: Approbation par le directeur du patrimoine
    Étant donné les avis « réformer » pour A et B, « réparer » pour C, et une VNC totale de 1 200 000 XOF pour A et B
    Et le PV "PRF-ENT01-2026-000004" signé par "Koffi", "Diabaté" et "Konan"
    Quand "Traoré" approuve le PV
    Alors A et B passent au statut "REFORME"
    Et C revient à son statut antérieur "EN_SERVICE" et un incident est créé pour sa réparation
    Et le dossier passe au statut "Approuvé"

  Scénario: Avis réaffecter
    Étant donné l'avis « réaffecter » pour C
    Quand le PV est approuvé
    Alors C revient à son statut antérieur et une tâche « Réaffecter le bien » est créée pour "Kouassi"

  Scénario: Seuil dépassé
    Étant donné une VNC totale de 12 500 000 XOF pour les biens d'avis « réformer »
    Quand "Traoré" tente d'approuver le PV
    Alors l'approbation est refusée avec le code "SEUIL_APPROBATION_DEPASSE"
    Et la tâche d'approbation est adressée à "Assi" (direction générale)

  Scénario: Rejet du PV
    Quand "Traoré" rejette le PV avec le motif « Expertise technique insuffisante »
    Alors les biens A, B et C reviennent à leur statut antérieur
    Et le dossier passe au statut "Rejeté"

  Scénario: Renvoi à la commission
    Quand "Traoré" renvoie le PV à la commission avec le motif « Préciser le mode de sortie de B »
    Alors le dossier reste "En examen" et le secrétaire peut modifier les avis puis faire signer un nouveau PV

  Scénario: Séparation des tâches
    Étant donné le dossier proposé par "Traoré"
    Quand "Traoré" tente d'approuver le PV
    Alors l'approbation est refusée avec le code "SEPARATION_DES_TACHES"
```

### Interface
- Écran « Commissions de réforme » : composition, quorum, mandat, historique des séances.
- Écran « Séance » (adapté à la tablette) : ordre du jour, présents, grille des biens (photo, VNC, motif, état, avis, mode recommandé, justification), génération du PV, signature à l'écran par chaque présent.
- Tâche d'approbation : PV, synthèse des avis et des VNC, actions « Approuver », « Rejeter », « Renvoyer ».
- Mobile : saisie en séance sur tablette ; approbation sur smartphone.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Définir une commission | `DIRECTEUR_PATRIMOINE`, `ADMIN_FONCTIONNEL` | Entités du périmètre |
| Convoquer, saisir les avis, générer le PV | `MEMBRE_COMMISSION` désigné secrétaire | Dossiers de sa commission |
| Signer le PV | `MEMBRE_COMMISSION` présent | Dossiers de sa commission |
| Approuver, rejeter, renvoyer | `DIRECTEUR_PATRIMOINE` ou `DIRECTION` selon le seuil (≠ initiateur, ≠ secrétaire) | Entités du périmètre |

### Impacts
- Données : `commission_reforme` (membres, rôles, quorum, mandat), `seance_commission` (date, lieu, dossiers, présents), avis sur `ligne_dossier_sortie`, `pv_reforme` (numéro, document, signatures, VNC totale, autorité, décision).
- API : `GET/POST /commissions-reforme`, `POST /commissions-reforme/{id}/seances`, `POST /dossiers-sortie/{id}/examen`, `PUT /dossiers-sortie/{id}/lignes/{ligneId}/avis`, `POST /dossiers-sortie/{id}/pv-reforme`, `POST /pv-reforme/{id}/signatures`, `POST /pv-reforme/{id}/soumission`, `POST /dossiers-sortie/{id}/approbation|rejet|renvoi` ; événements `BienReforme`, `PropositionReformeRejetee`.
- Comptabilité : aucune écriture.
- Notifications : convocation des membres ; tâche d'approbation ; décision à l'initiateur et au gestionnaire ; tâche de réaffectation ; incident de réparation.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (Q-11 et Q-32 tranchées par le registre ; quorum et seuils paramétrables sans valeur livrée)
- [x] Maquette non nécessaire
- [x] Dépendances identifiées : US-080, US-091, US-093 (modèle de PV), US-094 (signature), module mouvement (incident, Q-55)

---

## US-082 — Exécuter la sortie et générer les écritures

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-SOR-03, EF-SOR-04 (F-SOR-03), EF-CPT-04 |
| Module | sortie |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant que** gestionnaire patrimoine (Kouassi), sous la validation du directeur financier (Bamba),
**je veux** enregistrer la sortie effective des biens réformés selon leur mode (cession, enchères, don, destruction, restitution) avec l'acte correspondant,
**afin que** les biens sortent du patrimoine, que leur VNC et le résultat de cession soient calculés et que les écritures soient générées automatiquement.

### Règles de gestion appliquées
- RG-SOR-02 : à l'exécution, amortissement jusqu'à la date de sortie, VNC, résultat de cession (prix − VNC), écritures.
- RG-CPT-03 : un bien sorti en cours d'exercice est amorti jusqu'à sa date de sortie, selon la convention de prorata de l'entité.
- RG-SOR-03 : le bien passe `SORTI` ; sa fiche reste consultable ; son code n'est jamais réattribué.
- RG-T06 : la date de sortie doit être dans une période ouverte (`PERIODE_CLOTUREE`).
- RG-CPT-04 : reprise totale du solde dérogatoire à la sortie (US-060).
- T18 : initiée par le gestionnaire, validée par la DAF.
- Q-36, Q-47 : transfert inter-sociétés par dossier technique de sortie (T22, à arbitrer).
- Règles de l'écran (décisions MOE) :
  - l'exécution porte sur une ou plusieurs lignes « Réformé » d'un dossier approuvé ; chaque ligne a un **mode de sortie** et une **date de sortie** ; un acte par mode (§0.5) est obligatoire (`ACTE_SORTIE_MANQUANT`) ;
  - **aperçu obligatoire** avant soumission, calculé par le moteur (module comptabilité §0.4) pour les deux plans : dotations restant à passer jusqu'à la date de sortie, cumul, dépréciations, VNC, résultat de cession = prix de cession hors taxes − VNC comptable, reprise dérogatoire, écritures prévues ;
  - **prix de cession** (Q-68) : saisi **hors taxes** ; la TVA éventuelle est facturée hors SIGP ; pour un prix global (lot d'enchères, vente groupée), le prix est réparti entre les biens **au prorata des VNC** (au prorata des valeurs d'origine si toutes les VNC sont nulles), la répartition restant modifiable avec un total inchangé ;
  - à la **validation** par la DAF : lignes de dotation de sortie comptabilisées (insertion seule) ; VNC, résultat (`resultatCession`) et reprise dérogatoire **figés** ; écritures `DOTATION`, `REPRISE_DEROGATOIRE`, `SORTIE` et `PRODUIT_CESSION` générées (US-057) ; plans « Clos » ; affectation clôturée ; bien `SORTI` ; **ordre de sortie** (`OSO`) généré pour la sortie physique ; code gelé ;
  - une exécution peut être **partielle** : le dossier est « Exécuté » dès la première ligne, puis « Clôturé » par le gestionnaire quand toutes les lignes sont exécutées ou retirées avec motif ;
  - le rejet ou le renvoi par la DAF n'a aucun effet comptable ; l'exécution peut être corrigée et resoumise ;
  - **transfert sortant inter-sociétés** : le dossier technique est créé automatiquement par la validation du transfert (US-041), sans commission ; son exécution ne calcule **pas** de résultat de cession, génère l'écriture `TRANSFERT_SORTANT` (compte de liaison à renseigner par la DAF) et n'apparaît pas dans l'état E06 des cessions ;
  - **restitution** d'un bien mis à disposition non immobilisé : aucune écriture, aucun plan concerné ;
  - une exécution validée ne s'annule pas dans le SIGP ; une erreur se corrige par une régularisation d'inventaire (nouvelle entrée, nouveau code) et une écriture de régularisation passée dans l'ERP (décision MOE, conforme à RG-SOR-03).

### Champs

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Numéro de l'exécution | Texte | C | `EXS-ENT01-2028-000003` |
| Lignes exécutées | Liste | O | Lignes « Réformé » du dossier |
| Mode de sortie (`modeSortie`) | Liste | O | §0.5 |
| Date de sortie | Date | O | Période ouverte ; ≥ date d'approbation du PV |
| Acte : type, numéro, date, document | | O | Selon le mode |
| Acquéreur / adjudicataire / bénéficiaire / prestataire | Texte / tiers | O selon le mode | |
| Enchères : lot, mise à prix, prix adjugé | | O si enchères | |
| Prix de cession HT (global ou par bien) et répartition | Montant | O si cession ou enchères | ≥ 0 |
| Aperçu par bien et par plan : dotations restantes, cumul, dépréciations, VNC, résultat, reprise dérogatoire | Montant | C | Figés à la validation |
| Écritures prévues | Liste | C | |
| Ordre de sortie | Document | C | `OSO-ENT01-2028-000003` |
| Statut | Liste | C | Brouillon, Soumise, Validée, Rejetée, Renvoyée |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Exécution de la sortie

  Contexte:
    Étant donné la convention « mois entiers » (valeur de test) sauf mention contraire
    Et le bien "ENT01-INF-2026-000100" de 1 200 000 XOF, valeur résiduelle 0, linéaire sur 60 mois depuis le 01/01/2026, au statut "REFORME"
    Et ses dotations comptables passées jusqu'au 30/11/2028, soit un cumul de 700 000 XOF, sans dépréciation
    Et la période "2028-12" ouverte et le schéma comptable complet

  Scénario: Cession avec plus-value
    Quand "Kouassi" saisit une cession au 31/12/2028 à 700 000 XOF HT avec l'acte de cession
    Alors l'aperçu présente une dotation de 20 000 XOF pour décembre 2028, un cumul de 720 000 XOF, une VNC de 480 000 XOF
    Et un résultat de cession de +220 000 XOF
    Quand "Kouassi" soumet et que "Bamba" valide
    Alors le bien passe au statut "SORTI" et son affectation est clôturée
    Et une écriture "SORTIE" est générée : débit 720 000 XOF (cumul des amortissements) et 480 000 XOF (VNC), crédit 1 200 000 XOF (valeur d'origine)
    Et une écriture "PRODUIT_CESSION" de 700 000 XOF est générée
    Et l'ordre de sortie "OSO-ENT01-2028-000003" est généré

  Scénario: Cession en cours d'exercice en jours réels
    Étant donné la convention « jours réels » et les dotations passées jusqu'au 31/12/2027, soit un cumul de 479 738 XOF
    Et la période "2028-03" ouverte
    Quand "Kouassi" saisit une cession au 31/03/2028 à 700 000 XOF HT
    Alors l'aperçu présente une dotation 2028 de 59 803 XOF (91 jours sur 1 826), un cumul de 539 541 XOF
    Et une VNC de 660 459 XOF et un résultat de cession de +39 541 XOF

  Scénario: Destruction
    Quand "Kouassi" saisit une destruction au 15/12/2028 avec le certificat de destruction et que "Bamba" valide
    Alors la dotation de décembre 2028 est de 20 000 XOF et la VNC de sortie de 480 000 XOF
    Et le résultat de sortie est de -480 000 XOF

  Scénario: Vente aux enchères avec prix global
    Étant donné trois biens réformés de VNC à la date de sortie 300 000 XOF, 200 000 XOF et 100 000 XOF
    Quand "Kouassi" saisit un PV d'adjudication d'un lot unique adjugé 900 000 XOF HT
    Alors le prix est réparti en 450 000 XOF, 300 000 XOF et 150 000 XOF
    Et les résultats sont de +150 000 XOF, +100 000 XOF et +50 000 XOF, soit +300 000 XOF

  Scénario: Reprise dérogatoire à la sortie
    Étant donné un plan fiscal linéaire sur 36 mois au cumul fiscal de 1 200 000 XOF au 31/12/2028
    Quand la cession au 31/12/2028 est validée
    Alors l'aperçu et les écritures comportent une reprise dérogatoire de 480 000 XOF

  Scénario: Acte manquant
    Quand "Kouassi" soumet une cession sans acte de cession
    Alors la soumission est refusée avec le code "ACTE_SORTIE_MANQUANT"

  Scénario: Période clôturée
    Étant donné la période "2028-11" clôturée
    Quand "Kouassi" saisit une date de sortie au 20/11/2028
    Alors la saisie est refusée avec le code "PERIODE_CLOTUREE"

  Scénario: Séparation des tâches
    Étant donné une exécution soumise par "Bamba"
    Quand "Bamba" tente de la valider
    Alors la validation est refusée avec le code "SEPARATION_DES_TACHES"

  Scénario: Exécution partielle puis clôture
    Étant donné le dossier "DSO-ENT01-2028-000005" approuvé avec deux biens réformés
    Quand l'exécution d'un seul bien est validée
    Alors le dossier passe au statut "Exécuté" et l'autre bien reste "REFORME"
    Quand l'exécution du second bien est validée et que "Kouassi" clôture le dossier
    Alors le dossier passe au statut "Clôturé"

  Scénario: Transfert sortant inter-sociétés
    Étant donné un transfert inter-sociétés de "ENT01" vers "ENT02" validé (US-041) pour un bien de 900 000 XOF au cumul de 300 000 XOF
    Quand le dossier technique de sortie est exécuté et validé
    Alors aucun résultat de cession n'est calculé
    Et une écriture "TRANSFERT_SORTANT" est générée selon le schéma comptable
    Et le bien n'apparaît pas dans l'état E06 des cessions

  Scénario: Bien sorti consultable
    Étant donné le bien au statut "SORTI"
    Quand "Kouassi" ouvre sa fiche
    Alors toutes les informations et l'historique sont consultables
    Et aucune action de modification ni de mouvement n'est proposée
```

### Interface
- Écran « Exécution de la sortie » depuis un dossier approuvé : sélection des lignes, mode et date par ligne, acte et tiers, prix (global avec répartition éditable ou par bien), **aperçu** par bien (deux plans), écritures prévues ; actions « Soumettre », puis pour la DAF « Valider », « Rejeter », « Renvoyer ».
- Ordre de sortie imprimable (PDF) pour le magasin ou le gardiennage.
- États spécifiques : aperçu périmé si la date ou le prix change (recalcul automatique) ; bandeau « Période clôturée ».
- Mobile : consultation et validation sur smartphone.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Saisir, soumettre, clôturer le dossier | `GESTIONNAIRE_PATRIMOINE` | Entités du périmètre |
| Valider, rejeter, renvoyer | `DIRECTEUR_FINANCIER` (≠ initiateur) | Entités du périmètre |
| Consulter | Rôles du §0.2 | Entités du périmètre |

### Impacts
- Données : `execution_sortie` (numéro, lignes, mode, date, acte, tiers, prix, répartition, statut), valeurs figées par ligne (`vncSortie`, `resultatCession`, reprise dérogatoire), `ordre_sortie`, statut et date de sortie du bien, plans « Clos ».
- API : `POST /dossiers-sortie/{id}/execution` (`Idempotency-Key`), `POST /dossiers-sortie/{id}/execution/apercu`, `POST /executions-sortie/{id}/soumission|validation|rejet|renvoi`, `GET /executions-sortie/{id}/ordre-sortie`, `POST /dossiers-sortie/{id}/cloture` ; événement `BienSorti`.
- Comptabilité : écritures `DOTATION` (jusqu'à la date de sortie), `REPRISE_DEROGATOIRE`, `SORTIE`, `PRODUIT_CESSION` ou `TRANSFERT_SORTANT` ; données de l'état E06 (US-101).
- Notifications : tâche de validation à la DAF ; validation au gestionnaire et au comptable ; information au détenteur dont l'affectation est clôturée.

### Definition of Ready
- [x] Critères d'acceptation testables (calculs vérifiés ; le cas jours réels est posé explicitement)
- [x] Règles de gestion validées (RG-SOR-02, RG-SOR-03, RG-CPT-03 ; Q-68 décidée par la MOE ; T22 suit l'hypothèse de Q-47)
- [x] Maquette non nécessaire
- [x] Dépendances identifiées : US-081, US-041 (transfert inter-sociétés), US-053 (moteur), US-056, US-057, US-060, US-101 (E06)

---

## US-083 — Déclarer une perte ou un vol

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-SOR-01 (F-SOR-01), EF-SOR-03 (F-SOR-03 : vol / perte), EF-SOR-04 |
| Module | sortie |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant que** détenteur (Yao) ou gestionnaire patrimoine (Kouassi),
**je veux** déclarer la perte ou le vol d'un bien, faire qualifier la déclaration, puis faire sortir le bien du patrimoine avec la plainte et l'éventuelle indemnité d'assurance,
**afin que** la disparition soit tracée, imputée si nécessaire et comptabilisée sans passer par la commission de réforme.

### Règles de gestion appliquées
- T11 : `EN_SERVICE` → `MANQUANT` à la qualification de la déclaration (ou décision sur un écart d'inventaire « manquant », US-078) ; ouverture d'un dossier de sortie motif PERTE ou VOL ; imputation à l'agent si applicable (RG-MVT-04).
- T12 : `MANQUANT` → `EN_SERVICE` si le bien est retrouvé avant l'exécution ; le dossier est annulé.
- T19 : `MANQUANT` → `SORTI`, initiée par le gestionnaire, validée par la DAF ; période ouverte.
- Q-39 : un bien manquant est amorti jusqu'à la date de sortie retenue.
- Q-35 : un bien en stock manquant ne change pas de statut ; Q-54 : un bien non reçu en transit reste en transit ; Q-55 : incident minimal en L1.
- RG-SOR-02, RG-SOR-03, RG-CPT-03 : calculs et effets de la sortie, comme US-082.
- RG-DRT-01 : la qualification est faite par un gestionnaire différent du déclarant.
- Règles de l'écran (décisions MOE) :
  - la **déclaration** (`DPV`) porte : bien, nature (perte ou vol), date et lieu du constat, circonstances, pièces (photos, attestation) ; le détenteur déclare depuis le portail (US-047) pour ses biens, le gestionnaire ou le chef de service pour les biens de son périmètre ;
  - la **qualification** par le gestionnaire (≠ déclarant) : acceptation → T11, création du dossier de sortie (`DSO`, motif PERTE ou VOL), choix de l'**imputation** à l'agent (oui / non) ; rejet motivé → le bien reste inchangé ;
  - **imputation** : si elle est retenue, la déclaration est transmise aux ressources humaines et aux finances, et le **quitus** de l'agent est bloqué (module mouvement, US-042) ; le directeur du patrimoine peut lever l'imputation avec un motif tracé ;
  - **pas de commission** : le dossier passe directement à l'exécution ;
  - **date de sortie retenue** : saisie à l'exécution, postérieure ou égale à la date du constat (`DATE_SORTIE_ANTERIEURE_CONSTAT`) et dans une période ouverte ; l'amortissement court jusqu'à cette date (Q-39) ;
  - un **vol** exige la plainte (numéro, date, autorité, document) avant l'exécution (`PLAINTE_OBLIGATOIRE`) ; la déclaration d'assurance est facultative ;
  - exécution validée par la DAF : prix 0, résultat = −VNC ; écritures `DOTATION`, `REPRISE_DEROGATOIRE`, `SORTIE` ;
  - **indemnité d'assurance** (Q-67) : saisie à l'exécution si elle est connue, ou plus tard en **complément** (montant, date, référence de l'assureur), validé par la DAF, tant que le dossier n'est pas clôturé ; elle génère l'écriture `INDEMNITE_ASSURANCE` (comptes à renseigner par la DAF) et figure dans l'état E06 à côté du résultat de sortie, sans le modifier ;
  - bien **retrouvé** : avant l'exécution → T12, dossier annulé, imputation levée ; après la sortie → régularisation d'inventaire avec un **nouveau code** (RG-SOR-03, le code d'origine reste gelé) ;
  - bien `EN_STOCK` ou `EN_TRANSIT` déclaré perdu ou volé : enregistré comme **incident** sans changement de statut (Q-35, Q-54, Q-55) ; sa sortie est **bloquée** en attendant Q-69.

### Champs

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Numéro de la déclaration | Texte | C | `DPV-ENT01-2028-000002` |
| Bien | Lien | O | Biens détenus (détenteur) ou du périmètre |
| Nature | Liste | O | Perte, vol |
| Date et lieu du constat, circonstances | Date / texte | O | Date ≤ date du jour |
| Pièces | Fichiers | F | |
| Qualification : décision, imputation, motif | | O | Par un gestionnaire ≠ déclarant |
| Plainte : numéro, date, autorité, document | | O si vol (avant exécution) | |
| Déclaration d'assurance : assureur, référence, date | | F | |
| Date de sortie retenue | Date | O à l'exécution | ≥ date du constat ; période ouverte |
| Indemnité : montant, date, référence | Montant | F | Complément possible avant clôture |
| Aperçu : cumul, VNC, résultat | Montant | C | Figés à la validation |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Perte ou vol

  Contexte:
    Étant donné la convention « mois entiers » (valeur de test)
    Et le bien "ENT01-INF-2026-000100" de 1 200 000 XOF linéaire sur 60 mois depuis le 01/01/2026, au statut "EN_SERVICE", affecté à "Yao"
    Et le schéma comptable complet, y compris l'événement "INDEMNITE_ASSURANCE"

  Scénario: Déclaration par le détenteur et qualification
    Quand "Yao" déclare depuis le portail le vol du bien constaté le 02/12/2028
    Alors la déclaration "DPV-ENT01-2028-000002" est créée et "Kouassi" est notifié
    Quand "Kouassi" qualifie la déclaration avec imputation à l'agent
    Alors le bien passe au statut "MANQUANT"
    Et un dossier de sortie motif « Vol » est créé
    Et la déclaration est transmise aux ressources humaines et aux finances
    Et le quitus de "Yao" est bloqué

  Scénario: Qualification par le déclarant
    Étant donné une déclaration créée par "Kouassi"
    Quand "Kouassi" tente de la qualifier
    Alors la qualification est refusée avec le code "SEPARATION_DES_TACHES"

  Scénario: Bien manquant amorti jusqu'à la sortie
    Étant donné le bien "MANQUANT" depuis le 02/12/2028 et ses dotations passées jusqu'au 30/11/2028, soit 700 000 XOF
    Et la plainte enregistrée
    Quand "Kouassi" exécute la sortie avec une date retenue du 15/12/2028 et que "Bamba" valide
    Alors le cumul est de 720 000 XOF et la VNC de sortie de 480 000 XOF
    Et le résultat de sortie est de -480 000 XOF
    Et le bien passe au statut "SORTI"

  Scénario: Vol sans plainte
    Étant donné un dossier motif « Vol » sans plainte enregistrée
    Quand "Kouassi" soumet l'exécution
    Alors la soumission est refusée avec le code "PLAINTE_OBLIGATOIRE"

  Scénario: Date de sortie antérieure au constat
    Quand "Kouassi" saisit une date de sortie du 30/11/2028 pour un constat du 02/12/2028
    Alors la saisie est refusée avec le code "DATE_SORTIE_ANTERIEURE_CONSTAT"

  Scénario: Indemnité d'assurance en complément
    Étant donné la sortie validée au 15/12/2028 et le dossier non clôturé
    Et la période "2029-02" ouverte
    Quand "Kouassi" saisit une indemnité de 300 000 XOF reçue le 20/02/2029 et que "Bamba" la valide
    Alors une écriture "INDEMNITE_ASSURANCE" de 300 000 XOF est générée à la date du 20/02/2029
    Et le résultat de sortie reste de -480 000 XOF, l'indemnité étant présentée à côté dans l'état E06

  Scénario: Bien retrouvé avant l'exécution
    Étant donné le bien "MANQUANT" avec un dossier de vol non exécuté
    Quand "Kouassi" déclare le bien retrouvé et qu'un autre gestionnaire valide
    Alors le bien revient au statut "EN_SERVICE"
    Et le dossier de sortie est annulé et l'imputation levée

  Scénario: Bien retrouvé après la sortie
    Étant donné le bien au statut "SORTI" à la suite d'une perte
    Quand le bien est retrouvé lors d'un inventaire
    Alors il est enregistré par une régularisation d'inventaire sous un nouveau code
    Et le code "ENT01-INF-2026-000100" reste gelé

  Scénario: Levée de l'imputation
    Étant donné une imputation à "Yao"
    Quand "Traoré" lève l'imputation avec le motif « Vol avec effraction constaté par la police »
    Alors le quitus de "Yao" n'est plus bloqué par cette déclaration et la levée est tracée

  Scénario: Bien en stock déclaré perdu
    Étant donné le bien "ENT01-PORT-2026-000050" au statut "EN_STOCK"
    Quand "Kouassi" déclare sa perte
    Alors un incident est enregistré et le bien reste "EN_STOCK"
    Et la création du dossier de sortie est refusée avec le code "BIEN_TRANSITION_INTERDITE"
```

### Interface
- Portail du détenteur (US-047) : bouton « Déclarer une perte ou un vol » sur chaque bien détenu ; formulaire court adapté au smartphone (photos, géolocalisation facultative).
- Écran « Déclarations de perte ou de vol » du gestionnaire : file à qualifier, décision, imputation ; lien vers le dossier de sortie.
- Dossier de perte ou de vol : plainte, assurance, exécution (aperçu comme US-082), indemnité en complément, action « Bien retrouvé ».
- Mobile : déclaration sur smartphone ; qualification et exécution sur ordinateur ou tablette ; validation sur smartphone.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Déclarer | `DETENTEUR` (ses biens), `GESTIONNAIRE_PATRIMOINE`, `CHEF_SERVICE` | Biens détenus ou du périmètre |
| Qualifier, rejeter, déclarer retrouvé | `GESTIONNAIRE_PATRIMOINE` (≠ déclarant) | Biens du périmètre |
| Lever une imputation | `DIRECTEUR_PATRIMOINE` | Entités du périmètre |
| Exécuter, saisir l'indemnité | `GESTIONNAIRE_PATRIMOINE` | Entités du périmètre |
| Valider l'exécution et l'indemnité | `DIRECTEUR_FINANCIER` (≠ initiateur) | Entités du périmètre |

### Impacts
- Données : `declaration_perte` (numéro, bien, nature, constat, déclarant, qualification, imputation, levée), `dossier_sortie` motif PERTE ou VOL (plainte, assurance, indemnités), `incident` pour les biens en stock ou en transit.
- API : `POST /declarations-perte` (`Idempotency-Key`), `POST /declarations-perte/{id}/qualification|rejet`, `POST /declarations-perte/{id}/levee-imputation`, `POST /dossiers-sortie/{id}/lignes/{ligneId}/retrouve`, `POST /dossiers-sortie/{id}/execution` (`Idempotency-Key`), `POST /dossiers-sortie/{id}/indemnites` (`Idempotency-Key`), `POST /indemnites/{id}/validation|rejet` ; événements `BienDeclareManquant`, `BienRetrouve`, `BienSorti`.
- Comptabilité : écritures `DOTATION`, `REPRISE_DEROGATOIRE`, `SORTIE`, `INDEMNITE_ASSURANCE` ; données de l'état E06.
- Notifications : gestionnaire à la déclaration ; ressources humaines et finances en cas d'imputation ; détenteur à chaque décision ; DAF pour la validation.

### Definition of Ready
- [x] Critères d'acceptation testables (calculs vérifiés)
- [x] Règles de gestion validées pour les biens `EN_SERVICE` (T11, T12, T19, Q-39 ; Q-67 décidée par la MOE)
- [ ] Comportement de sortie d'un bien `EN_STOCK` ou `EN_TRANSIT` perdu ou volé : **non défini** (Q-69)
- [x] Maquette non nécessaire
- [x] Dépendances identifiées : US-041, US-042 (quitus), US-047 (portail), US-078 (écart « manquant »), US-082

---

## Synthèse de l'état de préparation

| Story | État | Commentaire |
|-------|------|-------------|
| US-080 | Prête | Q-11, Q-34, Q-40, Q-41 tranchées |
| US-081 | Prête | Q-11 et Q-32 tranchées par le registre ; quorum et seuils paramétrables sans valeur livrée ; avis « réparer » traité selon Q-11 (retour au statut antérieur) malgré T16 |
| US-082 | Prête | Q-68 (prix HT et répartition) décidée par la MOE ; transfert sortant selon l'hypothèse de Q-47 |
| US-083 | **Prête** | Biens en stock ou en transit : déclaration qualifiée ⇒ T23 / T24 vers `MANQUANT`, puis dossier de perte (R-01, Q-69 débloquée) ; Q-67 (indemnité) décidée par la MOE |

## Questions ouvertes

| ID | Question | Destinataire | Hypothèse / décision MOE appliquée | Stories |
|----|----------|--------------|-------------------------------------|---------|
| Q-67 | Quand et comment enregistrer l'indemnité d'assurance (à l'exécution, en complément, plusieurs versements) ? Quels comptes ? | DAF | Saisie à l'exécution ou en complément tant que le dossier n'est pas clôturé, validée par la DAF ; écriture `INDEMNITE_ASSURANCE` distincte du résultat de sortie ; comptes à renseigner par la DAF | US-083, US-082 |
| Q-68 | Le prix de cession est-il saisi hors taxes ? Comment répartir un prix global entre plusieurs biens ? | DAF | Prix hors taxes, TVA facturée hors SIGP ; répartition au prorata des VNC (des valeurs d'origine si toutes les VNC sont nulles), modifiable à total constant | US-082 |
| Q-69 | Comment sortir un bien `EN_STOCK` ou `EN_TRANSIT` perdu ou volé, alors que Q-35 et Q-54 maintiennent son statut et qu'aucune transition vers `MANQUANT` ou `SORTI` n'existe depuis ces statuts (voir aussi Q-47 et Q-71 de `module-inventaire.md`, même lacune côté inventaire) ? | DPAT, DAF | **Bloquant pour ce cas** : enregistrement d'un incident sans changement de statut ; création du dossier de sortie refusée (`BIEN_TRANSITION_INTERDITE`) en attendant l'ajout d'une transition (proposition alignée sur Q-71 : `EN_STOCK` / `EN_TRANSIT` → `MANQUANT` sur déclaration qualifiée) | US-083 |

> Les questions Q-60 à Q-66 sont posées dans `module-comptabilite.md`.

