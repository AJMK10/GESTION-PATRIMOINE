# Spécifications — Module Référentiel (US-010 à US-019)

| Champ | Valeur |
|-------|--------|
| Phase | 3 — Spécifications fonctionnelles |
| Module | `referentiel` |
| Lot | L1 |
| Version / date | 0.1 — 30/11/2026 |
| Statut | **Validé** le 30/11/2026 — règles d'écran et hypothèses Q-42 à Q-44 acceptées provisoirement |

---

## 0. Dispositions communes aux écrans de référentiel

Ces dispositions s'appliquent à toutes les stories du module ; chaque story ne précise que
ce qui en diffère.

### 0.1 Permissions par défaut (CDC §15, ligne « Paramétrage »)

| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Consulter | Tous les rôles métier, `AUDITEUR` | Entités du périmètre |
| Créer / modifier / désactiver | `ADMIN_FONCTIONNEL`, `GESTIONNAIRE_PATRIMOINE` (selon story) | Entités du périmètre |
| Valider (si la story l'exige) | `DIRECTEUR_PATRIMOINE` ; `DIRECTEUR_FINANCIER` pour les paramètres comptables | Entités du périmètre |
| Administrer techniquement | `ADMIN_SYSTEME` : **aucun** droit d'écriture sur les référentiels métier (hypothèse Q-23) | — |

Séparation des tâches : lorsqu'une modification est soumise à validation, le valideur est
toujours différent de l'auteur (RG-DRT-01).

### 0.2 Comportement standard des écrans

| Situation | Comportement attendu |
|-----------|----------------------|
| Liste | Recherche, filtres combinés, tri, pagination côté serveur, choix des colonnes, export Excel / CSV / PDF, sélection multiple (RG-T08) |
| Chargement | Squelettes de lignes ; aucun écran blanc ; les actions sont désactivées tant que les données ne sont pas chargées |
| État vide | Message explicite (« Aucune structure n'est encore définie ») + bouton de création si l'utilisateur en a le droit + lien vers l'import (US-019) |
| Erreur | Message en français, sans jargon technique, avec l'identifiant de corrélation et un bouton « Réessayer » ; les saisies du formulaire sont conservées |
| Droits insuffisants | Les actions non autorisées ne sont pas affichées ; un accès direct par URL affiche « Vous n'avez pas accès à cette fonction » (le contrôle réel est côté serveur) |
| Conflit de modification | Si l'enregistrement a été modifié entre-temps : message « Cet élément a été modifié par <utilisateur> à <heure> », affichage des différences, rechargement proposé |
| Suppression | Jamais physique pour un élément utilisé : action « Désactiver » avec motif (RG-T02). Un élément créé par erreur et jamais utilisé peut être supprimé ; la suppression est tracée |
| Historique | Onglet « Historique » sur chaque élément : création, modifications avant / après, désactivation (RG-T03) |
| Mobile | Ordinateur et tablette : toutes les fonctions. Smartphone : consultation seule (listes et fiches), arborescences affichées en listes dépliables |
| Accessibilité | Navigation clavier complète dans les arborescences, libellés associés aux champs, contrastes WCAG 2.1 AA |

### 0.3 Règle proposée pour tout le module

> **RG-REF-01 (proposée, À CONFIRMER — Q-42)** : les paramètres portés par un référentiel
> (catégorie, masque, modèle d'étiquette) sont des **valeurs par défaut** appliquées aux
> nouveaux biens ; leur modification n'altère jamais les biens existants. Une
> modification rétroactive passe par une opération sur les biens eux-mêmes (révision,
> mouvement).

---

## US-010 — Gérer l'arborescence organisationnelle

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-REF-03 (F-ADM-03) |
| Module | referentiel |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant qu'**administrateur fonctionnel,
**je veux** créer et maintenir l'arborescence groupe → entité → direction → service → sous-service,
**afin que** chaque bien, agent et mouvement soit rattaché à une structure réelle, avec son centre de coût.

### Règles de gestion appliquées
- RG-ADM-03 : une réorganisation conserve l'historique ; les biens restent rattachés à l'ancien nœud jusqu'à transfert explicite.
- RG-T01 : chaque structure appartient à une entité.
- RG-T02 : pas de suppression d'une structure utilisée.
- Règles de l'écran (hypothèses à valider) :
  - le code est unique dans l'entité ;
  - une structure ne peut être désactivée tant qu'elle a des sous-structures actives ;
  - un déplacement dans l'arbre (changement de parent) est daté et historisé.

### Champs

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Code | Texte (20) | O | Unique dans l'entité, non modifiable après création |
| Libellé | Texte (150) | O | |
| Niveau | Liste | O | Entité, direction, service, sous-service |
| Structure parente | Lien | O sauf pour une entité | Même entité |
| Responsable | Lien agent | F | Agent actif de l'entité |
| Centre de coût | Texte | F | Repris dans les écritures analytiques |
| Programme budgétaire | Texte | F | Masqué pour une entité de type « privé » |
| Adresse | Texte | F | |
| Date de début de validité | Date | O | Défaut : date du jour |
| Date de fin de validité | Date | C | Renseignée à la désactivation |
| Statut | Liste | C | Actif / inactif |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Arborescence organisationnelle

  Scénario: Création d'un service
    Étant donné l'administrateur fonctionnel "Koné" sur l'entité "ENT01"
    Et la direction "DAF" existante
    Quand "Koné" crée le service "CPT" "Comptabilité" sous "DAF" avec le centre de coût "CC-120"
    Alors le service apparaît sous "DAF" dans l'arborescence
    Et la création est tracée dans la piste d'audit

  Scénario: Code en double
    Étant donné le service "CPT" existant dans l'entité "ENT01"
    Quand "Koné" crée un autre service de code "CPT" dans "ENT01"
    Alors la création est refusée avec le message "Ce code est déjà utilisé dans l'entité"

  Scénario: Désactivation d'un service détenant des biens
    Étant donné le service "INFO" détenant 120 biens et sans sous-service actif
    Quand "Koné" désactive "INFO" au 31/12/2026 avec le motif "Fusion dans la DSI"
    Alors "INFO" est inactif à partir du 01/01/2027
    Et les 120 biens restent rattachés à "INFO"
    Et un lien « Transférer les 120 biens » ouvre la liste préfiltrée pour un transfert en masse
    Et "INFO" ne peut plus être choisi comme destination d'un mouvement

  Scénario: Désactivation refusée à cause de sous-structures actives
    Étant donné la direction "DAF" ayant le service actif "CPT"
    Quand "Koné" désactive "DAF"
    Alors la désactivation est refusée avec le message "Désactivez ou déplacez d'abord les sous-structures : CPT"

  Scénario: Déplacement d'un service dans l'arbre
    Étant donné le service "CPT" sous la direction "DAF"
    Quand "Koné" rattache "CPT" à la direction "DFC" au 01/03/2027
    Alors les états antérieurs au 01/03/2027 présentent "CPT" sous "DAF"
    Et les états postérieurs le présentent sous "DFC"
```

### Interface
- Écran « Organisation » : arbre à gauche (recherche, déplier / replier, compteur de biens par nœud), fiche du nœud à droite (onglets Détails, Agents, Biens, Historique).
- Glisser-déposer pour déplacer un nœud, avec confirmation et date d'effet.
- États : cf. §0.2 ; état vide = « Créez votre première entité » ou import.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Consulter | Tous | Entités du périmètre |
| Créer, modifier, déplacer, désactiver | `ADMIN_FONCTIONNEL` | Entités du périmètre |

### Impacts
- Données : tables `entite`, `structure` (historisation de la parenté par période de validité).
- API : `GET/POST /referentiels/structures`, `PATCH /referentiels/structures/{id}`, `POST /referentiels/structures/{id}/desactivation`, `POST /referentiels/structures/{id}/deplacement`.
- Comptabilité : le centre de coût alimente l'analytique des écritures (US-057).
- Notifications : aucune.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées par le métier (règles d'écran acceptées le 30/11/2026)
- [x] Maquette non nécessaire (description d'écran suffisante)
- [x] Dépendances identifiées : US-017 (agents responsables)

---

## US-011 — Gérer les localisations et imprimer les QR de local

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-REF-02 (F-ADM-04) |
| Module | referentiel |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant qu'**administrateur fonctionnel,
**je veux** décrire les lieux du pays jusqu'au local, avec leurs coordonnées GPS, et imprimer un QR code par local,
**afin que** chaque bien soit localisé précisément et que les inventoristes se positionnent en scannant le local.

### Règles de gestion appliquées
- RG-T02, RG-T10 (types de localisation paramétrables).
- Règles de l'écran (hypothèses) :
  - l'ordre des niveaux est imposé : pays → région / district → ville → site → bâtiment → étage → local ; un niveau intermédiaire peut être omis sauf « site » et « local » ;
  - le code est unique dans l'entité ;
  - latitude entre −90 et 90, longitude entre −180 et 180, 6 décimales ;
  - les niveaux pays, région et ville sont partagés entre entités du groupe ; site et en dessous appartiennent à une entité.

### Champs

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Code | Texte (30) | O | Unique dans l'entité |
| Libellé | Texte (150) | O | |
| Niveau | Liste | O | Pays, région, ville, site, bâtiment, étage, local |
| Type | Liste (référentiel) | O pour un site | Siège, agence, entrepôt, logement, chantier… |
| Parent | Lien | O sauf pays | Niveau supérieur |
| Adresse | Texte | F | |
| Latitude / longitude | Décimal | F | Bornes ci-dessus |
| Superficie (m²) | Décimal | F | ≥ 0 |
| Responsable de site | Lien agent | F | Niveau site uniquement |
| Identifiant QR de local | Texte | C | Généré, unique, niveau local uniquement |
| Statut | Liste | C | Actif / inactif |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Localisations

  Scénario: Création d'un local avec QR code
    Étant donné le site "SIEGE" et le bâtiment "B2" existants
    Quand "Koné" crée l'étage "B2-E1" puis le local "B2-104" "Bureau 104"
    Alors le local reçoit un identifiant QR unique
    Et "Koné" peut imprimer son étiquette de local au format du modèle par défaut

  Scénario: Impression en masse des QR de local
    Étant donné les 40 locaux du bâtiment "B2"
    Quand "Koné" sélectionne le bâtiment et lance « Imprimer les QR des locaux »
    Alors un PDF de 40 étiquettes est produit dans l'ordre des codes
    Et l'impression est tracée

  Scénario: Coordonnées invalides
    Quand "Koné" saisit la latitude 95,000000
    Alors le champ est signalé « La latitude doit être comprise entre −90 et 90 »

  Scénario: Désactivation d'un local contenant des biens
    Étant donné le local "B2-104" contenant 12 biens affectés
    Quand "Koné" le désactive avec le motif "Local démoli"
    Alors le local est inactif et n'est plus proposé comme destination
    Et les 12 biens restent localisés dans "B2-104" jusqu'à leur transfert
    Et la liste des biens à relocaliser est proposée
```

### Interface
- Écran « Localisations » : arbre + fiche (onglets Détails, Biens, Carte, Historique) ; la carte affiche le point GPS (fond de carte en L2 avec IMMO-02 ; en L1 lien vers un service de carte externe).
- Bouton « Imprimer les QR » sur un local ou un nœud parent (tous les locaux en dessous).
- Mobile : sur smartphone, consultation et affichage du QR d'un local à l'écran (utile pour remplacer une étiquette perdue).

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Consulter | Tous | Sites du périmètre |
| Créer, modifier, désactiver | `ADMIN_FONCTIONNEL`, `GESTIONNAIRE_PATRIMOINE` | Sites du périmètre |
| Imprimer les QR de local | `ADMIN_FONCTIONNEL`, `GESTIONNAIRE_PATRIMOINE` | Sites du périmètre |

### Impacts
- Données : table `localisation` (arborescence), index sur l'identifiant QR.
- API : `GET/POST /referentiels/localisations`, `PATCH …/{id}`, `POST …/{id}/desactivation`, `POST /referentiels/localisations/etiquettes` (PDF par lot).
- Comptabilité : aucun.
- Notifications : aucune.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (niveaux omissibles, partage des niveaux géographiques — acceptés le 30/11/2026)
- [x] Maquette non nécessaire
- [x] Dépendances : US-017 (responsable de site), US-018 (modèle d'étiquette de local)

---

## US-012 — Gérer la nomenclature et les paramètres comptables par catégorie

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-REF-01, EF-REF-06 (F-ADM-05) |
| Module | referentiel |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant qu'**administrateur fonctionnel, avec validation du directeur financier,
**je veux** définir la nomenclature famille → sous-famille → catégorie et, pour chaque catégorie, ses comptes, méthodes et durées d'amortissement, et son seuil d'immobilisation,
**afin que** chaque nouveau bien soit classé, immobilisé ou non, et amorti correctement sans ressaisie.

### Règles de gestion appliquées
- RG-BIEN-01 : nature calculée à partir du seuil et de la durée d'utilité.
- RG-CPT-06 : méthode « non amortissable » pour les terrains et les immobilisations en cours.
- RG-CPT-08 : méthodes linéaire, dégressive, unités d'œuvre.
- RG-CPT-09 : comptes paramétrés, jamais codés en dur.
- RG-REF-01 (proposée) : modifier une catégorie n'altère pas les biens existants.
- Règles de l'écran (hypothèses) :
  - les paramètres sont définis au niveau famille et hérités par les sous-niveaux, qui peuvent les surcharger ;
  - les comptes d'immobilisation doivent appartenir à la classe 2 (comptes d'amortissement en 28, de dépréciation en 29) ;
  - toute création ou modification d'un paramètre comptable (comptes, méthode, durée, seuil, coefficient) est soumise à validation du directeur financier ; le libellé et les attributs ne le sont pas.

### Champs (niveau catégorie)

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Code | Texte (10) | O | Unique dans l'entité ; utilisé dans le masque `{CATEGORIE}` |
| Libellé | Texte (150) | O | |
| Niveau | Liste | O | Famille, sous-famille, catégorie |
| Parent | Lien | O sauf famille | |
| Type de bien | Liste | O | Immobilier, mobilier, véhicule, informatique, technique, incorporel |
| Nature par défaut | Liste | O | Immobilisation, faible valeur (consommable : option magasin) |
| Seuil d'immobilisation (XOF) | Montant | O | ≥ 0 ; **valeurs À CONFIRMER (Q-21)** |
| Compte d'immobilisation | Texte | O si immobilisation | Classe 2 |
| Compte d'amortissement | Texte | O si amortissable | Classe 28 |
| Compte de dotation | Texte | O si amortissable | Selon schéma comptable |
| Compte de dépréciation | Texte | F | Classe 29 |
| Plan comptable : méthode / durée (mois) | Liste / entier | O si immobilisation | Durée > 0 sauf non amortissable |
| Plan fiscal : méthode / durée / coefficient | Liste / entier / décimal | O si plan fiscal actif | **Coefficients À CONFIRMER (Q-05)** |
| Unité d'œuvre | Liste | O si méthode unités d'œuvre | km, heures… |
| Gestion | Liste | O | À l'unité / en lot |
| Unité | Liste | O | Unité, lot, m², ml… |
| Type d'étiquette | Liste | O | Code 128, QR, les deux (RFID : L2) |
| Code nomenclature comptabilité-matières | Texte | F | Masqué pour une entité privée |
| Plan de maintenance par défaut | Lien | F | L2 |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Nomenclature et paramètres par catégorie

  Scénario: Création d'une catégorie héritant de sa famille
    Étant donné la famille "MATINF" "Matériel informatique" avec le compte d'immobilisation
      "2441", une durée comptable de 36 mois et un seuil de 300 000 XOF (valeurs de test)
    Quand "Koné" crée la catégorie "PORT" "Ordinateur portable" sous la sous-famille "POSTE"
    Alors la catégorie hérite du compte, de la durée et du seuil, affichés comme « hérités »
    Et la catégorie est au statut "En attente de validation" pour ses paramètres comptables

  Scénario: Validation par le directeur financier
    Étant donné la catégorie "PORT" en attente de validation, créée par "Koné"
    Quand "Bamba" valide les paramètres comptables
    Alors la catégorie devient utilisable pour de nouveaux biens

  Scénario: L'auteur ne peut pas valider
    Étant donné une modification du seuil de "PORT" soumise par "Bamba"
    Quand "Bamba" tente de la valider
    Alors la validation est refusée avec le code "SEPARATION_DES_TACHES"

  Scénario: Modification sans effet rétroactif
    Étant donné 50 biens de la catégorie "PORT" amortis sur 36 mois
    Quand la durée comptable de "PORT" passe à 48 mois et est validée
    Alors les 50 biens existants restent amortis sur 36 mois
    Et seuls les nouveaux biens de "PORT" reçoivent 48 mois par défaut
    Et un message propose, si nécessaire, une révision de durée en masse (US-054)

  Scénario: Terrain non amortissable
    Quand "Koné" crée la catégorie "TERNU" "Terrain nu" de méthode "Non amortissable"
    Alors les champs durée, compte d'amortissement et compte de dotation sont masqués et non requis

  Scénario: Compte hors classe 2
    Quand "Koné" saisit le compte d'immobilisation "6054"
    Alors le champ est signalé « Le compte d'immobilisation doit appartenir à la classe 2 »

  Scénario: Désactivation d'une catégorie utilisée
    Étant donné la catégorie "PORT" utilisée par 50 biens
    Quand "Koné" la désactive
    Alors elle n'est plus proposée pour de nouveaux biens
    Et les 50 biens existants ne sont pas modifiés
```

### Interface
- Écran « Nomenclature » : arbre + fiche (onglets Général, Paramètres comptables, Attributs (US-013), Historique).
- Les valeurs héritées sont affichées en grisé avec la mention « hérité de <famille> » et un bouton « Surcharger ».
- Bandeau « Modification en attente de validation » sur la fiche tant que la validation n'est pas faite ; la version en vigueur reste appliquée.
- Mobile : consultation seule sur smartphone.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Consulter | Tous | Entités du périmètre |
| Créer, modifier, désactiver | `ADMIN_FONCTIONNEL`, `GESTIONNAIRE_PATRIMOINE` | Entités du périmètre |
| Valider les paramètres comptables | `DIRECTEUR_FINANCIER` | Entités du périmètre |

### Impacts
- Données : table `categorie` avec versions de paramètres comptables (période de validité, statut de validation).
- API : `GET/POST /referentiels/categories`, `PATCH …/{id}`, `POST …/{id}/parametres-comptables` (soumission), `POST …/{id}/parametres-comptables/validation`.
- Comptabilité : source des comptes et des valeurs par défaut des plans (US-051, US-056).
- Notifications : tâche de validation au directeur financier ; notification de l'auteur à la validation ou au rejet.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées — seuils saisis par la DAF sans valeur livrée (Q-21), table des coefficients dégressifs vide tant que non validée (Q-05), validation DAF des paramètres (Q-42)
- [x] Maquette non nécessaire
- [x] Dépendances : US-013, workflow (US-090)

---

## US-013 — Définir des attributs dynamiques par catégorie

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-REF-05 (F-ADM-06) |
| Module | referentiel |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant qu'**administrateur fonctionnel,
**je veux** ajouter des champs propres à une catégorie (n° de châssis, adresse IP, titre foncier…),
**afin de** décrire chaque type de bien sans développement.

### Règles de gestion appliquées
- RG-T10.
- Règles de l'écran (hypothèses) :
  - un attribut défini sur une famille ou sous-famille est hérité par les catégories inférieures ;
  - le nom technique d'un attribut est unique dans sa branche et non modifiable une fois utilisé ;
  - un attribut rendu obligatoire après coup ne bloque pas les biens existants : il est exigé à leur prochaine modification, et un rapport liste les biens incomplets ;
  - un attribut utilisé ne peut être que désactivé ; ses valeurs sont conservées et restent visibles dans l'historique.

### Champs

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Libellé | Texte (80) | O | |
| Nom technique | Texte | C | Dérivé du libellé (`numeroChassis`), modifiable avant première utilisation |
| Type | Liste | O | Texte, nombre, date, liste, booléen, fichier |
| Valeurs possibles | Liste de valeurs | O si type liste | |
| Obligatoire | Booléen | O | |
| Valeur par défaut | Selon type | F | Conforme au type |
| Contrôle de format | Expression | F | Ex. adresse IP, VIN 17 caractères ; message d'erreur associé |
| Unicité | Booléen | F | Unique dans la catégorie (ex. n° de châssis) |
| Ordre d'affichage | Entier | O | |
| Utilisable en filtre / export | Booléens | C | Oui par défaut (F-ADM-06) |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Attributs dynamiques

  Scénario: Ajout d'un attribut au type véhicule
    Étant donné la sous-famille "VEHSRV" "Véhicules de service"
    Quand "Koné" ajoute l'attribut obligatoire "Numéro de châssis (VIN)" de type texte,
      format "17 caractères alphanumériques", unique
    Alors le champ apparaît dans la fiche des biens de toutes les catégories de "VEHSRV"
    Et il est proposé dans les filtres de la liste des biens, les exports et l'API

  Scénario: Valeur non conforme au format
    Étant donné l'attribut "Numéro de châssis (VIN)" ci-dessus
    Quand un gestionnaire saisit "ABC123" pour un véhicule
    Alors l'enregistrement est refusé avec le message défini pour ce format

  Scénario: Attribut rendu obligatoire avec des biens existants
    Étant donné 30 véhicules existants sans valeur pour "Carte grise"
    Quand "Koné" rend "Carte grise" obligatoire
    Alors les 30 véhicules restent valides
    Et un rapport « Biens incomplets » liste ces 30 véhicules
    Et la prochaine modification d'un de ces véhicules exige la saisie de "Carte grise"

  Scénario: Désactivation d'un attribut utilisé
    Étant donné l'attribut "Adresse IP" renseigné sur 200 serveurs
    Quand "Koné" le désactive
    Alors il n'apparaît plus dans les formulaires
    Et les 200 valeurs restent consultables dans l'historique des biens
```

### Interface
- Onglet « Attributs » de la fiche catégorie (US-012) : liste ordonnable des attributs propres et hérités, aperçu du formulaire de la fiche bien.
- Mobile : consultation seule sur smartphone.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Consulter | Tous | Entités du périmètre |
| Créer, modifier, désactiver | `ADMIN_FONCTIONNEL` | Entités du périmètre |

### Impacts
- Données : `definition_attribut` ; valeurs stockées dans le bien (choix de stockage en phase 4/5 par ADR : colonne JSON validée par schéma ou table de valeurs).
- API : `GET/POST /referentiels/categories/{id}/attributs` ; les attributs apparaissent dans le schéma de réponse des biens.
- Comptabilité : aucun.
- Notifications : aucune.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (héritage, traitement des biens existants — acceptés le 30/11/2026)
- [x] Maquette non nécessaire
- [x] Dépendances : US-012

---

## US-014 — Gérer fournisseurs, fabricants, marques et modèles

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-REF-04 (F-ADM-07) |
| Module | referentiel |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant que** gestionnaire patrimoine,
**je veux** maintenir la liste des fournisseurs, fabricants, marques et modèles,
**afin de** les sélectionner à l'acquisition et de produire des statistiques fiables (par fournisseur, par modèle).

### Règles de gestion appliquées
- RG-T02, RG-T10.
- Règles de l'écran (hypothèses) :
  - un fournisseur est unique par identifiant fiscal dans le groupe ; à défaut d'identifiant fiscal, un avertissement signale les raisons sociales proches ;
  - un modèle appartient à une marque ; il peut être restreint à une ou plusieurs catégories ;
  - une fusion de doublons (fournisseur ou marque) reporte toutes les références vers l'élément conservé et désactive l'autre, avec trace.

### Champs principaux

| Objet | Champs |
|-------|--------|
| Fournisseur | Code (O, unique), raison sociale (O), identifiant fiscal (F, unique), RCCM (F), adresse, téléphone, e-mail, contact, code tiers ERP (F, pour l'interface comptable), statut |
| Fabricant / marque | Libellé (O, unique), pays (F), statut |
| Modèle | Marque (O), libellé (O, unique dans la marque), catégories admises (F), caractéristiques (F), statut |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Fournisseurs, marques et modèles

  Scénario: Fournisseur en double par identifiant fiscal
    Étant donné le fournisseur "SODECI-INFO" d'identifiant fiscal "1234567A"
    Quand "Kouassi" crée un fournisseur avec l'identifiant fiscal "1234567A"
    Alors la création est refusée et le fournisseur existant est proposé

  Scénario: Raison sociale proche
    Étant donné le fournisseur "Bureau Plus SARL"
    Quand "Kouassi" crée "BUREAU PLUS" sans identifiant fiscal
    Alors un avertissement « Fournisseur similaire : Bureau Plus SARL » est affiché
    Et "Kouassi" peut confirmer la création

  Scénario: Fusion de deux marques en double
    Étant donné les marques "HP" (300 biens) et "Hewlett-Packard" (20 biens)
    Quand "Kouassi" fusionne "Hewlett-Packard" dans "HP"
    Alors les 20 biens et leurs modèles référencent "HP"
    Et "Hewlett-Packard" est désactivée avec la mention « fusionnée dans HP »
    Et la fusion est tracée avec la liste des références modifiées

  Scénario: Modèle restreint à une catégorie
    Étant donné le modèle "EliteBook 840" restreint à la catégorie "PORT"
    Quand un gestionnaire saisit un bien de catégorie "IMPR"
    Alors le modèle "EliteBook 840" ne lui est pas proposé
```

### Interface
- Trois listes (Fournisseurs, Marques, Modèles) ; fiche fournisseur avec onglets Détails, Biens fournis, Contrats, Historique.
- Création rapide d'une marque ou d'un modèle depuis le formulaire d'acquisition (fenêtre modale), avec les mêmes contrôles.
- Mobile : consultation seule.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Consulter | Tous | Groupe (référentiels partagés) |
| Créer, modifier, désactiver | `GESTIONNAIRE_PATRIMOINE`, `ADMIN_FONCTIONNEL` | Groupe |
| Fusionner | `ADMIN_FONCTIONNEL` | Groupe |

### Impacts
- Données : `fournisseur`, `marque`, `modele` partagés au niveau du groupe (hypothèse Q-43).
- API : `GET/POST /referentiels/fournisseurs|marques|modeles`, `POST /referentiels/{type}/{id}/fusion`.
- Comptabilité : le code tiers ERP sert à l'écriture d'acquisition (compte fournisseur d'immobilisations).
- Notifications : aucune.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (partage au niveau groupe, hypothèse Q-43 acceptée)
- [x] Maquette non nécessaire
- [x] Dépendances : aucune

---

## US-015 — Enregistrer les contrats et garanties rattachés aux biens

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-REF-04 (contrats et garanties), F-BIEN-03 (garantie) |
| Module | referentiel |
| Priorité | Must |
| Lot | L1 (enregistrement et consultation) ; alertes d'échéance en L2 avec EF-MNT-04 |

### Récit
**En tant que** gestionnaire patrimoine,
**je veux** enregistrer les contrats (maintenance, assurance, location) et les garanties constructeur et les rattacher aux biens,
**afin de** savoir à tout moment quels biens sont couverts et jusqu'à quand.

### Règles de gestion appliquées
- RG-T02, RG-T11 (pièces jointes du contrat).
- Règles de l'écran (hypothèses) :
  - date de fin ≥ date de début ;
  - une garantie est portée par un bien (date de fin, conditions) ; un contrat couvre un ou plusieurs biens ;
  - un contrat échu reste consultable ; il n'est jamais supprimé.

### Champs principaux

| Objet | Champs |
|-------|--------|
| Contrat | N° (O), type (O : maintenance, assurance, location, autre), tiers (O, fournisseur), objet, date de début (O), date de fin (O), montant (F) et périodicité, niveaux de service (F), préavis de résiliation en jours (F), biens couverts, pièces jointes, statut calculé (en vigueur / échu / résilié) |
| Garantie | Bien (O), date de fin (O), conditions (F), fournisseur garant (F), pièce jointe (F) |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Contrats et garanties

  Scénario: Rattacher des biens à un contrat de maintenance
    Étant donné le contrat "CTR-2026-014" de maintenance des climatiseurs, valide du 01/01/2026 au 31/12/2026
    Quand "Kouassi" y rattache 45 climatiseurs sélectionnés dans la liste des biens
    Alors chaque fiche bien affiche le contrat dans son onglet Maintenance
    Et le contrat affiche les 45 biens couverts

  Scénario: Filtrer les biens dont la garantie est échue
    Étant donné des biens dont la garantie a pris fin avant aujourd'hui
    Quand un utilisateur filtre la liste des biens sur « Garantie échue »
    Alors seuls ces biens sont listés

  Scénario: Dates incohérentes
    Quand "Kouassi" saisit un contrat débutant le 01/07/2026 et se terminant le 30/06/2026
    Alors l'enregistrement est refusé avec le message « La date de fin doit être postérieure à la date de début »
```

### Interface
- Liste des contrats (filtres type, tiers, statut, échéance) ; fiche contrat (Détails, Biens couverts, Documents, Historique).
- Garantie saisie dans l'onglet Acquisition de la fiche bien (US-021, US-029).
- Mobile : consultation.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Consulter | Tous | Entités du périmètre |
| Créer, modifier, rattacher | `GESTIONNAIRE_PATRIMOINE` | Entités du périmètre |

### Impacts
- Données : `contrat`, `contrat_bien`, `garantie`.
- API : `GET/POST /contrats`, `POST /contrats/{id}/biens`.
- Comptabilité : aucun en L1.
- Notifications : aucune en L1 (alertes J-90, J-30, J-7 avec EF-MNT-04 en L2).

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion : simples, issues du CDC
- [x] Maquette non nécessaire
- [x] Dépendances : US-014 (tiers)

---

## US-016 — Gérer les référentiels secondaires, devises et taux de change

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-REF-04 (F-ADM-07), EF-ENT-01 (multi-devises) |
| Module | referentiel |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant qu'**administrateur fonctionnel,
**je veux** maintenir les listes de valeurs (motifs, états physiques, modes d'acquisition, sources de financement, unités, types de localisation, types de documents, jours fériés) ainsi que les devises et leurs taux,
**afin que** toutes les listes de l'application soient paramétrables sans développement.

### Règles de gestion appliquées
- RG-T10 : aucune liste codée en dur.
- RG-T05 : devise de l'entité, décimales par devise (0 pour XOF, 2 pour les autres).
- Règles de l'écran (hypothèses) :
  - certaines valeurs portent un **comportement système** (ex. mode d'acquisition « Achat », état « Hors service ») : leur code est verrouillé, seul leur libellé est modifiable, et elles ne peuvent pas être désactivées ;
  - un taux de change est saisi par devise et par date ; le taux utilisé est copié dans la pièce au moment de la saisie : modifier la table des taux ne modifie aucune pièce existante ;
  - pour l'acquisition, le taux proposé est le dernier taux connu à la date de la facture (**À CONFIRMER par la DAF, Q-24**).

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Référentiels secondaires

  Scénario: Ajout d'un motif de transfert
    Quand "Koné" ajoute le motif de mouvement "Réorganisation" de type "Transfert"
    Alors il est proposé dans le formulaire de transfert

  Scénario: Valeur système protégée
    Étant donné le mode d'acquisition système "ACHAT"
    Quand "Koné" tente de le désactiver
    Alors l'action est refusée avec le message « Cette valeur est utilisée par le système et ne peut être désactivée »
    Et "Koné" peut en modifier le libellé

  Scénario: Taux de change à date
    Étant donné les taux EUR→XOF de 655,957 au 01/11/2026
    Quand un gestionnaire saisit une facture en EUR datée du 15/11/2026
    Alors le taux 655,957 est proposé et modifiable
    Et le taux retenu est enregistré dans la pièce d'acquisition

  Scénario: Modification d'un taux sans effet sur l'existant
    Étant donné une acquisition validée au taux de 655,957
    Quand "Koné" corrige le taux du 01/11/2026
    Alors l'acquisition validée conserve le taux de 655,957
```

### Interface
- Écran « Listes de valeurs » : liste des types de référentiel à gauche, valeurs à droite (code, libellé, ordre, actif, système).
- Écran « Devises et taux » : devises actives de l'entité, historique des taux par devise, saisie et import CSV.
- Mobile : consultation.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Consulter | Tous | Entités du périmètre |
| Créer, modifier, désactiver | `ADMIN_FONCTIONNEL` | Entités du périmètre |
| Saisir des taux de change | `ADMIN_FONCTIONNEL`, `DIRECTEUR_FINANCIER` | Entités du périmètre |

### Impacts
- Données : `valeur_referentiel` (type, code, libellé, ordre, système, actif), `devise`, `taux_change`.
- API : `GET/POST /referentiels/listes/{type}`, `GET/POST /referentiels/devises/{code}/taux`.
- Comptabilité : conversion des acquisitions en devise (RG-T05).
- Notifications : aucune.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (Q-24 : parité fixe EUR/XOF, autres taux saisis ou importés par date)
- [x] Maquette non nécessaire
- [x] Dépendances : US-005 (devise de l'entité)

---

## US-017 — Gérer les agents (référentiel du personnel)

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-REF-03 (agents rattachés aux structures), F-ADM-01 |
| Module | referentiel |
| Priorité | Must |
| Lot | L1 (saisie et import manuel) ; synchronisation SIRH en L2 (ENF-INT-06) |

### Récit
**En tant que** gestionnaire patrimoine,
**je veux** tenir la liste des agents de l'entité avec leur structure et leur fonction,
**afin de** leur affecter des biens, qu'ils aient ou non un compte utilisateur.

### Règles de gestion appliquées
- RG-ADM-01 : un agent peut exister sans compte ; un utilisateur est toujours rattaché à un agent.
- RG-MVT-04 : un agent qui part avec des biens non restitués génère un dossier de perte.
- Règles de l'écran (hypothèses) :
  - le matricule est unique dans l'entité ;
  - passer un agent au statut « Parti » alors qu'il détient des biens ouvre automatiquement une restitution à traiter (US-042) et bloque la délivrance du quitus jusqu'à son traitement ;
  - données personnelles minimales : matricule, nom, prénoms, structure, fonction, e-mail et téléphone professionnels ; aucune autre donnée personnelle n'est collectée (ENF-SEC-07).

### Champs

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Matricule | Texte | O | Unique dans l'entité |
| Nom, prénoms | Texte | O | |
| Structure | Lien | O | Structure active |
| Fonction | Texte | F | |
| E-mail professionnel | Texte | F | Format e-mail |
| Téléphone professionnel | Texte | F | |
| Statut | Liste | O | Actif, en mission, parti |
| Date de départ | Date | O si parti | |
| Compte utilisateur | Lien | C | Affiché si l'agent a un compte |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Agents

  Scénario: Création d'un agent sans compte
    Quand "Kouassi" crée l'agent de matricule "M0457", "Yao Kouadio", service "CPT"
    Alors l'agent peut être choisi comme détenteur d'un bien
    Et aucun compte utilisateur n'est créé

  Scénario: Matricule en double
    Étant donné l'agent "M0457" dans l'entité "ENT01"
    Quand "Kouassi" crée un agent de matricule "M0457" dans "ENT01"
    Alors la création est refusée avec le message « Ce matricule existe déjà »

  Scénario: Départ d'un agent détenant des biens
    Étant donné l'agent "Yao" détenant 3 biens
    Quand "Kouassi" passe "Yao" au statut "Parti" au 31/12/2026
    Alors une restitution est ouverte pour les 3 biens et assignée au gestionnaire du périmètre
    Et l'attestation de non-détention de "Yao" n'est pas délivrable tant qu'elle n'est pas traitée
    Et "Yao" n'est plus proposé comme détenteur pour une nouvelle affectation
```

### Interface
- Liste des agents (filtres structure, statut, avec / sans compte, avec / sans biens) ; fiche agent avec onglets Détails, Biens détenus (lien vers la fiche détenteur US-043), Historique.
- Mobile : consultation.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Consulter | Tous sauf `DETENTEUR` (qui voit sa propre fiche) | Structures du périmètre |
| Créer, modifier, changer le statut | `GESTIONNAIRE_PATRIMOINE`, `ADMIN_FONCTIONNEL` | Structures du périmètre |

### Impacts
- Données : `agent`.
- API : `GET/POST /referentiels/agents`, `PATCH …/{id}`, `POST …/{id}/depart`.
- Comptabilité : aucun.
- Notifications : tâche de restitution au gestionnaire lors d'un départ.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (ouverture automatique de restitution acceptée ; la durée de conservation, Q-26, sera traitée en phase 7 sans effet sur cette story)
- [x] Maquette non nécessaire
- [x] Dépendances : US-010

---

## US-018 — Paramétrer le masque de code et les modèles d'étiquettes

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-ADM-03 (F-ADM-08), EF-ACQ-04 |
| Module | referentiel |
| Priorité | Must |
| Lot | L1 (code 128 et QR) ; RFID UHF en L2 (Q-14) |

### Récit
**En tant qu'**administrateur fonctionnel,
**je veux** définir le format du code bien et la mise en page des étiquettes,
**afin que** les codes soient lisibles, uniques et que les étiquettes correspondent au matériel d'impression.

### Règles de gestion appliquées
- RG-ADM-04 : code unique, non réutilisable même après sortie.
- RG-T07 : séquence sans trou.
- RG-REF-01 (proposée) : un nouveau masque ne modifie aucun code existant.
- Règles de l'écran :
  - segments disponibles : `{ENTITE}`, `{FAMILLE}`, `{CATEGORIE}`, `{SITE}`, `{ANNEE}`, `{SEQ:n}` (n de 4 à 8), séparateurs `-`, `/`, `.` ;
  - `{SEQ:n}` est obligatoire et unique dans le masque ;
  - la séquence est tenue séparément pour chaque combinaison des autres segments (ex. par entité, catégorie et année) ;
  - un aperçu affiche le prochain code qui serait généré.

### Champs

| Objet | Champs |
|-------|--------|
| Masque de code | Masque (O), date d'effet (O), aperçu (C) |
| Modèle d'étiquette | Nom (O), usage (bien / local), largeur et hauteur en mm (O), symbologie (code 128, QR, les deux), logo (F), champs imprimés (code bien obligatoire ; libellé, entité, site, date… au choix), police, marges, imprimante cible (F) |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Masque de code et étiquettes

  Scénario: Aperçu du prochain code
    Étant donné le masque "{ENTITE}-{CATEGORIE}-{ANNEE}-{SEQ:6}"
    Quand "Koné" consulte l'aperçu pour l'entité "ENT01", la catégorie "INF" et l'année 2026
    Alors l'aperçu affiche "ENT01-INF-2026-000042" si le dernier code attribué est "ENT01-INF-2026-000041"

  Scénario: Masque sans séquence
    Quand "Koné" enregistre le masque "{ENTITE}-{CATEGORIE}-{ANNEE}"
    Alors l'enregistrement est refusé avec le message « Le masque doit contenir un segment {SEQ:n} »

  Scénario: Changement de masque sans effet sur l'existant
    Étant donné 5 000 biens codés avec le masque "{ENTITE}-{CATEGORIE}-{ANNEE}-{SEQ:6}"
    Quand "Koné" adopte le masque "{ENTITE}-{SITE}-{CATEGORIE}-{SEQ:6}" au 01/01/2027
    Alors les 5 000 codes existants sont inchangés
    Et les biens créés à partir du 01/01/2027 suivent le nouveau masque
    Et un code généré déjà existant (collision) est refusé et la séquence est incrémentée

  Scénario: Étiquette de test
    Étant donné un modèle d'étiquette 50 × 25 mm avec QR code et libellé
    Quand "Koné" imprime une étiquette de test
    Alors un PDF à la taille exacte du modèle est produit avec un code bien fictif
```

### Interface
- Écran « Codification » : éditeur de masque avec insertion des segments, aperçu en direct, historique des masques et dates d'effet.
- Écran « Modèles d'étiquettes » : éditeur visuel simple (position des champs), aperçu à l'échelle, impression de test.
- Mobile : non disponible (paramétrage sur ordinateur).

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Consulter | `ADMIN_FONCTIONNEL`, `GESTIONNAIRE_PATRIMOINE`, `AUDITEUR` | Entités du périmètre |
| Modifier le masque | `ADMIN_FONCTIONNEL`, avec validation `DIRECTEUR_PATRIMOINE` | Entités du périmètre |
| Gérer les modèles d'étiquettes | `ADMIN_FONCTIONNEL` | Entités du périmètre |

### Impacts
- Données : `masque_code` (avec date d'effet), `sequence_codification` (clé = combinaison des segments), `modele_etiquette`.
- API : `GET/PUT /parametres/masque-code`, `GET /parametres/masque-code/apercu`, `GET/POST /parametres/modeles-etiquettes`.
- Comptabilité : aucun.
- Notifications : tâche de validation du masque au directeur du patrimoine.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (issues du CDC F-ADM-08 et RG-ADM-04)
- [x] Maquette de l'éditeur d'étiquettes : non bloquante, gabarits paramétrables (Q-14 : code 128 et QR en L1)
- [x] Dépendances : US-010, US-011, US-012 (segments)

---

## US-019 — Importer en masse un référentiel

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-REF-07, ENF-DON-02 |
| Module | referentiel |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant qu'**administrateur fonctionnel,
**je veux** importer des structures, localisations, catégories, fournisseurs, marques, modèles et agents depuis un fichier Excel ou CSV,
**afin de** constituer rapidement les référentiels de départ à partir des fichiers existants.

> L'import du **patrimoine** (biens, affectations, cumuls d'amortissement) suit le même
> mécanisme mais fait l'objet de la story US-031 (contrôles comptables spécifiques).

### Règles de gestion appliquées
- RG-T09 : aperçu, confirmation, rapport (succès, rejets, motifs).
- Toutes les règles de validation des stories US-010 à US-017 s'appliquent ligne par ligne.
- Règles de l'écran (hypothèses) :
  - un modèle de fichier téléchargeable est fourni par type de référentiel ;
  - les liens (parent, structure, catégorie) sont exprimés par **code** ;
  - l'import se fait en deux temps : **contrôle à blanc** (aucune écriture) puis **chargement** ; le chargement n'est possible que sur un fichier dont le contrôle a été fait et n'a pas changé ;
  - le chargement est tout ou rien par défaut ; l'option « charger les lignes valides seulement » est proposée ;
  - une ligne dont le code existe déjà met à jour l'élément si l'option « mise à jour » est choisie, sinon elle est rejetée ;
  - limite de 50 000 lignes par fichier (hypothèse Q-44) ; le traitement est asynchrone avec suivi de progression.

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Import de référentiels

  Scénario: Contrôle à blanc avec rejets
    Étant donné un fichier de 1 200 localisations dont 15 ont un parent inconnu et 3 un code en double
    Quand "Koné" lance le contrôle à blanc
    Alors aucun élément n'est créé
    Et le rapport indique 1 182 lignes valides et 18 rejets, avec pour chacun la ligne, la colonne et le motif
    Et le rapport est téléchargeable en Excel

  Scénario: Chargement des lignes valides
    Étant donné le contrôle à blanc précédent
    Quand "Koné" choisit « Charger les lignes valides seulement » et confirme
    Alors 1 182 localisations sont créées
    Et l'import est tracé avec le fichier source, l'auteur, la date et le rapport

  Scénario: Parent défini plus bas dans le fichier
    Étant donné un fichier où le local "B2-104" précède son étage "B2-E1"
    Quand le contrôle est lancé
    Alors l'ordre des lignes n'a pas d'importance et les deux lignes sont valides

  Scénario: Fichier modifié après contrôle
    Étant donné un fichier contrôlé à blanc puis modifié
    Quand "Koné" demande le chargement
    Alors le chargement est refusé avec le message « Le fichier a changé depuis le contrôle : relancez le contrôle »

  Scénario: Suivi d'un import volumineux
    Étant donné un fichier de 40 000 agents
    Quand "Koné" lance le chargement
    Alors l'écran affiche la progression et "Koné" peut quitter la page
    Et "Koné" reçoit une notification à la fin avec le lien vers le rapport
```

### Interface
- Assistant en 4 étapes : choix du type et téléchargement du modèle → dépôt du fichier et correspondance des colonnes → contrôle à blanc et rapport → chargement et rapport final.
- Liste des imports passés (type, fichier, auteur, date, statut, nombre de lignes, rejets).
- États : progression affichée pendant le traitement ; erreur de format de fichier signalée dès le dépôt.
- Mobile : non disponible.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Lancer un import de référentiel | `ADMIN_FONCTIONNEL` | Entités du périmètre ; toute ligne hors périmètre est rejetée |
| Consulter l'historique des imports | `ADMIN_FONCTIONNEL`, `AUDITEUR` | Entités du périmètre |

### Impacts
- Données : tables de transit `import_*`, `import_lot` (fichier, empreinte, statut, rapport).
- API : `POST /imports` (type, fichier, mode) → `202` + `/taches-asynchrones/{id}` ; `GET /imports/{id}` ; `GET /imports/{id}/rapport`.
- Comptabilité : aucun (référentiels).
- Notifications : fin de traitement à l'auteur.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (tout ou rien par défaut ; limite de 50 000 lignes, hypothèse Q-44 acceptée)
- [x] Maquette non nécessaire (assistant décrit)
- [x] Dépendances : US-010 à US-017

---

## Questions ouvertes issues du module Référentiel

| ID | Question | Hypothèse retenue en attendant | Destinataire |
|----|----------|-------------------------------|--------------|
| Q-42 | Les paramètres d'un référentiel sont-ils de simples valeurs par défaut sans effet rétroactif (RG-REF-01), et quelles modifications exigent une validation (paramètres comptables par la DAF, masque par le directeur du patrimoine) ? | Oui ; validation pour les paramètres comptables et le masque seulement — **acceptée provisoirement** | MOA / DAF |
| Q-43 | Fournisseurs, marques et modèles sont-ils partagés entre les sociétés du groupe ou propres à chaque société ? | Partagés au niveau du groupe — **acceptée provisoirement** | MOA |
| Q-44 | Volume maximal d'un fichier d'import ? | 50 000 lignes — **acceptée provisoirement** | MOA / DSI |
