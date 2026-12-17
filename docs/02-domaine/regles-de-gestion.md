# Règles de gestion — format « Étant donné / Quand / Alors »

| Champ | Valeur |
|-------|--------|
| Phase | 2 — Modélisation du domaine métier |
| Version / date | 1.0 — 30/11/2026 |
| Statut | **Validé** le 30/11/2026 (scénarios marqués À CONFIRMER : en attente de la DAF) |

Conventions :

- chaque règle garde son identifiant CDC et indique les exigences qu'elle sert ;
- les montants sont en XOF ; les exemples chiffrés ne sont **pas** des règles mais des cas
  de test, à faire valider par la DAF ;
- `[Q-xx]` renvoie à une question ouverte ; tant qu'elle n'est pas tranchée, la règle
  applique l'hypothèse indiquée et le scénario est marqué **À CONFIRMER** ;
- les scénarios sont écrits pour être repris tels quels dans les tests d'acceptation
  (`# language: fr`).

---

## 1. Règles transverses

### RG-T01 — Cloisonnement par entité et périmètre · ENF-ARC-05, ENF-SEC-02

```gherkin
Scénario: Un utilisateur ne voit pas un bien hors de son périmètre
  Étant donné l'utilisateur "Kouassi" dont le périmètre est l'entité "ENT01", site "Siège"
  Et un bien "ENT02-INF-2026-000010" de l'entité "ENT02"
  Quand "Kouassi" consulte ce bien par son identifiant
  Alors la réponse est "ressource introuvable"
  Et l'existence du bien n'est pas révélée
  Et la tentative est tracée dans la piste d'audit
```

### RG-T02 — Pas de suppression physique d'un enregistrement validé · EF-MVT-06

```gherkin
Scénario: Une pièce validée ne peut pas être supprimée
  Étant donné un PV de prise en charge "PPC-ENT01-2026-000012" au statut "Validé"
  Quand un utilisateur demande sa suppression
  Alors la demande est refusée avec le code "SUPPRESSION_INTERDITE"
  Et seule l'action "Annuler" est proposée, avec motif obligatoire
```

### RG-T03 — Traçabilité avant / après · ENF-SEC-04

```gherkin
Scénario: Une modification est tracée avec les valeurs avant et après
  Étant donné un bien dont le libellé est "Ordinateur portable"
  Quand "Kouassi" modifie le libellé en "Ordinateur portable 14 pouces"
  Alors la piste d'audit contient une entrée avec l'utilisateur, l'horodatage serveur UTC,
    l'adresse IP, l'action "MODIFICATION", l'avant et l'après du libellé
  Et cette entrée est chaînée à la précédente par empreinte
```

### RG-T04 — Document validé verrouillé · EF-WKF-04

```gherkin
Scénario: Corriger une pièce validée passe par une pièce d'annulation
  Étant donné un bordereau de transfert validé contenant une erreur de destination
  Quand le gestionnaire veut corriger la destination
  Alors la modification directe est refusée
  Et il peut créer une pièce d'annulation liée au bordereau, soumise au même circuit
  Et le bordereau d'origine reste consultable avec la mention "Annulé par <n° de pièce>"
```

### RG-T05 — Devise et décimales · EF-CPT-01, EF-ENT-01 · [Q-03] À CONFIRMER

```gherkin
Scénario: Montant en XOF arrondi au franc
  Étant donné une entité tenue en XOF
  Quand une dotation théorique de 333 333,33 XOF est calculée
  Alors la dotation enregistrée est 333 333 XOF (arrondi au franc, demi supérieur)

Scénario: Acquisition en devise étrangère
  Étant donné une entité tenue en XOF et une facture de 1 000,00 EUR au taux de 655,957
  Quand l'acquisition est validée
  Alors la valeur d'origine est 655 957 XOF
  Et la devise d'origine "EUR", le montant 1 000,00 et le taux 655,957 sont conservés
```

### RG-T06 — Pas de mouvement à impact comptable en période clôturée · EF-CPT-06

```gherkin
Scénario: Sortie datée dans une période clôturée
  Étant donné la période "octobre 2026" de l'entité "ENT01" au statut "Clôturée"
  Quand le gestionnaire saisit une cession datée du 15/10/2026
  Alors la saisie est refusée avec le code "PERIODE_CLOTUREE"
```

### RG-T07 — Numérotation sans trou · EF-WKF-04

```gherkin
Scénario: Un échec de transaction ne crée pas de trou
  Étant donné que le dernier PV de réception de "ENT01" en 2026 est "PVR-ENT01-2026-000124"
  Quand la validation d'un nouveau PV échoue et est annulée
  Et qu'un autre PV est ensuite validé
  Alors ce PV porte le numéro "PVR-ENT01-2026-000125"
```

### RG-T08 — Fonctions standard des listes · EF-BIEN-01, EF-PIL-03

```gherkin
Scénario: Export d'une liste filtrée
  Étant donné la liste des biens filtrée sur le site "Siège" et le statut "En service"
  Quand l'utilisateur exporte au format Excel
  Alors le fichier contient uniquement les biens filtrés, dans son périmètre,
    avec les colonnes qu'il a choisies
  Et l'export est tracé dans la piste d'audit
```

### RG-T09 — Actions en masse · EF-REF-07, EF-MVT-07

```gherkin
Scénario: Action en masse avec rejets partiels
  Étant donné 20 biens sélectionnés dont 2 au statut "Réformé"
  Quand l'utilisateur lance une affectation en masse
  Alors un aperçu signale les 2 biens non éligibles avant confirmation
  Et après confirmation, un rapport indique 18 succès et 2 rejets avec leur motif
```

### RG-T10 — Listes de valeurs paramétrables · ENF-EXP-01

```gherkin
Scénario: Ajout d'un motif sans développement
  Étant donné l'administrateur fonctionnel
  Quand il ajoute le motif de réforme "Dégât des eaux"
  Alors ce motif est proposé immédiatement dans le formulaire de proposition de sortie
```

### RG-T11 — Pièces jointes · ENF-PI-01

```gherkin
Scénario: Fichier refusé
  Quand un utilisateur joint un fichier ".exe" ou un PDF de 25 Mo (limite paramétrée à 20 Mo)
  Alors le fichier est refusé avec un message indiquant les formats et la taille admis
```

### RG-T12 — Interface en français, libellés externalisés · ENF-ERG-02

```gherkin
Scénario: Aucun libellé codé en dur
  Étant donné le fichier de traduction française
  Quand un libellé y est modifié
  Alors l'interface affiche le nouveau libellé sans nouvelle version du code
```

### RG-CYC-01 — Le statut ne change que par une pièce validée · EF-MVT-06

```gherkin
Scénario: Modification directe du statut interdite
  Étant donné un bien au statut "En service"
  Quand un utilisateur tente de modifier directement son statut en "En stock"
  Alors la demande est refusée avec le code "STATUT_NON_MODIFIABLE"

Scénario: Transition non prévue
  Étant donné un bien au statut "Sorti"
  Quand une pièce de transfert le concernant est soumise
  Alors elle est refusée avec le code "BIEN_TRANSITION_INTERDITE"
```

### RG-DRT-01 — Séparation des tâches · ENF-SEC-03

Chaque entité choisit (V066, révision de Q-09 le 17/12/2026) : validation **contrôlée** (la règle ci-dessous
s'applique à tout) ou **simple** (nouveaux clients SaaS) : l'auteur d'un mouvement interne ou d'un inventaire
peut le valider, sans signature à attendre, et la pièce porte la trace `sans_controle`. Non désactivable dans
tous les cas : sorties d'actif, pertes et vols, comptabilité, habilitations, transferts entre entités.

```gherkin
Scénario: L'initiateur ne peut pas valider sa pièce
  Étant donné un bordereau de transfert soumis par "Kouassi"
  Et "Kouassi" possède aussi le droit de valider les transferts
  Quand "Kouassi" tente de le valider
  Alors la validation est refusée avec le code "SEPARATION_DES_TACHES"

Scénario: Une délégation ne contourne pas la règle
  Étant donné "Traoré" a délégué ses droits de validation à "Kouassi"
  Et un bordereau soumis par "Kouassi"
  Quand "Kouassi" tente de le valider au titre de la délégation
  Alors la validation est refusée avec le code "SEPARATION_DES_TACHES"
```

### RG-DATA-01 — Insertion seule pour l'audit et les dotations comptabilisées · ENF-SEC-04

```gherkin
Scénario: Une ligne d'amortissement comptabilisée n'est jamais modifiée
  Étant donné une ligne d'amortissement 2026 au statut "Comptabilisée"
  Quand une révision de durée est validée en 2027
  Alors la ligne 2026 reste inchangée
  Et une nouvelle version du plan est créée pour les périodes à partir de la révision
```

---

## 2. Administration et fiche bien

### RG-ADM-01 — Utilisateur rattaché à un agent · EF-ADM-01

```gherkin
Scénario: Agent détenteur sans compte
  Étant donné l'agent "Yao" sans compte utilisateur
  Quand un bien lui est affecté
  Alors l'affectation est acceptée
  Et le PV de prise en charge est signé sur tablette ou papier scanné

Scénario: Compte sans agent
  Quand l'administrateur crée un compte sans agent rattaché
  Alors la création est refusée avec le code "AGENT_OBLIGATOIRE"
```

### RG-ADM-02 — Verrouillage et expiration · ENF-SEC-10

```gherkin
Scénario: Verrouillage après 5 échecs
  Étant donné la politique "5 échecs" paramétrée
  Quand un utilisateur échoue 5 fois de suite à se connecter
  Alors son compte est verrouillé et l'événement est tracé
```

### RG-ADM-03 — Réorganisation historisée · EF-REF-03

```gherkin
Scénario: Fusion de deux services
  Étant donné le service "Informatique" détenant 120 biens
  Quand le service est désactivé au 01/01/2027 au profit du service "DSI"
  Alors les 120 biens restent rattachés à "Informatique" jusqu'à leur transfert explicite
  Et la liste des biens à transférer est proposée en action en masse
```

### RG-ADM-04 — Code bien unique et non réutilisable · EF-ACQ-04

```gherkin
Scénario: Génération selon le masque
  Étant donné le masque "{ENTITE}-{CATEGORIE}-{ANNEE}-{SEQ:6}"
  Et le dernier code de "ENT01", catégorie "INF", année 2026 est "ENT01-INF-2026-000041"
  Quand un nouveau bien de cette catégorie est réceptionné en 2026
  Alors son code est "ENT01-INF-2026-000042"

Scénario: Code jamais réattribué
  Étant donné le bien "ENT01-INF-2026-000042" au statut "Sorti"
  Quand de nouveaux biens sont créés
  Alors aucun ne reçoit le code "ENT01-INF-2026-000042"
```

### RG-BIEN-01 — Nature : immobilisation ou bien de faible valeur · EF-REF-06 · [Q-21] À CONFIRMER

```gherkin
Plan du scénario: Calcul de la nature
  Étant donné la catégorie "Mobilier de bureau" avec un seuil de <seuil> XOF
    et une durée d'utilité de <durée> mois
  Quand un bien de valeur d'origine <valeur> XOF est réceptionné
  Alors sa nature est "<nature>"

  Exemples:
    | seuil   | durée | valeur  | nature        |
    | 500 000 | 60    | 750 000 | IMMOBILISATION |
    | 500 000 | 60    | 500 000 | IMMOBILISATION |
    | 500 000 | 60    | 499 999 | FAIBLE_VALEUR  |
    | 500 000 | 12    | 750 000 | FAIBLE_VALEUR  |
```

> Les seuils ci-dessus sont des valeurs de test ; les seuils réels par catégorie sont à
> fournir par la DAF (Q-21).

### RG-BIEN-02 — Date de mise en service ≥ date d'acquisition · EF-ACQ-06

```gherkin
Scénario: Date incohérente
  Étant donné un bien acquis le 15/03/2026
  Quand la date de mise en service saisie est le 10/03/2026
  Alors la saisie est refusée avec le code "DATE_MISE_EN_SERVICE_ANTERIEURE"
```

### RG-BIEN-03 — Un seul détenteur et une seule localisation à la fois · EF-MVT-01

```gherkin
Scénario: Réaffectation
  Étant donné un bien affecté à "Kouassi", local "B2-104", depuis le 01/02/2026
  Quand une réaffectation à "Traoré", local "B3-201", au 01/06/2026 est validée
  Alors l'affectation à "Kouassi" se termine le 31/05/2026
  Et une seule affectation est active à partir du 01/06/2026
```

### RG-BIEN-04 — Verrouillage des données comptables après la première dotation · EF-CPT-03

```gherkin
Scénario: Modification directe de la valeur d'origine refusée
  Étant donné un bien dont une dotation a été comptabilisée
  Quand le gestionnaire modifie sa valeur d'origine dans la fiche
  Alors la modification est refusée avec le code "CHAMP_COMPTABLE_VERROUILLE"
  Et l'action "Réviser" (opération de valorisation soumise à la DAF) est proposée
```

### RG-BIEN-05 — Sortie du parent ⇒ proposition des composants · EF-ACQ-07, EF-SOR-01

```gherkin
Scénario: Réforme d'un bâtiment avec composants
  Étant donné un bien parent avec 3 composants actifs
  Quand une proposition de sortie du parent est soumise
  Alors les 3 composants sont ajoutés au dossier, chacun modifiable avant soumission
```

### RG-BIEN-06 — Éclatement d'un lot · EF-BIEN-03 · [Q-31] À CONFIRMER

```gherkin
Scénario: Éclatement de 3 chaises d'une valeur de 100 000 XOF
  Étant donné un lot de 3 chaises, valeur d'origine 100 000 XOF
  Quand le lot est éclaté
  Alors 3 biens unitaires sont créés avec des valeurs de 33 333, 33 333 et 33 334 XOF
  Et chacun reçoit son propre code bien et hérite de l'historique du lot
  Et la somme des valeurs et des cumuls d'amortissement est conservée
```

### RG-BIEN-07 — Contrôle de doublon · EF-BIEN-02

```gherkin
Scénario: Même numéro de série dans la même catégorie
  Étant donné un bien de catégorie "Ordinateur portable" avec le n° de série "SN123"
  Quand un autre bien de la même catégorie est saisi avec "SN123"
  Alors la création est bloquée avec le code "DOUBLON_NUMERO_SERIE"

Scénario: Même libellé, fournisseur et facture
  Quand un bien est saisi avec le même libellé, fournisseur et n° de facture qu'un bien existant
  Alors un avertissement est affiché et l'utilisateur peut confirmer
```

---

## 3. Acquisition et mouvements

### RG-ACQ-01 — Proposer l'existant avant achat · EF-ACQ-01 (L2)

```gherkin
Scénario: Biens disponibles en stock
  Étant donné 2 ordinateurs portables au statut "En stock" dans le périmètre
  Quand une demande d'équipement de cette catégorie est saisie
  Alors ces 2 biens sont proposés avant tout achat
```

### RG-ACQ-02 — Réception ≤ commande · EF-ACQ-03

```gherkin
Scénario: Réception excédentaire
  Étant donné une ligne de commande de 10 unités dont 8 déjà reçues
  Quand une réception de 3 unités est saisie
  Alors elle est refusée avec le code "RECEPTION_SUPERIEURE_A_COMMANDE"
```

### RG-ACQ-03 — Création des fiches à la validation du PV · EF-ACQ-03

```gherkin
Scénario: Réception de 5 ordinateurs
  Étant donné un PV de réception de 5 ordinateurs conformes, catégorie gérée à l'unité
  Quand le PV est validé par un utilisateur différent de l'initiateur
  Alors 5 fiches biens au statut "Réceptionné" sont créées, chacune avec son code
  Et un ordre d'entrée numéroté est généré
```

### RG-ACQ-04 — Conditions de mise en service · EF-ACQ-04

```gherkin
Scénario: Mise en service sans étiquette confirmée
  Étant donné un bien "En stock" dont l'étiquette n'a pas été confirmée par scan
  Quand un PV de prise en charge le concernant est soumis
  Alors la soumission est refusée avec le code "ETIQUETTE_NON_CONFIRMEE"
```

### RG-MVT-01 — Éligibilité et engagement unique · EF-MVT-01

```gherkin
Scénario: Bien déjà engagé
  Étant donné un bien inclus dans un bordereau de transfert au statut "Soumis"
  Quand il est ajouté à un PV de prise en charge
  Alors l'ajout est refusé avec le code "BIEN_DEJA_ENGAGE" et le n° du bordereau
```

### RG-MVT-02 — En transit à la charge du cédant · EF-MVT-02

```gherkin
Scénario: Expédition inter-sites
  Étant donné un bordereau inter-sites validé du site "Abidjan" vers le site "Bouaké"
  Quand l'expédition est confirmée
  Alors le bien passe "En transit"
  Et il reste rattaché à la structure cédante jusqu'à la réception
```

### RG-MVT-03 — Écart à la réception ⇒ incident · EF-MVT-02

```gherkin
Scénario: Bien endommagé à l'arrivée
  Quand le receveur constate l'état "Mauvais" alors que l'état au départ était "Bon"
  Alors un incident est ouvert et rattaché au bordereau
```

### RG-MVT-04 — Non-restitution ⇒ dossier de perte imputable · EF-MVT-04

```gherkin
Scénario: Départ d'un agent avec un bien manquant
  Étant donné l'agent "Yao" détenant 3 biens et quittant l'entreprise
  Quand le constat de restitution indique 2 biens restitués et 1 manquant
  Alors le PV de décharge est généré pour les 2 biens
  Et un dossier de perte imputé à "Yao" est ouvert pour le 3e et transmis aux RH et finances
  Et l'attestation de non-détention n'est pas délivrée
```

---

## 4. Inventaire

### RG-INV-01 — Photographie théorique figée · EF-INV-01, EF-INV-04

```gherkin
Scénario: Un mouvement après ouverture ne modifie pas la base de rapprochement
  Étant donné une campagne ouverte le 01/12/2026 sur le site "Siège"
  Quand un bien du site est transféré le 03/12/2026 (si le paramétrage l'autorise)
  Alors la photographie théorique conserve la situation du 01/12/2026
  Et le transfert est signalé dans le rapprochement
```

### RG-INV-02 — Mouvements bloqués ou signalés pendant la campagne · EF-INV-01

```gherkin
Scénario: Mode bloquant
  Étant donné une campagne ouverte en mode "bloquer les mouvements"
  Quand un transfert d'un bien du périmètre est soumis
  Alors il est refusé avec le code "CAMPAGNE_INVENTAIRE_OUVERTE"
```

### RG-INV-03 — Hors connexion et conflits · EF-INV-02, ENF-MOB-01

```gherkin
Scénario: Même bien scanné dans deux zones
  Étant donné deux équipes travaillant hors connexion
  Quand le même bien est scanné dans la zone A et dans la zone B puis synchronisé
  Alors un conflit est présenté au chef d'équipe
  Et aucun des deux constats n'est retenu tant que le conflit n'est pas arbitré
```

### RG-INV-04 — Double comptage · EF-INV-01

```gherkin
Scénario: Comptages discordants
  Étant donné une zone en double comptage
  Quand le 1er comptage trouve 48 biens et le 2e en trouve 47
  Alors la zone ne peut pas être validée tant que l'écart n'est pas arbitré
```

### RG-INV-05 — Décision sur chaque écart · EF-INV-05

```gherkin
Scénario: Validation bloquée par un écart non traité
  Étant donné une campagne au statut "Rapprochement" avec un bien "Manquant" sans décision
  Quand le superviseur demande la validation
  Alors elle est refusée et la liste des écarts sans décision est affichée
```

---

## 5. Comptabilité

Cas de référence linéaire sans prorata, à faire valider par la DAF :
1 200 000 XOF, durée 60 mois, valeur résiduelle 0, mise en service le 01/01/2026.

### RG-CPT-01 — Départ à la date de mise en service · EF-CPT-01

```gherkin
Scénario: Bien acquis mais pas encore mis en service
  Étant donné un bien acquis le 15/11/2026, mis en service le 10/01/2027
  Quand les dotations de l'exercice 2026 sont calculées
  Alors aucune dotation n'est calculée pour ce bien en 2026
```

### RG-CPT-02 — La dernière dotation solde le plan · EF-CPT-01 · [Q-03] À CONFIRMER

```gherkin
Scénario: Écart d'arrondi absorbé
  Étant donné un bien de 1 000 000 XOF amorti en linéaire sur 36 mois depuis le 01/01/2026
  Quand le plan est calculé
  Alors les dotations sont 333 333, 333 333 et 333 334 XOF
  Et la VNC finale est exactement 0
```

### RG-CPT-03 — Amortissement jusqu'à la date de sortie · EF-CPT-04 · [Q-04] À CONFIRMER

```gherkin
Scénario: Cession en cours d'exercice
  Étant donné le cas de référence, cédé le 31/03/2028
  Quand la sortie est exécutée
  Alors la dotation 2028 couvre la période du 01/01/2028 au 31/03/2028 selon la convention
    de prorata paramétrée
  Et aucune dotation n'est calculée après le 31/03/2028
```

### RG-CPT-04 — Amortissement dérogatoire · EF-ENT-02

```gherkin
Scénario: Dotation fiscale supérieure à la dotation comptable
  Étant donné un bien dont la dotation comptable 2026 est 240 000 XOF
  Et dont la dotation fiscale 2026 est 400 000 XOF
  Quand les dotations 2026 sont comptabilisées
  Alors une dotation dérogatoire de 160 000 XOF est générée
  Et les comptes utilisés sont ceux du schéma comptable paramétré (À CONFIRMER par la DAF)

Scénario: Dotation fiscale inférieure à la dotation comptable
  Étant donné une dotation comptable de 240 000 XOF et une dotation fiscale de 100 000 XOF
  Quand les dotations sont comptabilisées
  Alors une reprise dérogatoire de 140 000 XOF est générée, dans la limite des dotations
    dérogatoires antérieures
```

### RG-CPT-05 — Un seul traitement définitif par période · EF-CPT-10

```gherkin
Scénario: Relance d'un traitement définitif
  Étant donné un traitement de dotation définitif pour décembre 2026
  Quand un second traitement définitif est lancé pour décembre 2026
  Alors il est refusé avec le code "TRAITEMENT_DEFINITIF_EXISTANT"
  Et l'action "Annuler le traitement" (tracée, motivée) est proposée
```

### RG-CPT-06 — Terrains et immobilisations en cours non amortis · EF-CPT-01

```gherkin
Scénario: Terrain
  Étant donné un bien de la catégorie "Terrain" de méthode "Non amortissable"
  Quand les dotations sont calculées
  Alors aucune dotation n'est calculée
  Et le terrain peut faire l'objet d'une dépréciation
```

### RG-CPT-07 — Opérations de valorisation validées par la DAF · EF-CPT-03

```gherkin
Scénario: Révision de durée
  Étant donné le cas de référence, de VNC 720 000 XOF au 01/01/2028 avec 36 mois restants
  Quand une révision portant la durée restante à 48 mois est validée par la DAF
  Alors les dotations futures sont recalculées à partir de 720 000 XOF sur 48 mois,
    soit 180 000 XOF par an de 2028 à 2031
  Et les dotations 2026 et 2027 déjà comptabilisées sont inchangées
```

### RG-CPT-08 — Méthodes de calcul · EF-CPT-01 · [Q-04, Q-05] À CONFIRMER

```gherkin
Scénario: Linéaire sans prorata
  Étant donné le cas de référence
  Quand le plan est calculé
  Alors les dotations sont de 240 000 XOF par an de 2026 à 2030

Scénario: Dégressif avec bascule en linéaire
  Étant donné un bien amorti en dégressif avec un coefficient paramétré
  Quand l'annuité linéaire calculée sur la durée restante devient supérieure à l'annuité dégressive
  Alors le plan bascule en linéaire pour les exercices restants

Scénario: Unités d'œuvre
  Étant donné un engin de 10 000 000 XOF prévu pour 10 000 heures
  Quand 1 200 heures sont relevées en 2026
  Alors la dotation 2026 est de 1 200 000 XOF
```

> Les valeurs des coefficients dégressifs et la convention de prorata ne sont **pas
> fixées** tant que la DAF n'a pas répondu à Q-04 et Q-05.

### RG-CPT-09 — Schéma comptable paramétrable et suivi d'export · EF-CPT-05

```gherkin
Scénario: Catégorie sans compte
  Étant donné une catégorie sans compte de dotation paramétré
  Quand un traitement de dotation est lancé en simulation
  Alors le rapport d'anomalies liste les biens concernés
  Et le traitement définitif est bloqué pour ces biens

Scénario: Rejet par l'ERP
  Étant donné un lot d'export au statut "Transmis"
  Quand l'ERP renvoie un rejet
  Alors le lot passe "Rejeté" avec le motif
  Et sa retransmission réutilise la même clé d'idempotence
```

---

## 6. Maintenance, sortie

### RG-MNT-01 à RG-MNT-03 — Maintenance · EF-MNT-02 à 04 (L2)

```gherkin
Scénario: Ordre de travail ouvert
  Quand un OT est ouvert sur un bien "En service"
  Alors le bien passe "En maintenance" et redevient "En service" à la clôture de l'OT

Scénario: Coût excessif (RG-MNT-02, seuil à confirmer Q-25)
  Étant donné un bien de VNC 400 000 XOF et un seuil d'alerte de 50 %
  Quand un OT de 250 000 XOF est validé
  Alors une alerte de proposition de réforme est émise

Scénario: Intervention sous garantie (RG-MNT-03)
  Étant donné un bien sous garantie jusqu'au 31/12/2027
  Quand un OT est créé le 10/05/2027
  Alors l'OT est marqué "sous garantie" et son coût interne est 0
```

### RG-SOR-01 — Bien en dossier de réforme non affectable · EF-SOR-02 · [Q-11]

```gherkin
Scénario: Affectation d'un bien proposé à la réforme
  Étant donné un bien au statut "Proposé à la réforme"
  Quand il est ajouté à un PV de prise en charge
  Alors l'ajout est refusé avec le code "BIEN_EN_REFORME"
```

### RG-SOR-02 — Calculs à l'exécution de la sortie · EF-SOR-04

```gherkin
Scénario: Cession avec plus-value
  Étant donné le cas de référence (1 200 000 XOF, 60 mois, depuis le 01/01/2026)
  Et une cession au 31/12/2028 pour un prix de 700 000 XOF
  Quand la sortie est exécutée et validée par la DAF
  Alors le cumul des amortissements est 720 000 XOF et la VNC de sortie 480 000 XOF
  Et le résultat de cession est une plus-value de 220 000 XOF
  Et les écritures de sortie sont générées selon le schéma comptable paramétré
```

### RG-SOR-03 — Bien sorti consultable, code gelé · EF-SOR-03

```gherkin
Scénario: Consultation d'un bien sorti
  Étant donné un bien au statut "Sorti"
  Quand un utilisateur ouvre sa fiche
  Alors toutes les informations et l'historique sont consultables
  Et aucune action de modification ni de mouvement n'est proposée
```

### RG-CMAT-01 à 03 — Comptabilité-matières

Hors périmètre du pilote (entreprise privée). Les règles sont conservées dans le
référentiel pour une extension future au secteur public ; leurs scénarios seront écrits
à ce moment-là.

---

## 7. Matrice règles → exigences (synthèse)

| Exigence | Règles |
|----------|--------|
| EF-REF-03 | RG-ADM-03 |
| EF-REF-06 | RG-BIEN-01 |
| EF-ACQ-01 | RG-ACQ-01 |
| EF-ACQ-03 | RG-ACQ-02, RG-ACQ-03 |
| EF-ACQ-04 | RG-ADM-04, RG-ACQ-04 |
| EF-ACQ-06 | RG-BIEN-02 |
| EF-ACQ-07 | RG-BIEN-05 |
| EF-MVT-01 | RG-BIEN-03, RG-MVT-01, RG-ADM-01 |
| EF-MVT-02 | RG-MVT-02, RG-MVT-03 |
| EF-MVT-04 | RG-MVT-04 |
| EF-MVT-06 | RG-T02, RG-CYC-01 |
| EF-MVT-07 | RG-T09 |
| EF-INV-01 | RG-INV-01, RG-INV-02, RG-INV-04 |
| EF-INV-02 | RG-INV-03 |
| EF-INV-05 | RG-INV-05 |
| EF-CPT-01 | RG-T05, RG-CPT-01, RG-CPT-02, RG-CPT-06, RG-CPT-08 |
| EF-CPT-03 | RG-BIEN-04, RG-CPT-07 |
| EF-CPT-04 | RG-CPT-03 |
| EF-CPT-05 | RG-CPT-09 |
| EF-CPT-06 | RG-T06, RG-DATA-01 |
| EF-CPT-10 | RG-CPT-05 |
| EF-ENT-02 | RG-CPT-04 |
| EF-SOR-01 à 04 | RG-SOR-01, RG-SOR-02, RG-SOR-03, RG-BIEN-05 |
| EF-MNT-02 à 04 | RG-MNT-01, RG-MNT-02, RG-MNT-03 |
| EF-BIEN-01 / EF-PIL-03 | RG-T08 |
| EF-BIEN-02 | RG-BIEN-07 |
| EF-BIEN-03 | RG-BIEN-06 |
| EF-WKF-04 | RG-T04, RG-T07 |
| ENF-ARC-05 / ENF-SEC-02 | RG-T01 |
| ENF-SEC-03 | RG-DRT-01 |
| ENF-SEC-04 | RG-T03, RG-DATA-01 |
| ENF-SEC-10 | RG-ADM-02 |
| ENF-EXP-01 | RG-T10 |
| ENF-PI-01 | RG-T11 |
| ENF-ERG-02 | RG-T12 |
