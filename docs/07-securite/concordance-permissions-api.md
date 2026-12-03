# Concordance des permissions du contrat et de la matrice RBAC

| Champ | Valeur |
|-------|--------|
| Date | 01/12/2026 |
| Référence | `docs/07-securite/matrice-rbac.md`, catalogue §4 (148 permissions). Le §5 répète les codes sans les stories : il n'est pas lu. |
| Contrat | `packages/contracts/openapi.yaml`, 444 opérations |
| Contrôle | `tools/rbac/verifier_concordance.py` (étape de `.github/workflows/ci.yml`) |

La matrice est la référence. Aucune permission n'a été ajoutée au contrat. Chaque opération cite un code du catalogue, ou l'une des deux valeurs hors catalogue déjà convenues : `authentifie` (utilisateur connecté) et `public` (sans jeton). Le tableau du guide d'API (`docs/06-api/guide-api.md` §14) reprend ces mêmes valeurs.

`packages/contracts/rbac.yaml`, prévu par la matrice §9, n'est pas encore transcrit. Le contrôle actuel rapproche la matrice et l'OpenAPI.

## 1. Correspondance univoque

Un code employé par le contrat avant l'alignement, projeté sur un seul code du catalogue.

| Code d'origine | Code du catalogue |
|----------------|-------------------|
| `amortissement:lire` | `plan-amortissement:lire` |
| `amortissement:modifier`, `amortissement:simuler` | `plan-amortissement:simuler` |
| `amortissement:valider` | `parametre-comptable:valider` |
| `attestation:creer` | `attestation:demander` |
| `attribut:gerer` | `attribut-dynamique:gerer` |
| `audit:verifier` | `audit:verifier-integrite` |
| `categorie:valider-comptable` | `parametre-comptable:valider` |
| `circuit:approuver`, `modele-document:approuver` | `circuit:valider` (n° 129, qui couvre la version de modèle, Q-109) |
| `circuit:gerer` | `circuit:modifier` |
| `commission:gerer`, `sortie:examiner` | `avis-reforme:emettre` |
| `compte-bi:approuver` | `attribution:approuver` |
| `compte-bi:gerer` | `parametre-technique:modifier` |
| `dotation:lancer` | `traitement-dotation:creer` |
| `dotation:valider` | `traitement-dotation:valider` |
| `exercice:cloturer` | `cloture-exercice:creer` |
| `exercice:rouvrir` | `reouverture:creer` |
| `exercice:valider-cloture` | `cloture-exercice:valider` |
| `export-comptable:generer` | `ecriture:generer` |
| `export-comptable:valider` | `export-comptable:transmettre` |
| `export-donnees:approuver` | `export-reversibilite:valider` |
| `export-donnees:reversibilite` | `export-reversibilite:creer` |
| `immobilisation-en-cours:lire` | `bien:lire` |
| `import:lancer` | `import-referentiel:executer` |
| `inventaire:arbitrer` | `synchronisation:arbitrer` |
| `inventaire:compter` | `constat:saisir` |
| `inventaire:gerer` | `campagne:creer` |
| `inventaire:lire` | `campagne:lire` |
| `inventaire:ouvrir` | `campagne:ouvrir` |
| `inventaire:traiter-ecarts` | `ecart:traiter` |
| `inventaire:valider` | `campagne:cloturer` |
| `liste-valeurs:gerer` | `liste-valeur:gerer` |
| `mouvement:annuler` | `piece-mouvement:annuler` |
| `mouvement:creer` | `piece-mouvement:creer` |
| `mouvement:expedier` | `piece-mouvement:expedier` |
| `mouvement:lire` | `piece-mouvement:lire` |
| `mouvement:receptionner` | `piece-mouvement:receptionner` |
| `mouvement:signer` | `piece-mouvement:signer` |
| `mouvement:valider` | `piece-mouvement:valider` |
| `notification:superviser` | `audit:lire` (n° 016, journaux d'échanges) |
| `parametre-entite:valider` | `parametre-comptable:valider` |
| `perte:declarer` | `perte-vol:declarer` |
| `perte:lever-imputation`, `perte:qualifier` | `perte-vol:qualifier` |
| `profil:approuver` | `attribution:approuver` |
| `profil:attribuer` | `attribution:creer` |
| `profil:gerer` | `profil:administrer` |
| `rapport:bi`, `rapport:personnaliser` | `rapport:construire` |
| `rapport:produire` | `etat:produire` |
| `rapprochement-comptable:gerer`, `rapprochement-comptable:valider` | `rapprochement-comptable:executer` (n° 105, seul droit du rapprochement) |
| `reprise:gerer` | `reprise:executer` |
| `schema-comptable:gerer` | `schema-comptable:modifier` |
| `schema-comptable:valider` | `parametre-comptable:valider` |
| `sortie:approuver` | `pv-reforme:approuver` |
| `sortie:lire` | `dossier-sortie:lire` |
| `sortie:proposer` | `dossier-sortie:creer` |
| `sortie:valider-execution` | `sortie:valider` |
| `tableau-de-bord:lire` | `tableau-bord:lire` |
| `terminal:revoquer` | `utilisateur:suspendre` |
| `utilisateur:modifier` | `utilisateur:creer` (n° 002 : créer, modifier, importer) |
| `valorisation:creer` | `operation-valorisation:creer` |
| `valorisation:lire` | `bien:lire-valorisation` |
| `valorisation:valider` | `operation-valorisation:valider` |

## 2. Un code d'origine réparti selon l'opération

| Opérations | Code du catalogue | Motif |
|------------|-------------------|-------|
| `listerStructures`, `lireStructure` | `structure:lire` | `referentiel:lire` couvrait tout le référentiel |
| `listerLocalisations`, `lireLocalisation` | `localisation:lire` | idem |
| `listerCategories`, `lireCategorie`, `listerAttributsCategorie` | `categorie:lire` | idem |
| `listerFournisseurs`, `lireFournisseur`, `listerMarques`, `lireMarque`, `listerModeles`, `lireModele` | `fournisseur:lire` | n° 027 couvre fournisseurs, fabricants, marques et modèles |
| `listerValeursReferentiel` | `categorie:lire` | `liste-valeur:gerer` est l'écriture, tenue par l'administrateur fonctionnel |
| `listerTauxChange` | `parametre-entite:lire` | consultation d'un paramètre d'entité |
| `imprimerEtiquettes` | `etiquette:imprimer` | |
| `imprimerEtiquettesLocaux` | `localisation:imprimer-qr` | n° 023, QR de local |
| `confirmerEtiquetage`, `confirmerEtiquetagesParLot` | `etiquette:confirmer` | |
| `rattacherComposant`, `detacherComposant` | `composant:rattacher` | |
| `creerDecomposition`, `soumettreDecomposition` | `decomposition:creer` | |
| `validerDecomposition`, `rejeterDecomposition` | `decomposition:valider` | |
| `validerCorrectionAcquisition`, `rejeterCorrectionAcquisition` | `correction-acquisition:valider` | |
| `creerEclatement`, `soumettreEclatement` | `eclatement:creer` | |
| `validerEclatement`, `rejeterEclatement`, `renvoyerEclatement` | `eclatement:valider` | |
| `validerReouverture`, `rejeterReouverture` | `reouverture:valider` | |
| `listerReprises`, `lireReprise`, `lireRapportReprise` | `reprise:lire` | |
| `cloturerRepriseEntite` | `reprise:autoriser-chargement` | |
| `cloturerPeriode` | `periode:cloturer` | clôture mensuelle, distincte de la clôture annuelle |
| `cloturerImmobilisationEnCours` | `immobilisation-en-cours:cloturer` | |
| `deverrouillerUtilisateur`, `reinitialiserMfaUtilisateur` | `utilisateur:deverrouiller` | n° 004 ; la suspension et la réactivation restent `utilisateur:suspendre` |
| `telechargerPaquetSynchronisation` | `zone:telecharger` | n° 110 |

## 3. Cas sans permission propre dans le catalogue

La matrice §4.H le dit pour les tâches (US-091), la signature (US-094) et les notifications (US-095) : pas de permission propre, l'opération exige la permission de l'action portée par la tâche. Les routes `/taches` citent donc `authentifie` comme porte statique, et leur description rappelle que le contrôle effectif est celui de l'action portée (par exemple `piece-mouvement:valider`). Le filtre `assigneeId` (voir les tâches d'un autre utilisateur) n'a pas de permission au catalogue : à confirmer, il n'a pas été ouvert par `circuit:lire`.

`listerDelegations` cite `authentifie` : la matrice ne distingue pas la lecture des délégations (n° 010 `delegation:creer` est l'action de déléguer). La route ne renvoie que les délégations données et reçues par l'utilisateur connecté.

## 4. Écarts non résolus

Aucun. Chaque `x-permission` est un code du catalogue, `authentifie` ou `public`. Le contrôle de concordance se termine sans erreur (121 permissions du catalogue citées).

## 5. Permissions du catalogue sans route

Signalées par le contrôle, sans le faire échouer. Elles ne sont pas des permissions manquantes du contrat : le contrat ne les cite pas parce qu'aucune opération ne les porte.

Lot 2, sans route en lot 1 : `demande-equipement:creer`, `demande-equipement:lire`, `demande-equipement:valider`, `exploitation-vehicule:creer`, `exploitation-vehicule:lire`, `exploitation-vehicule:valider`, `immobilier:gerer`, `immobilier:lire`, `immobilier:valider`, `ordre-travail:creer`, `ordre-travail:lire`, `ordre-travail:valider`, `plan-maintenance:gerer`, `auto-declaration:confirmer` (Q-30).

Lot 1, contrôle porté par une autre opération ou par la tâche, à confirmer avant d'ouvrir une route :

| Permission | Situation |
|------------|-----------|
| `ecart:valider`, `ecart:valider-valeur` | L'approbation d'un lot de régularisation passe par `/taches` (`soumettreLotRegularisation`) |
| `pv-inventaire:signer` | La clôture de campagne renvoie la signature vers `/taches/{id}/signature` |
| `piece-entree:valider-valeur` | La façade unique cite `piece-entree:valider` ; la seconde étape de valeur (n° 047) est à contrôler à l'exécution selon l'étape |
| `piece-mouvement:valider-sans-impact`, `piece-mouvement:recueillir-signature` | Pas de route distincte du changement de local ni de la signature sur tablette |
| `incident:declarer`, `incident:lire` | Pas de route d'incident dans le contrat de lot 1 |
| `delegation:creer-pour-tiers` | `POST /delegations` cite `delegation:creer` ; la création au nom d'un absent n'est pas une route séparée |
| `consolidation:lire` | Pas de route de consolidation |
| `audit:exporter`, `habilitation:exporter` | Pas de route d'export dédiée |
| `vue-liste:partager` | Pas de route de partage ; les vues citent `bien:lire` |
