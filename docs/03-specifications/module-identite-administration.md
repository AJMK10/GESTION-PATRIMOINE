# Spécifications — Socle : identité et administration (US-001 à US-007)

| Champ | Valeur |
|-------|--------|
| Phase | 3 — Spécifications fonctionnelles |
| Modules | `identite`, `audit`, paramètres généraux |
| Lot | L1 — réalisé en itération 0 (socle technique) |
| Version / date | 0.1 — 30/11/2026 |
| Statut | Rédigé — en attente de validation |

Les dispositions communes aux écrans (chargement, vide, erreur, droits insuffisants,
conflit, historique, accessibilité) sont celles du §0.2 de `module-referentiel.md`.
Différence pour ce module : **aucun écran d'administration n'est disponible sur
smartphone** ; seule la connexion (US-001) et le sélecteur d'entité (US-007) le sont.

---

## US-001 — Se connecter par SSO avec double facteur

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | ENF-SEC-01, ENF-SEC-10, ENF-INT-02 |
| Module | identite |
| Priorité | Must |
| Lot | L1 (itération 0) |

### Récit
**En tant qu'**utilisateur,
**je veux** me connecter avec mon compte d'entreprise et, si mon profil l'exige, un second facteur,
**afin d'**accéder au SIGP sans nouveau mot de passe, avec un niveau de sécurité adapté à mes droits.

### Règles de gestion appliquées
- RG-ADM-02 : verrouillage après 5 échecs ; expiration du mot de passe à 90 jours (paramétrables).
- RG-T03 : connexion, déconnexion et échecs tracés.
- Règles de l'écran (hypothèses) :
  - authentification déléguée à un fournisseur d'identité fédéré avec l'annuaire AD (hypothèse Q-17) ; pour un compte AD, mot de passe et expiration suivent la politique AD ; RG-ADM-02 s'applique aux comptes locaux (prestataires, comptes sans AD) ;
  - double facteur **obligatoire** pour les profils administrateur système, administrateur fonctionnel, directeur du patrimoine, directeur financier et tout profil portant un droit « valider » ; activable pour tout autre utilisateur par l'administrateur (« forcer la double authentification », F-ADM-01) ;
  - facteurs acceptés : application d'authentification (TOTP) ; OTP par SMS en secours (Q-45) ;
  - session expirée après une inactivité paramétrable (défaut : 30 minutes) ; avertissement 2 minutes avant ;
  - un compte suspendu ou dont la date d'expiration est passée ne peut pas se connecter, même avec un jeton valide.

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Connexion

  Scénario: Connexion SSO d'un gestionnaire
    Étant donné "Kouassi" possédant un compte AD actif et le profil "Gestionnaire patrimoine"
    Quand "Kouassi" se connecte avec ses identifiants AD
    Alors il accède à son tableau de bord sans second facteur
    Et la connexion est tracée avec l'heure serveur et l'adresse IP

  Scénario: Second facteur exigé pour un valideur
    Étant donné "Traoré" ayant un droit « valider » sur les transferts
    Quand "Traoré" saisit ses identifiants AD
    Alors un code de son application d'authentification lui est demandé
    Et sans code valide, l'accès est refusé

  Scénario: Verrouillage d'un compte local
    Étant donné le compte local du prestataire "presta.audit"
    Quand 5 tentatives successives échouent
    Alors le compte est verrouillé
    Et l'administrateur reçoit une alerte
    Et la 6e tentative, même correcte, est refusée avec le message « Compte verrouillé, contactez l'administrateur »

  Scénario: Compte suspendu
    Étant donné "Yao" dont le compte a été suspendu à 10 h 00 alors qu'il était connecté
    Quand "Yao" effectue une action à 10 h 01
    Alors l'action est refusée et "Yao" est déconnecté

  Scénario: Expiration de session
    Étant donné une durée d'inactivité paramétrée à 30 minutes
    Quand "Kouassi" reste inactif 28 minutes
    Alors un avertissement lui propose de prolonger la session
    Et sans réponse à 30 minutes, il est déconnecté ; un formulaire en cours est sauvegardé en brouillon local
```

### Interface
- Page de connexion aux couleurs de l'entité (logo, charte — F-ADM-09) ; message d'erreur générique (« Identifiants incorrects ») sans indiquer lequel des deux est faux.
- Écran d'enrôlement du second facteur à la première connexion d'un profil qui l'exige (QR code TOTP + codes de secours).
- Mobile : connexion responsive ; l'application mobile d'inventaire utilise le même fournisseur d'identité (code PIN hors ligne traité en US-072).

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Se connecter | Tout utilisateur actif | — |
| Déverrouiller un compte | `ADMIN_SYSTEME` | — |

### Impacts
- Données : journal des connexions (dans le module `audit`).
- API : flux OIDC Authorization Code + PKCE ; `GET /moi` (profil, entités, permissions).
- Comptabilité : aucun.
- Notifications : alerte à l'administrateur système sur verrouillage.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées — annuaire et protocole (Q-17 : Keycloak fédéré AD, OIDC), facteurs (Q-45 : TOTP, SMS en secours ; à confirmer par le RSSI)
- [x] Maquette non nécessaire
- [x] Dépendances : fournisseur d'identité (phase 4, ADR)

---

## US-002 — Gérer les comptes utilisateurs

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-ADM-01 (F-ADM-01) |
| Module | identite |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant qu'**administrateur système,
**je veux** créer, modifier, suspendre et réactiver les comptes, individuellement ou par import,
**afin que** seules les personnes autorisées accèdent au SIGP, avec le bon rattachement.

### Règles de gestion appliquées
- RG-ADM-01 : un utilisateur est rattaché à un agent du référentiel (US-017).
- RG-T02 : un compte n'est jamais supprimé ; il est suspendu.
- RG-T03 : toute action sur un compte est tracée.
- Règles de l'écran (hypothèses) :
  - e-mail unique sur toute la plateforme ;
  - à la date d'expiration du compte, le compte est suspendu automatiquement ;
  - un agent passé au statut « Parti » (US-017) voit son compte suspendu automatiquement à sa date de départ ;
  - l'administrateur système ne peut pas modifier son propre compte (profils, périmètre, suspension).

### Champs (CDC F-ADM-01)

| Champ | Type | O/F/C | Règle |
|-------|------|-------|-------|
| Agent | Lien | O | Le matricule, le nom, les prénoms, l'entité et le service sont repris de l'agent |
| E-mail | Texte | O | Unique |
| Téléphone | Texte | F | Requis si OTP par SMS |
| Profils | Liste multiple | O | Au moins un (US-003) |
| Périmètre par profil | Entités, sites, structures, catégories, seuil | O | US-003 |
| Date d'expiration | Date | F | Prestataires, stagiaires |
| Signature scannée | Image | F | Apposée sur les PV générés (US-093) |
| Photo de profil | Image | F | Avatar UI (AdminKit) ; document GED distinct de la signature |
| Double facteur forcé | Booléen | C | Vrai d'office pour les profils sensibles |
| Statut | Liste | C | Actif, suspendu, verrouillé, expiré |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Comptes utilisateurs

  Scénario: Création d'un compte pour un agent existant
    Étant donné l'agent "M0457" "Yao Kouadio" sans compte
    Quand l'administrateur système crée un compte pour "M0457" avec le profil "Détenteur"
    Alors le compte est actif et rattaché à l'agent
    Et "Yao" reçoit un e-mail l'invitant à se connecter

  Scénario: Compte sans agent refusé
    Quand l'administrateur crée un compte sans choisir d'agent
    Alors la création est refusée avec le code "AGENT_OBLIGATOIRE"

  Scénario: Import de comptes depuis l'annuaire
    Étant donné 300 comptes AD dont 280 correspondent à un matricule d'agent existant
    Quand l'administrateur lance l'import avec le profil par défaut "Détenteur"
    Alors un contrôle à blanc liste 280 comptes à créer et 20 rejets « agent introuvable »
    Et après confirmation, 280 comptes sont créés

  Scénario: Suspension et sessions actives
    Étant donné "Yao" connecté sur deux appareils
    Quand l'administrateur suspend son compte avec le motif "Fin de contrat"
    Alors les deux sessions sont fermées
    Et le compte apparaît « Suspendu » avec le motif et l'auteur

  Scénario: Un administrateur ne modifie pas son propre compte
    Quand l'administrateur système "admin.kone" tente d'ajouter un profil à son propre compte
    Alors l'action est refusée avec le code "AUTO_ATTRIBUTION_INTERDITE"
```

### Interface
- Liste des comptes (filtres statut, profil, entité, dernier accès, double facteur actif) ; fiche compte avec onglets Détails, Profils et périmètres, Connexions, Sessions actives, Historique.
- Actions : suspendre, réactiver, déverrouiller, réinitialiser le mot de passe (comptes locaux), forcer la double authentification, réinitialiser le second facteur, déconnecter les sessions.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Consulter les comptes | `ADMIN_SYSTEME`, `AUDITEUR`, `DIRECTEUR_PATRIMOINE` (lecture, CDC §15) | Tous / entités du périmètre |
| Créer, modifier, suspendre, importer | `ADMIN_SYSTEME` | Toutes entités |

### Impacts
- Données : `utilisateur`, `utilisateur_profil` (avec périmètre), `session`.
- API : `GET/POST /utilisateurs`, `PATCH /utilisateurs/{id}`, `POST /utilisateurs/{id}/suspension|reactivation|deverrouillage|reinitialisation-mfa`, `DELETE /utilisateurs/{id}/sessions`, `POST /imports` (type utilisateurs).
- Comptabilité : aucun.
- Notifications : e-mail d'invitation ; e-mail à l'utilisateur lors d'une suspension (paramétrable).

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion : issues du CDC et de la méthode
- [x] Maquette non nécessaire
- [x] Dépendances : US-017 (agents), US-003 (profils)

---

## US-003 — Définir les profils, droits et périmètres

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-ADM-02 (F-ADM-02), ENF-SEC-02, ENF-SEC-03 |
| Module | identite |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant qu'**administrateur,
**je veux** composer des profils à partir de droits « objet × action » et les attribuer avec un périmètre,
**afin que** chacun ne voie et ne fasse que ce que sa fonction exige.

### Règles de gestion appliquées
- RG-T01 : périmètre appliqué à toutes les lectures, y compris exports et états.
- RG-DRT-01 : séparation des tâches, indépendante des profils.
- Règles de l'écran (hypothèses) :
  - les profils prédéfinis du CDC §15 sont livrés (administrateur système, directeur du patrimoine, gestionnaire / comptable-matières, directeur financier, responsable maintenance, gestionnaire du parc automobile, inventoriste, détenteur, auditeur) **plus** l'administrateur fonctionnel (Q-22) ; ils sont dupliquables mais non modifiables ;
  - actions : consulter, créer, modifier, valider, annuler, exporter, imprimer, administrer (CDC F-ADM-02) ;
  - un utilisateur peut avoir plusieurs profils ; ses droits sont l'union des droits, chacun **limité au périmètre de l'attribution qui le porte** ;
  - un droit « valider » peut porter un seuil de montant (ex. un chef de service valide les transferts jusqu'à 5 000 000 XOF — exemple CDC, Q-32) ; au-delà, la tâche est orientée vers le niveau supérieur du circuit (US-090) ;
  - l'attribution d'un profil sensible (administrateur fonctionnel, directeur du patrimoine, directeur financier, tout profil avec « valider ») est soumise à l'approbation d'un second administrateur ou du directeur du patrimoine (méthode, séparation des tâches ; Q-46) ;
  - **conflits interdits** : un même utilisateur ne peut pas cumuler « administrateur système » et un profil métier avec droit d'écriture (Q-23 accepté).

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Profils, droits et périmètres

  Scénario: Périmètre limité à un site
    Étant donné "Kouassi" avec le profil "Gestionnaire patrimoine" sur l'entité "ENT01", site "Siège"
    Quand "Kouassi" affiche la liste des biens
    Alors seuls les biens localisés dans le site "Siège" de "ENT01" sont listés
    Et l'export de la liste ne contient que ces biens

  Scénario: Union des profils, chacun dans son périmètre
    Étant donné "Kouassi" avec "Gestionnaire patrimoine" sur le site "Siège"
    Et "Inventoriste" sur le site "Bouaké"
    Quand "Kouassi" consulte un bien du site "Bouaké"
    Alors il peut le consulter
    Mais il ne peut pas créer de pièce de mouvement pour ce bien

  Scénario: Seuil de validation
    Étant donné "Coulibaly", chef de service, avec le droit "valider transfert" plafonné à 5 000 000 XOF
    Quand un transfert portant sur des biens de VNC totale 7 500 000 XOF lui est soumis
    Alors la tâche est orientée vers le directeur du patrimoine
    Et "Coulibaly" ne peut pas valider ce transfert

  Scénario: Attribution d'un profil sensible
    Quand l'administrateur système attribue le profil "Directeur financier" à "Bamba"
    Alors l'attribution est en attente d'approbation
    Et elle ne prend effet qu'après approbation du directeur du patrimoine

  Scénario: Cumul interdit
    Étant donné "admin.kone" ayant le profil "Administrateur système"
    Quand on lui attribue le profil "Gestionnaire patrimoine"
    Alors l'attribution est refusée avec le code "CUMUL_DE_PROFILS_INTERDIT"

  Scénario: Accès direct à une ressource interdite
    Étant donné "Yao" avec le seul profil "Détenteur"
    Quand "Yao" appelle directement l'API de validation d'un transfert
    Alors la réponse est « accès refusé » et la tentative est tracée
```

### Interface
- Écran « Profils » : liste des profils (prédéfini / personnalisé), matrice éditable objets × actions, bouton « Dupliquer ».
- Dans la fiche compte (US-002), onglet « Profils et périmètres » : un bloc par attribution avec son périmètre (entités, sites, structures, catégories, seuil) et son statut d'approbation.
- Export « Revue des habilitations » (utilisateurs × profils × périmètres) pour la revue périodique.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Créer / modifier un profil personnalisé | `ADMIN_SYSTEME` | — |
| Attribuer un profil | `ADMIN_SYSTEME` | — |
| Approuver un profil sensible | `DIRECTEUR_PATRIMOINE` ou second `ADMIN_SYSTEME` | Entités concernées |
| Exporter la revue des habilitations | `ADMIN_SYSTEME`, `AUDITEUR` | — |

### Impacts
- Données : `profil`, `permission`, `profil_permission`, `utilisateur_profil` (périmètre, seuil, statut d'approbation).
- API : `GET/POST /profils`, `POST /utilisateurs/{id}/profils`, `POST /attributions/{id}/approbation`, `GET /moi/permissions`.
- Comptabilité : aucun.
- Notifications : tâche d'approbation ; notification de l'utilisateur à l'activation.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion validées — approbation des profils sensibles (Q-46), seuils paramétrables sans valeur livrée (Q-32)
- [x] Maquette non nécessaire
- [x] Dépendances : US-002, référentiels (périmètres)

---

## US-004 — Déléguer temporairement mes droits

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-ADM-02 (délégation), EF-WKF-01 (délégation en cas d'absence) |
| Module | identite |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant que** valideur,
**je veux** déléguer mes droits de validation à un collègue pendant mon absence,
**afin que** les circuits ne soient pas bloqués.

### Règles de gestion appliquées
- RG-DRT-01 : la délégation ne permet jamais de valider une pièce qu'on a soi-même initiée.
- RG-T03 : la délégation et chaque action faite à son titre sont tracées.
- Règles de l'écran (hypothèses) :
  - délégation datée (début, fin), avec motif ; elle prend fin automatiquement ;
  - le délégataire reçoit les droits délégués **dans le périmètre du délégant**, sans pouvoir les redéléguer ;
  - seuls les droits « valider » sont délégables ; les droits d'administration ne le sont pas ;
  - le délégant garde ses droits pendant la délégation ;
  - l'administrateur système peut créer une délégation pour le compte d'un absent, avec motif ; elle n'est effective qu'après approbation par le directeur du patrimoine (droits patrimoniaux) ou le directeur financier (droits comptables), ce qui respecte Q-23 (matrice RBAC §5, écart E-18) ;
  - durée maximale d'une délégation : 60 jours (matrice RBAC §6.4).

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Délégation

  Scénario: Délégation pendant un congé
    Étant donné "Traoré", valideur des transferts du site "Siège"
    Quand "Traoré" délègue ses validations à "Diabaté" du 01/12/2026 au 15/12/2026
    Alors du 01/12 au 15/12, les tâches de validation de "Traoré" apparaissent aussi chez "Diabaté"
    Et une validation faite par "Diabaté" est tracée « par Diabaté au titre de la délégation de Traoré »
    Et le 16/12, "Diabaté" ne voit plus ces tâches

  Scénario: Pas de redélégation
    Étant donné la délégation de "Traoré" à "Diabaté"
    Quand "Diabaté" tente de déléguer les droits reçus à "Kouassi"
    Alors l'action est refusée avec le code "REDELEGATION_INTERDITE"

  Scénario: Le délégataire ne valide pas ses propres pièces
    Étant donné la délégation de "Traoré" à "Diabaté"
    Et un transfert soumis par "Diabaté"
    Quand "Diabaté" tente de le valider au titre de la délégation
    Alors la validation est refusée avec le code "SEPARATION_DES_TACHES"
```

### Interface
- Menu utilisateur « Mes délégations » : délégations données et reçues, création, interruption anticipée.
- Bandeau dans la corbeille de tâches : « Tâches reçues par délégation de Traoré jusqu'au 15/12 ».

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Déléguer ses droits « valider » | Tout titulaire d'un droit « valider » | Son périmètre |
| Créer une délégation pour un absent | `ADMIN_SYSTEME` | — |

### Impacts
- Données : `delegation` (délégant, délégataire, droits, périmètre, début, fin, motif).
- API : `GET/POST /delegations`, `POST /delegations/{id}/interruption`.
- Comptabilité : aucun.
- Notifications : délégataire informé au début et à la fin.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion : CDC F-ADM-02, F-WKF-01, RG-DRT-01
- [x] Maquette non nécessaire
- [x] Dépendances : US-003, US-091

---

## US-005 — Paramétrer l'entité

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-ADM-04 (F-ADM-09), EF-ENT-01, EF-ENT-02 |
| Module | referentiel (paramètres généraux) |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant qu'**administrateur fonctionnel, avec validation du directeur financier pour les paramètres comptables,
**je veux** définir les paramètres généraux de chaque société,
**afin que** le SIGP applique son référentiel comptable, sa devise et ses règles.

### Règles de gestion appliquées
- RG-T05 : devise de tenue et décimales.
- RG-T10 : aucun paramètre codé en dur.
- RG-REF-01 (acceptée provisoirement) : pas d'effet rétroactif.
- Règles de l'écran (hypothèses) :
  - la **devise de tenue** n'est plus modifiable dès la première pièce validée ;
  - le **type d'organisation** est « privé » pour le pilote ; le choix « public » est visible mais ses fonctions (comptabilité-matières) ne sont pas livrées en L1 ;
  - les plans d'amortissement actifs sont « comptable » (toujours) et « fiscal » (pilote privé, décision Q-08) ; activer un plan après la mise en service de biens impose une reprise des plans de ces biens (via import, US-031) ;
  - les paramètres comptables (référentiel, plans actifs, convention de prorata, règle d'arrondi) sont soumis à validation du directeur financier ;
  - **convention de prorata et règle d'arrondi : aucune valeur par défaut livrée tant que Q-03 et Q-04 ne sont pas tranchées** ; leur saisie est obligatoire avant le premier traitement de dotation.

### Champs (CDC F-ADM-09)

| Groupe | Champs |
|--------|--------|
| Identité | Code entité (segment `{ENTITE}`), raison sociale, groupe de rattachement, logo, charte (couleurs), mentions légales des documents |
| Comptabilité | Type d'organisation, devise de tenue, référentiel comptable (SYSCOHADA révisé ; IFRS en option L3), plans actifs, convention de prorata, règle d'arrondi, date de début du premier exercice |
| Seuils et délais | Seuil d'alerte de coût de maintenance (L2), délais de relance (prêts L2, tâches), délai d'escalade par défaut |
| Communication | Expéditeur des e-mails, passerelle SMS (configuration technique par l'administrateur système) |
| Sécurité | Politique de mots de passe des comptes locaux, durée d'inactivité de session, double facteur par profil |

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Paramètres de l'entité

  Scénario: Devise verrouillée après la première pièce
    Étant donné l'entité "ENT01" en XOF ayant au moins un PV de réception validé
    Quand "Koné" tente de changer la devise de tenue en EUR
    Alors la modification est refusée avec le message « La devise ne peut plus être modifiée »

  Scénario: Paramètre comptable soumis à validation
    Quand "Koné" choisit la convention de prorata « jours réels »
    Alors le paramètre est « en attente de validation » par le directeur financier
    Et aucun traitement de dotation ne peut être lancé tant qu'il n'est pas validé

  Scénario: Traitement de dotation sans convention de prorata
    Étant donné l'entité "ENT02" sans convention de prorata validée
    Quand "Bamba" lance une simulation de dotation
    Alors elle est refusée avec le message « Paramétrez et faites valider la convention de prorata »

  Scénario: Logo sur les documents
    Quand "Koné" charge le logo de l'entité
    Alors les PV, bordereaux et étiquettes générés ensuite portent ce logo
    Et les documents déjà générés ne sont pas modifiés
```

### Interface
- Écran « Paramètres de l'entité » à onglets (Identité, Comptabilité, Seuils et délais, Communication, Sécurité) ; bandeau des paramètres en attente de validation ; historique des valeurs avec dates d'effet.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Consulter | `ADMIN_FONCTIONNEL`, `DIRECTEUR_FINANCIER`, `DIRECTEUR_PATRIMOINE`, `AUDITEUR` | Entités du périmètre |
| Modifier (hors communication technique) | `ADMIN_FONCTIONNEL` | Entités du périmètre |
| Valider les paramètres comptables | `DIRECTEUR_FINANCIER` | Entités du périmètre |
| Configurer e-mail et SMS | `ADMIN_SYSTEME` | — |

### Impacts
- Données : `entite` (paramètres), `parametre` (versionné avec date d'effet et statut de validation).
- API : `GET/PATCH /entites/{id}/parametres`, `POST /entites/{id}/parametres/validation`.
- Comptabilité : convention de prorata, arrondi et plans actifs pilotent le moteur d'amortissement (US-051).
- Notifications : tâche de validation au directeur financier.

### Definition of Ready
- [x] Critères d'acceptation testables (écrits sans présumer des valeurs de Q-03 et Q-04)
- [x] Règles de gestion validées pour l'écran ; les **valeurs** comptables restent à fournir par la DAF sans bloquer la story
- [x] Maquette non nécessaire
- [x] Dépendances : US-010 (entité)

---

## US-006 — Consulter et exporter la piste d'audit

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-ADM-05 (F-ADM-10), ENF-SEC-04, EF-PIL-06 (état E18) |
| Module | audit |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant qu'**auditeur,
**je veux** rechercher dans la piste d'audit, voir les valeurs avant / après et vérifier qu'elle n'a pas été altérée,
**afin de** contrôler les opérations et répondre aux commissaires aux comptes.

### Règles de gestion appliquées
- RG-T03 : contenu d'une entrée (utilisateur, horodatage serveur, IP, action, objet, avant / après, identifiant de corrélation).
- RG-DATA-01 : insertion seule.
- RG-T01 : un auditeur d'entité ne voit que son entité ; un auditeur groupe voit tout le groupe.
- Règles de l'écran (hypothèses) :
  - la vérification d'intégrité recalcule le chaînage des empreintes sur la période choisie et signale la première entrée incohérente ;
  - la consultation de la piste d'audit et ses exports sont eux-mêmes tracés ;
  - journaux disponibles : actions métier, connexions, traitements de masse, échanges avec les systèmes externes.

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Piste d'audit

  Scénario: Historique d'un bien
    Étant donné le bien "ENT01-INF-2026-000042" modifié 3 fois
    Quand l'auditeur filtre la piste sur cet objet
    Alors les 3 modifications apparaissent avec l'auteur, l'heure, l'IP et le détail avant / après

  Scénario: Filtre par utilisateur et période
    Quand l'auditeur filtre sur l'utilisateur "Kouassi" et le mois de novembre 2026
    Alors seules les actions de "Kouassi" en novembre 2026 sont listées, dans son périmètre

  Scénario: Vérification d'intégrité réussie
    Quand l'auditeur lance la vérification d'intégrité sur l'année 2026
    Alors le résultat « Chaîne intègre — N entrées vérifiées » est affiché et tracé

  Scénario: Détection d'une altération
    Étant donné une entrée dont le contenu a été modifié directement en base
    Quand la vérification d'intégrité est lancée sur la période
    Alors le résultat signale « Rupture de chaîne à l'entrée n° X »
    Et une alerte est envoyée à l'administrateur système et à l'auditeur

  Scénario: Export Excel (état E18)
    Quand l'auditeur exporte le résultat filtré
    Alors un fichier Excel est produit avec les mêmes colonnes
    Et l'export est tracé dans la piste
```

### Interface
- Écran « Piste d'audit » : onglets Actions, Connexions, Traitements, Échanges ; filtres (utilisateur, objet, identifiant d'objet, action, période, identifiant de corrélation) ; panneau de détail avec différences avant / après surlignées ; bouton « Vérifier l'intégrité ».
- Lien « Voir dans la piste d'audit » depuis l'onglet Historique de toute fiche.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Consulter, exporter, vérifier | `AUDITEUR`, `ADMIN_SYSTEME`, `DIRECTEUR_PATRIMOINE`, `DIRECTEUR_FINANCIER` (CDC §15 « Piste d'audit » : L) | Entités du périmètre |

### Impacts
- Données : `journal_audit` (append-only, chaîné), partitionné par année (phase 5).
- API : `GET /audit/entrees`, `GET /audit/connexions`, `POST /audit/verifications-integrite`, export via `GET /rapports/E18`.
- Comptabilité : aucun.
- Notifications : alerte en cas de rupture de chaîne.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion : CDC SEC-04, RG-T03, RG-DATA-01
- [x] Maquette non nécessaire
- [x] Dépendances : aucune (socle)

---

## US-007 — Choisir l'entité et l'exercice de travail

| Champ | Valeur |
|-------|--------|
| Exigences couvertes | EF-ENT-01, CDC Partie II §0.3 (sélecteur d'entité / exercice) |
| Module | identite |
| Priorité | Must |
| Lot | L1 |

### Récit
**En tant qu'**utilisateur habilité sur plusieurs sociétés,
**je veux** choisir dans l'en-tête la société et l'exercice sur lesquels je travaille,
**afin que** listes, saisies et états portent sans ambiguïté sur la bonne société.

### Règles de gestion appliquées
- RG-T01 : seules les entités du périmètre sont proposées.
- Règles de l'écran (hypothèses) :
  - à la connexion, l'entité par défaut est la dernière utilisée, sinon l'entité de rattachement de l'agent ;
  - toutes les listes et saisies portent sur l'entité sélectionnée ; une vue « toutes mes entités » existe seulement en consultation (listes, tableaux de bord) et pour les états consolidés (US-104) ;
  - l'exercice sélectionné sert de valeur par défaut aux dates, filtres et états ; il ne permet pas de saisir dans un exercice clôturé (RG-T06) ;
  - changer d'entité avec un formulaire non enregistré demande confirmation.

### Critères d'acceptation

```gherkin
# language: fr
Fonctionnalité: Sélecteur d'entité et d'exercice

  Scénario: Utilisateur mono-entité
    Étant donné "Kouassi" habilité sur la seule entité "ENT01"
    Alors le sélecteur affiche "ENT01" sans liste déroulante

  Scénario: Changement d'entité
    Étant donné "Bamba" habilité sur "ENT01" et "ENT02"
    Quand "Bamba" passe de "ENT01" à "ENT02"
    Alors la liste des biens affichée ne contient que des biens de "ENT02"
    Et une nouvelle pièce créée appartient à "ENT02"

  Scénario: Vue consolidée en consultation
    Quand "Bamba" choisit « Toutes mes entités » sur la liste des biens
    Alors les biens de "ENT01" et "ENT02" sont listés avec une colonne « Entité »
    Et le bouton « Nouvelle pièce » est désactivé avec l'info-bulle « Choisissez une entité pour saisir »
```

### Interface
- En-tête de l'application : sélecteur d'entité (logo et code) et sélecteur d'exercice (statut de l'exercice affiché : ouvert, en clôture, clôturé).
- Mobile : sélecteurs dans le menu latéral.

### Permissions
| Action | Rôles | Périmètre |
|--------|-------|-----------|
| Changer d'entité ou d'exercice | Tout utilisateur | Entités de son périmètre |

### Impacts
- Données : préférence utilisateur (dernière entité).
- API : l'entité de travail est transmise explicitement dans chaque requête (paramètre ou en-tête), jamais déduite côté serveur d'un état de session ; le serveur vérifie qu'elle est dans le périmètre.
- Comptabilité : aucun.
- Notifications : aucune.

### Definition of Ready
- [x] Critères d'acceptation testables
- [x] Règles de gestion : CDC §0.3, RG-T01
- [x] Maquette non nécessaire
- [x] Dépendances : US-003, US-050 (exercices)

---

## Questions ouvertes issues du socle

| ID | Question | Hypothèse retenue en attendant | Destinataire |
|----|----------|-------------------------------|--------------|
| Q-45 | Quels seconds facteurs sont autorisés : application d'authentification seule, ou aussi OTP par SMS ? | Application TOTP ; SMS en secours | DSI / RSSI |
| Q-46 | L'attribution d'un profil sensible doit-elle être approuvée par une seconde personne, et par qui ? | Oui, par le directeur du patrimoine ou un second administrateur système | MOA / RSSI |
