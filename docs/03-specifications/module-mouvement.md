# Spécifications — Module Mouvements et portail détenteur (US-040 à US-047)

| Champ | Valeur |
|-------|--------|
| Phase | 3 — Spécifications fonctionnelles |
| Modules | `mouvement`, `portail` |
| Lot | L1 (prêt temporaire EF-MVT-03 en L2) |
| Version / date | 0.1 — 30/11/2026 |
| Statut | Rédigé — en attente de validation |
| Entrées | Registre des décisions v1.0 ; note de cadrage v1.0 ; glossaire, modèle du domaine, règles de gestion v1.0 ; CDC Partie II (F-MVT, §14, §15) ; dossier d'architecture v1.0 ; `module-patrimoine-acquisition.md` v0.1 |

---

## 0. Dispositions communes aux écrans du module

Ces dispositions s'appliquent à toutes les stories du module ; chaque story ne précise que
ce qui en diffère.

### 0.1 Comportement standard des écrans

Les dispositions du §0.2 de `module-referentiel.md` et du §0.1 de
`module-patrimoine-acquisition.md` s'appliquent. Différences propres au module :

| Situation | Comportement attendu |
|-----------|----------------------|
| Mobile | Ordinateur et tablette : toutes les fonctions ; signature manuscrite du détenteur sur tablette. Smartphone : consultation, **plus** le panier par scan (US-045), la réception d'un bordereau inter-sites par scan (US-041) et l'intégralité du portail détenteur (US-047) (décision MOE) |
| Bien non éligible | Lors de l'ajout d'un bien à une pièce, le motif est affiché sur la ligne (code d'erreur métier) ; la pièce reste modifiable sans ce bien |
| Pièce en attente de signature | Bandeau « En attente de la signature de <détenteur> depuis le <date> » ; actions « Relancer » et « Signer sur tablette » pour le gestionnaire |
| Parcours court | Une affectation complète tient en 3 écrans au plus (ENF-ERG-03) : sélection des biens → détenteur et local → récapitulatif et soumission |

### 0.2 Cycle de vie d'une pièce de mouvement (`PieceMouvement`)

Statuts (CDC F-MVT-02, `modele-domaine.md` §3) : Brouillon → Soumis → En validation →
**Validé** → (Expédié → Réceptionné, transferts inter-sites et inter-entités) → Clôturé ;
ou Rejeté (motif obligatoire) ; ou Annulé.

- **Engagement (RG-MVT-01)** : un bien est engagé (`engagementPieceId`) dès la
  **soumission** de la pièce qui le contient, jusqu'à son statut Clôturé, Rejeté ou
  Annulé ; un brouillon n'engage pas, mais l'ajout d'un bien déjà engagé y est refusé
  (`BIEN_DEJA_ENGAGE`, avec le n° de la pièce) et le contrôle est refait à la soumission
  (décision MOE).
- **Éligibilité** : statut compatible avec la transition visée (`modele-domaine.md` §2.1),
  sinon `BIEN_TRANSITION_INTERDITE` ; bien proposé à la réforme → `BIEN_EN_REFORME`
  (RG-SOR-01) ; partie d'un lot → `MOUVEMENT_PARTIEL_LOT_INTERDIT` (Q-41).
- **Campagne d'inventaire (RG-INV-02)** : si le bien est dans le périmètre d'une campagne
  ouverte, la pièce est refusée (`CAMPAGNE_INVENTAIRE_OUVERTE`) ou acceptée avec
  avertissement, selon le paramétrage de la campagne.
- **Période (RG-T06)** : la date d'effet doit appartenir à une période ouverte ; toutes
  les pièces du module sont traitées comme à impact comptable (mise en service, centre
  de coût, sortie inter-entités), **sauf** le changement de local sans changement de
  structure (décision MOE).
- **Séparation des tâches (RG-DRT-01, Q-09)** : non désactivable ; aucun valideur ni
  réceptionnaire d'une étape ne peut être l'initiateur, même par délégation
  (`SEPARATION_DES_TACHES`). La signature du détenteur n'est pas une validation : le
  détenteur peut être l'initiateur d'une demande sans que cela l'empêche de signer.
- **Numérotation (RG-T07)** : numéro définitif attribué dans la transaction de validation
  (dossier d'architecture §6.2) ; un brouillon porte un identifiant provisoire.
- **Verrouillage (RG-T04)** : une pièce validée n'est plus modifiable ; toute correction
  passe par une contre-pièce (US-046).
- **Seuils (Q-32)** : le valideur est déterminé par le circuit et le seuil de montant de
  son profil ; le montant de référence est la VNC cumulée des biens de la pièce (valeur
  d'origine pour un bien pas encore amorti).
- **Signature (Q-18)** : signature simple (validation authentifiée et horodatée,
  `SignatureSimple`) sur le portail, ou signature manuscrite sur tablette, ou PV papier
  signé et scanné, joint par le gestionnaire.

### 0.3 Types de pièces, préfixes et circuits par défaut

Préfixes (décision MOE, sauf `PPC` repris de `regles-de-gestion.md`) et circuits par défaut,
paramétrables sans développement (US-090) dans le respect de RG-DRT-01 :

| Type (`typePiece`) | Préfixe | Circuit par défaut | Signature du détenteur |
|--------------------|---------|--------------------|------------------------|
| `PV_PRISE_EN_CHARGE` | `PPC` | Chef de service receveur sous son seuil, sinon directeur du patrimoine | Oui (dernière étape) |
| `BORDEREAU_TRANSFERT` — changement de local | `BTR` | Gestionnaire patrimoine (autre que l'initiateur) ou directeur du patrimoine | Non (même détenteur) |
| `BORDEREAU_TRANSFERT` — inter-services | `BTR` | Chef du service cédant → chef du service receveur → directeur du patrimoine | Oui, nouveau détenteur si `EN_SERVICE` |
| `BORDEREAU_TRANSFERT` — inter-sites | `BTR` | Idem inter-services + étape logistique (Q-56), puis expédition et réception | Oui, à la réception si `EN_SERVICE` |
| `BORDEREAU_TRANSFERT` — inter-entités | `BTR` | Directeur du patrimoine cédant → directeur du patrimoine receveur → directeur financier cédant (CDC F-MVT-02 « + finances »), puis expédition et réception | Oui, à la réception chez le receveur |
| `PV_DECHARGE` | `PVD` | Directeur du patrimoine | Oui (détenteur qui restitue) |
| `AttestationNonDetention` | `ATT` | Signée par le directeur du patrimoine (≠ demandeur) | — |
| Contre-pièce d'annulation | `ANN` | Même circuit que la pièce annulée | Selon la pièce annulée |

### 0.4 Permissions par défaut (CDC §15, ligne « Affectation / transfert / prêt »)

| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Consulter les pièces | `GESTIONNAIRE_PATRIMOINE`, `DIRECTEUR_PATRIMOINE`, `DIRECTEUR_FINANCIER`, `CHEF_SERVICE` (pièces de sa structure), `AUDITEUR` | Entités, sites, structures du périmètre |
| Créer, soumettre | `GESTIONNAIRE_PATRIMOINE` ; `CHEF_SERVICE` pour les affectations et transferts au départ de sa structure ; `GESTIONNAIRE_PARC_AUTO` pour les véhicules | Périmètre |
| Valider (étape du circuit) | `DIRECTEUR_PATRIMOINE`, `CHEF_SERVICE` (sous son seuil), `DIRECTEUR_FINANCIER` (inter-entités) — toujours ≠ initiateur | Périmètre, seuil de montant (Q-32) |
| Signer | `DETENTEUR` (ses PV) ; responsable de la structure détentrice pour une affectation collective ou pool | Ses pièces |
| Administrer techniquement | `ADMIN_SYSTEME` : aucun droit d'écriture métier (Q-23) | — |

### 0.5 Conventions d'API

Conventions du §0.5 de `module-patrimoine-acquisition.md`. Ressources du module :

- `POST /pieces-mouvement` — création (`typePiece`, en-tête, lignes) ; **`Idempotency-Key` obligatoire** ;
  raccourcis mono-bien `POST /biens/{id}/affectations`, `POST /biens/{id}/transferts`,
  `POST /biens/{id}/restitutions` (même en-tête obligatoire), qui créent la même ressource ;
- `PATCH /pieces-mouvement/{id}` (brouillon, `If-Match`), `POST /pieces-mouvement/{id}/lignes`,
  `DELETE /pieces-mouvement/{id}/lignes/{ligneId}` (brouillon uniquement) ;
- actions : `POST /pieces-mouvement/{id}/soumission|validation|rejet|renvoi|annulation|expedition|reception|signatures` ;
- `GET /pieces-mouvement/{id}/document` (PDF numéroté avec QR d'authenticité).

### 0.6 Comptabilité : principes communs

- Les mouvements internes à une entité ne génèrent **pas d'écriture générale** ; ils
  produisent des événements analytiques (`BienAffecte`, `TransfertReceptionne`) consommés
  par le module `comptabilite` : la ventilation des dotations par centre de coût suit
  l'affectation active à chaque date ; la règle de ventilation sur une période (prorata ou
  situation de fin de période) est un paramètre du module comptabilité (US-053, US-057),
  **non fixé ici**.
- La **première** mise en service (T03) déclenche `BienMisEnService` et la création des
  plans (RG-CPT-01, US-051).
- Le transfert inter-entités génère les écritures de liaison des deux entités selon le
  schéma comptable (événements `TRANSFERT_SORTANT` chez le cédant, `ENTREE_TRANSFERT`
  chez le receveur ; comptes US-056, aucun compte livré).
- Les montants des exemples Gherkin sont des **valeurs de test**.

---

## US-040 — Affecter des biens (PV de prise en charge)

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-MVT-01 (F-MVT-01), EF-WKF-03 (signature simple, Q-18), ENF-ERG-03 |
| Module | mouvement |
| Priorité | Must |
| Lot | L1 (signature avancée en L2) |

### Récit
**En tant que** gestionnaire patrimoine (Kouassi) ou chef de service (Coulibaly),
**je veux** affecter un ou plusieurs biens à un agent, un service ou un pool, dans un local, par un PV de prise en charge validé et signé par le détenteur,
**afin que** chaque bien ait un responsable identifié et que sa mise en service soit datée et justifiée.

### Règles de gestion appliquées
- RG-MVT-01 : bien `EN_STOCK` ou `EN_SERVICE`, non engagé dans une autre pièce.
- RG-ACQ-04 : passage `EN_SERVICE` conditionné à une étiquette confirmée (`ETIQUETTE_NON_CONFIRMEE`), une localisation et une date de mise en service.
- T03 : `EN_STOCK` → `EN_SERVICE` à la validation du PV ; réaffectation `EN_SERVICE` → `EN_SERVICE` (`modele-domaine.md` §2.1).
- RG-BIEN-03 : une seule affectation active ; la précédente se termine la veille de la date d'effet.
- RG-BIEN-02, RG-CPT-01 : à la première mise en service, `dateMiseEnService` ≥ `dateAcquisition` ; point de départ de l'amortissement.
- RG-ADM-01 : un agent sans compte peut être détenteur ; il signe sur tablette ou sur papier scanné.
- RG-SOR-01 (`BIEN_EN_REFORME`), RG-INV-02, RG-T06, RG-DRT-01, RG-T07 (§0.2).
- Q-41 : un lot s'affecte en entier (`MOUVEMENT_PARTIEL_LOT_INTERDIT`).
- Q-32 : valideur selon le seuil, montant de référence = VNC.
- Règles de l'écran (décisions MOE) :
  - le détenteur est un **agent actif** (affectation individuelle) ou une **structure active** (affectation collective ou pool) ; un agent « Parti » n'est pas proposé ;
  - la structure de rattachement est celle de l'agent pour une affectation individuelle ; elle détermine le centre de coût ;
  - la date d'effet est ≤ date du jour et dans une période ouverte ; à la première mise en service, `dateMiseEnService` vaut la date d'effet, ou la date effective portée par la fiche (immobilisation en cours, US-024) ; elle peut être antérieure à la date d'effet si elle reste dans une période ouverte ;
  - la **signature du détenteur est la dernière étape** du circuit : les effets (statut, affectation, plans) s'appliquent et le numéro est attribué quand la pièce est approuvée **et** signée ; un refus de signer (motif obligatoire) rejette la pièce et lève l'engagement ;
  - pour une affectation collective ou pool, le signataire est le responsable de la structure détentrice ;
  - en **réaffectation**, l'ancien détenteur est notifié ; la pièce vaut décharge pour lui et figure dans son historique ; il ne signe pas ;
  - les composants et accessoires du bien sont proposés dans la même pièce (US-025) ;
  - une relance automatique du signataire est envoyée selon le délai d'étape du circuit (US-090), puis escalade au gestionnaire.

### Champs

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| N° de PV | Texte | C | `PPC-…` à la validation |
| Type d'affectation | Liste | O | Individuelle, collective, pool (`typeAffectation`) |
| Détenteur | Agent ou structure | O | Actif, dans le périmètre |
| Structure de rattachement | Lien | C | Celle de l'agent ; modifiable pour un pool |
| Local | Lien `Localisation` (local) | O | Actif |
| Projet | Lien | F | Axe d'affectation (EF-MVT-01) |
| Date d'effet | Date | O | ≤ aujourd'hui ; période ouverte |
| Motif, observations | Texte | F | |
| Lignes : bien | Lien | O | Éligible (§0.2) |
| Lignes : état constaté | Liste (référentiel) | O | Neuf, bon, moyen, mauvais, hors service |
| Lignes : date de mise en service | Date | C / O | À la première mise en service ; ≥ `dateAcquisition` |
| Lignes : ancien détenteur | Lien | C | Réaffectation |
| Mode de signature | Liste | O | Portail, tablette, papier scanné |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Affectation par PV de prise en charge

  Contexte:
    Étant donné l'entité "ENT01", la période de novembre 2026 ouverte
    Et le seuil de validation du chef de service "Coulibaly" fixé à 5 000 000 XOF (valeur de test)
    Et le bien "ENT01-PORT-2026-000042" au statut "En stock", étiquette confirmée, valeur d'origine 650 000 XOF

  Scénario: Première affectation et mise en service
    Quand "Kouassi" crée un PV de prise en charge du bien pour l'agent "Yao", local "B2-104",
      date d'effet 25/11/2026, état "Neuf"
    Et le soumet
    Et que "Coulibaly" l'approuve
    Et que "Yao" le signe sur le portail
    Alors le PV reçoit un numéro "PPC-ENT01-2026-…"
    Et le bien passe au statut "En service" avec "Yao" pour détenteur et "B2-104" pour local
    Et sa date de mise en service est le 25/11/2026
    Et ses plans d'amortissement sont créés à partir du 25/11/2026
    Et "Yao" est notifié de l'affectation

  Scénario: Étiquette non confirmée
    Étant donné un bien "En stock" dont l'étiquette n'a pas été confirmée par scan
    Quand un PV de prise en charge le concernant est soumis
    Alors la soumission est refusée avec le code "ETIQUETTE_NON_CONFIRMEE"

  Scénario: Bien déjà engagé
    Étant donné le bien inclus dans le bordereau "BTR-ENT01-2026-000031" au statut "Soumis"
    Quand "Kouassi" l'ajoute à un PV de prise en charge
    Alors l'ajout est refusé avec le code "BIEN_DEJA_ENGAGE" et le n° "BTR-ENT01-2026-000031"

  Scénario: Bien proposé à la réforme
    Étant donné un bien au statut "Proposé à la réforme"
    Quand il est ajouté à un PV de prise en charge
    Alors l'ajout est refusé avec le code "BIEN_EN_REFORME"

  Scénario: Réaffectation
    Étant donné un bien affecté à "Kouassi", local "B2-104", depuis le 01/02/2026
    Quand une réaffectation à "Traoré", local "B3-201", au 01/06/2026 est validée et signée
    Alors l'affectation à "Kouassi" se termine le 31/05/2026
    Et une seule affectation est active à partir du 01/06/2026
    Et "Kouassi" est notifié du retrait du bien

  Scénario: Montant au-delà du seuil du chef de service
    Étant donné un PV portant des biens d'une VNC totale de 7 200 000 XOF
    Quand "Kouassi" le soumet
    Alors la tâche de validation est assignée au directeur du patrimoine "Traoré" et non à "Coulibaly"

  Scénario: Refus de signature
    Étant donné un PV approuvé par "Coulibaly" en attente de la signature de "Yao"
    Quand "Yao" refuse de signer avec le motif "Le bien livré n'est pas celui du PV"
    Alors le PV passe au statut "Rejeté" sans numéro définitif
    Et le bien reste "En stock" et n'est plus engagé
    Et "Kouassi" est notifié du motif

  Scénario: Agent sans compte
    Étant donné l'agent "M0457" sans compte utilisateur
    Quand le PV approuvé est signé par l'agent sur la tablette du gestionnaire
    Alors la signature manuscrite est enregistrée avec l'horodatage serveur
    Et les effets de l'affectation s'appliquent

  Scénario: L'initiateur ne peut pas valider
    Étant donné un PV soumis par "Coulibaly"
    Quand "Coulibaly" tente de l'approuver
    Alors l'approbation est refusée avec le code "SEPARATION_DES_TACHES"
    Et la tâche est proposée au valideur suivant du circuit

  Scénario: Partie d'un lot
    Quand "Kouassi" tente d'affecter 10 chaises du lot de 50 "ENT01-CHAIS-2026-000005"
    Alors l'opération est refusée avec le code "MOUVEMENT_PARTIEL_LOT_INTERDIT"
    Et l'action « Éclater le lot » est proposée

  Scénario: Campagne d'inventaire en mode bloquant
    Étant donné une campagne ouverte en mode "bloquer les mouvements" sur le site du bien
    Quand le PV est soumis
    Alors il est refusé avec le code "CAMPAGNE_INVENTAIRE_OUVERTE"

  Scénario: Agent parti
    Étant donné l'agent "Yao" au statut "Parti"
    Quand "Kouassi" cherche un détenteur
    Alors "Yao" n'est pas proposé
```

### Interface
- Assistant « Affecter » en 3 écrans (ENF-ERG-03) : biens (liste, scan ou panier) → détenteur, type, local, date, état par ligne → récapitulatif (valideur prévu, signataire, mode de signature) et « Soumettre ».
- Fiche du PV : lignes, circuit (étapes, signatures), document PDF, historique ; pour le gestionnaire, boutons « Signer sur tablette » (pavé de signature plein écran) et « Joindre le PV papier signé ».
- Mobile : sur smartphone, création possible depuis le panier (US-045) ; signature par le détenteur sur le portail (US-047).

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Créer, soumettre | `GESTIONNAIRE_PATRIMOINE`, `CHEF_SERVICE` (biens et agents de sa structure), `GESTIONNAIRE_PARC_AUTO` (véhicules) | Périmètre |
| Approuver | `CHEF_SERVICE` de la structure receveuse sous son seuil ; sinon `DIRECTEUR_PATRIMOINE` (≠ initiateur) | Périmètre, seuil |
| Signer | `DETENTEUR` concerné ; responsable de la structure détentrice (collective, pool) | Ses pièces |
| Recueillir une signature sur tablette, joindre un PV papier | `GESTIONNAIRE_PATRIMOINE` | Périmètre |

### Impacts
- Données : `piece_mouvement`, `ligne_mouvement` (origine, destination, état constaté), `affectation` (intervalle de dates, contrainte d'exclusion), `signature_simple`, `bien` (statut, `dateMiseEnService`, `engagementPieceId`).
- API : `POST /pieces-mouvement` (`typePiece = PV_PRISE_EN_CHARGE`, `Idempotency-Key`) ou `POST /biens/{id}/affectations` ; `POST /pieces-mouvement/{id}/soumission|validation|rejet|renvoi|signatures` ; `GET /pieces-mouvement/{id}/document` ; événements `BienAffecte`, `BienMisEnService`.
- Comptabilité : création des plans à la première mise en service (US-051) ; événement analytique de centre de coût (§0.6).
- Notifications : tâche au valideur ; demande de signature au détenteur (application, e-mail) ; relance puis escalade ; « bien affecté / retiré » au nouveau et à l'ancien détenteur (F-WKF-05).

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (CDC F-MVT-01, Q-18, Q-32, Q-41 ; règles d'écran décidées par la MOE)
- [x] Maquette non nécessaire (parcours décrit)
- [x] Dépendances identifiées : US-017 (agents), US-023 (étiquetage), US-024 (date effective), US-047 (signature portail), US-051 (plans), US-090 / US-091 (circuit), US-093 (modèle de PV), US-094 (signature)

---

## US-041 — Transférer des biens (local, service, site, entité)

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-MVT-02 (F-MVT-02) |
| Module | mouvement |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant que** gestionnaire patrimoine (Kouassi),
**je veux** transférer des biens vers un autre local, un autre service, un autre site ou une autre société du groupe par un bordereau validé selon le circuit propre à chaque type,
**afin que** la localisation, la structure, le centre de coût et, le cas échéant, la société propriétaire de chaque bien soient toujours exacts et justifiés.

### Règles de gestion appliquées
- RG-MVT-01 : bien `EN_SERVICE` ou `EN_STOCK`, non engagé.
- RG-MVT-02 : transfert inter-sites → statut `EN_TRANSIT`, bien à la charge du cédant jusqu'à la réception (T05 / T06 depuis `EN_SERVICE`, T20 / T21 depuis `EN_STOCK`, Q-33) ; le statut d'arrivée est toujours le statut de départ.
- RG-MVT-03 : la réception constate l'état ; un écart (manquant, endommagé) ouvre un incident.
- Q-36 : transfert inter-entités = sortie chez le cédant (`SORTI`, mode `TRANSFERT_SORTANT`) + nouveau bien chez le receveur (mode `TRANSFERT_ENTRANT`, valeur brute et cumul repris), fiches liées par `bienOrigineId`, nouveau code.
- RG-CPT-03 : chez le cédant, amortissement jusqu'à la date de sortie.
- RG-BIEN-03, RG-CYC-01, RG-SOR-01, RG-INV-02, RG-T06, RG-T04, RG-DRT-01, Q-41 (§0.2).
- RG-ADM-03 : un bien d'une structure désactivée reste rattaché à elle jusqu'à son transfert explicite ; la structure désactivée n'est jamais une destination.
- Règles de l'écran (décisions MOE) :
  - le **type de transfert** est déduit de l'origine et de la destination : même structure et même site → changement de local ; structures différentes, même site → inter-services ; sites différents, même entité → inter-sites ; entités différentes → inter-entités ;
  - pour un bien `EN_SERVICE`, le **détenteur de destination** est obligatoire (agent ou structure) sauf en changement de local (même détenteur) ; il signe le bordereau à la réception (inter-sites, inter-entités) ou à la validation (inter-services), ce qui vaut prise en charge ;
  - pour un bien `EN_STOCK`, la destination est un local de stockage, sans détenteur ;
  - **à l'expédition** (inter-sites) : l'affectation active du détenteur est clôturée à la date d'expédition ; le bien reste rattaché à la structure et au centre de coût cédants, sans local, jusqu'à la réception ;
  - **à la réception** : constat par ligne (reçu conforme, reçu endommagé, non reçu) ; la structure, le centre de coût et la nouvelle affectation prennent effet à la date de réception ;
  - une ligne **non reçue** laisse le bien `EN_TRANSIT`, ouvre un incident et maintient le bordereau au statut Expédié pour cette ligne ; son issue (réception tardive ou perte) relève de Q-54 ;
  - l'**incident** de RG-MVT-03 est un enregistrement `Incident` minimal en L1 (bien, pièce d'origine, type, description, photos, statut Déclaré / Clos), traité par le gestionnaire ; l'ordre de travail associé relève du lot 2 (Q-55) ;
  - **inter-entités** : la pièce est visible des deux entités par les rôles habilités de chacune ; à la réception validée chez le receveur, le bien du cédant passe `SORTI` (mode `TRANSFERT_SORTANT`) et une pièce de transfert entrant est créée en brouillon chez le receveur (US-022), dont la validation crée le nouveau bien `RECEPTIONNE` (T01), à étiqueter avec son nouveau code (US-023) ; la transition vers `SORTI` découle de Q-36 mais manque à la table des transitions (Q-47, « T22 ») ;
  - les composants et accessoires sont proposés dans la même pièce (US-025) ;
  - les biens d'une structure désactivée peuvent être transférés en masse depuis le lien proposé par US-010.

### Champs

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| N° de bordereau | Texte | C | `BTR-…` à la validation |
| Type de transfert | Liste | C | Déduit (règles ci-dessus) |
| Entité, site, structure, local de destination | Liens | O | Actifs ; structure désactivée interdite |
| Détenteur de destination | Agent ou structure | O si bien `EN_SERVICE` (sauf changement de local) | |
| Date d'effet / date d'expédition prévue | Date | O | Période ouverte |
| Motif | Liste (référentiel) | O | Ex. « Réorganisation » |
| Transporteur, référence de transport | Texte | F | Inter-sites, inter-entités |
| Lignes : bien, état au départ | Lien / liste | O | Éligible |
| Lignes : état à la réception, constat (reçu, endommagé, non reçu), photo | | O à la réception | Écart → incident |
| Date de réception | Date | O à la réception | ≥ date d'expédition ; période ouverte |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Transferts

  Scénario: Changement de local
    Étant donné le bien "ENT01-PORT-2026-000042" affecté à "Yao", local "B2-104"
    Quand "Kouassi" crée un bordereau vers le local "B2-110" du même service
    Et qu'un autre gestionnaire le valide
    Alors l'affectation de "Yao" est clôturée et une nouvelle affectation à "Yao" au local "B2-110" est créée
    Et le statut reste "En service"

  Scénario: Transfert inter-services sur le même site
    Étant donné le bien affecté à "Yao" du service "CPT", centre de coût "CC-120"
    Quand un bordereau vers le service "RH" et l'agent "M0612" est approuvé par le chef du service cédant,
      le chef du service receveur, puis "Traoré", et signé par "M0612"
    Alors le bien est rattaché au service "RH" et à son centre de coût à la date d'effet
    Et un événement analytique de changement de centre de coût est transmis à la comptabilité

  Scénario: Expédition inter-sites d'un bien en service
    Étant donné un bordereau inter-sites validé du site "Abidjan" vers le site "Bouaké" pour le bien
    Quand l'expédition est confirmée le 02/12/2026
    Alors le bien passe "En transit"
    Et il reste rattaché à la structure cédante jusqu'à la réception
    Et l'affectation de "Yao" se termine le 02/12/2026

  Scénario: Réception inter-sites conforme
    Étant donné le bien "En transit" vers "Bouaké"
    Quand le gestionnaire du site receveur constate « reçu, état Bon » le 05/12/2026 et que le responsable du site valide
    Et que le nouveau détenteur signe
    Alors le bien passe "En service" à "Bouaké" avec sa nouvelle affectation au 05/12/2026
    Et le bordereau passe "Réceptionné" puis "Clôturé"

  Scénario: Transfert entre magasins d'un bien en stock
    Étant donné le bien "ENT01-PORT-2026-000045" au statut "En stock" au magasin d'Abidjan
    Quand un bordereau vers le magasin de Bouaké est validé, expédié puis réceptionné
    Alors le bien passe "En transit" puis revient "En stock" au magasin de Bouaké
    Et aucune affectation à un détenteur n'est créée

  Scénario: Bien endommagé à l'arrivée
    Quand le receveur constate l'état "Mauvais" alors que l'état au départ était "Bon"
    Alors un incident est ouvert et rattaché au bordereau
    Et le gestionnaire du site cédant est notifié

  Scénario: Bien non reçu
    Quand le receveur constate une ligne « non reçue »
    Alors le bien reste "En transit"
    Et un incident est ouvert
    Et le bordereau reste "Expédié" pour cette ligne

  Scénario: Transfert inter-entités
    Étant donné le bien "ENT01-PORT-2025-000010" de "ENT01", valeur brute 900 000 XOF,
      cumul 300 000 XOF au 31/12/2026 (valeurs de test)
    Quand un bordereau vers "ENT02" est approuvé par "Traoré", par le directeur du patrimoine de "ENT02"
      et par "Bamba", puis expédié et réceptionné par "ENT02" le 31/12/2026
    Alors le bien "ENT01-PORT-2025-000010" passe "Sorti" avec le mode "TRANSFERT_SORTANT"
    Et son amortissement est arrêté au 31/12/2026
    Et une pièce de transfert entrant en brouillon est créée dans "ENT02" avec la valeur brute et le cumul repris
    Et les écritures de liaison sont générées selon les schémas comptables des deux entités

  Scénario: Transfert d'un bien sorti
    Étant donné un bien au statut "Sorti"
    Quand une pièce de transfert le concernant est soumise
    Alors elle est refusée avec le code "BIEN_TRANSITION_INTERDITE"

  Scénario: Destination désactivée
    Étant donné le service "INFO" désactivé
    Quand "Kouassi" choisit "INFO" comme destination
    Alors le service n'est pas proposé

  Scénario: Campagne d'inventaire en mode signalement
    Étant donné une campagne ouverte en mode "signaler les mouvements" sur le site du bien
    Quand un bordereau est soumis
    Alors il est accepté avec l'avertissement « Bien inclus dans la campagne INV-2026-01 »
    Et le transfert sera signalé dans le rapprochement de la campagne

  Scénario: Destination erronée sur un bordereau validé
    Étant donné un bordereau validé contenant une erreur de destination
    Quand le gestionnaire veut corriger la destination
    Alors la modification directe est refusée
    Et il peut créer une contre-pièce d'annulation liée au bordereau (US-046)
```

### Interface
- Assistant « Transférer » : biens → destination (entité, site, structure, local, détenteur) avec affichage du type déduit et du circuit prévu → récapitulatif.
- Fiche du bordereau : lignes avec état au départ et à l'arrivée, circuit, suivi d'expédition (dates, transporteur), incidents, documents (bordereau d'expédition et de réception PDF).
- Écran « Réceptions attendues » pour le site receveur : bordereaux expédiés vers le site ; réception par scan des biens, ligne par ligne.
- Mobile : la réception par scan est disponible sur smartphone et tablette (§0.1).

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Créer, soumettre, confirmer l'expédition | `GESTIONNAIRE_PATRIMOINE` du site / de l'entité cédante ; `CHEF_SERVICE` cédant (inter-services) | Périmètre cédant |
| Approuver | Selon le circuit (§0.3) : `CHEF_SERVICE` cédant et receveur, `DIRECTEUR_PATRIMOINE` (des deux entités en inter-entités), `DIRECTEUR_FINANCIER` cédant (inter-entités), étape logistique (Q-56) — toujours ≠ initiateur | Périmètres respectifs |
| Constater la réception | `GESTIONNAIRE_PATRIMOINE` du site / de l'entité receveuse (≠ initiateur) | Périmètre receveur |
| Valider la réception | Responsable du site receveur ou `DIRECTEUR_PATRIMOINE` receveur | Périmètre receveur |
| Signer | Détenteur de destination | Ses pièces |

### Impacts
- Données : `piece_mouvement` (type de transfert, dates d'expédition et de réception), `ligne_mouvement` (états au départ et à l'arrivée), `affectation`, `incident`, `bien` (statut, structure, `bienOrigineId` côté receveur).
- API : `POST /pieces-mouvement` (`typePiece = BORDEREAU_TRANSFERT`, `Idempotency-Key`) ou `POST /biens/{id}/transferts` ; `POST /pieces-mouvement/{id}/soumission|validation|rejet|renvoi|expedition|reception|signatures` ; `GET /sites/{id}/receptions-attendues` ; événements `TransfertExpedie`, `TransfertReceptionne`.
- Comptabilité : événements analytiques (inter-services, inter-sites) ; inter-entités : dotation du cédant jusqu'à la date de sortie (RG-CPT-03), écritures `TRANSFERT_SORTANT` et `ENTREE_TRANSFERT` (comptes US-056) ; plans du nouveau bien avec cumul repris (US-022, US-051).
- Notifications : tâches de validation à chaque étape ; avis d'expédition au site receveur ; incident au gestionnaire cédant ; « bien affecté / retiré » aux détenteurs.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (CDC F-MVT-02, Q-33, Q-36, Q-41 ; règles d'écran décidées par la MOE ; Q-54 à Q-56 appliquées en conception)
- [x] Maquette non nécessaire
- [x] Dépendances identifiées : US-022 (transfert entrant), US-023 (étiquetage du nouveau code), US-046, US-051, US-056, US-090 ; ajout de la transition de sortie technique « T22 » au modèle du domaine (Q-47), la règle métier étant déjà tranchée par Q-36

---

## US-042 — Enregistrer une restitution et délivrer le quitus

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-MVT-04 (F-MVT-04), EF-MVT-05 (attestation de non-détention) |
| Module | mouvement |
| Priorité | Must |
| Lot | L1 (déclenchement par le SIRH en L2, ENF-INT-06) |

### Récit
**En tant que** gestionnaire patrimoine (Kouassi),
**je veux** enregistrer la restitution des biens d'un agent (départ, mutation, fin de mission) avec un constat par bien, un PV de décharge signé et, si tout est restitué, une attestation de non-détention,
**afin de** dégager la responsabilité de l'agent, remettre les biens en stock et imputer les biens non restitués.

### Règles de gestion appliquées
- T04 : `EN_SERVICE` → `EN_STOCK` à la validation du PV de décharge (signé par le détenteur).
- RG-MVT-04 : un bien non restitué génère un dossier de perte imputable à l'agent, transmis aux RH et aux finances ; l'attestation n'est pas délivrée.
- T11 : le constat « manquant » validé fait passer le bien `MANQUANT` et ouvre un dossier de sortie de motif `PERTE` (module sortie, US-083).
- RG-MVT-03 (appliquée par analogie à la restitution, décision MOE) : un bien restitué endommagé ouvre un incident.
- RG-MVT-01, RG-BIEN-03, RG-T06, RG-T07, RG-DRT-01 (§0.2).
- US-017 : le passage d'un agent au statut « Parti » ouvre automatiquement une restitution.
- Règles de l'écran (décisions MOE) :
  - la restitution est préremplie avec **tous** les biens actuellement détenus par l'agent ; un bien peut en être retiré seulement s'il est conservé par l'agent (mutation interne : il fait alors l'objet d'un transfert, US-041) ;
  - constat par bien : restitué (avec état), endommagé (restitué, état et description obligatoires), manquant ;
  - les biens restitués et endommagés rejoignent un **local de stockage** désigné, au statut `EN_STOCK` ;
  - les biens manquants ne figurent pas sur le PV de décharge ; leur constat est validé dans la même pièce et déclenche T11 et le dossier de perte ;
  - si l'agent est **absent** (parti sans se présenter), le constat est signé par le gestionnaire et le chef de service avec la mention « agent absent » ; tous les biens non présentés sont alors constatés manquants ;
  - l'**attestation de non-détention** est délivrable quand l'agent n'a plus aucune affectation active, aucun bien engagé dans une pièce le concernant, et aucun dossier de perte imputé non clos ; elle est demandée par le gestionnaire, signée par le directeur du patrimoine, numérotée (`ATT-…`) et porte un QR de vérification d'authenticité (EF-WKF-04) ;
  - une affectation collective ou pool est restituée par le responsable de la structure (Coulibaly).

### Champs

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| N° de PV de décharge | Texte | C | `PVD-…` à la validation |
| Agent ou structure qui restitue | Lien | O | Détenteur d'au moins un bien |
| Motif | Liste (référentiel) | O | Départ, mutation, retraite, fin de contrat, fin de mission, autre |
| Date de restitution | Date | O | Période ouverte |
| Local de stockage de retour | Lien local | O | |
| Agent absent | Booléen | F | Signature par gestionnaire et chef de service |
| Lignes : bien, constat, état, description, photos | | O | Constat ∈ restitué, endommagé, manquant |
| Attestation : n°, date, signataire, QR | | C | Délivrable selon les règles ci-dessus |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Restitution et quitus

  Scénario: Restitution complète et délivrance du quitus
    Étant donné l'agent "Yao" détenant 3 biens et quittant l'entreprise le 31/12/2026
    Quand "Kouassi" enregistre la restitution des 3 biens, constat « restitué, état Bon », vers le magasin "MAG-01"
    Et que "Traoré" valide le PV de décharge et que "Yao" le signe
    Alors le PV reçoit un numéro "PVD-ENT01-2026-…"
    Et les 3 biens passent "En stock" au magasin "MAG-01"
    Et les 3 affectations de "Yao" sont clôturées au 31/12/2026
    Et l'attestation de non-détention de "Yao" devient délivrable

  Scénario: Délivrance de l'attestation
    Étant donné "Yao" n'ayant plus aucun bien ni dossier de perte ouvert
    Quand "Kouassi" demande l'attestation et que "Traoré" la signe
    Alors une attestation "ATT-ENT01-2026-…" est produite en PDF avec un QR de vérification
    Et "Yao" peut la télécharger sur le portail

  Scénario: Départ avec un bien manquant
    Étant donné l'agent "Yao" détenant 3 biens et quittant l'entreprise
    Quand le constat de restitution indique 2 biens restitués et 1 manquant et que la pièce est validée
    Alors le PV de décharge est généré pour les 2 biens
    Et le 3e bien passe "Manquant"
    Et un dossier de perte imputé à "Yao" est ouvert et transmis aux RH et aux finances
    Et l'attestation de non-détention n'est pas délivrée

  Scénario: Bien restitué endommagé
    Quand un bien est constaté « endommagé » avec la description "Charnière cassée" et une photo
    Alors le bien passe "En stock" avec l'état "Mauvais"
    Et un incident est ouvert et rattaché au PV de décharge

  Scénario: Ouverture automatique au départ de l'agent
    Étant donné l'agent "Yao" détenant 3 biens
    Quand "Kouassi" passe "Yao" au statut "Parti" au 31/12/2026
    Alors une restitution préremplie des 3 biens est créée en brouillon et assignée au gestionnaire du périmètre

  Scénario: Agent absent
    Étant donné l'agent "Yao" parti sans se présenter
    Quand "Kouassi" coche « agent absent » et que "Coulibaly" cosigne le constat
    Alors les biens non présentés sont constatés manquants
    Et le PV porte la mention « agent absent »

  Scénario: Attestation refusée
    Étant donné l'agent "Yao" ayant un bien dans un bordereau de transfert soumis
    Quand "Kouassi" demande l'attestation de non-détention
    Alors la demande est refusée avec la liste des biens et des pièces en cours

  Scénario: Vérification d'une attestation
    Quand un tiers scanne le QR de l'attestation "ATT-ENT01-2026-000017"
    Alors la page de vérification confirme le numéro, l'agent, la date et l'authenticité, sans autre donnée personnelle

  Scénario: Signature par un valideur initiateur refusée
    Étant donné une demande d'attestation créée par "Traoré"
    Quand "Traoré" tente de la signer
    Alors la signature est refusée avec le code "SEPARATION_DES_TACHES"
```

### Interface
- Écran « Restitution » : choix de l'agent ou de la structure → liste préremplie des biens détenus avec constat par ligne (boutons restitué / endommagé / manquant, photo) → local de retour, mode de signature → récapitulatif (biens au PV de décharge, biens manquants, conséquences : dossier de perte, quitus).
- Bandeau sur la fiche agent (US-017, US-043) : « Restitution à traiter » ; bouton « Délivrer l'attestation » actif seulement si les conditions sont réunies, sinon liste des empêchements.
- Mobile : constat sur tablette (photo, signature manuscrite) ; consultation sur smartphone.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Créer, soumettre une restitution | `GESTIONNAIRE_PATRIMOINE` ; `CHEF_SERVICE` (affectations collectives de sa structure) | Périmètre |
| Valider le PV de décharge | `DIRECTEUR_PATRIMOINE` (≠ initiateur) | Périmètre |
| Signer le PV de décharge | Détenteur qui restitue ; en son absence, gestionnaire et `CHEF_SERVICE` | Ses pièces / périmètre |
| Demander l'attestation | `GESTIONNAIRE_PATRIMOINE` | Périmètre |
| Signer l'attestation | `DIRECTEUR_PATRIMOINE` (≠ demandeur) | Périmètre |
| Télécharger son attestation | `DETENTEUR` | La sienne |

### Impacts
- Données : `piece_mouvement` (`PV_DECHARGE`), `ligne_mouvement` (constat), `affectation` (clôture), `incident`, `attestation_non_detention`, demande de dossier de sortie (module `sortie`).
- API : `POST /pieces-mouvement` (`typePiece = PV_DECHARGE`, `Idempotency-Key`) ou `POST /biens/{id}/restitutions` ; actions du §0.5 ; `POST /agents/{id}/attestations-non-detention` (`Idempotency-Key`), `POST /attestations-non-detention/{id}/signature`, `GET /attestations-non-detention/{id}/document`, `GET /verification/{jeton}` (page publique de vérification, sans donnée personnelle hors nom et numéro) ; événements `BienRestitue`, `ManquantConstate`.
- Comptabilité : événement analytique (le bien en stock reste rattaché à la structure du magasin) ; pour un bien manquant, l'amortissement continue jusqu'à la date de sortie retenue dans le dossier de perte (Q-39).
- Notifications : demande de signature au détenteur ; transmission du dossier de perte aux RH et aux finances (destinataires paramétrés) ; attestation disponible au détenteur.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (CDC F-MVT-04, RG-MVT-04, Q-26, Q-39 ; règles d'écran décidées par la MOE)
- [x] Maquette non nécessaire
- [x] Dépendances identifiées : US-017 (départ), US-043, US-047, US-083 (dossier de perte), US-093 (modèles PV et attestation), US-094 ; Q-55 (incident L1)

---

## US-043 — Consulter la fiche détenteur

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-MVT-05 (F-MVT-06), EF-PIL-06 (état E08) |
| Module | mouvement |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant que** gestionnaire patrimoine (Kouassi),
**je veux** consulter, pour un agent ou une structure, les biens détenus actuellement et par le passé, les pièces en attente et l'état de son quitus,
**afin de** répondre à toute question de responsabilité et de préparer une restitution ou une passation.

### Règles de gestion appliquées
- F-MVT-06 : pour chaque agent, biens détenus actuellement et par le passé.
- RG-T01 : agents et biens du périmètre seulement.
- RG-T08 : liste des biens avec fonctions standard et export.
- Q-26 : les données personnelles d'un agent parti restent consultables tant qu'un bien ou une pièce le cite.
- Règles de l'écran (décisions MOE) :
  - un détenteur est un agent ou une structure ; la fiche d'une structure présente ses affectations collectives et pool, et en option celles de ses agents ;
  - les valeurs (valeur d'origine, VNC) sont affichées aux seuls rôles qui ont la lecture de la valorisation ;
  - l'état E08 « Biens par détenteur » (PDF) est produit depuis la fiche, signable par le détenteur lors d'un inventaire ou d'une passation.

### Champs (contenu)

| Bloc | Contenu |
|------|---------|
| Identité | Matricule, nom, prénoms, structure, fonction, statut (actif, en mission, parti), date de départ |
| Biens détenus | Code, libellé, catégorie, local, date d'affectation, type d'affectation, état, PV de prise en charge (lien), valeur d'origine / VNC (selon droits) |
| Biens détenus par le passé | Code, libellé, période de détention, pièce d'entrée et de sortie de détention |
| Pièces en cours | PV à signer, restitutions, transferts en cours |
| Dossiers de perte | Dossiers imputés, statut |
| Quitus | Délivrable / non délivrable (avec motifs), attestations délivrées |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Fiche détenteur

  Scénario: Biens actuels et passés
    Étant donné l'agent "Yao" détenant 2 biens et en ayant restitué 3 en 2025
    Quand "Kouassi" ouvre la fiche détenteur de "Yao"
    Alors les 2 biens actuels sont listés avec leur PV de prise en charge
    Et les 3 biens restitués sont listés avec leur période de détention et leur PV de décharge

  Scénario: Fiche d'une structure
    Quand "Kouassi" ouvre la fiche détenteur du service "CPT"
    Alors les biens en affectation collective ou pool du service sont listés
    Et l'option « inclure les biens des agents du service » ajoute les affectations individuelles

  Scénario: Valeurs masquées
    Étant donné le chef de service "Coulibaly" sans droit de lecture de la valorisation
    Quand il ouvre la fiche détenteur d'un agent de son service
    Alors les colonnes valeur d'origine et VNC ne sont pas affichées

  Scénario: État E08
    Quand "Kouassi" imprime la fiche détenteur de "Yao"
    Alors un PDF "Biens par détenteur" est produit avec la liste des biens actuels et une zone de signature

  Scénario: Agent hors périmètre
    Quand "Kouassi", limité à "ENT01", ouvre la fiche d'un agent de "ENT02"
    Alors la réponse est « ressource introuvable »
```

### Interface
- Fiche détenteur accessible depuis la fiche agent (US-017), la fiche bien (lien sur le détenteur) et la recherche globale ; onglets Biens actuels, Historique, Pièces en cours, Quitus.
- Actions : « Restituer » (US-042), « Transférer tous les biens » (US-041), « Imprimer E08 », « Délivrer l'attestation ».
- État vide : « Aucun bien détenu » ; si le quitus est délivrable, bouton « Délivrer l'attestation ».
- Mobile : consultation sur smartphone.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Consulter | `GESTIONNAIRE_PATRIMOINE`, `DIRECTEUR_PATRIMOINE`, `DIRECTEUR_FINANCIER`, `AUDITEUR` ; `CHEF_SERVICE` pour les agents de sa structure | Périmètre |
| Consulter sa propre fiche | `DETENTEUR` (portail, US-047) | Lui-même |
| Imprimer E08 | Rôles de consultation | Périmètre |

### Impacts
- Données : lecture (`affectation`, `piece_mouvement`, `attestation_non_detention`, dossiers de perte).
- API : `GET /detenteurs/{type}/{id}` (type = agent ou structure), `GET /detenteurs/{type}/{id}/biens?actuels=true|false`, `GET /detenteurs/{type}/{id}/quitus`, `GET /rapports/E08?detenteurId=&format=pdf`.
- Comptabilité : aucun.
- Notifications : aucune.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (CDC F-MVT-06, Q-26 ; règles d'écran décidées par la MOE)
- [x] Maquette non nécessaire
- [x] Dépendances identifiées : US-017, US-040, US-042, US-101 (état E08)

---

## US-044 — Consulter l'historique complet d'un bien

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-MVT-06 (F-MVT-06, F-BIEN-06 onglet Historique) |
| Module | mouvement (agrégation des événements de tous les modules) |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant qu'**utilisateur (Kouassi, Traoré, auditeur),
**je veux** voir l'historique chronologique et non modifiable de tous les événements d'un bien — qui l'a détenu, où, quand, sur quelle pièce —,
**afin de** reconstituer sa situation à toute date et de justifier chaque changement.

### Règles de gestion appliquées
- EF-MVT-06 : historique complet et non modifiable.
- RG-T02, RG-T03, RG-DATA-01 : aucune suppression, traces horodatées serveur, insertion seule.
- RG-CYC-01 : chaque changement de statut est rattaché à la pièce validée qui l'a produit.
- RG-T04 : une pièce annulée reste visible avec la mention « Annulé par <n° de pièce> ».
- RG-T01 : un événement d'une autre entité (transfert inter-entités) n'est montré qu'aux utilisateurs dont le périmètre inclut cette entité.
- Règles de l'écran (décisions MOE) :
  - types d'événements : création (pièce d'entrée), étiquetage, affectation, transfert (expédition, réception), restitution, modification descriptive (avant / après), opérations de valorisation, constats d'inventaire, incidents, proposition et exécution de sortie, annulations ;
  - « situation à date » : pour une date donnée, affichage du statut, du détenteur, de la structure et du local en vigueur à cette date ;
  - l'historique d'un bien issu d'un éclatement ou d'un transfert inter-entités affiche un lien vers l'historique du bien d'origine (lot, bien du cédant), sous réserve du périmètre ;
  - export Excel / PDF de l'historique, tracé.

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Historique d'un bien

  Scénario: Chronologie complète
    Étant donné le bien "ENT01-PORT-2026-000042" réceptionné, étiqueté, affecté à "Yao", puis transféré à "M0612"
    Quand "Kouassi" ouvre l'onglet Historique
    Alors les événements sont listés du plus récent au plus ancien
    Et chacun indique la date, l'utilisateur, la pièce (lien) et le changement opéré

  Scénario: Situation à une date passée
    Quand "Traoré" demande la situation du bien au 30/11/2026
    Alors le statut, le détenteur, la structure et le local en vigueur à cette date sont affichés

  Scénario: Historique non modifiable
    Quand un utilisateur tente de modifier ou de supprimer un événement de l'historique, y compris par l'API
    Alors la demande est refusée avec le code "SUPPRESSION_INTERDITE"

  Scénario: Pièce annulée
    Étant donné un bordereau "BTR-ENT01-2026-000031" annulé par "ANN-ENT01-2026-000002"
    Quand l'historique du bien est consulté
    Alors les deux pièces apparaissent
    Et le bordereau porte la mention « Annulé par ANN-ENT01-2026-000002 »

  Scénario: Bien issu d'un transfert inter-entités
    Étant donné le bien "ENT02-PORT-2026-000004" issu du bien "ENT01-PORT-2025-000010"
    Quand un utilisateur limité à "ENT02" consulte l'historique
    Alors l'historique commence à l'entrée dans "ENT02" avec la mention « issu d'un transfert inter-entités »
    Et le lien vers le bien d'origine n'est pas proposé

  Scénario: Filtrer les événements
    Quand "Kouassi" filtre l'historique sur « Mouvements »
    Alors seuls les affectations, transferts et restitutions sont affichés
```

### Interface
- Onglet « Historique » de la fiche bien (US-028) : fil chronologique avec icône par type, filtres par type et par période, sélecteur « Situation au … », export.
- Fiche agent : onglet Historique équivalent (biens détenus dans le temps, US-043).
- Mobile : consultation sur smartphone (liste simplifiée).

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Consulter, exporter | Tous les rôles qui peuvent consulter la fiche bien, `AUDITEUR` | Périmètre |
| Consulter l'historique de ses biens | `DETENTEUR` (période de sa détention seulement) | Ses biens |

### Impacts
- Données : lecture des événements publiés par les modules (outbox, D-06) et de la piste d'audit ; vue d'historique par bien.
- API : `GET /biens/{id}/historique?type=&du=&au=` (CDC §17), `GET /biens/{id}/situation?date=`, `GET /biens/{id}/historique/export?format=xlsx|pdf`.
- Comptabilité : aucun.
- Notifications : aucune.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (CDC EF-MVT-06, RG-T02, RG-T04 ; règles d'écran décidées par la MOE)
- [x] Maquette non nécessaire
- [x] Dépendances identifiées : US-028, US-006 (piste d'audit), événements des modules acquisition, patrimoine, comptabilité, inventaire, sortie

---

## US-045 — Constituer un panier par scan et lancer une opération

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-MVT-07 (F-MVT-05) |
| Module | mouvement |
| Priorité | Must |
| Lot | L1 (opération « prêter » en L2) |

### Récit
**En tant que** gestionnaire patrimoine (Kouassi),
**je veux** ajouter des biens à un panier en les scannant successivement, puis lancer en une fois une affectation, un transfert ou une restitution,
**afin de** traiter rapidement un déménagement, une dotation d'équipe ou un départ sans saisir les biens un par un.

### Règles de gestion appliquées
- F-MVT-05 : ajout par scan successif, choix de l'opération en une fois.
- RG-T09 : aperçu des biens non éligibles avant confirmation, rapport (succès, rejets, motifs).
- RG-MVT-01, RG-ACQ-04, RG-SOR-01, Q-41, RG-INV-02 : contrôles d'éligibilité de l'opération choisie (§0.2).
- RG-T01 : un code hors périmètre est traité comme inconnu.
- Règles de l'écran (décisions MOE) :
  - un panier par utilisateur et par entité, conservé jusqu'à ce qu'il soit vidé ou converti ; il **n'engage pas** les biens ;
  - 1 000 biens au plus par panier ;
  - un scan déjà présent est signalé et ignoré ; un code inconnu est signalé (« Aucun bien ne correspond à ce code ») ;
  - un lot scanné entre en entier ;
  - le choix de l'opération affiche l'aperçu d'éligibilité ; la conversion crée **une pièce en brouillon** avec les biens éligibles, à compléter (destination, détenteur) puis soumettre ; les biens convertis sortent du panier, les non éligibles y restent avec leur motif ;
  - opérations L1 : affecter (US-040), transférer (US-041), restituer (US-042, biens d'un même détenteur), imprimer les étiquettes (US-023) ; « prêter » est affichée en L2 ;
  - l'ajout au panier est aussi possible depuis la liste des biens (sélection multiple, US-027).

### Champs

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Code scanné | Texte | O | Douchette, caméra ou saisie |
| Lignes du panier : bien, statut, détenteur, local, date d'ajout | | C | |
| Opération | Liste | O | Affecter, transférer, restituer, imprimer les étiquettes |
| Éligibilité par ligne | C | C | Éligible / motif de rejet |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Panier de mouvements

  Scénario: Ajout par scans successifs
    Quand "Kouassi" scanne successivement 15 étiquettes de biens de son périmètre
    Alors les 15 biens figurent dans son panier avec leur statut et leur local

  Scénario: Scan en double et code inconnu
    Quand "Kouassi" scanne deux fois le bien "ENT01-PORT-2026-000042" puis un code inexistant
    Alors le second scan est signalé « déjà dans le panier » et ignoré
    Et le code inexistant est signalé « Aucun bien ne correspond à ce code »

  Scénario: Aperçu avant affectation
    Étant donné un panier de 20 biens dont 2 au statut "Réformé"
    Quand "Kouassi" choisit l'opération « Affecter »
    Alors un aperçu signale les 2 biens non éligibles avec leur motif avant confirmation
    Et après confirmation, un PV de prise en charge en brouillon est créé avec les 18 biens éligibles
    Et le rapport indique 18 succès et 2 rejets avec leur motif

  Scénario: Restitution de biens de plusieurs détenteurs
    Étant donné un panier contenant des biens de "Yao" et de "M0612"
    Quand "Kouassi" choisit « Restituer »
    Alors il lui est demandé de choisir le détenteur concerné
    Et seuls les biens de ce détenteur sont repris dans la restitution

  Scénario: Le panier n'engage pas les biens
    Étant donné le bien "ENT01-PORT-2026-000042" dans le panier de "Kouassi"
    Quand un autre gestionnaire soumet un bordereau contenant ce bien
    Alors la soumission est acceptée
    Et le bien est signalé « engagé dans BTR-… » dans le panier de "Kouassi"

  Scénario: Limite du panier
    Étant donné un panier de 1 000 biens
    Quand "Kouassi" scanne un bien supplémentaire
    Alors l'ajout est refusé avec le message « Le panier est limité à 1 000 biens »
```

### Interface
- Icône « Panier » dans l'en-tête avec compteur ; écran « Panier » : champ de scan toujours actif, liste des biens (code, libellé, statut, détenteur, local, alerte d'engagement), retrait unitaire, « Vider », choix de l'opération, aperçu d'éligibilité.
- Signal sonore et vibration différenciés (ajouté, déjà présent, inconnu).
- Mobile : panier complet sur smartphone et tablette (scan caméra ou lecteur Bluetooth), y compris la conversion en pièce en brouillon (§0.1).

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Constituer et convertir un panier | `GESTIONNAIRE_PATRIMOINE`, `CHEF_SERVICE`, `GESTIONNAIRE_PARC_AUTO` (véhicules) | Périmètre ; l'opération choisie exige le droit correspondant |

### Impacts
- Données : `panier`, `ligne_panier` (bien, date d'ajout) par utilisateur et entité.
- API : `GET /paniers/courant`, `POST /paniers/courant/lignes` (par `codeBien` ou `identifiantEtiquette`), `DELETE /paniers/courant/lignes/{bienId}`, `POST /paniers/courant/vidage`, `POST /paniers/courant/apercu` (opération → éligibilité), `POST /paniers/courant/conversion` (`Idempotency-Key`, crée la pièce en brouillon).
- Comptabilité : aucun (les effets sont ceux de la pièce créée).
- Notifications : aucune.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (CDC F-MVT-05, RG-T09 ; règles d'écran décidées par la MOE)
- [x] Maquette non nécessaire
- [x] Dépendances identifiées : US-023, US-027, US-040, US-041, US-042

---

## US-046 — Annuler une pièce validée par contre-pièce

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-MVT-06, EF-WKF-04 (RG-T04) |
| Module | mouvement |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant que** gestionnaire patrimoine (Kouassi),
**je veux** annuler une pièce de mouvement validée par une contre-pièce liée, soumise au même circuit,
**afin de** corriger une erreur sans jamais modifier ni supprimer la pièce d'origine.

### Règles de gestion appliquées
- RG-T04 : une pièce validée est verrouillée ; la correction passe par une pièce d'annulation liée, soumise au même circuit ; l'original reste consultable avec la mention « Annulé par <n° de pièce> ».
- RG-T02 : pas de suppression (`SUPPRESSION_INTERDITE`).
- RG-CYC-01 : la contre-pièce validée rétablit la situation antérieure du bien.
- RG-BIEN-04, RG-DATA-01 : une mise en service suivie d'une dotation comptabilisée ne peut être effacée.
- RG-T06, RG-T07, RG-DRT-01 (§0.2).
- Règles de l'écran (décisions MOE) :
  - **pièce non validée** (Brouillon, Soumis, En validation) : l'initiateur la retire ; elle passe au statut Annulé sans contre-pièce ni numéro définitif, et l'engagement est levé ;
  - **pièce validée** : contre-pièce `ANN-…` couvrant tout ou partie des lignes ; possible seulement si, pour chaque bien concerné, la pièce annulée est le **dernier mouvement validé** et le bien n'est engagé dans aucune autre pièce (`ANNULATION_IMPOSSIBLE_MOUVEMENT_POSTERIEUR`) ;
  - la contre-pièce est datée du jour, dans une période ouverte ; si la pièce d'origine est dans une période clôturée, l'annulation prend effet à la date de la contre-pièce (les périodes clôturées ne sont jamais modifiées) ;
  - annulation d'un PV de prise en charge qui a réalisé la **première mise en service** : refusée si une dotation a été comptabilisée sur le bien (`CHAMP_COMPTABLE_VERROUILLE` ; utiliser une restitution et, si nécessaire, une révision US-054) ; sinon le bien revient `EN_STOCK`, `dateMiseEnService` est effacée et les plans non comptabilisés sont annulés ;
  - un transfert **inter-entités réceptionné** ne s'annule pas : on réalise un transfert inverse (le bien du cédant est sorti et un nouveau bien existe chez le receveur) ;
  - un bordereau inter-sites **expédié non réceptionné** s'annule par une contre-pièce qui ramène le bien à son statut et à sa situation de départ, avec un constat de retour ;
  - un PV de décharge ayant déclenché un dossier de perte ne s'annule que pour ses lignes restituées ; la ligne manquante relève du dossier de sortie (US-083).

### Champs

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| N° de contre-pièce | Texte | C | `ANN-…` à la validation |
| Pièce annulée | Lien | O | Pièce validée de l'entité |
| Lignes annulées | Liste | O | Tout ou partie des lignes |
| Motif | Texte | O | |
| Date d'effet | Date | C | Date du jour |
| Constat de retour | Liste | O si transfert expédié | État du bien |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Annulation par contre-pièce

  Scénario: Annulation d'un bordereau erroné
    Étant donné le bordereau "BTR-ENT01-2026-000031" validé vers le service "RH" par erreur
    Quand "Kouassi" crée une contre-pièce avec le motif "Erreur de destination"
    Et qu'elle est approuvée par le même circuit que le bordereau
    Alors la contre-pièce reçoit un numéro "ANN-ENT01-2026-…"
    Et le bien retrouve sa structure, son local et son détenteur antérieurs à la date de la contre-pièce
    Et le bordereau reste consultable avec la mention « Annulé par ANN-ENT01-2026-… »

  Scénario: Mouvement postérieur
    Étant donné un bien transféré par "BTR-ENT01-2026-000031" puis réaffecté par "PPC-ENT01-2026-000050"
    Quand "Kouassi" veut annuler "BTR-ENT01-2026-000031"
    Alors l'annulation est refusée avec le code "ANNULATION_IMPOSSIBLE_MOUVEMENT_POSTERIEUR" et le n° "PPC-ENT01-2026-000050"

  Scénario: Première mise en service suivie d'une dotation comptabilisée
    Étant donné un PV de prise en charge ayant mis en service un bien dont une dotation a été comptabilisée
    Quand "Kouassi" veut l'annuler
    Alors l'annulation est refusée avec le code "CHAMP_COMPTABLE_VERROUILLE"
    Et l'action « Restituer » est proposée

  Scénario: Première mise en service sans dotation comptabilisée
    Étant donné un PV de prise en charge validé le 25/11/2026 ayant mis le bien en service, sans dotation comptabilisée
    Quand une contre-pièce est validée
    Alors le bien revient "En stock"
    Et sa date de mise en service est effacée et ses plans non comptabilisés sont annulés

  Scénario: Retrait d'une pièce non validée
    Étant donné un PV de prise en charge soumis par "Kouassi", sans étape approuvée
    Quand "Kouassi" le retire
    Alors il passe "Annulé" sans numéro définitif et ses biens ne sont plus engagés

  Scénario: Pièce dans une période clôturée
    Étant donné un bordereau validé en octobre 2026, période clôturée
    Quand une contre-pièce est validée le 30/11/2026
    Alors la situation du bien est rétablie à compter du 30/11/2026
    Et la situation d'octobre 2026 reste inchangée

  Scénario: L'auteur de la contre-pièce ne la valide pas
    Étant donné une contre-pièce créée par "Traoré"
    Quand "Traoré" tente de la valider
    Alors la validation est refusée avec le code "SEPARATION_DES_TACHES"

  Scénario: Suppression interdite
    Étant donné un PV de prise en charge "PPC-ENT01-2026-000012" au statut "Validé"
    Quand un utilisateur demande sa suppression
    Alors la demande est refusée avec le code "SUPPRESSION_INTERDITE"
    Et seule l'action « Annuler » est proposée, avec motif obligatoire
```

### Interface
- Action « Annuler » sur la fiche d'une pièce validée : sélection des lignes, motif, aperçu des effets (situation rétablie par bien) et des empêchements ; la contre-pièce suit ensuite le circuit de la pièce d'origine.
- Action « Retirer » sur une pièce non validée (initiateur seulement).
- Mobile : consultation seule.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Retirer une pièce non validée | Initiateur de la pièce | Périmètre |
| Créer une contre-pièce | `GESTIONNAIRE_PATRIMOINE` | Périmètre |
| Valider une contre-pièce | Valideurs du circuit de la pièce d'origine (≠ auteur de la contre-pièce) | Périmètre, seuil |

### Impacts
- Données : `piece_mouvement` (contre-pièce, lien `pieceAnnuleeId`), `affectation` (clôture de l'affectation créée, nouvelle affectation rétablissant l'antérieure), `bien` (statut, `dateMiseEnService`).
- API : `POST /pieces-mouvement/{id}/annulation` (`Idempotency-Key`, lignes, motif) → crée la contre-pièce ; `POST /pieces-mouvement/{idContrePiece}/soumission|validation|rejet` ; retrait d'une pièce non validée : `POST /pieces-mouvement/{id}/annulation` sur une pièce non validée (sans contre-pièce).
- Comptabilité : événement analytique inverse ; annulation des plans non comptabilisés le cas échéant (US-051).
- Notifications : tâches de validation ; information des détenteurs concernés.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (RG-T04, RG-T02, RG-BIEN-04 ; règles d'écran décidées par la MOE)
- [x] Maquette non nécessaire
- [x] Dépendances identifiées : US-040, US-041, US-042, US-051, US-083

---

## US-047 — Consulter mes biens et signer mes PV en attente (portail détenteur)

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-PORT-01 (CDC §14), EF-MVT-01 (signature), EF-WKF-03 |
| Module | portail |
| Priorité | Must (Q-30) |
| Lot | L1 : consultation et signature ; déclaration de perte / vol en L1 via US-083 ; autres demandes et déclarations en L2 (Q-30) |

### Récit
**En tant que** détenteur (Yao),
**je veux** voir les biens qui me sont confiés, signer ou refuser mes PV de prise en charge et de décharge, et télécharger mon attestation de non-détention,
**afin de** connaître ma responsabilité et d'accomplir mes formalités sans passer par le service du patrimoine.

### Règles de gestion appliquées
- CDC §14 : mes biens (liste, fiche résumée, photo, date d'affectation), signature des PV en attente, téléchargement de l'attestation.
- Q-30 : consultation et signature en L1 ; déclaration de perte / vol en L1 (US-083) ; demandes d'équipement, de prêt, d'incident et confirmation d'inventaire en L2.
- Q-18 : signature simple (authentifiée, horodatée).
- RG-ADM-01 : seul un agent disposant d'un compte accède au portail.
- RG-T01 : un détenteur ne voit que ses biens et ses pièces ; toute autre ressource → `404`.
- Règles de l'écran (décisions MOE) :
  - la signature porte sur une **version figée** du PV : l'empreinte du document présenté est enregistrée avec la signature (utilisateur, horodatage serveur, adresse IP) ; si la pièce change après présentation, la signature est refusée et le PV est représenté ;
  - la signature exige une confirmation explicite (case « J'ai vérifié la présence et l'état des biens ») ; le second facteur n'est pas exigé d'un simple détenteur (US-001) ;
  - le refus de signer exige un motif ; il rejette la pièce (US-040, US-042) ;
  - le détenteur ne voit pas les valeurs (valeur d'origine, VNC) ;
  - un chef de service (Coulibaly) voit en plus « Biens de mon service » (affectations collectives et pool de sa structure) et signe les PV correspondants ;
  - le portail affiche le bouton « Déclarer une perte ou un vol » qui ouvre US-083 ; les autres demandes (incident, prêt, équipement) sont masquées en L1.

### Champs (contenu)

| Bloc | Contenu |
|------|---------|
| Mes biens | Photo, code bien, libellé, catégorie, local, date d'affectation, état, PV de prise en charge (PDF) |
| PV à signer | Type, numéro provisoire, date, biens, document PDF, actions « Signer » / « Refuser » |
| Mes documents | PV signés, attestations de non-détention |
| Biens de mon service | Pour un responsable de structure |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Portail détenteur

  Scénario: Consultation de mes biens
    Étant donné "Yao" détenteur de 2 biens
    Quand "Yao" se connecte au portail
    Alors il voit ses 2 biens avec photo, code, libellé, local et date d'affectation
    Et aucune valeur comptable n'est affichée

  Scénario: Signature d'un PV de prise en charge
    Étant donné un PV de prise en charge approuvé en attente de la signature de "Yao"
    Quand "Yao" ouvre le PV, coche « J'ai vérifié la présence et l'état des biens » et signe
    Alors la signature est enregistrée avec l'horodatage serveur, l'adresse IP et l'empreinte du document
    Et les effets de l'affectation s'appliquent
    Et le PV signé est disponible dans « Mes documents »

  Scénario: Refus motivé
    Quand "Yao" refuse un PV avec le motif "Écran rayé non mentionné"
    Alors le PV est rejeté
    Et le gestionnaire est notifié du motif

  Scénario: Document modifié entre-temps
    Étant donné un PV présenté à "Yao" puis renvoyé pour correction et modifié
    Quand "Yao" valide sa signature sur la version affichée précédemment
    Alors la signature est refusée avec le message « Le document a changé : relisez la nouvelle version »

  Scénario: PV d'un autre détenteur
    Quand "Yao" ouvre l'adresse d'un PV destiné à un autre agent
    Alors la réponse est « ressource introuvable »

  Scénario: Téléchargement de l'attestation
    Étant donné une attestation de non-détention délivrée à "Yao"
    Quand "Yao" ouvre « Mes documents »
    Alors il peut télécharger l'attestation en PDF avec son QR de vérification

  Scénario: Biens de mon service
    Étant donné le chef de service "Coulibaly" responsable du service "CPT"
    Quand "Coulibaly" ouvre le portail
    Alors il voit, en plus de ses biens, les biens en affectation collective ou pool du service "CPT"

  Scénario: Fonctions du lot 2 masquées
    Quand "Yao" ouvre le portail
    Alors le bouton « Déclarer une perte ou un vol » est proposé
    Et les boutons de demande d'équipement, de prêt et de déclaration d'incident ne sont pas affichés
```

### Interface
- Portail simplifié (web responsive, CDC §14) : page d'accueil avec trois tuiles — « Mes biens », « À signer » (compteur), « Mes documents » ; fiche résumée d'un bien (photo, QR, local, date d'affectation, PV).
- Écran de signature : PDF du PV, liste des biens, case de confirmation, boutons « Signer » et « Refuser » (motif).
- État vide : « Aucun bien ne vous est actuellement affecté » ; « Aucun document à signer ».
- Erreur : comme §0.2 de `module-referentiel.md` ; une signature non aboutie n'est jamais enregistrée partiellement.
- Mobile : **toutes les fonctions du portail sont disponibles sur smartphone** (exception au §0.2 de `module-referentiel.md`).
- Accessibilité : WCAG 2.1 AA, textes simples, navigation au clavier.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Consulter mes biens, mes documents | `DETENTEUR` (tout agent avec compte) | Ses biens et pièces |
| Signer / refuser mes PV | `DETENTEUR` | Pièces dont il est signataire |
| Consulter et signer pour sa structure | Responsable de la structure détentrice (`CHEF_SERVICE`) | Sa structure |
| Déclarer une perte ou un vol | `DETENTEUR` | Ses biens (US-083) |

### Impacts
- Données : lecture (`affectation`, `piece_mouvement`, `attestation_non_detention`) ; écriture de `signature_simple` (empreinte, horodatage, IP).
- API : `GET /portail/mes-biens`, `GET /portail/mes-biens/{id}`, `GET /portail/pieces-a-signer`, `POST /pieces-mouvement/{id}/signatures` (`Idempotency-Key`, empreinte du document, décision signer / refuser, motif), `GET /portail/mes-documents`, `GET /portail/biens-de-ma-structure`.
- Comptabilité : aucun (les effets de la signature sont ceux de la pièce).
- Notifications : demande de signature (application, e-mail) ; rappel selon le délai du circuit ; confirmation de signature.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (CDC §14, Q-18, Q-30 ; règles d'écran décidées par la MOE)
- [x] Maquette non nécessaire (portail décrit)
- [x] Dépendances identifiées : US-001 (connexion), US-040, US-042, US-083, US-094 (signature), US-095 (notifications)

---

## Synthèse de l'état de préparation

| Story | État | Motif |
|-------|------|-------|
| US-040 | **Prête** | — |
| US-041 | **Prête** | T22 ajoutée au modèle du domaine (Q-47, Q-82) ; non-réception confirmée : T24 (R-01) ; règle tranchée par Q-36 |
| US-042 | **Prête** | — |
| US-043 | **Prête** | — |
| US-044 | **Prête** | — |
| US-045 | **Prête** | — |
| US-046 | **Prête** | — |
| US-047 | **Prête** | — |

## Questions ouvertes issues du module Mouvements

Numérotation proposée à la suite de celle de `module-patrimoine-acquisition.md` (Q-47 à
Q-53, dont Q-47 concerne aussi ce module) ; l'hypothèse indiquée est appliquée pour la
conception.

| ID | Question | Hypothèse retenue en attendant | Destinataire |
|----|----------|-------------------------------|--------------|
| Q-54 | Un bien constaté « non reçu » à la réception d'un transfert inter-sites n'a pas de transition prévue (`EN_TRANSIT` → `MANQUANT` absente ; T11 ne part que de `EN_SERVICE`). Quelle issue ? | Le bien reste `EN_TRANSIT` avec un incident ; il est réceptionné s'il est retrouvé ; sinon une transition `EN_TRANSIT` → `MANQUANT` est à ajouter au modèle pour ouvrir le dossier de perte | MOA |
| Q-55 | RG-MVT-03 (L1) ouvre un incident, alors que l'agrégat `Incident` relève du contexte maintenance (L2) | Enregistrement `Incident` minimal en L1 (constat, photos, statut Déclaré / Clos), sans ordre de travail ; enrichi en L2 | MOA |
| Q-56 | Le circuit inter-sites du CDC (F-MVT-02) et les transitions T20 / T21 font intervenir un « responsable logistique » qui n'a pas de rôle dans la note de cadrage ni dans la matrice §15 | Étape assignée au responsable du site cédant (US-011) ou au `DIRECTEUR_PATRIMOINE` (« Directeur du patrimoine / Logistique », CDC §3.3), au choix du paramétrage du circuit (US-090) | MOA |
