# Spécifications — Module Pilotage et reporting (US-100 à US-104)

| Champ | Valeur |
|-------|--------|
| Phase | 3 — Spécifications fonctionnelles |
| Module | `reporting` |
| Lot | L1 (tableaux de bord Direction, Patrimoine, Finances ; états E01–E10, E16, E18) ; L2 (tableaux de bord Maintenance, Parc, Immobilier ; états E11–E13, E17) ; E14–E15 hors pilote (secteur public) |
| Version / date | 0.1 — 30/11/2026 |
| Statut | Rédigé — en attente de validation |
| Entrées | Registre des décisions v1.0 (dont Q-23, Q-24, Q-32, Q-37, D-09, D-10, D-11) ; note de cadrage v1.0 (EF-PIL-01 à 06, EF-CPT-07, EF-ENT-01, ENF-EXP-04, ENF-PERF-03) ; glossaire, modèle du domaine, règles de gestion v1.0 ; CDC Partie II (F-PIL-01 à 03, §6.4, §15) ; dossier d'architecture v1.0 (§6.6) ; `module-referentiel.md`, `module-identite-administration.md`, `module-patrimoine-acquisition.md`, `module-mouvement.md`, `module-inventaire.md`, `module-workflow-documents.md` v0.1 |

---

## 0. Dispositions communes aux écrans du module

Ces dispositions s'appliquent à toutes les stories du module ; chaque story ne précise que
ce qui en diffère.

### 0.1 Comportement standard des écrans

Les dispositions du §0.2 de `module-referentiel.md` s'appliquent. Différences propres au
module :

| Situation | Comportement attendu |
|-----------|----------------------|
| Fraîcheur des données | Chaque tableau de bord, widget et état affiche « Données au <date heure> » |
| Traitement long | Au-delà de 10 000 lignes ou d'une durée estimée de 10 s (ENF-PERF-03), la production passe en tâche de fond : `202` + `/taches-asynchrones/{id}`, notification « Fichier prêt » (US-095), lien de téléchargement valable 7 jours |
| Données non autorisées | Les lignes hors périmètre ne sont jamais comptées ni affichées (RG-T01) ; les colonnes financières sont absentes, et non vides, pour un profil sans droit sur les valeurs |
| Mobile | Tableaux de bord consultables sur tablette et smartphone (widgets empilés) ; états téléchargeables ; générateur de rapports et export de réversibilité sur ordinateur uniquement |

### 0.2 Périmètre et cloisonnement (RG-T01, D-11) — appliqué partout

- Tableaux de bord, états, rapports personnalisés, planifications, exports de réversibilité
  et connecteur BI ne restituent **que** les données du périmètre de l'utilisateur ou du
  compte de service (entité, site, structure, et « ses biens » pour un détenteur).
- Un rapport partagé ou planifié est exécuté **avec le périmètre du destinataire**, jamais
  avec celui de l'auteur.
- Les vues du schéma `reporting` portent `entite_id` et sont soumises à la sécurité au niveau
  ligne (dossier d'architecture §6.6, ADR-011).
- Un état demandé sur un périmètre non autorisé répond `404` (pas de divulgation
  d'existence).

### 0.3 Définition des indicateurs financiers

Le SIGP **ne crée aucune règle comptable** : les indicateurs sont lus dans les données
produites par les modules comptables (dotations comptabilisées, cessions, écritures).

| Indicateur | Définition |
|------------|-----------|
| Valeur brute | Somme des valeurs d'origine des biens immobilisés non sortis à la date d'arrêté |
| Cumul des amortissements | Cumul du plan comptable à la dernière dotation comptabilisée (plan fiscal sur option, EF-ENT-02) |
| VNC | Valeur brute − cumul des amortissements (− dépréciations comptabilisées, le cas échéant) |
| Taux de vétusté | Cumul des amortissements (plan comptable) ÷ base amortissable (Q-37, registre) |
| Biens à renouveler | Biens en service totalement amortis (E10), et biens dont la durée d'utilité résiduelle est inférieure ou égale à 12 mois (seuil paramétrable par entité) — décision MOE |
| Écart d'inventaire valorisé | Valeur des écarts de la dernière campagne validée (US-077, OBJ-02) |

Les montants sont exprimés dans la devise de l'entité, avec 0 décimale en XOF (RG-T05, D-10).
Les montants cités dans les scénarios sont des **cas de test**.

### 0.4 Permissions par défaut (CDC §15, ligne « Tableaux de bord et états »)

| Rôle | Accès |
|------|-------|
| `DIRECTION` | Tableau de bord Direction ; états E01, E02, E05, E06, E10, E16 |
| `DIRECTEUR_PATRIMOINE` | Tableaux de bord Patrimoine et Direction ; tous les états L1 ; générateur |
| `GESTIONNAIRE_PATRIMOINE` | Tableau de bord Patrimoine ; états E01, E03, E05 à E10, E16 ; générateur |
| `DIRECTEUR_FINANCIER` | Tableaux de bord Finances et Direction ; tous les états L1 ; générateur |
| `CHEF_SERVICE` | Tableau de bord Patrimoine restreint à sa structure (sans valeurs) ; E07, E08 de sa structure |
| `DETENTEUR` | Ses biens (portail) ; E08 le concernant |
| `AUDITEUR` | Tous les tableaux de bord et états L1 en lecture, E18 ; générateur sans partage ni planification |
| `AGENT_INVENTAIRE`, `SUPERVISEUR_INVENTAIRE` | Aucun accès aux états (CDC §15 « — ») ; indicateurs de campagne dans US-076 |
| `ADMIN_FONCTIONNEL` | Partage des rapports personnalisés aux profils ; aucun accès aux valeurs hors son rôle métier |
| `ADMIN_SYSTEME` | E18 ; création technique des comptes du connecteur BI ; aucune donnée métier (Q-23) |

### 0.5 Conventions d'API

Conventions du §0.5 de `module-patrimoine-acquisition.md` ; traitements longs : `202` +
`/taches-asynchrones/{id}` (le résultat est un lien de téléchargement signé).

- `GET /tableau-de-bord?profil=&entites=&sites=&du=&au=` ;
- `GET /rapports` (catalogue), `GET /rapports/{code}?format=pdf|xlsx|csv&…filtres` ;
- `GET/POST /rapports-personnalises`, `POST /rapports-personnalises/{id}/execution|partages|planifications`,
  `GET /rapports-personnalises/{id}/donnees?format=csv|json` (connecteur BI) ;
- `POST /exports-reversibilite`, `POST /exports-reversibilite/{id}/approbation|rejet`.

### 0.6 Comptabilité

Aucune écriture : le module lit. Les états E02 et E04 sont **rapprochés** des soldes du grand
livre (indicateur « Rapprochement » du tableau de bord Finances) mais ne les corrigent pas.

---

## US-100 — Consulter le tableau de bord de mon profil

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-PIL-01 (F-PIL-01), EF-PIL-02 (indicateurs d'inventaire ; maintenance en L2), ENF-PERF-02 |
| Module | reporting |
| Priorité | Must |
| Lot | L1 (Direction, Patrimoine, Finances) ; L2 (Maintenance, Parc, Immobilier) |

### Récit
**En tant que** dirigeant ou responsable (DG, Traoré, Bamba, Kouassi),
**je veux** ouvrir un tableau de bord adapté à mon profil, filtrable et dont chaque chiffre mène au détail,
**afin de** piloter le patrimoine et repérer immédiatement ce qui demande une action.

### Règles de gestion appliquées
- F-PIL-01 : tableaux de bord par profil ; widgets cliquables menant aux listes filtrées ; filtres entité / site / période ; export PDF.
- RG-T01 (§0.2) ; indicateurs financiers selon §0.3 ; Q-37 pour la vétusté.
- ENF-PERF-02 : affichage du tableau de bord en moins de 2 s au 95e centile.
- Règles de l'écran (décisions MOE) :
  - **contenu L1** :

    | Tableau de bord | Widgets |
    |-----------------|---------|
    | Direction | Valeur brute, VNC, taux de vétusté ; répartition par catégorie (famille) et par site ; évolution sur 5 exercices (valeur brute, VNC) ; biens à renouveler (nombre, valeur brute) |
    | Patrimoine | Biens par statut ; biens sans détenteur ; biens sans étiquette ; pièces de mouvement en attente (par étape, en retard) ; avancement de la campagne d'inventaire ouverte ; écarts d'inventaire (nombre, valeur) ; biens en transit depuis plus de N jours |
    | Finances | Dotations de la période (plan comptable ; plan fiscal et dérogatoire sur option) ; acquisitions et sorties de l'exercice ; résultat de cession ; rapprochement SIGP / grand livre (écart par compte) ; immobilisations en cours non mises en service ; écritures en échec d'envoi à l'ERP |

  - chaque utilisateur voit le tableau de bord de son rôle principal ; s'il en a plusieurs, il choisit dans un sélecteur ; il peut masquer ou réordonner les widgets de son tableau (préférence personnelle), sans pouvoir ajouter d'indicateur hors de ses droits ;
  - **fraîcheur** : indicateurs opérationnels (statuts, tâches, inventaire) en quasi temps réel (cache de 5 minutes) ; indicateurs financiers lus dans les vues matérialisées du schéma `reporting`, rafraîchies chaque nuit et après chaque calcul ou comptabilisation de dotations ;
  - **filtres** : entité (y compris « toutes mes entités », US-007 / US-104), site, période (exercice, mois, plage) ; les filtres s'appliquent à tous les widgets ; ils sont conservés dans l'adresse de la page (lien partageable, réexécuté avec le périmètre du lecteur) ;
  - **clic** sur un chiffre ou un segment : ouverture de la liste correspondante (biens, pièces, écarts) avec les filtres appliqués ; le total de la liste égale le chiffre cliqué ;
  - **export PDF** du tableau de bord tel qu'affiché, avec filtres et date des données.

### Champs (filtres)

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Profil de tableau de bord | Liste | C | Rôles de l'utilisateur |
| Entités | Liste multiple | O | Périmètre ; défaut : entité courante |
| Sites | Liste multiple | F | Sites des entités choisies |
| Période | Exercice / mois / plage | O | Défaut : exercice en cours |
| Plan d'amortissement | Liste | F | Comptable (défaut), fiscal (Finances) |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Tableau de bord par profil

  Contexte:
    Étant donné l'entité "ENT01" avec, au 31/10/2026 (dernière dotation comptabilisée),
      des biens immobilisés non sortis de valeur d'origine totale 1 200 000 000 XOF
      et un cumul d'amortissements de 480 000 000 XOF, base amortissable égale à la valeur d'origine

  Scénario: Indicateurs Direction
    Quand le directeur général ouvre le tableau de bord Direction sur "ENT01"
    Alors la valeur brute affichée est 1 200 000 000 XOF
    Et la VNC affichée est 720 000 000 XOF
    Et le taux de vétusté affiché est 40,0 %
    Et la mention « Données au 31/10/2026 » est présente

  Scénario: Widget cliquable
    Étant donné 37 biens au statut "En service" sans détenteur dans "ENT01"
    Quand "Kouassi" clique sur le widget « Biens sans détenteur »
    Alors la liste des biens s'ouvre filtrée sur ces 37 biens

  Scénario: Filtre par site
    Quand "Traoré" filtre le tableau de bord Patrimoine sur le site "SIEGE"
    Alors tous les widgets ne portent que sur les biens et pièces du site "SIEGE"

  Scénario: Périmètre restreint
    Étant donné "Kouassi" limité au site "SIEGE"
    Quand il ouvre le tableau de bord Patrimoine
    Alors aucun bien d'un autre site n'est compté

  Scénario: Chef de service sans valeurs
    Quand "Coulibaly", chef de service, ouvre son tableau de bord
    Alors il voit le nombre de biens de sa structure par statut
    Et aucun montant n'est affiché

  Scénario: Inventoriste sans tableau de bord
    Quand "Diallo", inventoriste, cherche le tableau de bord
    Alors aucun tableau de bord ne lui est proposé

  Scénario: Export PDF
    Quand "Bamba" exporte en PDF le tableau de bord Finances filtré sur l'exercice 2026
    Alors le PDF reproduit les widgets affichés, les filtres et la date des données
    Et l'export est tracé

  Scénario: Temps de réponse
    Étant donné le jeu de test de 600 000 biens
    Quand 300 utilisateurs ouvrent leur tableau de bord
    Alors 95 % des affichages prennent moins de 2 s
```

### Interface
- Page d'accueil après connexion (CDC §0.3) : bandeau de filtres en haut ; grille de widgets (chiffres clés, histogrammes, anneaux, courbe sur 5 exercices, listes « top ») ; chaque widget a un titre, une info-bulle de définition (§0.3) et un lien « Voir le détail ».
- Accessibilité : chaque graphique a une alternative en tableau (bouton « Voir les données ») ; couleurs non seules porteuses d'information.
- États spécifiques : aucune donnée sur la période → « Aucune donnée pour ces filtres » ; vues financières en cours de rafraîchissement → valeurs précédentes avec la mention de leur date.
- Mobile : widgets empilés sur une colonne, filtres dans un panneau ; graphiques simplifiés.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Consulter un tableau de bord | Voir §0.4 | Périmètre de l'utilisateur |
| Exporter en PDF | Mêmes rôles | Périmètre |
| Personnaliser l'ordre des widgets | Tout utilisateur ayant un tableau de bord | Lui-même |

### Impacts
- Données : vues du schéma `reporting` (`mv_valeurs_bien`, `mv_dotations_periode`, `mv_mouvements_exercice`…), `preference_tableau_de_bord`.
- API : `GET /tableau-de-bord?profil=&entites=&sites=&du=&au=&plan=` (widgets, valeurs, date des données, lien de détail), `GET /tableau-de-bord/export?format=pdf`.
- Comptabilité : lecture seule.
- Notifications : aucune.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (CDC F-PIL-01, Q-37 ; définition des biens à renouveler, fraîcheur des données et contenu des widgets décidés par la MOE)
- [x] Maquette non nécessaire (contenu des widgets listé)
- [x] Dépendances identifiées : modules patrimoine, mouvement, inventaire, amortissement et comptabilité (données), US-007 (vue multi-entités)

---

## US-101 — Produire les états standards (E01–E10, E16, E18)

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-PIL-06 (F-PIL-02), EF-CPT-07, ENF-PERF-03, RG-T08 |
| Module | reporting |
| Priorité | Must |
| Lot | L1 : E01–E10, E16, E18 ; L2 : E11–E13, E17 ; E14–E15 hors pilote |

### Récit
**En tant que** gestionnaire, directeur du patrimoine, DAF ou auditeur,
**je veux** produire en quelques secondes les états réglementaires et de gestion, au format attendu et sur mon périmètre,
**afin de** justifier les comptes, préparer les clôtures et répondre aux contrôles.

### Règles de gestion appliquées
- F-PIL-02 : catalogue E01 à E18 et formats.
- EF-CPT-07 : tableau des immobilisations et des amortissements, état annexé, registre des biens.
- ENF-PERF-03 : états courants en moins de 10 s au 95e centile ; états lourds en asynchrone.
- RG-T01 (§0.2), §0.3, RG-T05.
- Q-47 (hypothèse retenue) : les sorties techniques (T22, transfert inter-entités) sont exclues de E06.
- Règles de l'écran (décisions MOE) :
  - **catalogue L1** :

    | Code | État | Formats | Paramètres principaux |
    |------|------|---------|----------------------|
    | E01 | Registre des immobilisations | PDF, Excel, CSV | Date d'arrêté, catégorie, site, statut |
    | E02 | Tableau des immobilisations et des amortissements | PDF, Excel, CSV | Exercice, plan (comptable / fiscal), regroupement par compte |
    | E03 | Tableau d'amortissement d'un bien | PDF | Bien, plan |
    | E04 | Dotations par compte et centre de coût | PDF, Excel, CSV | Période, plan |
    | E05 | Acquisitions de la période | PDF, Excel, CSV | Période, mode d'entrée |
    | E06 | Sorties et résultats de cession | PDF, Excel, CSV | Période, motif de sortie |
    | E07 | Biens par localisation / local | PDF | Site, bâtiment, local |
    | E08 | Biens par détenteur | PDF | Détenteur ou structure |
    | E09 | PV d'inventaire et écarts valorisés | PDF | Campagne (produit par US-079) |
    | E10 | Biens totalement amortis encore en service | Excel, CSV | Date d'arrêté, catégorie |
    | E16 | Patrimoine par source de financement / bailleur | Excel, CSV | Date d'arrêté, source, bailleur |
    | E18 | Piste d'audit filtrée | Excel, CSV | Période, utilisateur, objet, action (US-006) |

  - **CSV** est proposé partout où le CDC prévoit Excel (RG-T08) : UTF-8 avec BOM, séparateur point-virgule, montants sans séparateur de milliers ;
  - **E02** : structure par compte d'immobilisation — valeur brute à l'ouverture, augmentations, diminutions, valeur brute à la clôture ; amortissements à l'ouverture, dotations, reprises sur sorties, amortissements à la clôture ; VNC ; la maquette exacte de l'annexe est à valider par la DAF (Q-79) ;
  - **contrôles de cohérence** imprimés en pied d'E02 : valeur brute de clôture = ouverture + augmentations − diminutions ; idem pour les amortissements ; un écart bloque la publication de l'état, qui est marqué « Incohérence — à analyser » avec le détail (jamais corrigé silencieusement) ;
  - **exercice non clôturé** : les états financiers portent le filigrane « Provisoire » ;
  - chaque PDF porte : logo et raison sociale de l'entité (US-005), titre, paramètres, périmètre, « Données au … », utilisateur, date de production, pagination, QR d'authenticité (US-093) ; chaque production est tracée (état, paramètres, utilisateur) ;
  - **archivage** : à la clôture d'un exercice (module amortissement), E01, E02 et E04 sont produits automatiquement et versés en GED (US-092), type « État de clôture », conservation 10 ans (Q-26) ;
  - un **détenteur** obtient E08 limité à ses propres biens ; un **chef de service** E07 / E08 de sa structure sans colonnes de valeur.

### Champs (paramètres communs)

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| État | Liste | O | Catalogue selon le rôle |
| Entités | Liste multiple | O | Périmètre ; plusieurs entités → US-104 |
| Date d'arrêté ou période | Date / plage | O selon l'état | ≤ date du jour |
| Plan | Liste | C | E02, E03, E04 : comptable (défaut) ou fiscal |
| Filtres propres à l'état | Selon le tableau | F | |
| Format | Liste | O | Formats autorisés pour l'état |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: États standards

  Scénario: Registre des immobilisations en Excel
    Quand "Kouassi" produit E01 pour "ENT01" au 31/10/2026 au format Excel
    Alors le fichier liste les biens immobilisés non sortis de son périmètre avec leur valeur d'origine, cumul et VNC
    Et la production est tracée

  Scénario: Cohérence du tableau des immobilisations
    Étant donné pour le compte "2441" en 2026 : valeur brute à l'ouverture 300 000 000 XOF,
      augmentations 45 000 000 XOF, diminutions 12 000 000 XOF
    Quand "Bamba" produit E02 pour l'exercice 2026
    Alors la valeur brute à la clôture du compte "2441" est 333 000 000 XOF
    Et le contrôle de cohérence est « conforme »

  Scénario: Incohérence détectée
    Étant donné une anomalie de données rendant la valeur brute de clôture différente de ouverture + augmentations − diminutions
    Quand "Bamba" produit E02
    Alors l'état est marqué « Incohérence — à analyser » avec le compte et l'écart

  Scénario: Exercice non clôturé
    Quand "Bamba" produit E02 pour l'exercice 2026 non clôturé
    Alors l'état porte le filigrane « Provisoire »

  Scénario: Sorties techniques exclues de E06
    Étant donné en 2026 une cession avec résultat et une sortie technique de transfert inter-entités
    Quand "Bamba" produit E06 pour 2026
    Alors seule la cession figure dans l'état

  Scénario: Production asynchrone
    Quand "Traoré" produit E01 au format CSV sur 480 000 biens
    Alors la demande est acceptée en tâche de fond
    Et "Traoré" est notifié quand le fichier est prêt

  Scénario: Temps de réponse d'un état courant
    Quand "Kouassi" produit E03 pour un bien
    Alors le PDF est disponible en moins de 10 s

  Scénario: Détenteur
    Quand "Yao", détenteur, produit E08
    Alors l'état ne contient que les biens qui lui sont affectés

  Scénario: Inventoriste
    Quand "Diallo", inventoriste, ouvre le catalogue des états
    Alors aucun état ne lui est proposé

  Scénario: Archivage à la clôture
    Quand l'exercice 2026 de "ENT01" est clôturé
    Alors E01, E02 et E04 de l'exercice sont produits et versés en GED avec le type « État de clôture »

  Scénario: État lot 2
    Quand "Bamba" recherche l'état E12 en lot 1
    Alors il n'apparaît pas dans le catalogue
```

### Interface
- Écran « États » : catalogue groupé (Patrimoine, Finances, Inventaire, Audit), chaque état avec description et formats ; formulaire de paramètres ; bouton « Produire » ; historique « Mes productions récentes » (30 jours) avec téléchargement.
- États spécifiques : production asynchrone → bandeau « Votre état est en préparation, vous serez notifié » ; aucun résultat → état produit avec la mention « Aucune donnée pour ces paramètres ».
- Mobile : catalogue et téléchargement sur tablette et smartphone ; paramètres simplifiés.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Produire un état | Voir §0.4 | Périmètre de l'utilisateur |
| Consulter les états archivés de clôture | `DIRECTEUR_FINANCIER`, `DIRECTEUR_PATRIMOINE`, `AUDITEUR`, `DIRECTION` | Entités du périmètre |

### Impacts
- Données : `production_etat` (code, paramètres, utilisateur, format, statut, document), vues du schéma `reporting`.
- API : `GET /rapports` (catalogue filtré par rôle), `GET /rapports/{code}?format=pdf|xlsx|csv&entites=&du=&au=&plan=…` (`200` fichier, ou `202` + `/taches-asynchrones/{id}`), `GET /rapports/productions` (historique personnel).
- Comptabilité : lecture seule ; E02 / E04 rapprochés du grand livre (tableau de bord Finances).
- Notifications : « Fichier prêt » (US-095).

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (CDC F-PIL-02, EF-CPT-07, ENF-PERF-03 ; CSV, filigrane provisoire, contrôles de cohérence, archivage à la clôture décidés par la MOE ; maquette d'E02 — Q-79)
- [x] Maquette non nécessaire (structure d'E02 décrite ; mise en page validée en recette avec la DAF)
- [x] Dépendances identifiées : US-005 (en-têtes), US-006 (E18), US-079 (E09), US-093 (modèles, QR), modules amortissement, cession, comptabilité

---

## US-102 — Construire, enregistrer et planifier un rapport

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-PIL-03 (F-PIL-03), RG-T08 |
| Module | reporting |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant que** gestionnaire, directeur du patrimoine ou DAF (Kouassi, Traoré, Bamba),
**je veux** composer moi-même un rapport (données, colonnes, filtres, regroupements, totaux), l'enregistrer, le partager, le recevoir automatiquement par e-mail et l'exposer à l'outil décisionnel,
**afin de** répondre aux besoins ponctuels sans demande de développement.

### Règles de gestion appliquées
- F-PIL-03 : choix de l'objet, des colonnes, des filtres, des regroupements et totaux ; sauvegarde ; partage avec d'autres profils ; planification d'envoi par e-mail ; connecteur BI par API ou vue en lecture seule.
- RG-T08 : export Excel, CSV, PDF.
- RG-T01 (§0.2) : exécution toujours dans le périmètre de la personne qui lit.
- Dossier d'architecture §6.6 : schéma `reporting`, rôle PostgreSQL en lecture seule avec sécurité au niveau ligne.
- Règles de l'écran (décisions MOE) :
  - **sources** proposées (vues du schéma `reporting`) : biens, valeurs et amortissements des biens, affectations, pièces de mouvement, pièces d'entrée, campagnes et écarts d'inventaire, dotations, écritures, sorties ; chaque source expose une liste de colonnes documentées ; les colonnes financières ne sont proposées qu'aux rôles qui les voient ;
  - jusqu'à 3 niveaux de **regroupement**, totaux (somme, nombre, moyenne, minimum, maximum) par niveau et général ; **aperçu** des 100 premières lignes ;
  - **partage** : avec des profils (rôles) ou des utilisateurs nommés ; le destinataire reçoit la définition, jamais les données de l'auteur ; partage avec un profil réservé à `ADMIN_FONCTIONNEL` (US-027) ; le destinataire peut dupliquer mais non modifier ;
  - **planification** : quotidienne, hebdomadaire, mensuelle (jour, heure) ; destinataires = utilisateurs internes actifs uniquement ; l'e-mail contient un lien authentifié vers le fichier (pas de pièce jointe porteuse de données), le fichier est conservé 30 jours ; une planification est suspendue si son auteur est désactivé, et l'administrateur fonctionnel en est averti ;
  - **connecteur BI** : un compte de service par usage, créé par `ADMIN_SYSTEME`, rattaché à un périmètre d'entités, activé après approbation du directeur du patrimoine ; deux accès : (1) API `GET /rapports-personnalises/{id}/donnees?format=csv|json` avec jeton du compte de service ; (2) rôle PostgreSQL en lecture seule sur le schéma `reporting`, avec sécurité au niveau ligne ; secrets renouvelés tous les 90 jours ; chaque accès est tracé ; aucune écriture possible ;
  - un rapport dont une colonne a disparu (évolution du schéma) est signalé « à revoir » au lieu d'échouer silencieusement.

### Champs

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Nom, description | Texte | O / F | Unique par auteur |
| Source | Liste | O | Sources autorisées pour le rôle |
| Colonnes (ordre, libellé) | Liste | O | Au moins 1 |
| Filtres | Expression guidée | F | Opérateurs selon le type de colonne ; paramètres saisis à l'exécution autorisés |
| Regroupements | Liste (≤ 3) | F | |
| Totaux | Liste | F | Colonnes numériques |
| Tri | Liste | F | |
| Partage | Rôles / utilisateurs | F | §0.2 |
| Planification | Fréquence, heure, format, destinataires | F | Utilisateurs internes actifs |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Générateur de rapports

  Scénario: Rapport regroupé
    Quand "Traoré" crée un rapport sur la source « Biens » avec les colonnes code, libellé, site, valeur d'origine,
      regroupé par site et famille, avec le total de la valeur d'origine
    Alors l'aperçu affiche les 100 premières lignes regroupées avec sous-totaux et total général
    Et le rapport peut être enregistré et exporté en Excel, CSV ou PDF

  Scénario: Partage exécuté dans le périmètre du destinataire
    Étant donné un rapport de "Traoré" (périmètre "ENT01" entier) partagé avec "Kouassi" (site "SIEGE")
    Quand "Kouassi" l'exécute
    Alors il n'obtient que les biens du site "SIEGE"

  Scénario: Colonnes financières non proposées
    Quand "Coulibaly", chef de service, crée un rapport sur la source « Biens »
    Alors aucune colonne de valeur ne lui est proposée

  Scénario: Planification hebdomadaire
    Quand "Bamba" planifie son rapport « Acquisitions de la semaine » chaque lundi à 8 h au format Excel pour "Traoré"
    Alors chaque lundi à 8 h "Traoré" reçoit un e-mail contenant un lien authentifié vers le fichier
    Et le fichier est produit avec le périmètre de "Traoré"

  Scénario: Destinataire externe refusé
    Quand "Bamba" ajoute l'adresse "cabinet@exemple.ci" comme destinataire de la planification
    Alors l'ajout est refusé avec le message « Seuls les utilisateurs du SIGP peuvent être destinataires »

  Scénario: Auteur désactivé
    Étant donné une planification dont l'auteur est désactivé
    Quand l'échéance suivante arrive
    Alors la planification est suspendue et l'administrateur fonctionnel en est averti

  Scénario: Connecteur BI cloisonné
    Étant donné un compte de service BI rattaché à "ENT01", approuvé par "Traoré"
    Quand l'outil décisionnel interroge la vue des biens du schéma "reporting"
    Alors seules les lignes de "ENT01" sont renvoyées
    Et toute tentative d'écriture est refusée
    Et l'accès est tracé

  Scénario: Connecteur BI non approuvé
    Étant donné un compte de service BI créé mais non approuvé
    Quand l'outil décisionnel tente de s'y connecter
    Alors la connexion est refusée
```

### Interface
- Écran « Mes rapports » : rapports personnels, partagés avec moi, planifiés ; actions exécuter, dupliquer, modifier, partager, planifier.
- Éditeur en 4 étapes (source → colonnes → filtres et regroupements → aperçu) avec glisser-déposer des colonnes.
- Écran « Connecteurs BI » (`ADMIN_SYSTEME`, approbation par `DIRECTEUR_PATRIMOINE`) : comptes de service, périmètre, statut, date de renouvellement des secrets, journal d'accès.
- États spécifiques : rapport « à revoir » (colonne disparue) ; aperçu vide → « Aucune ligne pour ces filtres ».
- Mobile : exécution et téléchargement des rapports enregistrés ; pas d'édition.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Créer, exécuter ses rapports | `DIRECTEUR_PATRIMOINE`, `GESTIONNAIRE_PATRIMOINE`, `DIRECTEUR_FINANCIER`, `AUDITEUR` (sans partage ni planification), `CHEF_SERVICE` (sources sans valeurs) | Périmètre de l'utilisateur |
| Partager avec des utilisateurs nommés, planifier | Auteur (sauf `AUDITEUR`) | — |
| Partager avec un profil | `ADMIN_FONCTIONNEL` | Entités du périmètre |
| Créer un compte de service BI | `ADMIN_SYSTEME` | — |
| Approuver un compte de service BI | `DIRECTEUR_PATRIMOINE` (≠ créateur) | Entités du compte |

### Impacts
- Données : `rapport_personnalise` (définition JSON versionnée), `partage_rapport`, `planification_rapport`, `execution_rapport`, `compte_service_bi` (périmètre, statut, approbation, date de rotation), `acces_bi` ; vues du schéma `reporting` ; rôle PostgreSQL de lecture par compte de service.
- API : `GET /sources-rapport`, `GET/POST /rapports-personnalises`, `PATCH /rapports-personnalises/{id}`, `POST /rapports-personnalises/{id}/execution` (`200` ou `202`), `POST /rapports-personnalises/{id}/partages`, `POST /rapports-personnalises/{id}/planifications`, `GET /rapports-personnalises/{id}/donnees?format=csv|json` (connecteur BI, pagination par curseur), `GET/POST /comptes-service-bi`, `POST /comptes-service-bi/{id}/approbation`.
- Comptabilité : lecture seule.
- Notifications : rapport planifié disponible ; planification suspendue ; compte BI à approuver ; secret BI à renouveler sous 15 jours.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (CDC F-PIL-03, RG-T08, dossier d'architecture §6.6 ; périmètre du destinataire, destinataires internes, gouvernance du connecteur BI décidés par la MOE)
- [x] Maquette non nécessaire
- [x] Dépendances identifiées : US-027 (vues de liste), US-095 (envois), vues du schéma `reporting` (tous modules)

---

## US-103 — Exporter l'intégralité des données (réversibilité)

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | ENF-EXP-04 (CDC §6.4), ENF-SEC-08, ENF-DON-04 |
| Module | reporting (export) ; `document` (fichiers) |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant qu'**administrateur (ADMIN_SYSTEME), avec l'accord de la direction,
**je veux** extraire à tout moment l'intégralité des données et documents d'une ou plusieurs sociétés dans des formats ouverts,
**afin que** l'organisation reste maîtresse de son patrimoine informationnel (changement de solution, archivage, contrôle).

### Règles de gestion appliquées
- CDC §6.4 / ENF-EXP-04 : export complet données + documents en CSV, JSON et PDF, à tout moment.
- RG-T01 : l'export couvre les seules entités choisies et autorisées.
- RG-T03 : demande, approbation, production et chaque téléchargement sont tracés.
- Q-23 : l'administrateur système n'écrit aucune donnée métier ; un export n'en modifie aucune.
- Règles de l'écran (décisions MOE) :
  - **double contrôle** : l'export est demandé par `ADMIN_SYSTEME` ou `DIRECTEUR_PATRIMOINE` et approuvé par `DIRECTION` ou `DIRECTEUR_FINANCIER` de chaque entité concernée, approbateur ≠ demandeur (RG-DRT-01) ;
  - **contenu** : toutes les tables métier des entités choisies, y compris historiques, pièces, écritures, campagnes, constats, paramétrages, circuits et instances, notifications ; le journal d'audit ; les documents originaux (toutes versions) avec un index (identifiant, objet, type, version, empreinte) ; les documents générés (PDF) ; un **dictionnaire de données** (tables, colonnes, types, libellés, relations, valeurs des listes) ;
  - **formats** : CSV (RFC 4180, UTF-8, une table par fichier) **et** JSON (une ligne par enregistrement), au choix ou les deux ; documents dans leur format d'origine ; PDF pour les documents générés ;
  - **cohérence** : l'export est pris sur un instantané transactionnel unique (date et heure d'instantané indiquées) ;
  - **intégrité et confidentialité** : manifeste listant chaque fichier avec son empreinte SHA-256 ; archive découpée en volumes et chiffrée (AES-256), mot de passe communiqué à l'approbateur par un canal distinct ; dépôt au choix : téléchargement (lien valable 7 jours, réservé au demandeur et à l'approbateur) ou copie vers un stockage S3 désigné au paramétrage ;
  - traitement en tâche de fond ; l'application reste utilisable pendant l'export.

### Champs

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Entités | Liste multiple | O | Entités du périmètre du demandeur |
| Contenu | Cases | O | Données, documents originaux, documents générés, journal d'audit (tous cochés par défaut) |
| Formats des données | Cases | O | CSV, JSON |
| Destination | Liste | O | Téléchargement, stockage S3 paramétré |
| Motif | Texte | O | Ex. « Archivage annuel », « Contrôle », « Fin de contrat » |
| Statut | Liste | C | Demandé, approuvé, refusé, en cours, prêt, expiré, en échec |
| Date de l'instantané, volume, nombre de fichiers | | C | |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Export de réversibilité

  Scénario: Demande et approbation
    Quand l'administrateur système demande l'export complet de "ENT01" avec le motif "Archivage annuel"
    Et que la DAF de "ENT01" l'approuve
    Alors l'export démarre en tâche de fond
    Et la demande, l'approbation et le démarrage sont tracés

  Scénario: Approbation par le demandeur refusée
    Étant donné un export demandé par "Traoré", qui détient aussi le rôle "DIRECTION"
    Quand "Traoré" tente de l'approuver
    Alors l'approbation est refusée avec le code "SEPARATION_DES_TACHES"

  Scénario: Contenu complet et vérifiable
    Quand l'export de "ENT01" est prêt
    Alors l'archive contient une table par fichier en CSV et en JSON, le dictionnaire de données,
      les documents originaux avec leur index, les PDF générés et le journal d'audit
    Et le manifeste donne l'empreinte SHA-256 de chaque fichier
    Et le recalcul des empreintes sur l'archive reçue est conforme au manifeste

  Scénario: Cloisonnement
    Quand l'export de "ENT01" est produit
    Alors aucun enregistrement ni document de "ENT02" n'y figure

  Scénario: Instantané cohérent
    Étant donné un bordereau validé pendant la production de l'export
    Alors l'export reflète l'état à l'heure de l'instantané, sans données partielles de ce bordereau

  Scénario: Téléchargement restreint
    Quand "Kouassi", ni demandeur ni approbateur, ouvre le lien de l'export
    Alors l'accès est refusé
    Et la tentative est tracée

  Scénario: Expiration
    Étant donné un export prêt depuis 7 jours
    Quand le délai expire
    Alors le lien est désactivé et l'archive supprimée du stockage temporaire
```

### Interface
- Écran « Réversibilité » : liste des exports (demandeur, entités, statut, volume, date d'instantané, expiration) ; formulaire de demande ; tâche d'approbation dans la corbeille (US-091) ; page de téléchargement par volume avec manifeste.
- États spécifiques : export en cours → progression par étape (données, documents, chiffrement) ; échec → statut « en échec », relance possible sans nouvelle approbation dans les 24 h.
- Mobile : non proposé.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Demander un export | `ADMIN_SYSTEME`, `DIRECTEUR_PATRIMOINE` | Entités choisies |
| Approuver | `DIRECTION`, `DIRECTEUR_FINANCIER` (≠ demandeur) | Chaque entité de l'export |
| Télécharger | Demandeur et approbateur | — |
| Consulter le journal des exports | `AUDITEUR`, `ADMIN_SYSTEME` | — |

### Impacts
- Données : `export_reversibilite` (demande, approbation, statut, instantané, manifeste), `telechargement_export` ; archive dans le stockage objet temporaire ou la destination S3.
- API : `POST /exports-reversibilite` (`Idempotency-Key`), `POST /exports-reversibilite/{id}/approbation|rejet`, `GET /exports-reversibilite/{id}` (statut, `/taches-asynchrones/{id}`), `GET /exports-reversibilite/{id}/volumes/{n}` (URL signée), `GET /exports-reversibilite/{id}/manifeste`.
- Comptabilité : aucun.
- Notifications : demande à approuver ; export prêt (demandeur, approbateur) ; échec (demandeur, `ADMIN_SYSTEME`).

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (CDC §6.4, ENF-EXP-04 ; double contrôle, contenu, chiffrement et durée de mise à disposition décidés par la MOE)
- [x] Maquette non nécessaire
- [x] Dépendances identifiées : US-006 (journal d'audit), US-092 (documents), configuration du stockage S3 de destination (exploitation)

---

## US-104 — Consulter les états consolidés multi-sociétés

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-ENT-01 (consolidation de groupe), EF-PIL-01, EF-PIL-06 |
| Module | reporting |
| Priorité | Must |
| Lot | L1 (devises : Q-24) |

### Récit
**En tant que** DAF groupe (Bamba) ou direction générale du groupe,
**je veux** obtenir les tableaux de bord et les principaux états cumulés sur plusieurs sociétés du groupe,
**afin de** suivre le patrimoine du groupe sans retraiter des fichiers à la main.

### Règles de gestion appliquées
- EF-ENT-01 : multi-sociétés, multi-devises, consolidation de groupe.
- US-007 : la vue « toutes mes entités » est une consultation ; aucune saisie multi-entités.
- RG-T01 : seules les entités du périmètre de l'utilisateur sont cumulées.
- Q-24 : devise de tenue XOF ; EUR à la parité fixe ; autres taux par date.
- Règles de l'écran (décisions MOE, Q-78) :
  - il s'agit d'un **cumul de gestion**, non d'une consolidation légale : aucune élimination des opérations intra-groupe, aucun retraitement d'homogénéisation, aucun calcul d'écart de conversion ; le document porte la mention « Cumul de gestion — non consolidé au sens comptable » ;
  - états concernés : E01, E02, E04, E05, E06, E10, E16 et les tableaux de bord Direction et Finances ; présentation avec une colonne par entité et une colonne « Total » ;
  - **devises** : les entités de même devise sont cumulées ; une entité tenue dans une autre devise est présentée dans une section distincte, sans conversion, tant que la DAF groupe n'a pas arrêté la règle de conversion (Q-78) ;
  - **exercices** : le cumul exige des dates d'exercice identiques ; sinon les entités sont présentées côte à côte, sans total, avec un avertissement ;
  - si une des entités n'a pas clôturé la période, le cumul porte le filigrane « Provisoire » et la liste des entités concernées ;
  - les **transferts inter-entités** de la période sont présentés en ligne « dont mouvements intra-groupe » (acquisitions et sorties), sans être éliminés ;
  - regroupement par compte du plan SYSCOHADA (commun) ; par famille uniquement si les codes de famille sont communs aux entités, sinon par compte seulement.

### Champs (paramètres)

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Entités | Liste multiple (≥ 2) | O | Entités du périmètre |
| État ou tableau de bord | Liste | O | Liste ci-dessus |
| Période / date d'arrêté | Date | O | |
| Présentation | Liste | O | Colonnes par entité + total (défaut), total seul |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: États consolidés multi-sociétés

  Contexte:
    Étant donné "Bamba" habilité sur "ENT01" et "ENT02", toutes deux tenues en XOF, exercice civil

  Scénario: Cumul de la valeur brute
    Étant donné au 31/10/2026 une valeur brute de 1 200 000 000 XOF pour "ENT01" et 350 000 000 XOF pour "ENT02"
    Quand "Bamba" produit E01 cumulé sur "ENT01" et "ENT02"
    Alors l'état présente une colonne par entité et une colonne « Total » de 1 550 000 000 XOF
    Et la mention « Cumul de gestion — non consolidé au sens comptable » figure en en-tête

  Scénario: Mouvements intra-groupe
    Étant donné en 2026 un transfert d'un bien de "ENT01" vers "ENT02"
    Quand "Bamba" produit E05 cumulé
    Alors l'acquisition chez "ENT02" figure en ligne « dont mouvements intra-groupe »

  Scénario: Entité hors périmètre
    Étant donné "ENT03" hors du périmètre de "Bamba"
    Quand "Bamba" demande un cumul incluant "ENT03"
    Alors "ENT03" n'est pas proposée

  Scénario: Devise différente
    Étant donné "ENT04" tenue en EUR dans le périmètre de "Bamba"
    Quand "Bamba" produit E02 cumulé sur "ENT01" et "ENT04"
    Alors "ENT04" figure dans une section distincte en EUR, sans conversion ni total commun

  Scénario: Période non clôturée
    Étant donné l'exercice 2026 clôturé pour "ENT01" et non clôturé pour "ENT02"
    Quand "Bamba" produit E02 cumulé pour 2026
    Alors l'état porte le filigrane « Provisoire » et cite "ENT02"

  Scénario: Tableau de bord groupe
    Quand "Bamba" ouvre le tableau de bord Finances avec le filtre « toutes mes entités »
    Alors les widgets cumulent "ENT01" et "ENT02"
    Et un clic sur un chiffre ouvre la liste avec une colonne « Entité »
```

### Interface
- Sélecteur d'entités multiples dans les écrans « États » et « Tableau de bord » (option « Toutes mes entités »).
- Mise en page : colonnes par entité + total ; sections séparées par devise ; avertissements en tête (devise, exercices, provisoire).
- États spécifiques : une seule entité choisie → état standard (US-101).
- Mobile : tableau de bord consolidé consultable ; états téléchargeables.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Produire un cumul multi-entités | `DIRECTEUR_FINANCIER`, `DIRECTION`, `DIRECTEUR_PATRIMOINE`, `AUDITEUR` ayant au moins 2 entités | Entités du périmètre |

### Impacts
- Données : vues du schéma `reporting` interrogées sur plusieurs `entite_id` (sécurité au niveau ligne).
- API : `GET /rapports/{code}?entites=ENT01,ENT02&consolide=true&format=…`, `GET /tableau-de-bord?entites=ENT01,ENT02`.
- Comptabilité : lecture seule ; aucune écriture de consolidation.
- Notifications : « Fichier prêt » si production asynchrone.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (EF-ENT-01, Q-24, US-007 ; cumul de gestion sans élimination et traitement des devises décidés par la MOE — Q-78)
- [x] Maquette non nécessaire
- [x] Dépendances identifiées : US-007 (vue multi-entités), US-100, US-101

---

## Synthèse de l'état de préparation

| Story | État | Motif |
|-------|------|-------|
| US-100 | **Prête** | — |
| US-101 | **Prête** | Maquette exacte d'E02 à valider par la DAF (Q-79, non bloquant pour le développement) |
| US-102 | **Prête** | — |
| US-103 | **Prête** | — |
| US-104 | **Prête** | Règle de conversion des devises (Q-78, non bloquant pour le pilote mono-devise) |

## Questions issues du module Reporting

| ID | Question | Décision MOE | À confirmer par |
|----|----------|--------------|-----------------|
| Q-78 | EF-ENT-01 demande une « consolidation de groupe » multi-devises. S'agit-il d'une consolidation au sens comptable (éliminations, retraitements, conversion) ou d'un cumul de gestion ? Quelle règle de conversion des entités tenues dans une autre devise ? | Cumul de gestion sans élimination ni retraitement, mention explicite ; mouvements intra-groupe présentés en « dont » ; entités d'une autre devise présentées séparément sans conversion tant que la DAF n'a pas arrêté la règle | DAF |
| Q-79 | Le CDC ne fixe pas la maquette des états E02 (tableau des immobilisations et des amortissements, annexe) et E04. Faut-il reproduire exactement la présentation des notes annexes SYSCOHADA utilisées par la DAF ? | Structure par compte : brut ouverture, augmentations, diminutions, brut clôture ; amortissements ouverture, dotations, reprises, clôture ; VNC ; contrôles de cohérence en pied. La DAF fournit sa maquette de référence, appliquée en mise en page sans changer les calculs | DAF |
