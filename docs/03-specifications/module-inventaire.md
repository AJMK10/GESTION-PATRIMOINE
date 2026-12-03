# Spécifications — Module Inventaire physique et application mobile (US-070 à US-079)

| Champ | Valeur |
|-------|--------|
| Phase | 3 — Spécifications fonctionnelles |
| Module | `inventaire` (application mobile d'inventaire incluse) |
| Lot | L1 (code 128 et QR ; lecture RFID UHF en L2, Q-14 ; confirmation d'inventaire par le détenteur sur le portail en L2, Q-30) |
| Version / date | 0.1 — 30/11/2026 |
| Statut | Rédigé — en attente de validation |
| Entrées | Registre des décisions v1.0 ; note de cadrage v1.0 ; glossaire, modèle du domaine, règles de gestion v1.0 ; CDC Partie II (F-INV-01 à 05, F-WKF-05, §14, §15, §17) ; dossier d'architecture v1.0 (§6.5) ; `module-referentiel.md`, `module-patrimoine-acquisition.md`, `module-mouvement.md` v0.1 |

---

## 0. Dispositions communes aux écrans du module

Ces dispositions s'appliquent à toutes les stories du module ; chaque story ne précise que
ce qui en diffère.

### 0.1 Comportement standard des écrans

Les dispositions du §0.2 de `module-referentiel.md` s'appliquent aux écrans web (liste,
chargement, état vide, erreur, droits insuffisants, conflit de modification, suppression,
historique, accessibilité). Différences propres au module :

| Situation | Comportement attendu |
|-----------|----------------------|
| Mobile — application d'inventaire | Application native Android / iOS (D-02, React Native / Expo) réservée aux rôles `AGENT_INVENTAIRE` et `SUPERVISEUR_INVENTAIRE` ; fonctionne **hors connexion** (D-07, §0.4) ; chaque story qui la concerne décrit son comportement mobile en détail |
| Mobile — écrans web | Ordinateur et tablette : toutes les fonctions web. Smartphone : consultation de la campagne et du suivi (US-076) ; aucune décision d'écart ni validation sur smartphone (décision MOE) |
| Campagne en lecture seule | Une campagne `Validée` ou `Clôturée` est en lecture seule ; ses documents sont téléchargeables avec leur QR d'authenticité |
| Données « à la dernière synchronisation » | Toute donnée issue du terrain affiche l'heure de la dernière synchronisation du terminal concerné : le serveur ne connaît un constat qu'une fois synchronisé |
| Retour sonore et visuel | Toujours doublé d'une icône et d'un texte (accessibilité : jamais la couleur ou le son seuls) |

### 0.2 Cycle de vie d'une campagne (`CampagneInventaire`)

Statuts du CDC F-INV-01 et du `modele-domaine.md` §3 : Préparation → Ouverte → En cours →
Comptage terminé → Rapprochement → Validée → Clôturée ; plus Annulée (décision MOE).

| Transition | Déclencheur | Acteur | Préconditions |
|------------|-------------|--------|---------------|
| Préparation → Ouverte | Action « Ouvrir » (traitement asynchrone : blocage RG-INV-02 posé, puis photographie théorique figée) | `DIRECTEUR_PATRIMOINE` (≠ créateur) | ≥ 1 zone ; chaque zone a son équipe (deux équipes distinctes en double comptage) ; commission désignée |
| Ouverte → En cours | Automatique, au premier constat synchronisé | Système | — |
| En cours → Comptage terminé | Automatique, quand toutes les zones sont `Validée` ou retirées du périmètre | Système | Aucun conflit de synchronisation ouvert |
| Comptage terminé → Rapprochement | Automatique : lancement du rapprochement (US-077) | Système | — |
| Rapprochement → Validée | Action « Valider la campagne » | `DIRECTEUR_PATRIMOINE` (≠ créateur) | RG-INV-05 : tous les écarts clos (US-078) |
| Validée → Clôturée | Automatique, à la dernière signature de la commission | Système | PV et registre signés par tous les membres (US-079) |
| Préparation / Ouverte / En cours → Annulée | Action « Annuler » avec motif | `DIRECTEUR_PATRIMOINE` | Aucun lot de régularisation soumis ; lève RG-INV-02 ; la photographie et les constats restent consultables |

Statuts d'une **zone** (`ZoneInventaire`, décision MOE) : À compter → En comptage (premier
téléchargement) → Comptée (clôture du comptage par l'équipe, ou par les deux équipes en double
comptage) → Validée (chef d'équipe, RG-INV-03 / RG-INV-04) ; ou Retirée du périmètre (motif,
`DIRECTEUR_PATRIMOINE`). Un chef d'équipe peut rouvrir une zone `Comptée` ou `Validée` tant que
la campagne n'est pas au statut Comptage terminé.

### 0.3 Règles transverses du module (décisions MOE)

- **Une campagne = une entité** (RG-T01, décision Q-70) : la campagne porte l'`entite_id` de
  l'entité de travail (US-007) ; un inventaire de groupe se compose de campagnes parallèles,
  suivies ensemble en vue « toutes mes entités » (US-076, US-104).
- **Blocage ou signalement des mouvements (RG-INV-02)** : paramètre de la campagne. Il
  s'applique de l'ouverture (dès le statut « Ouverture en cours ») jusqu'à la **validation** de
  la campagne (décision Q-76), à toute pièce de mouvement, de sortie ou de valorisation portant
  sur un bien de la photographie ou sur un local du périmètre ; les modules propriétaires
  interrogent le port applicatif `inventaire.campagneActivePour(bienId | localId)`.
  - mode **bloquer** : soumission refusée, code `CAMPAGNE_INVENTAIRE_OUVERTE` ;
  - mode **signaler** : soumission acceptée avec l'avertissement « Bien inclus dans la campagne
    <code> » ; le mouvement est signalé dans le rapprochement (RG-INV-01) ;
  - la proposition de réforme reçoit toujours un simple avertissement (Q-40) ;
  - les **pièces de régularisation issues de la campagne** (lien vers un écart) sont exemptées.
- **Séparation des tâches (RG-DRT-01, Q-09)** : non désactivable. Le créateur de la campagne ne
  l'ouvre ni ne la valide ; l'auteur d'un lot de décisions ne l'approuve pas ; un arbitre ne
  tranche pas un conflit ou une discordance dont il est l'auteur d'un des constats ; un même
  inventoriste ne participe pas aux deux comptages d'une même zone.
- **Valeur de référence d'un bien** (état des écarts valorisés) : VNC du plan comptable à la
  date d'ouverture, ou valeur d'origine si le bien n'est pas encore amorti (même convention que
  Q-32) ; figée dans la photographie. Aucune valeur n'est inventée pour un bien excédentaire :
  sa valeur est « à estimer » jusqu'à la régularisation d'entrée (US-022).
- **Statut des biens** : l'inventaire ne modifie jamais un statut lui-même ; il publie des
  événements (`ManquantConstate`, `BienRetrouve`, `EcartRegularise`) que `patrimoine`,
  `mouvement`, `acquisition` et `sortie` appliquent (RG-CYC-01, `modele-domaine.md` §1.1).

### 0.4 Application mobile : socle hors ligne (D-07, Q-13, dossier d'architecture §6.5)

| Sujet | Disposition |
|-------|-------------|
| Capacité par terminal | **50 000 biens** attendus et **5 000 photos** (Q-13) ; au-delà, le téléchargement d'une zone est refusé (`ZONE_TROP_VOLUMINEUSE`) et le découpage de la zone est proposé |
| Durée hors ligne | Travail sans réseau possible pendant **7 jours calendaires** après la dernière authentification en ligne (couvre 5 jours de collecte, ENF-MOB-01), paramétrable de 5 à 10 jours par entité (décision Q-75, à confirmer RSSI) ; au-delà, le scan est suspendu jusqu'à une reconnexion, sans perte des constats |
| Stockage local | SQLite chiffrée (SQLCipher), clé dans le magasin sécurisé du terminal ; aucune donnée en clair sur la carte mémoire |
| Déverrouillage | Code PIN de 6 chiffres défini à la première connexion en ligne ; 5 PIN erronés ⇒ verrouillage, reconnexion en ligne exigée ; les constats non synchronisés sont conservés chiffrés |
| Identifiants | Constats, photos et fiches provisoires identifiés par des UUID générés sur le terminal (D-07) |
| Synchronisation | File d'envoi persistante ; lots de 500 constats au plus, idempotents ; photos envoyées ensuite en arrière-plan (1 600 px, JPEG 80 %) ; automatique dès qu'un réseau est disponible, manuelle par le bouton « Synchroniser » |
| Serveur maître | Le serveur fait foi ; tout désaccord est enregistré comme conflit et présenté au chef d'équipe (RG-INV-03) |
| Horodatage | Chaque constat porte l'heure du terminal **et** l'heure serveur de réception ; un écart d'horloge > 10 minutes est signalé au chef d'équipe |
| Terminal perdu | L'administrateur système révoque le terminal (jetons invalidés) ; l'effacement à distance relève du MDM |
| Lecteurs | Caméra du terminal, douchette Bluetooth ou lecteur intégré (mode clavier ou SDK) ; RFID UHF en L2 (Q-14) |

### 0.5 Permissions par défaut (CDC §15, lignes « Campagne d'inventaire » et « Régularisation d'écarts »)

| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Consulter campagnes, résultats, documents | `GESTIONNAIRE_PATRIMOINE`, `DIRECTEUR_PATRIMOINE`, `DIRECTEUR_FINANCIER`, `SUPERVISEUR_INVENTAIRE` (ses campagnes), `MEMBRE_COMMISSION` (sa campagne), `AUDITEUR`, `DIRECTION` | Entités et sites du périmètre |
| Créer, préparer une campagne ; proposer les décisions d'écart | `GESTIONNAIRE_PATRIMOINE` | Entités et sites du périmètre |
| Ouvrir, annuler, valider une campagne ; approuver les décisions d'écart | `DIRECTEUR_PATRIMOINE` (≠ créateur / auteur) | Entités du périmètre |
| Valider la **valeur** des régularisations | `DIRECTEUR_FINANCIER`, dans les pièces aval (entrée de régularisation US-022, dossier de perte US-083) | Entités du périmètre |
| Scanner, constater, créer une fiche provisoire | `AGENT_INVENTAIRE` | Zones qui lui sont affectées |
| Arbitrer, valider une zone | `SUPERVISEUR_INVENTAIRE` (chef d'équipe) | Zones de ses équipes |
| Signer le PV et le registre | `MEMBRE_COMMISSION` désigné | Sa campagne |
| Confirmer la présence de ses biens (auto-déclaration) | `DETENTEUR` — **L2** (Q-30) | Ses biens |
| Administrer techniquement | `ADMIN_SYSTEME` : aucun droit métier (Q-23) ; révocation de terminal | — |

### 0.6 Conventions d'API

Conventions du §0.5 de `module-patrimoine-acquisition.md` (préfixe `/api/v1`, JSON
`camelCase`, `Idempotency-Key` obligatoire sur tout `POST` créant une ressource, `ETag` /
`If-Match`, erreurs RFC 9457 avec `code` et `regle`, `404` hors périmètre), avec une
différence : les traitements longs répondent `202` + `Location: /taches-asynchrones/{id}`
(et non `/taches/{id}`, réservé aux tâches de workflow, US-091).

Ressources du module :

- `GET/POST /campagnes-inventaire`, `GET/PATCH /campagnes-inventaire/{id}` ;
- actions : `POST /campagnes-inventaire/{id}/ouverture|annulation|validation` ;
- `GET/POST /campagnes-inventaire/{id}/zones`, `GET/PATCH /zones-inventaire/{id}`,
  `POST /zones-inventaire/{id}/cloture-comptage|validation|reouverture|retrait` ;
- `GET /zones-inventaire/{id}/paquet-synchronisation`,
  `POST /zones-inventaire/{id}/constats:synchroniser` (lot idempotent),
  `PUT /constats/{constatId}/photos/{photoId}` ;
- `GET /campagnes-inventaire/{id}/conflits`, `POST /conflits-synchronisation/{id}/arbitrage` ;
- `GET /campagnes-inventaire/{id}/avancement` ;
- `GET /campagnes-inventaire/{id}/ecarts`, `POST /campagnes-inventaire/{id}/lots-regularisation`,
  `POST /lots-regularisation/{id}/soumission` ;
- `GET /campagnes-inventaire/{id}/documents`, `GET /rapports/E09?campagneId=&format=pdf`.

### 0.7 Préfixes de numérotation (décision MOE, RG-T07)

| Objet | Préfixe | Story |
|-------|---------|-------|
| Code de campagne (identifiant lisible, non pièce) | `INV-<exercice>-<nn>`, unique par entité (ex. `INV-2026-01`, repris de `module-mouvement.md`) | US-070 |
| Lot de régularisation d'inventaire (pièce soumise au circuit) | `LRI` | US-078 |
| PV d'inventaire (par site et général) | `PVI` | US-079 |
| Registre d'inventaire | `RIN` | US-079 |

Format des pièces : `<PREFIXE>-<code entité>-<exercice>-<séquence sur 6 chiffres>`.

### 0.8 Comptabilité : principes communs

- Le module `inventaire` ne génère **aucune écriture**. Les écritures découlent des pièces
  créées dans les autres modules à partir des décisions validées (F-INV-05) : entrée de
  régularisation (`ENTREE_REGULARISATION`, US-022), sortie pour perte ou vol (US-083, US-082),
  événements analytiques des transferts de régularisation (`module-mouvement.md` §0.6).
- Un bien manquant continue d'être amorti jusqu'à la date de sortie retenue dans le dossier de
  perte (Q-39).
- Les montants des exemples Gherkin sont des **valeurs de test**.

---

## US-070 — Créer une campagne, ses zones et ses équipes

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-INV-01 (F-INV-01) |
| Module | inventaire |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant que** gestionnaire patrimoine (Kouassi),
**je veux** créer une campagne d'inventaire avec son type, son périmètre, son mode de comptage et sa commission, puis la découper en zones confiées à des équipes,
**afin que** le recensement soit planifié, réparti sans recouvrement et prêt à être ouvert par le directeur du patrimoine.

### Règles de gestion appliquées
- F-INV-01 : types général annuel, tournant, partiel, contradictoire de passation, inopiné ; périmètre par sites, locaux, catégories ; simple ou double comptage ; zones d'un ou plusieurs locaux affectées à des équipes.
- RG-INV-02 : le mode « bloquer » ou « signaler » les mouvements est choisi à la création.
- RG-INV-04 : en double comptage, chaque zone reçoit deux équipes distinctes.
- RG-T01 (Q-70) : la campagne appartient à l'entité de travail.
- RG-T10 : types de campagne et motifs issus de référentiels.
- Règles de l'écran (décisions MOE) :
  - un local du périmètre appartient à **une seule zone** de la campagne (`ZONE_LOCAL_DEJA_AFFECTE`) ; à l'ouverture, tout local du périmètre doit être dans une zone ;
  - un outil « Générer les zones » propose un découpage par bâtiment ou par étage, ajustable ; chaque zone affiche son nombre estimé de biens (≤ 50 000, Q-13) ;
  - une équipe = un chef d'équipe (`SUPERVISEUR_INVENTAIRE`) et au moins un inventoriste (`AGENT_INVENTAIRE`) ; une équipe peut avoir plusieurs zones ; un chef d'équipe peut aussi scanner ;
  - en double comptage, aucun inventoriste n'appartient aux deux équipes d'une même zone (`INVENTORISTE_DEUX_COMPTAGES`) ;
  - une campagne **inopinée** n'est pas annoncée : ni notification aux détenteurs, ni affichage de sa date sur le portail avant l'ouverture ;
  - le type « contradictoire de passation » est disponible mais sans les registres de passation publics (EF-PUB-02, hors pilote) ;
  - la commission (président et membres, agents de l'entité) est obligatoire avant l'ouverture ; la « décision de nomination » est un document facultatif (l'arrêté de nomination du public est masqué pour une entité privée) ;
  - deux campagnes non clôturées ne peuvent pas porter sur un même local (`PERIMETRE_EN_CHEVAUCHEMENT`) ;
  - en Préparation, tout est modifiable ; la campagne peut être abandonnée (statut Annulée, tracé).

### Champs

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Code | Texte | C | `INV-<exercice>-<nn>` |
| Libellé | Texte (150) | O | |
| Type | Liste (référentiel) | O | Général annuel, tournant, partiel, contradictoire de passation, inopiné |
| Exercice | Lien | O | Exercice ouvert de l'entité |
| Dates de début et de fin prévues | Date | O | Fin ≥ début |
| Périmètre : sites, locaux | Arborescence | O | Sites de l'entité dans le périmètre de l'auteur ; sélection d'un site = tous ses locaux |
| Périmètre : catégories | Arborescence | F | Vide = toutes |
| Mode de comptage | Liste | O | Simple, double (`modeComptage`) |
| Mode des mouvements pendant la campagne | Liste | O | Bloquer, signaler (RG-INV-02) ; défaut : bloquer |
| Photo obligatoire pour | Cases | F | Changement d'état vers « mauvais » ou « hors service » (cochée par défaut), fiche provisoire (toujours), doublon d'étiquette (toujours) |
| Commission : président, membres | Liens agents | O avant ouverture | Agents actifs de l'entité ; membres signataires du PV |
| Décision de nomination | Document | F | GED (US-092) |
| Zones : code, libellé, locaux, équipe(s) | | O avant ouverture | Un local dans une seule zone |
| Équipes : nom, chef d'équipe, inventoristes | Liens utilisateurs | O avant ouverture | Rôles requis ; séparation en double comptage |
| Nombre de biens attendus par zone | Entier | C | Estimation ; figé à l'ouverture |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Préparation d'une campagne d'inventaire

  Contexte:
    Étant donné l'entité "ENT01", l'exercice 2026 ouvert
    Et le site "SIEGE" comprenant les bâtiments "B1" (420 biens) et "B2" (380 biens)

  Scénario: Création d'une campagne générale en double comptage
    Quand "Kouassi" crée la campagne "Inventaire annuel 2026" de type "Général annuel",
      périmètre "SIEGE", mode "double comptage", mouvements "bloquer", du 01/12/2026 au 12/12/2026
    Alors la campagne "INV-2026-01" est créée au statut "Préparation"
    Et elle appartient à l'entité "ENT01"

  Scénario: Génération des zones par bâtiment
    Étant donné la campagne "INV-2026-01" en préparation
    Quand "Kouassi" lance « Générer les zones » par bâtiment
    Alors les zones "Z-B1" (420 biens estimés) et "Z-B2" (380 biens estimés) sont proposées
    Et chaque local du site "SIEGE" appartient à exactement une zone

  Scénario: Local déjà affecté à une autre zone
    Étant donné le local "B2-104" dans la zone "Z-B2"
    Quand "Kouassi" ajoute "B2-104" à la zone "Z-B1"
    Alors l'ajout est refusé avec le code "ZONE_LOCAL_DEJA_AFFECTE"

  Scénario: Même inventoriste dans les deux comptages
    Étant donné la zone "Z-B1" en double comptage dont l'équipe du comptage 1 comprend "Diallo"
    Quand "Kouassi" affecte au comptage 2 une équipe comprenant "Diallo"
    Alors l'affectation est refusée avec le code "INVENTORISTE_DEUX_COMPTAGES"

  Scénario: Chevauchement avec une autre campagne
    Étant donné la campagne "INV-2026-02" non clôturée portant sur le bâtiment "B2"
    Quand "Kouassi" ajoute le site "SIEGE" au périmètre d'une nouvelle campagne
    Alors l'ajout est refusé avec le code "PERIMETRE_EN_CHEVAUCHEMENT" et le code "INV-2026-02"

  Scénario: Campagne inopinée non annoncée
    Quand "Kouassi" crée une campagne de type "Inopiné" sur le local "B2-104"
    Alors aucune notification n'est envoyée aux détenteurs, ni à la création ni à l'ouverture

  Scénario: Préparation incomplète
    Étant donné la campagne "INV-2026-01" dont la zone "Z-B2" n'a pas d'équipe pour le comptage 2
    Quand "Kouassi" consulte la liste de contrôle d'ouverture
    Alors l'élément « Z-B2 : équipe du comptage 2 manquante » est signalé
    Et le bouton « Demander l'ouverture » est désactivé
```

### Interface
- Écran « Campagnes d'inventaire » : liste (code, libellé, type, statut, période, avancement, nombre d'écarts), filtres, bouton « Nouvelle campagne ».
- Assistant de création en 4 étapes : général (type, dates, modes) → périmètre (arbre des localisations, catégories, estimation du nombre de biens) → zones et équipes (génération, glisser-déposer de locaux, affectation des équipes, compteurs par zone) → commission et liste de contrôle d'ouverture.
- Liste de contrôle d'ouverture : chaque point bloquant est listé avec un lien vers sa correction ; « Demander l'ouverture » crée la tâche du directeur du patrimoine (US-071).
- États spécifiques : estimation du nombre de biens recalculée à chaque modification du périmètre (indicateur « estimation au <heure> ») ; zone > 50 000 biens signalée en rouge avec « Découper ».
- Mobile : préparation sur ordinateur ou tablette ; consultation sur smartphone ; rien dans l'application d'inventaire avant l'ouverture.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Créer, modifier, abandonner (Préparation) | `GESTIONNAIRE_PATRIMOINE` | Sites du périmètre |
| Consulter | Rôles de consultation (§0.5) | Entités du périmètre |

### Impacts
- Données : `campagne_inventaire`, `zone_inventaire`, `zone_local`, `equipe_inventaire`, `membre_equipe` (rôle, comptage), `commission_inventaire`, `membre_commission`.
- API : `POST /campagnes-inventaire` (`Idempotency-Key`), `PATCH /campagnes-inventaire/{id}` (`If-Match`), `POST /campagnes-inventaire/{id}/zones`, `POST /campagnes-inventaire/{id}/zones:generer` (proposition sans écriture), `PATCH /zones-inventaire/{id}`, `GET /campagnes-inventaire/{id}/controle-ouverture`, `POST /campagnes-inventaire/{id}/annulation`.
- Comptabilité : aucun.
- Notifications : aucune à la création (l'annonce part à l'ouverture, US-071).

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (CDC F-INV-01, RG-INV-02, RG-INV-04 ; règles d'écran et Q-70 décidées par la MOE)
- [x] Maquette non nécessaire (assistant décrit)
- [x] Dépendances identifiées : US-011 (locaux), US-012 (catégories), US-017 (agents), US-003 (rôles `AGENT_INVENTAIRE`, `SUPERVISEUR_INVENTAIRE`, `MEMBRE_COMMISSION`), US-092 (document de nomination)

---

## US-071 — Ouvrir la campagne et figer la photographie théorique

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-INV-01 (F-INV-01 : RG-INV-01, RG-INV-02), EF-INV-04 (base du rapprochement), F-WKF-05 (« Campagne d'inventaire ouverte ») |
| Module | inventaire |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant que** directeur du patrimoine (Traoré),
**je veux** ouvrir une campagne préparée, ce qui fige la liste des biens attendus et bloque ou signale les mouvements du périmètre,
**afin que** le rapprochement porte sur une base stable et que les écarts ne soient pas créés par des mouvements pendant le comptage.

### Règles de gestion appliquées
- RG-INV-01 : à l'ouverture, photographie théorique figée du périmètre (`InstantaneTheorique`).
- RG-INV-02 : mouvements du périmètre bloqués ou signalés selon le paramètre de la campagne (§0.3).
- RG-DRT-01 : l'ouvreur n'est pas le créateur de la campagne.
- Q-40 : une proposition de réforme pendant la campagne reçoit un avertissement non bloquant.
- Règles de l'écran (décisions MOE) :
  - l'ouverture est **asynchrone** : la campagne passe « Ouverture en cours », le blocage RG-INV-02 est posé **d'abord**, puis la photographie est prise dans une lecture cohérente unique ; ainsi aucun mouvement validé ne peut s'intercaler entre les deux ;
  - la photographie contient chaque bien de l'entité dont le **local actuel** est dans le périmètre (et dont la catégorie est dans le périmètre, s'il est restreint), quel que soit son statut sauf `SORTI`, avec : code bien, identifiant d'étiquette, libellé, catégorie, n° de série, statut, local théorique, zone, structure, détenteur, état physique, valeur de référence (§0.3), photo principale (référence) ;
  - un bien `EN_TRANSIT` n'a pas de local : s'il a été expédié depuis un site du périmètre (il reste à la charge du cédant, RG-MVT-02), il figure dans la photographie avec la mention « en transit » et n'est **pas attendu** ; un bien `MANQUANT` y figure comme « manquant antérieur », non attendu (s'il est trouvé : US-077) ;
  - la photographie n'est jamais modifiée ; un retrait de zone du périmètre (US-075) est tracé à côté d'elle ;
  - les pièces soumises **avant** l'ouverture et non encore validées restent soumises ; en mode bloquer, leur validation est refusée jusqu'à la validation de la campagne ; en mode signaler, elle est acceptée et signalée ;
  - à l'ouverture, les paquets de synchronisation des zones sont préparés (US-072) ;
  - notification « Campagne d'inventaire ouverte » aux inventoristes et chefs d'équipe, et aux détenteurs des biens du périmètre sauf campagne inopinée (F-WKF-05).

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Ouverture de campagne et photographie théorique

  Contexte:
    Étant donné la campagne "INV-2026-01" créée par "Kouassi", périmètre "SIEGE",
      mode "bloquer les mouvements", liste de contrôle d'ouverture complète
    Et 800 biens rattachés au site "SIEGE" (localisés dans ses locaux ou expédiés depuis ce site),
      dont 3 au statut "Sorti" et 2 au statut "En transit"

  Scénario: Ouverture par le directeur du patrimoine
    Quand "Traoré" ouvre la campagne le 01/12/2026
    Alors la campagne passe "Ouverture en cours" puis "Ouverte"
    Et la photographie théorique contient 797 biens, dont 795 attendus et 2 « en transit » non attendus
    Et les inventoristes et les détenteurs concernés reçoivent la notification « Campagne d'inventaire ouverte »

  Scénario: Le créateur ne peut pas ouvrir
    Quand "Kouassi" tente d'ouvrir la campagne "INV-2026-01" qu'il a créée
    Alors l'ouverture est refusée avec le code "SEPARATION_DES_TACHES"

  Scénario: Mouvement bloqué pendant la campagne
    Étant donné la campagne "INV-2026-01" ouverte en mode "bloquer les mouvements"
    Quand un bordereau de transfert d'un bien du site "SIEGE" est soumis
    Alors il est refusé avec le code "CAMPAGNE_INVENTAIRE_OUVERTE"

  Scénario: Mouvement signalé ne modifie pas la base de rapprochement
    Étant donné une campagne ouverte le 01/12/2026 en mode "signaler les mouvements"
    Quand un bien du site est transféré du local "B2-104" au local "B1-010" le 03/12/2026
    Alors la photographie théorique conserve le local "B2-104" pour ce bien
    Et le transfert est signalé dans le rapprochement

  Scénario: Proposition de réforme pendant la campagne
    Étant donné la campagne "INV-2026-01" ouverte
    Quand un gestionnaire propose à la réforme un bien du site "SIEGE"
    Alors la proposition est acceptée avec l'avertissement « Bien inclus dans la campagne INV-2026-01 »

  Scénario: Mouvement validé pendant l'ouverture
    Étant donné un bordereau soumis avant l'ouverture, en attente de validation
    Quand "Traoré" ouvre la campagne puis qu'un valideur approuve ce bordereau
    Alors l'approbation est refusée avec le code "CAMPAGNE_INVENTAIRE_OUVERTE"
    Et le bordereau reste en validation

  Scénario: Ouverture impossible sans commission
    Étant donné une campagne sans membre de commission
    Quand "Traoré" demande l'ouverture
    Alors elle est refusée avec le message « Désignez la commission d'inventaire avant l'ouverture »
```

### Interface
- Tâche « Ouvrir la campagne INV-2026-01 » dans la corbeille de Traoré (US-091) ; écran de revue : périmètre, zones, équipes, commission, mode des mouvements, estimation, pièces en cours sur le périmètre (avec leur sort selon le mode).
- Bouton « Ouvrir la campagne » avec confirmation (« Les mouvements du périmètre seront bloqués jusqu'à la validation de la campagne »).
- États spécifiques : « Ouverture en cours » avec barre de progression (photographie de N biens) ; en cas d'échec technique, la campagne revient « Préparation », le blocage est levé et l'incident est tracé.
- Bandeau sur la fiche de chaque bien et de chaque local du périmètre : « Inclus dans la campagne INV-2026-01 (mouvements bloqués / signalés) ».
- Mobile : sans objet pour l'ouverture ; les zones apparaissent dans l'application dès que la campagne est « Ouverte ».

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Ouvrir, annuler | `DIRECTEUR_PATRIMOINE` (≠ créateur) | Entités du périmètre |
| Consulter la photographie | Rôles de consultation (§0.5) | Entités du périmètre |

### Impacts
- Données : `instantane_theorique` (une ligne par bien, insertion seule, valeur de référence figée), `campagne_inventaire` (dates d'ouverture, mode), verrou logique RG-INV-02 consultable par les autres modules.
- API : `POST /campagnes-inventaire/{id}/ouverture` (`Idempotency-Key`) → `202` + `/taches-asynchrones/{id}` ; `GET /campagnes-inventaire/{id}/instantane?zoneId=&statut=` ; port applicatif `inventaire.campagneActivePour(...)` utilisé par `mouvement`, `sortie`, `comptabilite` ; événement `CampagneOuverte`.
- Comptabilité : lecture de la VNC du plan comptable à la date d'ouverture (port applicatif `comptabilite`) pour la valeur de référence ; aucune écriture.
- Notifications : « Campagne d'inventaire ouverte » (application, e-mail) aux inventoristes, chefs d'équipe et détenteurs (sauf inopinée) ; tâche d'ouverture au directeur du patrimoine.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (RG-INV-01, RG-INV-02, Q-40 ; contenu de la photographie et durée du blocage, Q-76, décidés par la MOE)
- [x] Maquette non nécessaire
- [x] Dépendances identifiées : US-070, US-040 / US-041 / US-042 / US-080 (contrôle RG-INV-02 dans les autres modules), US-051 (VNC), US-095 (notifications)

---

## US-072 — Télécharger ma zone pour travailler hors ligne

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-INV-02 (F-INV-02 écrans 1 à 3), ENF-MOB-01, ENF-MAT-01 |
| Module | inventaire (application mobile) |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant qu'**inventoriste (Diallo),
**je veux** me connecter à l'application mobile, voir mes zones et télécharger leurs données sur mon terminal,
**afin de** pouvoir scanner et constater pendant plusieurs jours sans réseau, en toute sécurité.

### Règles de gestion appliquées
- RG-INV-03 : fonctionnement hors connexion.
- Q-13 : 50 000 biens et 5 000 photos par terminal, 5 jours.
- D-07, dossier d'architecture §6.5 : SQLite chiffrée, paquet de zone, PIN hors ligne.
- RG-T01 : le paquet ne contient que des données de l'entité et des zones affectées à l'utilisateur.
- Règles de l'écran (décisions MOE) :
  - connexion en ligne par SSO (US-001), puis création du PIN ; ensuite, déverrouillage par PIN hors ligne (§0.4) ;
  - « Mes zones » : zones de campagnes `Ouverte` ou `En cours` affectées à l'utilisateur, avec comptage (1 ou 2), statut, biens attendus / scannés, taille estimée du paquet ;
  - le **paquet de synchronisation** d'une zone contient : les biens attendus de la zone (lignes de la photographie, sans valeur financière), les locaux de la zone avec leur identifiant QR, un **index léger** des biens de toute la campagne (identifiant d'étiquette, code, zone et local théoriques) pour reconnaître hors ligne un bien déplacé, les référentiels utiles (états physiques, catégories, motifs), la liste des membres de l'équipe et les paramètres de la campagne ; les photos des biens ne sont pas incluses, sauf option « miniatures » (photo principale à 320 px) ;
  - en double comptage, le paquet d'un comptage ne contient **aucun** constat de l'autre comptage (comptages indépendants) ;
  - avant téléchargement, l'application vérifie l'espace libre (paquet + 5 000 photos) et la capacité restante du terminal ;
  - plusieurs membres d'une équipe téléchargent la même zone sur leurs terminaux ; plusieurs zones peuvent coexister sur un terminal dans la limite de capacité ;
  - le paquet est versionné ; une mise à jour (zone réaffectée, recomptage ciblé demandé, US-075) est téléchargée en différentiel dès qu'un réseau est disponible, sans effacer les constats locaux ;
  - une zone `Validée`, retirée ou dont l'utilisateur est désaffecté est purgée du terminal après synchronisation complète de ses constats.

### Champs (écran « Mes zones »)

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Campagne, zone, comptage | Texte | C | |
| Statut de la zone | Liste | C | À compter, en comptage, comptée, validée |
| Biens attendus / scannés | Entiers | C | Scannés = constats locaux |
| Taille estimée du paquet | Mo | C | |
| Téléchargé le, version | Date / entier | C | |
| Constats en attente d'envoi | Entier | C | File locale |
| Dernière synchronisation | Date-heure | C | |
| Validité hors ligne restante | Durée | C | 7 jours par défaut depuis la dernière authentification en ligne |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Téléchargement de zone et travail hors ligne

  Contexte:
    Étant donné la campagne "INV-2026-01" ouverte
    Et la zone "Z-B1" de 420 biens attendus affectée à l'équipe de "Diallo" pour le comptage 1

  Scénario: Première connexion et création du PIN
    Quand "Diallo" se connecte en ligne à l'application mobile par le SSO
    Alors il lui est demandé de définir un code PIN de 6 chiffres
    Et la zone "Z-B1" apparaît dans « Mes zones » avec 420 biens attendus

  Scénario: Téléchargement de la zone
    Quand "Diallo" télécharge la zone "Z-B1"
    Alors les 420 biens attendus, les locaux de la zone et l'index des biens de la campagne sont enregistrés chiffrés sur le terminal
    Et la zone est marquée « Disponible hors ligne » avec la date du téléchargement
    Et la zone passe "En comptage" côté serveur

  Scénario: Déverrouillage hors ligne
    Étant donné "Diallo" ayant téléchargé "Z-B1" et le terminal sans réseau
    Quand "Diallo" ouvre l'application et saisit son PIN
    Alors il accède à la zone "Z-B1" et peut scanner

  Scénario: PIN erroné
    Quand "Diallo" saisit 5 fois un PIN erroné
    Alors l'application est verrouillée et exige une connexion en ligne
    Et les constats non synchronisés sont conservés

  Scénario: Capacité dépassée
    Étant donné un terminal contenant déjà une zone de 45 000 biens
    Quand "Diallo" tente de télécharger une zone de 8 000 biens
    Alors le téléchargement est refusé avec le code "ZONE_TROP_VOLUMINEUSE"
    Et le message indique la capacité restante de 5 000 biens

  Scénario: Espace de stockage insuffisant
    Étant donné un terminal disposant de 200 Mo libres
    Quand "Diallo" tente de télécharger "Z-B1"
    Alors le téléchargement est refusé avec le message « Libérez de l'espace : 1,2 Go nécessaires pour la zone et les photos »

  Scénario: Fin de la validité hors ligne
    Étant donné "Diallo" hors ligne depuis 7 jours après sa dernière authentification en ligne
    Quand il tente de scanner un bien
    Alors le scan est suspendu avec le message « Reconnectez-vous pour continuer »
    Et ses constats existants restent sur le terminal et seront envoyés après reconnexion

  Scénario: Zone d'une autre équipe
    Quand "Diallo" appelle le paquet de synchronisation d'une zone non affectée à son équipe
    Alors la réponse est « ressource introuvable »

  Scénario: Mise à jour différentielle
    Étant donné la zone "Z-B1" téléchargée avec 12 constats locaux non envoyés
    Quand le chef d'équipe demande un recomptage ciblé de 3 biens et que le terminal retrouve le réseau
    Alors la mise à jour du paquet est téléchargée
    Et les 12 constats locaux sont conservés
```

### Interface
- **Écran 1 — Connexion** : bouton « Se connecter » (SSO, en ligne) ; ensuite, pavé PIN ; indicateur réseau (« En ligne » / « Hors ligne ») permanent dans l'en-tête ; bannière orange à J-1 de la fin de validité hors ligne.
- **Écran 2 — Mes zones** : cartes de zone (campagne, zone, comptage, barre d'avancement attendus / scannés, constats en attente d'envoi, dernière synchronisation) ; actions « Télécharger », « Mettre à jour », « Ouvrir ».
- **Écran 3 — Téléchargement** : taille, espace disponible, capacité restante (biens et photos), barre de progression reprenant là où elle s'est arrêtée en cas de coupure ; option « Miniatures des biens » (recommandée en Wi-Fi).
- États spécifiques : aucune zone affectée → « Aucune zone ne vous est affectée : contactez votre chef d'équipe » ; campagne annulée → zone barrée « Campagne annulée », constats envoyés puis purge ; batterie < 15 % → rappel de synchroniser.
- Comportement mobile : orientation portrait ; utilisable d'une main ; textes ≥ 16 px ; fonctionne sur Android 10 et plus, iOS 15 et plus ; pas de dépendance au réseau après téléchargement, y compris pour l'aide en ligne (embarquée).

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Se connecter à l'application, télécharger | `AGENT_INVENTAIRE`, `SUPERVISEUR_INVENTAIRE` | Zones de ses équipes |
| Révoquer un terminal | `ADMIN_SYSTEME` | — |

### Impacts
- Données : `terminal` (identifiant, utilisateur, dernière authentification, statut révoqué), `telechargement_zone` (zone, terminal, version du paquet) ; base locale chiffrée sur le terminal.
- API : `GET /moi/zones-inventaire`, `GET /zones-inventaire/{id}/paquet-synchronisation` (réponse compressée, `ETag` = version ; `?depuisVersion=` pour le différentiel ; `404` hors affectation), `POST /terminaux/{id}/revocation`.
- Comptabilité : aucun.
- Notifications : notification push « Zone mise à jour » (si réseau) ; aucune autre.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (RG-INV-03, Q-13, D-07 ; contenu du paquet et durée hors ligne Q-75 décidés par la MOE, durée à confirmer par le RSSI avant recette)
- [x] Maquette non nécessaire (écrans décrits d'après F-INV-02)
- [x] Dépendances identifiées : US-001 (SSO), US-070, US-071, US-075 (recomptage ciblé) ; choix des terminaux cibles (ENF-MAT-01) pour les tests d'endurance

---

## US-073 — Scanner un local puis les biens et saisir le constat

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-INV-02 (F-INV-02 écrans 4, 5, 6, 8), EF-INV-03, ENF-ERG-03 (scan + constat < 10 s) |
| Module | inventaire (application mobile) |
| Priorité | Must |
| Lot | L1 (lecture RFID en rafale en L2, Q-14) |

### Récit
**En tant qu'**inventoriste (Diallo),
**je veux** me positionner en scannant le QR du local, puis scanner les biens un à un et ajuster le constat seulement si nécessaire,
**afin d'**inventorier vite (moins de 10 secondes par bien) et de remonter l'état, la photo et la position réelle de chaque bien.

### Règles de gestion appliquées
- F-INV-02 : scan du local, scan des biens avec vibration et son différenciés (attendu, déplacé, inconnu, déjà scanné), fiche constat (état physique, photo, commentaire, détenteur présent, GPS automatique), liste des manquants avant clôture.
- EF-INV-03 : présence, état, localisation réelle, photo, géolocalisation.
- ENF-ERG-03 : scan + constat < 10 s ; réponse locale du scan < 300 ms (dossier d'architecture §7).
- Règles de l'écran (décisions MOE) :
  - **un scan vaut constat** : sans autre action, le constat est enregistré « présent, état inchangé » dans le local courant ; la fiche constat ne s'ouvre que sur demande (appui) ou automatiquement pour un bien déplacé ou inconnu ;
  - un bien ne peut être scanné qu'après le scan d'un local ; le scan d'un nouveau local change le local courant ;
  - le local d'une autre zone est accepté après confirmation (« Ce local appartient à la zone Z-B2 ; les biens scannés seront signalés hors zone ») ;
  - classement immédiat hors ligne, à partir du paquet (US-072) : **attendu** (bien attendu dans ce local), **déplacé** (bien de la campagne attendu dans un autre local, de cette zone ou d'une autre), **inconnu** (identifiant absent du paquet et de l'index), **déjà scanné** (constat existant sur ce terminal pour ce comptage) ;
  - « déjà scanné » propose « C'est un autre bien portant la même étiquette » : création d'un constat de **doublon d'étiquette** (photo obligatoire) ;
  - « inconnu » propose « Créer une fiche provisoire » (US-074) ou « Ressaisir le code » ;
  - fiche constat : état physique (référentiel), photo (jusqu'à 3 par constat), commentaire, détenteur présent (oui / non / non renseigné), coordonnées GPS et précision captées automatiquement ; l'absence de GPS (intérieur, refus d'autorisation) est enregistrée « non disponible » sans bloquer ;
  - photo obligatoire selon le paramètre de la campagne (US-070) ;
  - en quittant un local (scan d'un autre local ou « Terminer le local »), l'application affiche les biens attendus non scannés du local ; l'inventoriste confirme leur absence ou revient ; un local peut être déclaré **inaccessible** avec motif ;
  - écran 8 « Manquants de la zone » : liste des attendus non scannés, groupés par local, consultable à tout moment ;
  - un constat peut être annulé par son auteur tant qu'il n'est pas synchronisé ; après synchronisation, la correction passe par un nouveau constat (le dernier du même auteur sur le même bien fait foi) ;
  - quota de photos : alerte à 90 % des 5 000 photos du terminal ; à 100 %, les photos sont refusées et la synchronisation est demandée.

### Champs (constat)

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Identifiant | UUID | C | Généré sur le terminal |
| Local constaté | Lien local | C | Local courant |
| Bien / identifiant scanné | Lien / texte | O | |
| Classement immédiat | Liste | C | Attendu, déplacé, inconnu, déjà scanné, doublon d'étiquette |
| État physique | Liste (référentiel) | O | Défaut : état de la photographie |
| Photo(s) | Fichiers | C | Selon paramètre ; 3 au plus |
| Commentaire | Texte (500) | F | |
| Détenteur présent | Liste | F | Oui, non, non renseigné |
| Latitude, longitude, précision | Décimal | C | GPS automatique, ou « non disponible » |
| Inventoriste, terminal, comptage | | C | |
| Horodatage terminal | Date-heure | C | Heure serveur ajoutée à la réception |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Scan et constat sur le terrain

  Contexte:
    Étant donné "Diallo" hors ligne avec la zone "Z-B2" téléchargée pour le comptage 1
    Et le bien "ENT01-PORT-2026-000042" attendu dans le local "B2-104", état "Bon"
    Et le bien "ENT01-IMPR-2025-000007" attendu dans le local "B1-010" de la zone "Z-B1"

  Scénario: Positionnement par le QR du local
    Quand "Diallo" scanne le QR du local "B2-104"
    Alors l'écran affiche « B2-104 — 12 biens attendus, 0 scanné »

  Scénario: Scan d'un bien sans local courant
    Étant donné "Diallo" n'ayant scanné aucun local
    Quand il scanne le bien "ENT01-PORT-2026-000042"
    Alors le scan est refusé avec le message « Scannez d'abord le QR du local »

  Scénario: Bien attendu, constat en un geste
    Étant donné le local courant "B2-104"
    Quand "Diallo" scanne "ENT01-PORT-2026-000042"
    Alors un signal « attendu » (son aigu court, vibration courte, bandeau vert) est émis en moins de 300 ms
    Et un constat « présent, état Bon » est enregistré dans "B2-104" avec l'heure et la position GPS

  Scénario: Bien déplacé
    Étant donné le local courant "B2-104"
    Quand "Diallo" scanne "ENT01-IMPR-2025-000007"
    Alors un signal « déplacé » (double son, double vibration, bandeau orange) est émis
    Et l'écran indique « Attendu en B1-010 (zone Z-B1) »
    Et le constat est enregistré dans "B2-104"

  Scénario: Code inconnu
    Quand "Diallo" scanne une étiquette "XYZ-0001" absente du paquet et de l'index
    Alors un signal « inconnu » (son grave long, vibration longue, bandeau rouge) est émis
    Et les actions « Créer une fiche provisoire » et « Ressaisir le code » sont proposées

  Scénario: Bien déjà scanné
    Étant donné "ENT01-PORT-2026-000042" déjà constaté par "Diallo" à 09:12
    Quand "Diallo" le scanne à nouveau
    Alors un signal « déjà scanné » (trois sons brefs, bandeau gris) est émis avec « Déjà constaté à 09:12 »
    Et aucun second constat n'est créé

  Scénario: Doublon d'étiquette
    Étant donné "ENT01-PORT-2026-000042" déjà constaté dans "B2-104"
    Quand "Diallo" scanne la même étiquette sur un autre ordinateur du local "B2-106"
    Et choisit « C'est un autre bien portant la même étiquette » et prend une photo
    Alors un constat de doublon d'étiquette est enregistré pour "B2-106" avec la photo

  Scénario: Changement d'état avec photo obligatoire
    Étant donné une campagne exigeant une photo pour l'état "Hors service"
    Quand "Diallo" scanne un bien puis choisit l'état "Hors service" sans photo
    Alors l'enregistrement est refusé avec le message « Photo obligatoire pour cet état »

  Scénario: Temps de constat
    Étant donné un terminal de référence et un bien dont l'état a changé
    Quand "Diallo" scanne le bien, choisit l'état "Mauvais" et prend la photo
    Alors le constat est enregistré en moins de 10 secondes après le scan

  Scénario: Quitter un local avec des biens non scannés
    Étant donné le local courant "B2-104" avec 2 biens attendus non scannés
    Quand "Diallo" scanne le QR du local "B2-105"
    Alors la liste des 2 biens non scannés de "B2-104" est affichée
    Et "Diallo" choisit « Confirmer l'absence » ou « Revenir dans B2-104 »

  Scénario: Local inaccessible
    Quand "Diallo" déclare le local "B2-108" inaccessible avec le motif "Local fermé à clé, clé introuvable"
    Alors le local est signalé inaccessible dans la zone avec son motif
    Et ses biens attendus restent non scannés

  Scénario: GPS indisponible
    Étant donné un terminal sans signal GPS
    Quand "Diallo" scanne un bien attendu
    Alors le constat est enregistré avec la position « non disponible »
```

### Interface
- **Écran 4 — Scan du local** : viseur caméra plein écran (ou attente du lecteur Bluetooth), rappel « Scannez le QR du local » ; liste des locaux de la zone avec avancement pour choisir un local manuellement si le QR est absent (saisie tracée comme « local saisi sans scan »).
- **Écran 5 — Scan des biens** : en-tête « local courant — attendus / scannés » ; viseur en mode continu ; dernier bien scanné affiché en bandeau (code, libellé, classement, état) avec bouton « Détail » ; boutons rapides d'état (Bon, Moyen, Mauvais, Hors service) sur le dernier bien ; bouton « Terminer le local ».
- **Retours sonores et vibrations** (désactivables séparément ; en mode silencieux, vibration seule) :

  | Classement | Son | Vibration | Bandeau |
  |------------|-----|-----------|---------|
  | Attendu | 1 bip aigu court | 1 courte | Vert, icône coche |
  | Déplacé | 2 bips | 2 courtes | Orange, icône flèche + local théorique |
  | Inconnu | 1 bip grave long | 1 longue | Rouge, icône point d'interrogation |
  | Déjà scanné | 3 bips brefs | aucune | Gris, icône horloge + heure du premier scan |

- **Écran 6 — Fiche constat** : état physique (boutons larges), appareil photo intégré (3 photos), commentaire (dictée vocale du terminal), « Détenteur présent », position GPS et précision, bouton « Enregistrer » ; ouverture automatique pour un bien déplacé ou inconnu.
- **Écran 8 — Manquants de la zone** : attendus non scannés groupés par local, filtres « locaux terminés / non commencés / inaccessibles », lien vers le local.
- États spécifiques : lecteur Bluetooth déconnecté → bandeau « Lecteur déconnecté — caméra activée » ; caméra refusée → explication et lien vers les réglages ; stockage photo plein → « Synchronisez pour libérer de l'espace ».
- Comportement mobile : fonctionne entièrement hors ligne ; aucun appel réseau dans la boucle de scan ; l'écran reste allumé pendant le scan ; le constat est écrit en base locale avant le signal sonore (aucune perte en cas d'arrêt brutal).

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Scanner, constater, déclarer un local inaccessible | `AGENT_INVENTAIRE`, `SUPERVISEUR_INVENTAIRE` | Zones de ses équipes, comptage auquel il appartient |

### Impacts
- Données : sur le terminal, `constat_local`, `photo_locale`, `local_inaccessible` ; côté serveur (après synchronisation, US-075) : `constat` (bien, zone, local, comptage, état, GPS, agent, terminal, horodatages), `photo_constat`.
- API : aucune pendant le scan (hors ligne) ; envoi par `POST /zones-inventaire/{id}/constats:synchroniser` (US-075).
- Comptabilité : aucun.
- Notifications : aucune.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (CDC F-INV-02, EF-INV-03, ENF-ERG-03 ; « un scan vaut constat » et classement hors ligne décidés par la MOE)
- [x] Maquette non nécessaire (écrans du CDC F-INV-02 décrits)
- [x] Dépendances identifiées : US-011 (QR de local), US-072 (paquet et index), US-074 (fiche provisoire), US-075 (synchronisation) ; terminaux et lecteurs cibles pour la mesure des 10 s (ENF-MAT-01)

---

## US-074 — Créer une fiche provisoire pour un bien sans étiquette

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-INV-03 (F-INV-02 écran 7), EF-INV-04 (excédentaire), ENF-MAT-01 (imprimante thermique Bluetooth) |
| Module | inventaire (application mobile) |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant qu'**inventoriste (Diallo),
**je veux** décrire sur le terrain un bien trouvé sans étiquette (ou avec une étiquette illisible ou inconnue) et lui coller immédiatement une étiquette provisoire imprimée en Bluetooth,
**afin que** le bien ne soit ni oublié ni compté deux fois, et qu'il puisse être régularisé ensuite.

### Règles de gestion appliquées
- F-INV-02 écran 7 : fiche provisoire (photo, catégorie, description, n° de série) avec impression d'étiquette sur imprimante Bluetooth.
- F-INV-04 : un bien trouvé non inscrit est « excédentaire » ; traitement proposé : régularisation d'entrée à valeur estimée (US-022, `PV_REGULARISATION`).
- RG-ADM-04, RG-T07 : le code bien définitif n'est attribué qu'à la validation de la pièce d'entrée ; il ne peut pas être généré hors ligne.
- RG-BIEN-07 : un n° de série déjà connu dans la catégorie est signalé.
- Règles de l'écran (décisions MOE, Q-74) :
  - l'étiquette imprimée sur le terrain porte un **identifiant provisoire** `PROV-<code entité>-<n° terminal>-<n° d'ordre>` en QR et code 128, avec la mention « Étiquette provisoire » ; elle n'est jamais un code bien ;
  - après validation de la régularisation d'entrée (US-022), le nouveau bien reçoit son code définitif ; son étiquette définitive est imprimée et confirmée par scan (US-023), ce qui rattache l'identifiant provisoire au bien (historique) ;
  - photo obligatoire ; catégorie et description obligatoires ; n° de série, marque, modèle, état facultatifs ;
  - hors ligne, le n° de série est contrôlé contre les biens du paquet ; en ligne (synchronisation), contre toute la catégorie : une correspondance avec un bien existant est **proposée** au rapprochement comme « étiquette perdue » (US-077), jamais appliquée automatiquement ;
  - sans imprimante appairée, la fiche est enregistrée « étiquette à imprimer » ; l'impression peut être faite plus tard depuis l'application ou le web ;
  - l'imprimante est appairée dans les réglages de l'application ; les modèles compatibles sont ceux retenus à l'achat du matériel (ENF-MAT-01), pilotés par leur SDK ; le gabarit d'étiquette provisoire est un modèle d'étiquette d'usage « provisoire » (US-018) ;
  - une fiche provisoire peut être annulée par son auteur avant synchronisation ; ensuite seulement par décision d'écart (US-078).

### Champs

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Identifiant provisoire | Texte | C | `PROV-…`, unique |
| Photo(s) | Fichiers | O | 1 à 3 |
| Catégorie | Liste (paquet) | O | Catégorie active |
| Description | Texte (300) | O | |
| N° de série | Texte | F | Contrôle de doublon (avertissement) |
| Marque, modèle | Liste / texte | F | |
| État physique | Liste | O | |
| Étiquette d'origine illisible / inconnue | Texte | F | Valeur scannée si étiquette inconnue |
| Local, GPS, inventoriste, horodatage | | C | Comme un constat |
| Statut d'impression | Liste | C | Imprimée, à imprimer |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Fiche provisoire d'un bien sans étiquette

  Contexte:
    Étant donné "Diallo" hors ligne dans le local courant "B2-104" de la zone "Z-B2"
    Et l'imprimante Bluetooth "IMP-07" appairée à son terminal

  Scénario: Création et impression d'une étiquette provisoire
    Quand "Diallo" crée une fiche provisoire pour un climatiseur sans étiquette, catégorie "CLIM",
      description "Climatiseur split 1,5 CV", avec une photo
    Et lance l'impression
    Alors une étiquette « Étiquette provisoire » portant l'identifiant "PROV-ENT01-T014-000001" est imprimée
    Et la fiche est enregistrée comme constat excédentaire dans le local "B2-104"

  Scénario: Photo manquante
    Quand "Diallo" enregistre une fiche provisoire sans photo
    Alors l'enregistrement est refusé avec le message « Photo obligatoire »

  Scénario: Sans imprimante
    Étant donné aucune imprimante appairée
    Quand "Diallo" enregistre une fiche provisoire complète
    Alors la fiche est enregistrée au statut d'impression « à imprimer »
    Et elle figure dans la liste « Étiquettes à imprimer » de la zone

  Scénario: Numéro de série d'un bien attendu de la zone
    Étant donné le bien "ENT01-PORT-2026-000050" de n° de série "5CG9999ABC" attendu dans la zone et non scanné
    Quand "Diallo" saisit le n° de série "5CG9999ABC" dans une fiche provisoire
    Alors l'avertissement « Ce n° de série correspond à ENT01-PORT-2026-000050 : étiquette perdue ? » est affiché
    Et "Diallo" peut enregistrer la fiche provisoire ou constater directement ce bien

  Scénario: Scan d'une étiquette provisoire déjà posée
    Étant donné l'étiquette "PROV-ENT01-T014-000001" posée lors d'un premier passage
    Quand "Diallo" la scanne à nouveau
    Alors le signal « déjà scanné » est émis et la fiche provisoire existante est affichée

  Scénario: Étiquette définitive après régularisation
    Étant donné la fiche "PROV-ENT01-T014-000001" régularisée par une pièce d'entrée validée créant le bien "ENT01-CLIM-2026-000031"
    Quand "Kouassi" imprime puis confirme par scan l'étiquette définitive
    Alors "ENT01-CLIM-2026-000031" porte dans son historique l'identifiant provisoire "PROV-ENT01-T014-000001"
```

### Interface
- **Écran 7 — Bien sans étiquette** : appareil photo d'abord, puis catégorie (recherche dans la liste embarquée), description, n° de série (saisie ou scan du code-barres constructeur), marque, modèle, état ; bouton « Enregistrer et imprimer ».
- Réglages : appairage de l'imprimante (recherche Bluetooth, impression de test), choix du gabarit provisoire.
- Liste « Étiquettes à imprimer » de la zone, impression groupée.
- États spécifiques : imprimante hors de portée ou sans papier → message et proposition « Enregistrer sans imprimer » ; batterie de l'imprimante faible → avertissement.
- Comportement mobile : entièrement hors ligne ; l'identifiant provisoire est généré localement (séquence du terminal, sans risque de collision car préfixé par le n° de terminal).
- Web : les fiches provisoires sont visibles dans les résultats de la campagne (US-077) avec leurs photos ; réimpression possible.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Créer, imprimer, annuler avant synchronisation | `AGENT_INVENTAIRE`, `SUPERVISEUR_INVENTAIRE` | Zones de ses équipes |
| Réimprimer depuis le web | `GESTIONNAIRE_PATRIMOINE`, `SUPERVISEUR_INVENTAIRE` | Campagnes du périmètre |

### Impacts
- Données : `fiche_provisoire` (identifiant provisoire, constat d'origine, catégorie, description, n° de série, photos, statut d'impression, bien définitif lié), `sequence_provisoire_terminal`.
- API : transmise avec les constats (`POST /zones-inventaire/{id}/constats:synchroniser`, type `FICHE_PROVISOIRE`) ; `POST /fiches-provisoires/{id}/etiquettes` (réimpression PDF) ; `GET /fiches-provisoires/{id}`.
- Comptabilité : aucune à ce stade ; la régularisation d'entrée (US-022) génère l'événement `ENTREE_REGULARISATION`.
- Notifications : aucune.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (CDC F-INV-02, F-INV-04 ; identifiant provisoire Q-74 décidé par la MOE)
- [x] Maquette non nécessaire
- [x] Dépendances identifiées : US-018 (gabarit d'étiquette « provisoire »), US-022 (régularisation d'entrée), US-023 (étiquette définitive), US-078 ; modèle d'imprimante Bluetooth à retenir (ENF-MAT-01) — non bloquant pour la logique

---

## US-075 — Synchroniser, arbitrer les conflits et valider le double comptage

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-INV-02 (F-INV-02 écran 9), RG-INV-03, RG-INV-04 |
| Module | inventaire (mobile et web) |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant que** chef d'équipe d'inventaire (Sangaré),
**je veux** que les constats de mon équipe remontent sans doublon, que les conflits me soient présentés pour arbitrage et que les deux comptages d'une zone soient comparés,
**afin de** valider chaque zone sur une base fiable et complète.

### Règles de gestion appliquées
- RG-INV-03 : conflits de synchronisation (même bien dans deux zones) présentés au chef d'équipe ; aucun des constats en conflit n'est retenu tant que le conflit n'est pas arbitré.
- RG-INV-04 : en double comptage, zone validée seulement si concordance ou écart arbitré.
- D-07 : lots idempotents, serveur maître.
- RG-DRT-01 (par analogie, décision MOE) : un arbitre ne tranche pas un conflit ou une discordance dont il est l'auteur d'un constat ; l'arbitrage passe alors au gestionnaire de la campagne.
- Règles de l'écran (décisions MOE) :
  - **synchronisation** : lot de 500 constats au plus, clé d'idempotence = identifiant du lot ; chaque constat est identifié par son UUID ; un constat déjà reçu est acquitté « déjà reçu » sans effet ; la réponse donne un sort par constat : accepté, déjà reçu, en conflit, rejeté (avec code) ;
  - un constat reçu pour une zone `Validée` est rejeté (`ZONE_VALIDEE`) et conservé sur le terminal ; le chef d'équipe peut rouvrir la zone ;
  - **conflits** détectés par le serveur : (a) même bien constaté dans deux zones différentes ; (b) même bien constaté dans deux locaux différents de la même zone et du même comptage ; (c) même bien, même local, états différents, par deux inventoristes du même comptage ; deux constats identiques (même bien, local, état) d'un même comptage sont fusionnés sans conflit ;
  - un bien dont la situation a changé après l'ouverture (mouvement validé en mode signaler) n'est **pas** un conflit : le constat est accepté et le mouvement est signalé au rapprochement ;
  - décisions d'arbitrage d'un conflit : retenir le constat A, retenir le constat B, **doublon d'étiquette** (deux biens physiques distincts : les deux constats sont conservés et un écart « doublon d'étiquette » sera produit), **recomptage ciblé** (le bien est ajouté à la liste de contrôle du paquet de l'équipe désignée) ; justification obligatoire sauf pour « retenir A / B » quand les deux constats ont le même local ;
  - **clôture du comptage** (écran 9) : l'inventoriste ou le chef d'équipe clôt le comptage de la zone après synchronisation complète (constats et photos) ; un comptage ne se clôt pas avec des constats non envoyés ;
  - **double comptage** : la comparaison est calculée quand les deux comptages sont clos ; pour chaque bien attendu ou constaté : trouvé / non trouvé, local, état ; un bien est concordant si les deux comptages donnent le même résultat, le même local et le même état ; chaque discordance est arbitrée : retenir comptage 1, retenir comptage 2, ou recomptage ciblé par un inventoriste n'ayant participé à aucun des deux comptages ; si le recomptage concorde avec l'un des deux comptages, il est retenu automatiquement, sinon le chef d'équipe tranche avec justification ;
  - **validation de la zone** par le chef d'équipe : aucun conflit ouvert, comptage(s) clos, discordances arbitrées, locaux inaccessibles traités (recomptage ou retrait du local du périmètre, demandé au directeur du patrimoine) ;
  - **retrait du périmètre** (zone ou local non inventoriable) : demandé par le chef d'équipe ou le gestionnaire avec motif, approuvé par le directeur du patrimoine ; les biens concernés sortent du rapprochement et sont listés « non inventoriés » dans le PV (US-079).

### Champs (arbitrage)

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Type de conflit / discordance | Liste | C | Deux zones, deux locaux, états différents, discordance de comptage |
| Constats en présence | Liens | C | Local, état, photos, GPS, inventoriste, heures |
| Décision | Liste | O | Retenir A, retenir B, doublon d'étiquette, recomptage ciblé (comptage 1, comptage 2 pour une discordance) |
| Justification | Texte | O sauf cas prévu | |
| Arbitre, date | | C | ≠ auteur d'un des constats |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Synchronisation, conflits et double comptage

  Scénario: Synchronisation idempotente
    Étant donné "Diallo" ayant 500 constats non envoyés dans la zone "Z-B2"
    Quand le terminal envoie le lot "L-7f3a" puis, faute d'accusé reçu, le renvoie avec la même clé
    Alors le serveur enregistre 500 constats une seule fois
    Et la seconde réponse est identique à la première

  Scénario: Constat déjà reçu dans un autre lot
    Étant donné le constat "c-001" déjà accepté
    Quand un nouveau lot contenant "c-001" et 10 autres constats est envoyé
    Alors "c-001" est acquitté « déjà reçu » et les 10 autres sont acceptés

  Scénario: Même bien scanné dans deux zones
    Étant donné deux équipes travaillant hors connexion
    Quand le bien "ENT01-PORT-2026-000042" est scanné dans la zone "Z-B1" et dans la zone "Z-B2" puis synchronisé
    Alors un conflit est présenté au chef d'équipe
    Et aucun des deux constats n'est retenu tant que le conflit n'est pas arbitré

  Scénario: Arbitrage en doublon d'étiquette
    Étant donné le conflit précédent, avec deux photos montrant deux ordinateurs différents
    Quand "Sangaré" arbitre « doublon d'étiquette » avec la justification "Deux machines portent la même étiquette"
    Alors les deux constats sont conservés
    Et un écart « doublon d'étiquette » sera produit au rapprochement

  Scénario: L'arbitre est l'auteur d'un des constats
    Étant donné un conflit dont l'un des constats a été saisi par "Sangaré"
    Quand "Sangaré" tente de l'arbitrer
    Alors l'arbitrage est refusé avec le code "SEPARATION_DES_TACHES"
    Et le conflit est proposé au gestionnaire de la campagne

  Scénario: Constat reçu après validation de la zone
    Étant donné la zone "Z-B2" validée
    Quand un terminal synchronise un constat de "Z-B2"
    Alors le constat est rejeté avec le code "ZONE_VALIDEE"
    Et le chef d'équipe est notifié pour une éventuelle réouverture

  Scénario: Comptages discordants
    Étant donné la zone "Z-B1" en double comptage
    Quand le 1er comptage trouve 48 biens et le 2e en trouve 47
    Alors la zone ne peut pas être validée tant que l'écart n'est pas arbitré

  Scénario: Recomptage ciblé concordant
    Étant donné une discordance sur le bien "ENT01-CHAIS-2024-000120" (trouvé au comptage 1, non trouvé au comptage 2)
    Quand "Sangaré" demande un recomptage ciblé confié à "Koffi", qui n'a participé à aucun comptage
    Et que "Koffi" trouve le bien dans le local du comptage 1
    Alors le résultat du comptage 1 est retenu automatiquement pour ce bien

  Scénario: Clôture du comptage avec des constats non envoyés
    Étant donné "Diallo" ayant 3 constats en attente d'envoi
    Quand il demande la clôture du comptage de la zone
    Alors la clôture est refusée avec le message « Synchronisez vos 3 constats avant de clôturer »

  Scénario: Validation de la zone
    Étant donné la zone "Z-B1" sans conflit ouvert, comptages clos, discordances arbitrées
    Quand "Sangaré" valide la zone
    Alors la zone passe "Validée"
    Et elle est purgée des terminaux après la synchronisation de leurs constats

  Scénario: Fin du comptage de la campagne
    Étant donné toutes les zones de "INV-2026-01" validées sauf "Z-B3" retirée du périmètre par "Traoré"
    Quand "Sangaré" valide la dernière zone
    Alors la campagne passe "Comptage terminé" et le rapprochement est lancé
```

### Interface
- **Mobile — écran 9 « Clôture de zone et synchronisation »** : compteurs (constats envoyés, en attente, rejetés, en conflit ; photos en attente), bouton « Synchroniser », journal de synchronisation (sort de chaque lot), bouton « Clôturer mon comptage » actif quand la file est vide ; pour le chef d'équipe, vue « Mon équipe » (dernière synchronisation de chaque terminal, en ligne seulement).
- **Web (ordinateur, tablette) — « Arbitrages »** : liste des conflits et discordances par zone ; vue côte à côte des constats (photos, local, état, GPS sur un plan simple, inventoriste, heures, écart d'horloge signalé) ; boutons de décision ; décisions en masse pour des discordances de même nature (RG-T09).
- **Web — « Comparaison des comptages »** : tableau par bien (comptage 1 / comptage 2 / concordance), filtres « discordants seulement », compteur « concordance : 412 / 420 » ; bouton « Valider la zone » avec la liste des points bloquants.
- États spécifiques : synchronisation interrompue → reprise automatique au lot suivant ; photo non reçue au-delà de 24 h après son constat → alerte au chef d'équipe.
- Comportement mobile : la synchronisation tourne en arrière-plan dès qu'un réseau est disponible (Wi-Fi ou données selon le réglage « Photos en Wi-Fi seulement ») ; l'inventoriste peut continuer à scanner pendant l'envoi.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Synchroniser ses constats, clôturer son comptage | `AGENT_INVENTAIRE`, `SUPERVISEUR_INVENTAIRE` | Zones de ses équipes |
| Arbitrer, demander un recomptage, valider, rouvrir une zone | `SUPERVISEUR_INVENTAIRE` (≠ auteur des constats en cause) ; `GESTIONNAIRE_PATRIMOINE` en suppléance | Zones de ses équipes / campagnes du périmètre |
| Demander le retrait d'une zone ou d'un local du périmètre | `SUPERVISEUR_INVENTAIRE`, `GESTIONNAIRE_PATRIMOINE` | Campagnes du périmètre |
| Approuver le retrait | `DIRECTEUR_PATRIMOINE` (≠ demandeur) | Entités du périmètre |

### Impacts
- Données : `constat` (statut : retenu, en conflit, écarté, fusionné), `lot_synchronisation` (clé, terminal, réponse mémorisée), `conflit_synchronisation`, `comparaison_comptage`, `arbitrage`, `retrait_perimetre`.
- API : `POST /zones-inventaire/{id}/constats:synchroniser` (`Idempotency-Key` = identifiant de lot ; corps : constats, fiches provisoires, locaux inaccessibles ; réponse `200` avec sort par élément), `PUT /constats/{constatId}/photos/{photoId}` (idempotent), `POST /zones-inventaire/{id}/cloture-comptage`, `GET /campagnes-inventaire/{id}/conflits`, `POST /conflits-synchronisation/{id}/arbitrage`, `GET /zones-inventaire/{id}/comparaison-comptages`, `POST /zones-inventaire/{id}/arbitrages` (discordances, en masse), `POST /zones-inventaire/{id}/validation|reouverture|retrait`.
- Comptabilité : aucun.
- Notifications : nouveau conflit (application) au chef d'équipe ; constat rejeté sur zone validée ; demande de retrait au directeur du patrimoine (tâche) ; « Comptage terminé » au gestionnaire.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (RG-INV-03, RG-INV-04, D-07 ; typologie des conflits, recomptage ciblé et retrait du périmètre décidés par la MOE)
- [x] Maquette non nécessaire (écrans décrits)
- [x] Dépendances identifiées : US-072, US-073, US-074, US-077, US-091 (tâche de retrait)

---

## US-076 — Suivre l'avancement en temps réel

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-INV-07 (F-INV-03), EF-PIL-02 (indicateurs d'inventaire) |
| Module | inventaire |
| Priorité | Should (lot 1) |
| Lot | L1 (carte géographique des zones en L2 avec EF-IMMO-02) |

### Récit
**En tant que** gestionnaire patrimoine (Kouassi), directeur du patrimoine (Traoré) ou chef d'équipe (Sangaré),
**je veux** voir en continu la couverture par site, zone et équipe, le rythme de scan et les anomalies remontées,
**afin de** réaffecter les équipes, relancer les terminaux muets et tenir le calendrier de la campagne.

### Règles de gestion appliquées
- F-INV-03 : taux de couverture par site, zone et équipe ; biens scannés par heure ; anomalies remontées ; carte des zones.
- RG-T01 : chaque utilisateur ne voit que les campagnes et zones de son périmètre ; un chef d'équipe voit ses équipes.
- Règles de l'écran (décisions MOE) :
  - « temps réel » = à la dernière synchronisation : l'écran se rafraîchit toutes les 30 secondes et affiche l'heure de la dernière synchronisation de chaque terminal ;
  - taux de couverture = biens attendus constatés (constats retenus ou en conflit) ÷ biens attendus, hors zones retirées ;
  - biens scannés par heure = constats par tranche horaire (heure du terminal), par équipe ;
  - anomalies : biens déplacés, codes inconnus, fiches provisoires, doublons d'étiquette, conflits ouverts, discordances de comptage, locaux inaccessibles, terminaux non synchronisés depuis plus de 24 h (seuil paramétrable), écarts d'horloge ;
  - la « carte des zones » est en L1 une grille des zones par site et bâtiment colorée selon l'avancement ; le fond de carte géographique arrive en L2 (EF-IMMO-02) ;
  - vue « toutes mes entités » : campagnes de plusieurs sociétés côte à côte (Q-70) ;
  - aucune valeur financière n'est affichée pendant le comptage.

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Suivi de l'avancement d'une campagne

  Contexte:
    Étant donné la campagne "INV-2026-01" en cours, zones "Z-B1" (420 attendus) et "Z-B2" (380 attendus)

  Scénario: Taux de couverture par zone
    Étant donné 210 biens attendus de "Z-B1" et 380 de "Z-B2" constatés et synchronisés
    Quand "Kouassi" ouvre le suivi de la campagne
    Alors la couverture de "Z-B1" est 50 %, celle de "Z-B2" 100 % et celle du site "SIEGE" 73,8 %

  Scénario: Rafraîchissement après synchronisation
    Étant donné le suivi ouvert par "Traoré"
    Quand l'équipe de "Diallo" synchronise 60 nouveaux constats de "Z-B1"
    Alors au plus 30 secondes plus tard, la couverture de "Z-B1" affiche 64,3 %

  Scénario: Terminal muet
    Étant donné le terminal de "Diallo" non synchronisé depuis 26 heures
    Quand "Sangaré" ouvre le suivi de son équipe
    Alors l'anomalie « Terminal de Diallo non synchronisé depuis 26 h » est affichée

  Scénario: Widget cliquable
    Quand "Kouassi" clique sur l'indicateur « 14 codes inconnus »
    Alors la liste des 14 constats correspondants s'ouvre avec leurs photos et leurs locaux

  Scénario: Chef d'équipe limité à ses équipes
    Étant donné "Sangaré" chef de l'équipe de la zone "Z-B1" seulement
    Quand il ouvre le suivi de "INV-2026-01"
    Alors il voit le détail de "Z-B1" et seulement les totaux de la campagne

  Scénario: Rythme de scan
    Quand "Traoré" affiche « Biens scannés par heure » pour le 03/12/2026
    Alors un histogramme par tranche horaire et par équipe est affiché
```

### Interface
- Écran « Suivi de campagne » : bandeau (statut, jours restants, couverture globale, constats du jour) ; tableau par site → zone → équipe (attendus, constatés, couverture, conflits, discordances, dernière synchronisation) ; histogramme « biens scannés par heure » ; panneau « Anomalies » (compteurs cliquables) ; grille des zones colorée (0–49 % rouge, 50–89 % orange, ≥ 90 % vert, validée bleu, avec motif et texte pour l'accessibilité).
- Export PDF de l'écran (situation à l'heure de l'export).
- États spécifiques : campagne « Ouverte » sans constat → « Aucun constat synchronisé pour l'instant » ; campagne clôturée → suivi figé à la fin du comptage.
- Mobile : sur smartphone et tablette, version simplifiée (couverture par zone, anomalies) dans le navigateur ; dans l'application d'inventaire, le chef d'équipe voit en ligne l'avancement de ses zones (« Mon équipe »).

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Consulter le suivi | `GESTIONNAIRE_PATRIMOINE`, `DIRECTEUR_PATRIMOINE`, `DIRECTEUR_FINANCIER`, `DIRECTION`, `AUDITEUR` ; `SUPERVISEUR_INVENTAIRE` (détail de ses équipes) | Entités du périmètre |
| Exporter | Mêmes rôles | Idem |

### Impacts
- Données : lecture (`constat`, `zone_inventaire`, `terminal`, `conflit_synchronisation`) ; vue d'avancement agrégée mise à jour à chaque lot synchronisé.
- API : `GET /campagnes-inventaire/{id}/avancement?niveau=site|zone|equipe`, `GET /campagnes-inventaire/{id}/avancement/rythme?date=`, `GET /campagnes-inventaire/{id}/anomalies?type=`, `GET /campagnes-inventaire/{id}/avancement/export?format=pdf`.
- Comptabilité : aucun.
- Notifications : alerte « terminal non synchronisé depuis plus de 24 h » au chef d'équipe (application).

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (CDC F-INV-03 ; définition des indicateurs et du rafraîchissement décidée par la MOE)
- [x] Maquette non nécessaire
- [x] Dépendances identifiées : US-075 (constats synchronisés), US-100 (widget « avancement de l'inventaire » du tableau de bord patrimoine)

---

## US-077 — Rapprocher théorique et physique

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-INV-04 (F-INV-04) |
| Module | inventaire |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant que** système, à la demande du gestionnaire patrimoine (Kouassi),
**je veux** comparer la photographie théorique aux constats retenus et qualifier chaque bien,
**afin de** produire la liste exhaustive des écarts, valorisés, à justifier et à traiter.

### Règles de gestion appliquées
- RG-INV-01 : la base de comparaison est la photographie figée à l'ouverture.
- F-INV-04 : résultats conforme, déplacé, changement d'état, manquant, excédentaire, doublon d'étiquette (`resultatRapprochement`), avec le traitement proposé du CDC.
- Q-35 : un bien en stock manquant ne change pas de statut ; son écart est justifié.
- Règles du traitement (décisions MOE) :
  - le rapprochement est lancé automatiquement au statut Comptage terminé ; il peut être relancé tant qu'aucun lot de régularisation n'est soumis (le précédent résultat est remplacé et tracé) ;
  - seuls les **constats retenus** (après arbitrages) sont pris en compte ; les zones et locaux retirés du périmètre sont exclus et leurs biens sont classés « non inventoriés » (information, sans écart) ;
  - qualification d'un bien **attendu** : trouvé dans son local théorique → *conforme* ; trouvé dans un autre local → *déplacé* ; état constaté différent de l'état théorique → *changement d'état* ; non trouvé → *manquant* ; un bien peut cumuler *déplacé* et *changement d'état* (deux écarts) ;
  - constat sur un bien **non attendu** : bien de l'entité hors photographie ou en transit → *déplacé* (localisation théorique hors campagne) ; bien `MANQUANT` dans la photographie → *déplacé* ou *conforme* avec la mention « bien retrouvé » ; fiche provisoire ou identifiant inconnu → *excédentaire* ; code d'un bien `SORTI` → *excédentaire* avec la mention « bien sorti retrouvé » ; code d'un bien d'une autre société du groupe → *excédentaire* avec la mention « étiquette d'une autre société » (sans révéler d'information de cette société, RG-T01) ;
  - deux biens physiques sous une même étiquette (arbitrage ou constat de doublon) → *doublon d'étiquette* ;
  - un bien entré dans le périmètre **après** l'ouverture (nouvelle réception, ou mouvement validé en mode signaler) et constaté là où il est désormais attendu → constat **informatif**, sans écart ; un bien de la photographie déplacé par un mouvement validé en mode signaler et trouvé à sa nouvelle place → *déplacé* avec la mention « déjà régularisé par <n° de pièce> » ;
  - **appariements suggérés** : une fiche provisoire dont le n° de série correspond à un bien *manquant* de la même catégorie est proposée comme « étiquette perdue » (jamais appliquée automatiquement) ;
  - valorisation : chaque écart porte la valeur de référence figée dans la photographie (§0.3) ; *excédentaire* : « à estimer » ;
  - traitement asynchrone ; objectif : moins de 15 minutes pour 500 000 biens.

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Rapprochement théorique / physique

  Contexte:
    Étant donné la campagne "INV-2026-01" au statut "Comptage terminé"

  Plan du scénario: Qualification d'un bien attendu
    Étant donné le bien <bien> attendu dans le local "B2-104" avec l'état "Bon"
    Et un constat retenu <constat>
    Quand le rapprochement est exécuté
    Alors le résultat du bien est <résultat>

    Exemples:
      | bien                     | constat                                | résultat                          |
      | "ENT01-PORT-2026-000042" | dans "B2-104", état "Bon"              | conforme                          |
      | "ENT01-PORT-2026-000043" | dans "B1-010", état "Bon"              | déplacé                           |
      | "ENT01-PORT-2026-000044" | dans "B2-104", état "Hors service"     | changement d'état                 |
      | "ENT01-PORT-2026-000045" | dans "B1-010", état "Mauvais"          | déplacé et changement d'état      |
      | "ENT01-PORT-2026-000046" | aucun                                  | manquant                          |

  Scénario: Fiche provisoire excédentaire
    Étant donné la fiche provisoire "PROV-ENT01-T014-000001" retenue dans "B2-104"
    Quand le rapprochement est exécuté
    Alors un écart « excédentaire » de valeur « à estimer » est créé pour cette fiche

  Scénario: Bien manquant valorisé
    Étant donné le bien "ENT01-PORT-2026-000046" de valeur de référence 433 334 XOF (valeur de test) dans la photographie
    Quand le rapprochement le qualifie « manquant »
    Alors l'écart porte la valeur 433 334 XOF

  Scénario: Bien en stock manquant
    Étant donné le bien "ENT01-PORT-2026-000047" au statut "En stock" dans la photographie, non constaté
    Quand le rapprochement est exécuté
    Alors un écart « manquant » est créé avec la mention « bien en stock : pas de changement de statut (Q-35) »

  Scénario: Mouvement signalé pendant la campagne
    Étant donné une campagne en mode "signaler les mouvements"
    Et le bien attendu en "B2-104" transféré en "B1-010" par "BTR-ENT01-2026-000040" validé après l'ouverture
    Quand le bien est constaté en "B1-010" et que le rapprochement est exécuté
    Alors le résultat est « déplacé » avec la mention « déjà régularisé par BTR-ENT01-2026-000040 »

  Scénario: Bien manquant antérieur retrouvé
    Étant donné le bien "ENT01-PORT-2025-000099" au statut "Manquant" dans la photographie
    Quand il est constaté en "B2-104" et que le rapprochement est exécuté
    Alors le résultat porte la mention « bien retrouvé »

  Scénario: Doublon d'étiquette
    Étant donné un arbitrage « doublon d'étiquette » sur "ENT01-PORT-2026-000042"
    Quand le rapprochement est exécuté
    Alors un écart « doublon d'étiquette » est créé avec les deux constats

  Scénario: Appariement suggéré
    Étant donné le bien manquant "ENT01-PORT-2026-000050" de n° de série "5CG9999ABC"
    Et une fiche provisoire excédentaire de même catégorie et de n° de série "5CG9999ABC"
    Quand le rapprochement est exécuté
    Alors les deux écarts portent la suggestion « étiquette perdue probable »
    Et aucun des deux n'est clos automatiquement

  Scénario: Zone retirée du périmètre
    Étant donné la zone "Z-B3" retirée du périmètre par "Traoré" avec le motif "Bâtiment en travaux"
    Quand le rapprochement est exécuté
    Alors les biens de "Z-B3" sont classés « non inventoriés » sans écart

  Scénario: Relance interdite après soumission d'un lot
    Étant donné un lot de régularisation soumis pour la campagne
    Quand "Kouassi" relance le rapprochement
    Alors la relance est refusée avec le code "CAMPAGNE_STATUT_INCOMPATIBLE"
```

### Interface
- Écran « Résultats du rapprochement » : synthèse par résultat (nombre, valeur de référence cumulée) et par site ; taux de concordance (conformes ÷ attendus inventoriés) et écart en valeur (Σ valeurs des manquants ÷ valeur de référence totale des attendus, indicateur OBJ-02) ; liste détaillée filtrable (résultat, site, zone, catégorie, valeur, mention) avec photos et constats.
- États spécifiques : rapprochement en cours → progression ; échec → message, campagne maintenue « Comptage terminé », bouton « Relancer ».
- Mobile : consultation des résultats sur tablette ; sans objet dans l'application d'inventaire.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Relancer le rapprochement | `GESTIONNAIRE_PATRIMOINE` | Campagnes du périmètre |
| Consulter les résultats | Rôles de consultation (§0.5) | Entités du périmètre |

### Impacts
- Données : `resultat_rapprochement` (bien ou fiche provisoire, résultat, mentions, constats retenus), `ecart_inventaire` (une ligne par écart, valeur de référence, statut de traitement), `appariement_suggere`.
- API : `POST /campagnes-inventaire/{id}/rapprochement` (`Idempotency-Key`) → `202` + `/taches-asynchrones/{id}` ; `GET /campagnes-inventaire/{id}/resultats?resultat=&siteId=` ; `GET /campagnes-inventaire/{id}/ecarts` ; événement `RapprochementTermine`.
- Comptabilité : aucun (lecture des valeurs figées).
- Notifications : « Rapprochement terminé » au gestionnaire et au directeur du patrimoine (application, e-mail).

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (CDC F-INV-04, RG-INV-01, Q-35 ; règles de qualification des cas limites décidées par la MOE)
- [x] Maquette non nécessaire
- [x] Dépendances identifiées : US-071 (photographie), US-075 (constats retenus), US-078

---

## US-078 — Traiter les écarts

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-INV-05 (F-INV-04 « traitement proposé », F-INV-05 « les régularisations validées génèrent mouvements et écritures »), F-WKF-01 (circuit « régularisation d'inventaire ») |
| Module | inventaire (effets appliqués par `patrimoine`, `mouvement`, `acquisition`, `sortie`) |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant que** gestionnaire patrimoine (Kouassi), avec l'approbation du directeur du patrimoine (Traoré),
**je veux** justifier chaque écart, choisir sa décision parmi les traitements prévus et soumettre ces décisions par lots au circuit de régularisation,
**afin que** chaque écart soit régularisé par la pièce adéquate dans le module concerné, qui produit à son tour les écritures.

### Règles de gestion appliquées
- RG-INV-05 : chaque écart reçoit justification et décision avant validation de la campagne.
- CDC §15 « Régularisation d'écarts » : gestionnaire C, directeur du patrimoine V, directeur financier V (valeur) (décision Q-73).
- T11 / T12 (`modele-domaine.md` §2.1) : manquant validé ⇒ `MANQUANT` et dossier de perte ; bien retrouvé ⇒ retour `EN_SERVICE`.
- Q-35, Q-71 : manquant sur un bien qui n'est pas `EN_SERVICE` ⇒ écart justifié sans changement de statut.
- Q-34 : pas de proposition de réforme d'un bien en stock.
- RG-T09 : décisions en masse avec aperçu, confirmation, rapport.
- RG-DRT-01 : l'auteur d'un lot ne l'approuve pas.
- Règles de traitement (décisions MOE, Q-72) :

  | Résultat | Décisions possibles | Effet après approbation du lot |
  |----------|---------------------|--------------------------------|
  | Déplacé | Régulariser la localisation ; Remis en place (le bien a été ramené à son local théorique) ; Déjà régularisé (mouvement postérieur) | `mouvement` crée un `BORDEREAU_TRANSFERT` de motif `REGULARISATION_INVENTAIRE`, **sans transit ni signature**, directement validé au titre du lot approuvé (numéro `BTR`, lien vers l'écart) ; type déduit (local, inter-services, inter-sites) ; même détenteur ; événement analytique si la structure change. Pour un bien d'une autre entité : pas de régularisation automatique, transfert inter-entités à initier (US-041) |
  | Changement d'état | Mettre à jour l'état ; Mettre à jour l'état et proposer à la réforme (bien `EN_SERVICE` uniquement, Q-34) | `patrimoine` met à jour l'état physique (champ descriptif, tracé) ; `sortie` crée une proposition de sortie en brouillon (US-080) |
  | Manquant | Déclarer manquant (bien `EN_SERVICE`) avec imputation éventuelle au détenteur ; Écart justifié sans changement de statut (autres statuts, Q-35 / Q-71) ; Retrouvé (constat complémentaire par scan) | `patrimoine` applique T11 (`ManquantConstate`) ; `sortie` ouvre un dossier de perte au statut Proposé (US-083), imputé à l'agent si demandé (RG-MVT-04) ; pour un bien `PROPOSE_REFORME` ou `REFORME`, le dossier de sortie en cours est informé ; pour « écart justifié », le bien reçoit la mention « non localisé à l'inventaire <code> » (sans effet de statut) |
  | Excédentaire | Régularisation d'entrée ; Étiquette perdue (rattacher à un bien existant) ; Bien d'un tiers (non inscrit à l'actif, justificatif) ; Bien sorti retrouvé (régularisation d'entrée d'un **nouveau** bien, lien vers l'ancien, RG-ADM-04) | `acquisition` crée un `PV_REGULARISATION` en brouillon prérempli depuis la fiche provisoire (US-022), à valoriser et valider (directeur du patrimoine puis directeur financier) ; « étiquette perdue » : les deux écarts appariés sont clos ensemble, l'étiquette est à réimprimer (US-023) et la localisation est régularisée si besoin |
  | Doublon d'étiquette | Ré-étiquetage : désigner le bien qui garde le code ; l'autre devient une fiche provisoire ou est rattaché à un bien existant | `patrimoine` marque l'étiquette « à remplacer » pour le bien concerné (US-023) ; l'autre bien suit le traitement « excédentaire » |
  | Bien retrouvé (mention) | Constater le retour | `patrimoine` applique T12 (`BienRetrouve`) si le dossier de perte n'est pas exécuté ; le dossier est annulé par `sortie` |

  - **Lot de régularisation** (`LRI`) : un ensemble de décisions justifiées, soumis au circuit « régularisation d'inventaire » (US-090 ; défaut : directeur du patrimoine ≠ auteur) ; numéro attribué à l'approbation ; le rejet ou le renvoi d'un lot remet ses écarts « à traiter » ;
  - la justification (texte) et le motif d'écart (référentiel, F-ADM-07) sont obligatoires pour toute décision ; un justificatif (plainte, attestation, photo) peut être joint (US-092) ;
  - « Poursuivre les recherches » est un état d'attente, pas une décision : il bloque la validation de la campagne ;
  - **statut d'un écart** : À traiter → Décision proposée → En validation (lot soumis) → Décidé → Clos (effet appliqué et, s'il y a lieu, pièce aval validée) ; si une pièce aval est rejetée dans son module (ex. valeur refusée par la DAF), l'écart revient « À traiter » avec le motif ;
  - l'écart « manquant » est **clos** dès que le statut `MANQUANT` est appliqué et le dossier de perte ouvert ; l'exécution de la sortie (T19) suit son propre cours dans le module sortie ;
  - les pièces aval créées depuis un écart sont exemptées de RG-INV-02 (§0.3).

### Champs (décision)

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Écart(s) | Liens | O | Même résultat pour une décision en masse |
| Décision | Liste | O | Selon le tableau ci-dessus et le statut du bien |
| Motif d'écart | Liste (référentiel) | O | Ex. « Déménagement non déclaré », « Vol présumé », « Bien personnel » |
| Justification | Texte (1 000) | O | |
| Imputation au détenteur | Booléen + agent | C | Manquant d'un bien en affectation individuelle |
| Pièce(s) justificative(s) | Documents | F | Obligatoire si le paramétrage du circuit l'exige (US-090) |
| Lot de régularisation | Lien | C | `LRI-…` à l'approbation |
| Pièce aval | Lien | C | Bordereau, pièce d'entrée, proposition ou dossier de sortie créé |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Traitement des écarts d'inventaire

  Contexte:
    Étant donné la campagne "INV-2026-01" au statut "Rapprochement" en mode "bloquer les mouvements"

  Scénario: Régularisation d'une localisation
    Étant donné l'écart « déplacé » du bien "ENT01-PORT-2026-000043" affecté à "Yao", attendu en "B2-104", trouvé en "B1-010"
    Quand "Kouassi" décide « Régulariser la localisation » avec la justification "Déménagement du bureau non déclaré"
    Et soumet le lot, approuvé par "Traoré"
    Alors le lot reçoit un numéro "LRI-ENT01-2026-…"
    Et un bordereau "BTR-ENT01-2026-…" de motif "REGULARISATION_INVENTAIRE" est créé validé, sans transit ni signature
    Et le bien est localisé en "B1-010", toujours affecté à "Yao"
    Et le bordereau n'est pas bloqué par la campagne en cours

  Scénario: Déclaration d'un bien en service manquant
    Étant donné l'écart « manquant » du bien "ENT01-PORT-2026-000046" au statut "En service", affecté à "Yao"
    Quand "Kouassi" décide « Déclarer manquant » avec imputation à "Yao" et la justification "Introuvable après recherches"
    Et que le lot est approuvé par "Traoré"
    Alors le bien passe "Manquant"
    Et un dossier de perte imputé à "Yao" est ouvert au statut "Proposé"
    Et l'écart est clos

  Scénario: Bien en stock manquant
    Étant donné l'écart « manquant » du bien "ENT01-PORT-2026-000047" au statut "En stock"
    Quand "Kouassi" consulte les décisions possibles
    Alors « Déclarer manquant » n'est pas proposée
    Et « Écart justifié sans changement de statut » est proposée
    Et après approbation, le bien reste "En stock" avec la mention « non localisé à l'inventaire INV-2026-01 »

  Scénario: Régularisation d'entrée d'un excédentaire
    Étant donné l'écart « excédentaire » de la fiche provisoire "PROV-ENT01-T014-000001"
    Quand "Kouassi" décide « Régularisation d'entrée » et que le lot est approuvé par "Traoré"
    Alors une pièce de régularisation est créée en brouillon, préremplie depuis la fiche provisoire
    Et elle est liée à l'écart d'origine
    Et l'écart reste « Décidé » jusqu'à la validation de cette pièce par "Traoré" puis "Bamba"

  Scénario: Valeur refusée par le directeur financier
    Étant donné la pièce de régularisation issue de l'écart précédent
    Quand "Bamba" la rejette avec le motif "Estimation non justifiée"
    Alors l'écart revient « À traiter » avec ce motif

  Scénario: Étiquette perdue
    Étant donné les écarts appariés « manquant » de "ENT01-PORT-2026-000050" et « excédentaire » de "PROV-ENT01-T014-000002"
    Quand "Kouassi" décide « Étiquette perdue » et que le lot est approuvé
    Alors les deux écarts sont clos ensemble
    Et l'étiquette de "ENT01-PORT-2026-000050" est marquée « à remplacer »

  Scénario: Proposition de réforme d'un bien en stock refusée
    Étant donné l'écart « changement d'état » d'un bien "En stock" constaté "Hors service"
    Quand "Kouassi" consulte les décisions possibles
    Alors seule « Mettre à jour l'état » est proposée

  Scénario: Décisions en masse
    Étant donné 25 écarts « déplacé » du bâtiment "B1" dont 2 portent sur des biens d'une autre entité
    Quand "Kouassi" applique « Régulariser la localisation » aux 25 écarts
    Alors un aperçu signale les 2 écarts non éligibles avec leur motif
    Et après confirmation, 23 décisions sont proposées et le rapport indique 2 rejets

  Scénario: L'auteur du lot ne l'approuve pas
    Étant donné un lot de régularisation soumis par "Traoré"
    Quand "Traoré" tente de l'approuver
    Alors l'approbation est refusée avec le code "SEPARATION_DES_TACHES"

  Scénario: Justification absente
    Quand "Kouassi" propose une décision sans justification
    Alors l'enregistrement est refusé avec le message « La justification est obligatoire (RG-INV-05) »

  Scénario: Bien retrouvé
    Étant donné le bien "ENT01-PORT-2025-000099" au statut "Manquant" retrouvé pendant la campagne, dossier de perte non exécuté
    Quand "Kouassi" décide « Constater le retour » et que le lot est approuvé
    Alors le bien repasse "En service"
    Et son dossier de perte est annulé
```

### Interface
- Écran « Écarts » : onglets par résultat avec compteurs (à traiter, en validation, décidés, clos) ; liste filtrable (site, zone, catégorie, valeur, mention, appariement) ; panneau de détail (photographie théorique, constats et photos, historique du bien, suggestions) ; sélection multiple et barre « Décider » (décisions compatibles seulement) ; panier de décisions « Lot en préparation » avec bouton « Soumettre le lot ».
- Fiche du lot `LRI` : décisions, circuit, PDF (liste des décisions et justifications), pièces aval créées avec leur statut.
- Indicateur de blocage : « 37 écarts sans décision — la campagne ne peut pas être validée ».
- États spécifiques : décision indisponible pour le statut du bien → grisée avec son motif (ex. « Q-34 : un bien en stock ne peut pas être proposé à la réforme ») ; pièce aval en échec de création → écart signalé « Effet non appliqué » avec bouton « Réessayer » (consommateur idempotent).
- Mobile : consultation sur tablette ; aucune décision sur smartphone (§0.1).

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Proposer des décisions, constituer et soumettre un lot | `GESTIONNAIRE_PATRIMOINE` | Campagnes du périmètre |
| Pré-qualifier (justification, motif) sans soumettre | `SUPERVISEUR_INVENTAIRE` | Écarts de ses zones |
| Approuver, rejeter, renvoyer un lot | `DIRECTEUR_PATRIMOINE` (≠ auteur), selon le circuit (US-090) | Entités du périmètre, seuil de montant (Q-32) |
| Valider la valeur des pièces aval | `DIRECTEUR_FINANCIER` (US-022, US-083) | Entités du périmètre |

### Impacts
- Données : `ecart_inventaire` (décision, motif, justification, statut, pièce aval), `lot_regularisation` (`LRI`, statut, instance de circuit), lien `ecartInventaireId` dans `piece_mouvement`, `piece_entree`, `dossier_sortie` ; mention « non localisé » sur `bien`.
- API : `GET /campagnes-inventaire/{id}/ecarts?resultat=&statut=`, `POST /ecarts-inventaire/{id}/decision` (`If-Match`), `POST /ecarts-inventaire/decisions` (en masse, aperçu puis confirmation), `POST /campagnes-inventaire/{id}/lots-regularisation` (`Idempotency-Key`), `POST /lots-regularisation/{id}/soumission` ; approbation par `/taches/{id}/approbation|rejet|renvoi` (US-091) ; événements `EcartRegularise` (une décision approuvée), `ManquantConstate`, `BienRetrouve` ; pièces aval accessibles par `/pieces-mouvement/{id}`, `/pieces-entree/{id}`.
- Comptabilité : aucune écriture dans ce module ; écritures produites par les pièces aval — `ENTREE_REGULARISATION` (US-022, US-056), sortie pour perte ou vol (US-082 / US-083), événement analytique des bordereaux de régularisation entre structures (`module-mouvement.md` §0.6) ; amortissement du bien manquant jusqu'à la date de sortie (Q-39).
- Notifications : tâche d'approbation du lot (directeur du patrimoine) ; approbation / rejet au gestionnaire ; dossier de perte imputé : information du détenteur et transmission RH / finances (US-083) ; rejet d'une pièce aval au gestionnaire.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (CDC F-INV-04, F-INV-05, RG-INV-05, T11, T12, Q-34, Q-35 ; catalogue des décisions, lot `LRI` et pièce de régularisation de localisation décidés par la MOE — Q-71, Q-72, Q-73 ; Q-71 à confirmer par la MOA avant recette)
- [x] Maquette non nécessaire (écran décrit)
- [x] Dépendances identifiées : US-022 (`PV_REGULARISATION`), US-023 (réimpression), US-041 (bordereau, motif `REGULARISATION_INVENTAIRE` à ajouter au référentiel des motifs, US-016), US-080 (proposition de sortie), US-083 (dossier de perte), US-090 / US-091 (circuit « régularisation d'inventaire »), US-092

---

## US-079 — Valider la campagne, signer le PV et le registre, clôturer

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-INV-06 (F-INV-05), EF-PIL-06 (état E09), EF-WKF-03 / EF-WKF-04 (signature, PDF numéroté avec QR) |
| Module | inventaire |
| Priorité | Must |
| Lot | L1 (signature simple et manuscrite sur tablette ; avancée en L2, Q-18) |

### Récit
**En tant que** directeur du patrimoine (Traoré), puis membre de la commission d'inventaire,
**je veux** valider la campagne quand tous les écarts sont traités, puis faire signer le PV d'inventaire, l'état des écarts valorisés et le registre par la commission,
**afin que** la campagne soit close par des documents probants, numérotés et vérifiables, et que le patrimoine soit certifié à la date de l'inventaire.

### Règles de gestion appliquées
- RG-INV-05 : validation impossible tant qu'un écart n'a pas de décision (`ECARTS_SANS_DECISION`).
- F-INV-05 : PV d'inventaire par site et général, état des écarts valorisés, liste des biens manquants, registre d'inventaire signé par la commission.
- RG-T04, RG-T07 : documents numérotés sans trou, verrouillés après validation.
- RG-DRT-01 : le valideur de la campagne n'en est pas le créateur.
- Q-18 : signature simple ou manuscrite sur tablette.
- Règles de l'écran (décisions MOE) :
  - préconditions de validation : tous les écarts « Clos » (aucun « à traiter », « en validation » ou « décidé » en attente d'une pièce aval) ;
  - la validation fige les résultats et génère, dans la même transaction de numérotation : un **PV d'inventaire par site** et un **PV général** (`PVI`), l'**état des écarts valorisés** (E09) avec la liste des biens manquants, et le **registre d'inventaire** (`RIN` : tous les biens constatés, par local, avec résultat et décision) ; les zones et locaux retirés du périmètre y figurent avec leur motif ;
  - le blocage RG-INV-02 est levé à la validation (Q-76) ;
  - chaque membre de la commission reçoit une tâche de signature (US-094) portant sur le PV général et le registre ; il signe **avec ou sans réserves** (texte reproduit dans la version signée) ; un refus pur n'est pas prévu : le désaccord s'exprime par des réserves ;
  - un membre indisponible peut être remplacé par le directeur du patrimoine avant sa signature (tracé, nouvelle tâche) ;
  - à la dernière signature, la campagne passe « Clôturée » ; la version signée des documents (avec la page des signatures et le QR d'authenticité) est versée en GED, conservation 10 ans (Q-26) ;
  - une campagne validée n'est jamais modifiée ni annulée ; toute erreur découverte ensuite se corrige par une pièce de régularisation hors campagne ou une nouvelle campagne.

### Champs

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Date de validation, valideur | | C | `DIRECTEUR_PATRIMOINE` ≠ créateur |
| Synthèse | | C | Attendus, inventoriés, conformes, écarts par résultat et en valeur, non inventoriés |
| PV par site, PV général | Documents | C | `PVI-…` |
| État des écarts valorisés (E09), liste des manquants | Document | C | Valeurs de référence (§0.3) |
| Registre d'inventaire | Document | C | `RIN-…` |
| Signatures : membre, date, mode, réserves | | C | Une par membre de la commission |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Validation, signature et clôture de la campagne

  Contexte:
    Étant donné la campagne "INV-2026-01" créée par "Kouassi", au statut "Rapprochement"
    Et la commission composée de "Traoré" (président), "Bamba" et "Coulibaly"

  Scénario: Validation bloquée par un écart non traité
    Étant donné un bien "Manquant" sans décision
    Quand "Traoré" demande la validation
    Alors elle est refusée avec le code "ECARTS_SANS_DECISION"
    Et la liste des écarts sans décision est affichée

  Scénario: Validation bloquée par une pièce aval en attente
    Étant donné un écart « excédentaire » décidé dont la pièce de régularisation n'est pas encore validée
    Quand "Traoré" demande la validation
    Alors elle est refusée avec la liste des pièces en attente

  Scénario: Validation de la campagne
    Étant donné tous les écarts clos
    Quand "Traoré" valide la campagne
    Alors la campagne passe "Validée"
    Et un PV par site et un PV général "PVI-ENT01-2026-…", l'état des écarts valorisés et le registre "RIN-ENT01-2026-…" sont générés
    Et les mouvements des biens du périmètre ne sont plus bloqués
    Et chaque membre de la commission reçoit une tâche de signature

  Scénario: Le créateur ne valide pas
    Quand "Kouassi" tente de valider la campagne "INV-2026-01"
    Alors la validation est refusée avec le code "SEPARATION_DES_TACHES"

  Scénario: Signature avec réserves
    Étant donné la campagne validée
    Quand "Bamba" signe le PV général avec la réserve "Écart de valeur à analyser sur le bâtiment B1"
    Alors la signature est enregistrée avec l'horodatage serveur, l'empreinte du document et la réserve
    Et la réserve figurera dans la version signée

  Scénario: Signature manuscrite sur tablette
    Quand "Coulibaly" signe sur la tablette de "Kouassi"
    Alors la signature manuscrite est enregistrée avec le nom du signataire, l'opérateur "Kouassi" et l'horodatage serveur

  Scénario: Clôture à la dernière signature
    Étant donné "Traoré" et "Bamba" ayant signé
    Quand "Coulibaly" signe
    Alors la campagne passe "Clôturée"
    Et la version signée du PV et du registre est versée en GED avec son QR de vérification
    Et le gestionnaire et le directeur du patrimoine sont notifiés

  Scénario: Remplacement d'un membre indisponible
    Étant donné "Coulibaly" n'ayant pas signé
    Quand "Traoré" remplace "Coulibaly" par "N'Guessan" avec le motif "Congé de longue durée"
    Alors la tâche de "Coulibaly" est annulée et une tâche de signature est créée pour "N'Guessan"
    Et le remplacement est tracé et mentionné dans la version signée

  Scénario: Vérification d'un PV
    Quand un auditeur scanne le QR du PV général "PVI-ENT01-2026-000003"
    Alors la page de vérification confirme le numéro, l'entité, la date, le statut « signé » et l'empreinte

  Scénario: Campagne validée non modifiable
    Étant donné la campagne "INV-2026-01" validée
    Quand "Kouassi" tente de modifier une décision d'écart
    Alors la modification est refusée avec le code "CAMPAGNE_STATUT_INCOMPATIBLE"
```

### Interface
- Écran de la campagne, onglet « Validation » : liste de contrôle (écarts par statut, pièces aval en attente), synthèse chiffrée, aperçu des documents avant validation (filigrane « Projet »), bouton « Valider la campagne ».
- Onglet « Documents » : PV par site, PV général, E09, registre ; état des signatures par membre (signé, avec réserves, en attente depuis…) ; actions « Relancer », « Remplacer un membre », « Faire signer sur tablette ».
- États spécifiques : génération des documents en cours (asynchrone pour les grandes campagnes) ; échec de génération → campagne maintenue « Rapprochement », message et « Réessayer ».
- Mobile : signature d'un membre sur le portail web (smartphone ou tablette) ou manuscrite sur la tablette du gestionnaire ; consultation des documents sur smartphone.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Valider la campagne, remplacer un membre | `DIRECTEUR_PATRIMOINE` (≠ créateur) | Entités du périmètre |
| Signer (avec ou sans réserves) | `MEMBRE_COMMISSION` désigné | Sa campagne |
| Recueillir une signature sur tablette | `GESTIONNAIRE_PATRIMOINE` | Campagnes du périmètre |
| Consulter, télécharger les documents | Rôles de consultation (§0.5) | Entités du périmètre |

### Impacts
- Données : `campagne_inventaire` (statut, dates de validation et de clôture), `document` (PV, E09, registre, versions signées), `signature_simple` / `signature_manuscrite` (membre, empreinte, réserves), remplacements de membres.
- API : `POST /campagnes-inventaire/{id}/validation` (`If-Match`, `Idempotency-Key`) → `202` + `/taches-asynchrones/{id}` pour la génération des documents ; `GET /campagnes-inventaire/{id}/documents` ; signature par `POST /taches/{id}/signature` (US-094) ; `POST /campagnes-inventaire/{id}/commission/remplacements` ; `GET /rapports/E09?campagneId=&format=pdf` ; `GET /verification/{jeton}` ; événements `CampagneValidee`, `CampagneCloturee` (abonnement webhook en L2, CDC §17).
- Comptabilité : aucune écriture ; l'état E09 reprend les valeurs de référence figées ; les écritures sont celles des pièces aval déjà validées (§0.8).
- Notifications : tâches de signature aux membres (application, e-mail) ; relance selon le délai d'étape (US-090) ; « Campagne clôturée » au gestionnaire, au directeur du patrimoine et au directeur financier.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées (CDC F-INV-05, RG-INV-05, RG-T04, RG-T07, Q-18 ; documents produits, réserves, levée du blocage Q-76 décidés par la MOE)
- [x] Maquette non nécessaire ; modèles de PV et de registre à paramétrer (US-093)
- [x] Dépendances identifiées : US-078, US-092 (GED), US-093 (modèles `PVI`, `RIN`, E09), US-094 (signature), US-101 (E09)

---

## Synthèse de l'état de préparation

| Story | État | Motif |
|-------|------|-------|
| US-070 | **Prête** | — |
| US-071 | **Prête** | — |
| US-072 | **Prête** | Durée hors ligne (Q-75) à confirmer par le RSSI avant recette, sans effet sur la conception |
| US-073 | **Prête** | Mesure des 10 s à faire sur les terminaux retenus (ENF-MAT-01) |
| US-074 | **Prête** | Modèle d'imprimante Bluetooth à retenir (non bloquant pour la logique) |
| US-075 | **Prête** | — |
| US-076 | **Prête** | — |
| US-077 | **Prête** | — |
| US-078 | **Prête** | Q-71 à confirmer par la MOA avant recette (décision MOE appliquée) |
| US-079 | **Prête** | — |

## Questions issues du module Inventaire

Numérotation réservée Q-70 à Q-79 (les questions Q-77 à Q-79 sont posées dans
`module-workflow-documents.md` et `module-reporting.md`). Chaque décision MOE est applicable
pour la conception ; la colonne « À confirmer par » indique si une confirmation est due
avant la recette.

| ID | Question | Décision MOE | À confirmer par |
|----|----------|--------------|-----------------|
| Q-70 | Le CDC (F-INV-01) cite « entités » dans le périmètre d'une campagne. Une campagne peut-elle couvrir plusieurs sociétés, alors que toute donnée appartient à une seule entité (RG-T01) ? | Une campagne = une entité ; un inventaire de groupe = campagnes parallèles suivies ensemble (vue « toutes mes entités ») | — |
| Q-71 | Le modèle ne prévoit le passage `MANQUANT` que depuis `EN_SERVICE` (T11). Que faire d'un manquant au statut `EN_STOCK` (Q-35), `RECEPTIONNE`, `PROPOSE_REFORME`, `REFORME` (et `EN_PRET` / `EN_MAINTENANCE` en L2) ? Conséquence : un bien en stock réellement perdu ne peut jamais sortir de l'actif | Généralisation de Q-35 : écart justifié sans changement de statut, mention « non localisé à l'inventaire » sur le bien ; pour `PROPOSE_REFORME` / `REFORME`, information du dossier de sortie en cours. La MOE recommande d'ajouter une transition `EN_STOCK` → `MANQUANT` au modèle du domaine | MOA |
| Q-72 | Le traitement « transfert de régularisation » d'un bien déplacé (F-INV-04) n'est décrit ni dans `module-mouvement.md` ni dans RG-INV-02 (qui bloquerait ce transfert pendant la campagne) | `BORDEREAU_TRANSFERT` de motif `REGULARISATION_INVENTAIRE`, sans transit ni signature, créé validé au titre du lot `LRI` approuvé ; exempté de RG-INV-02 ; même détenteur ; un bien d'une autre entité passe par un transfert inter-entités ordinaire | — |
| Q-73 | Qui valide les décisions d'écart ? Le modèle du domaine (T11) indique le gestionnaire ; le CDC §15 indique « Régularisation d'écarts : directeur du patrimoine V, directeur financier V (valeur) » | CDC retenu : lot de décisions approuvé par le directeur du patrimoine (circuit paramétrable) ; le directeur financier valide la valeur dans les pièces aval (entrée de régularisation, dossier de perte). Le modèle du domaine est à aligner | — |
| Q-74 | Quel code imprimer sur l'étiquette d'une fiche provisoire créée hors ligne, alors que le code bien n'est attribué qu'à la validation (RG-ADM-04, RG-T07) ? | Identifiant provisoire `PROV-<entité>-<terminal>-<n°>` (QR + code 128, mention « provisoire ») ; étiquette définitive imprimée et confirmée après la régularisation d'entrée (US-023) | — |
| Q-75 | Combien de temps l'application peut-elle fonctionner hors ligne après la dernière authentification en ligne, et que faire après des PIN erronés ? | 7 jours calendaires (couvre 5 jours de collecte), paramétrable de 5 à 10 jours ; verrouillage après 5 PIN erronés sans perte des constats | RSSI |
| Q-76 | Jusqu'à quand s'applique RG-INV-02 (« pendant la campagne ») : la validation ou la clôture ? | Jusqu'à la **validation** : à ce stade tous les écarts sont régularisés ; seule la collecte des signatures reste à faire | MOA |
