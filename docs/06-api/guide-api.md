# Guide de l'API SIGP — lot 1

| Champ | Valeur |
|-------|--------|
| Contrat | `packages/contracts/openapi.yaml` (OpenAPI 3.1.0, version `1.0.0`) |
| Périmètre | Lot 1 ; webhooks marqués `x-lot: L2` |
| Volume | 444 opérations sur 377 chemins, 401 schémas, 89 codes d'erreur métier |
| Sources | CDC Partie II §17 ; `SKILL_SIGP_COMPLET.md` partie 5 ; `docs/00-gouvernance/registre-des-decisions.md` ; `docs/02-domaine/glossaire.md`, `modele-domaine.md`, `regles-de-gestion.md` ; dossier d'architecture ; `docs/03-specifications/` (9 modules et carte des stories) |
| Statut | Rédigé — à valider avec la MOA et l'équipe de développement |

Le contrat OpenAPI fait foi. Ce guide en explique les conventions, les choix et les écarts
relevés entre les sources. En cas de conflit de vocabulaire, le **glossaire** l'emporte
(`codeBien`, statuts du `modele-domaine.md`).

---

## 1. Conventions générales

| Sujet | Règle |
|-------|-------|
| Préfixe | `/api/v1` ; la version majeure figure dans le chemin (§11) |
| Ressources | Noms français, `kebab-case`, au pluriel : `/biens`, `/pieces-mouvement`, `/campagnes-inventaire`, `/lots-export` |
| JSON | Propriétés en `camelCase` ; `null` explicite pour une valeur absente connue ; propriétés inconnues ignorées par le client (tolérance) |
| Dates | ISO 8601 : `date` (`2026-11-30`) pour les dates métier, `date-time` en UTC avec décalage (`2026-11-30T14:05:00Z`) pour les horodatages |
| Montants | Chaîne décimale exacte `Montant`, motif `^-?\d{1,16}(\.\d{1,2})?$`, **toujours** accompagnée d'un code devise ISO 4217 (`devise`, schéma `CodeDevise`) dans la même ressource (D-10, ADR-010). 0 décimale en XOF, 2 sinon (Q-03). Taux et coefficients : schéma `Taux` ; quantités : `Quantite` |
| Identifiants | UUID (`format: uuid`) ; les numéros métier (`BTR-ENT01-2026-000017`) sont attribués à la validation, sans trou (RG-T07) |
| Actions métier | Sous-ressources `POST` nommées par le substantif de l'action : `/soumission`, `/validation`, `/rejet`, `/renvoi`, `/annulation`, `/expedition`, `/reception`, `/approbation`, `/demande-avis`, `/delegation`… **Jamais de `PATCH` d'un statut** : `statut` est en lecture seule dans tous les schémas |
| Modification | `PATCH` en `application/merge-patch+json` (RFC 7396), réservé aux brouillons et aux données de référentiel |
| Suppression | `DELETE` limité aux brouillons ou objets jamais utilisés (`SUPPRESSION_INTERDITE` sinon, RG-T02) ; les données de référentiel se désactivent |
| Lecture seule | Bien `SORTI` : toute écriture répond `422 BIEN_SORTI_LECTURE_SEULE` (RG-SOR-03) |
| `operationId` | Verbe + objet en camelCase français : `listerBiens`, `soumettrePieceMouvement`, `synchroniserConstats` |
| Extensions | `x-permission` (droit exigé), `x-stories` (traçabilité vers les US), `x-codes-erreur` (codes métier attendus), `x-lot` (L2) ; la liste complète des codes est à la racine (`x-codes-erreur`) et dans l'énumération `CodeErreur` |

En-têtes transverses :

| En-tête | Sens | Usage |
|---------|------|-------|
| `Authorization: Bearer <jeton>` | Requête | Toutes les routes sauf `/verification/{jeton}` |
| `X-Entite-Id` | Requête | Entité de travail, obligatoire sur les routes métier (§3) |
| `Idempotency-Key` | Requête | Créations et traitements (§4) |
| `If-Match` | Requête | Modifications et actions (§5) |
| `X-Correlation-Id` | Requête et réponse | Corrélation des journaux ; généré par le serveur s'il est absent, repris dans `Probleme.correlationId` |
| `ETag` | Réponse | Version courante (ETag fort, ex. `"7"`) |
| `Location` | Réponse | Ressource créée (`201`) ou tâche asynchrone (`202`) |
| `Retry-After` | Réponse | `202` (intervalle d'interrogation) et `429` |
| `Idempotency-Replayed: true` | Réponse | Réponse rejouée depuis le cache d'idempotence |

## 2. Authentification et sécurité

- **OIDC / OAuth 2.0** sur Keycloak fédéré à l'annuaire (ADR-005, Q-17). Schémas déclarés :
  `oidc` (`openIdConnect`) et `oauth2`.
- **Utilisateurs (web et mobile)** : flux *Authorization Code* + **PKCE (S256)**. Le web passe
  par le BFF (jetons hors du navigateur) ; le mobile conserve le jeton de rafraîchissement
  dans le magasin sécurisé du terminal. Jeton d'accès de 10 minutes, rafraîchissement rotatif.
- **Systèmes** : flux *Client Credentials*, portée `sigp:erp`, réservé au client technique
  `SYSTEME_ERP` (lecture des lots d'export, dépôt des accusés, §10).
- **Autorisation** : la portée OAuth ne donne que l'accès à l'API ; les droits fins sont
  évalués côté serveur à chaque requête selon la matrice RBAC. Chaque opération déclare son
  droit dans `x-permission` (vocabulaire `objet:action`, ex. `mouvement:valider`) ; les valeurs
  spéciales sont `authentifie` (tout utilisateur connecté) et `public` (seule la page de
  vérification d'authenticité `GET /verification/{jeton}` et sa comparaison d'empreinte).
- **Séparation des tâches** (RG-DRT-01, Q-09) : contrôlée par le serveur sur toute validation,
  approbation, délégation ou escalade, **non désactivable** ; refus `403 SEPARATION_DES_TACHES`.
- **Seuils** (Q-32) : montant de référence au-delà du seuil du profil →
  `403 SEUIL_DE_VALIDATION_DEPASSE`.
- `ADMIN_SYSTEME` n'a aucun droit métier (Q-23) : les routes métier lui répondent `403`.
- Limitation de débit : `429 LIMITE_DE_DEBIT_ATTEINTE` avec `Retry-After`.

## 3. Entité de travail (`X-Entite-Id`)

- Toute route métier exige `X-Entite-Id` (UUID de l'entité). L'entité n'est **jamais** déduite
  de la session (US-007) : un même utilisateur peut travailler sur plusieurs entités dans
  plusieurs onglets.
- Absent ou mal formé → `400 ENTITE_DE_TRAVAIL_ABSENTE` ; entité hors du périmètre de
  l'utilisateur → `403 ENTITE_DE_TRAVAIL_NON_AUTORISEE`.
- Cloisonnement (RG-T01) : une ressource d'une autre entité, ou hors du périmètre de sites et
  de structures, répond **`404 RESSOURCE_INTROUVABLE`**, pour ne pas en révéler l'existence.
- **Vue consolidée** (US-007, US-104) : les routes de consultation marquées par le paramètre
  `XEntiteIdConsultation` acceptent la valeur `X-Entite-Id: TOUTES` (toutes les entités du
  périmètre). Les états consolidés du reporting précisent en plus `?entites=ENT01,ENT02`
  (codes) et `consolide=true`. Aucune écriture n'accepte `TOUTES` (voir Q-94).
- Routes sans entité : `/moi/…` (préférences, mes zones mobiles), `/notifications`,
  `/taches-asynchrones`, `/audit/connexions`, les comptes de service BI, l'export de
  réversibilité et `/verification/{jeton}`.

## 4. Idempotence

- `Idempotency-Key` est **obligatoire** (paramètre `IdempotencyKey`) sur tout `POST` qui crée
  une pièce, une acquisition, un traitement, un export, un import ou une synchronisation
  mobile : `/pieces-entree`, `/pieces-mouvement`, `/commandes`, `/traitements-dotation`,
  `/lots-export`, `/lots-export/{id}/accuses`, `/zones-inventaire/{id}/constats:synchroniser`,
  `/dossiers-sortie`, `/declarations-perte`, `/operations-valorisation`, `/imports`,
  `/reprises`, `/exports-reversibilite`, etc. Elle est facultative (paramètre
  `IdempotencyKeyFacultative`) et recommandée sur les autres actions métier.
- Valeur : UUID v4 généré par le client (8 à 128 caractères). Portée : utilisateur + route.
  Conservation : 24 heures ; **7 jours** pour la synchronisation mobile (travail hors ligne).
- Comportement du serveur :

| Cas | Réponse |
|-----|---------|
| Première requête | Traitement normal ; la réponse est mémorisée |
| Même clé, même corps (empreinte SHA-256) | Réponse d'origine rejouée, avec `Idempotency-Replayed: true` |
| Même clé, corps différent | `409 CLE_IDEMPOTENCE_REUTILISEE` |
| Même clé, première requête encore en cours | `409 REQUETE_IDEMPOTENTE_EN_COURS` (réessayer après `Retry-After`) |
| Clé absente sur une route qui l'exige | `400 IDEMPOTENCY_KEY_OBLIGATOIRE` |

- Pour un traitement long, la clé protège la création de la tâche : un rejeu renvoie le même
  `202` et la même `Location`. L'idempotence des traitements comptables est en plus assurée par
  le domaine (une dotation par période, plan et bien — dossier d'architecture §6.3 ;
  `409 TRAITEMENT_DEFINITIF_EXISTANT`).

## 5. Concurrence (ETag / If-Match)

- Toute ressource modifiable porte un champ `version` (entier) et l'en-tête `ETag: "<version>"`.
- `PATCH`, `PUT`, `DELETE` et les actions métier sur une ressource versionnée exigent
  `If-Match: "<version lue>"` :
  - en-tête absent → **`428`** (réponse `PreconditionRequise`) ;
  - version périmée → **`412 VERSION_PERIMEE`** (réponse `PreconditionEchouee`) ; le client
    relit la ressource et présente les différences (écran « conflit de modification ») ;
  - conflit détecté pendant la transaction (deux validations simultanées passées toutes les
    deux par le contrôle `If-Match`) → **`409 CONFLIT_DE_VERSION`**.
- Pour les tâches de workflow (`/taches/{id}/…`), `If-Match` porte la version de la **pièce**
  présentée au valideur : il garantit que le valideur approuve ce qu'il a lu.
- Engagement d'un bien (RG-MVT-01) : un bien déjà engagé dans une pièce non terminée répond
  `409 BIEN_DEJA_ENGAGE`, avec `pieceBloquanteId` et `numeroPieceBloquante` dans le corps.

## 6. Erreurs (RFC 9457)

Toutes les erreurs sont servies en `application/problem+json` (schéma `Probleme`) :

```json
{
  "type": "https://sigp.example/erreurs/bien-transition-interdite",
  "title": "Transition d'état interdite",
  "status": 422,
  "detail": "Un bien au statut SORTI ne peut pas être transféré.",
  "instance": "/api/v1/pieces-mouvement",
  "code": "BIEN_TRANSITION_INTERDITE",
  "regle": "RG-CYC-01",
  "correlationId": "0b6f4d5e-2c1a-4f7e-9a3b-6d2e1f0c9a11",
  "erreurs": [
    { "champ": "lignes[2].bienId", "code": "BIEN_TRANSITION_INTERDITE", "message": "Le bien ENT01-PORT-2026-000042 est sorti de l'actif." }
  ]
}
```

- `code` : code métier stable (énumération `CodeErreur`), à utiliser par les clients ;
  `title` et `detail` sont en français, destinés à l'affichage, et peuvent évoluer.
- `regle` : règle de gestion ou décision en cause (`RG-…`, `Q-…`).
- `erreurs[]` : détail par champ ou par ligne (validation de format, contrôle par ligne d'un
  lot, d'un import ou d'une pièce multi-biens).
- Réponses réutilisables : `RequeteInvalide` (400), `NonAuthentifie` (401), `Interdit` (403),
  `Introuvable` (404, y compris hors périmètre), `Conflit` (409), `PreconditionEchouee` (412),
  `PreconditionRequise` (428), `RegleViolee` (422), `TropDeRequetes` (429).
- Choix de statut HTTP : format ou en-tête invalide → 400 ; droit, entité de travail,
  séparation des tâches ou seuil → 403 ; état concurrent (version, doublon, engagement,
  idempotence, accusé déjà reçu) → 409 ; `If-Match` périmé → 412 ; règle de gestion → 422.
- Les avertissements non bloquants (ex. bien inclus dans une campagne d'inventaire en mode
  « signaler », Q-40) ne sont pas des erreurs : ils figurent dans le champ `avertissements[]`
  de la ressource renvoyée.

### 6.1 Codes métier → HTTP → règle

| Code | HTTP | Règle | Signification |
|------|------|-------|---------------|
| `ENTITE_DE_TRAVAIL_ABSENTE` | 400 | RG-T01 / US-007 | En-tête X-Entite-Id absent ou invalide |
| `IDEMPOTENCY_KEY_OBLIGATOIRE` | 400 | Conventions API | En-tête Idempotency-Key obligatoire sur cette opération |
| `REQUETE_INVALIDE` | 400 | — | Requête mal formée ou format invalide |
| `NON_AUTHENTIFIE` | 401 | ENF-SEC-01 | Jeton absent, expiré ou invalide |
| `ACCES_REFUSE` | 403 | ENF-SEC-02 | Permission insuffisante pour cette action |
| `AUTO_ATTRIBUTION_INTERDITE` | 403 | RG-DRT-01 / Q-46 | Un administrateur ne peut pas s'attribuer ou approuver ses propres droits |
| `ENTITE_DE_TRAVAIL_NON_AUTORISEE` | 403 | RG-T01 | Entité de travail hors du périmètre de l'utilisateur |
| `SEPARATION_DES_TACHES` | 403 | RG-DRT-01 / Q-09 | L'initiateur ne peut pas valider sa propre pièce, même par délégation |
| `SEUIL_DE_VALIDATION_DEPASSE` | 403 | Q-32 | Montant de référence au-delà du seuil du profil du valideur |
| `TERMINAL_REVOQUE` | 403 | D-07 / US-072 | Terminal mobile révoqué : jetons invalidés |
| `ZONE_NON_ASSIGNEE` | 403 | RG-INV-03 | L'inventoriste n'est pas membre de l'équipe de la zone |
| `RESSOURCE_INTROUVABLE` | 404 | RG-T01 | Ressource inexistante ou hors périmètre (l'existence n'est pas révélée) |
| `BIEN_DEJA_ENGAGE` | 409 | RG-MVT-01 | Bien déjà engagé dans une pièce non terminée |
| `CLE_IDEMPOTENCE_REUTILISEE` | 409 | Conventions API | Idempotency-Key déjà utilisée avec un contenu différent |
| `CONFLIT_DE_VERSION` | 409 | Verrouillage optimiste | La ressource a été modifiée par une autre transaction |
| `DOUBLON` | 409 | RG-T02 | Code ou identifiant déjà utilisé |
| `DOUBLON_NUMERO_SERIE` | 409 | RG-BIEN-07 | Numéro de série déjà présent dans la catégorie |
| `LOT_DEJA_INTEGRE` | 409 | RG-CPT-09 | Le lot d'export a déjà reçu un accusé définitif |
| `REQUETE_IDEMPOTENTE_EN_COURS` | 409 | Conventions API | Requête de même Idempotency-Key en cours de traitement |
| `TACHE_DEJA_TRAITEE` | 409 | EF-WKF-01 | La tâche a déjà été traitée ou réassignée |
| `TRAITEMENT_DEFINITIF_EXISTANT` | 409 | RG-CPT-05 | Un traitement définitif existe déjà pour la période |
| `VERSION_PERIMEE` | 412 | Verrouillage optimiste | If-Match ne correspond pas à la version courante (ETag) |
| `ACTE_SORTIE_MANQUANT` | 422 | F-SOR-03 / US-082 | Acte requis par le mode de sortie absent |
| `AGENT_OBLIGATOIRE` | 422 | RG-ADM-01 | Un utilisateur doit être rattaché à un agent |
| `ANNULATION_IMPOSSIBLE_MOUVEMENT_POSTERIEUR` | 422 | RG-T04 / US-046 | Contre-pièce impossible : mouvement postérieur sur le bien |
| `ANNULATION_TRAITEMENT_POSTERIEUR` | 422 | RG-CPT-05 | Annulation impossible : traitement définitif postérieur |
| `AUCUNE_PERIODE_OUVERTE` | 422 | RG-T06 | Aucune période ouverte ne couvre la date d'effet |
| `AVIS_MANQUANT` | 422 | EF-SOR-02 | Avis de la commission manquant sur au moins un bien |
| `BIEN_EN_REFORME` | 422 | RG-SOR-01 | Bien proposé à la réforme : non affectable ni transférable |
| `BIEN_SORTI_LECTURE_SEULE` | 422 | RG-SOR-03 | Bien sorti de l'actif : lecture seule, code gelé |
| `BIEN_TRANSITION_INTERDITE` | 422 | RG-CYC-01 / modele-domaine §2.1 | Transition de statut du bien non prévue |
| `CAMPAGNE_INVENTAIRE_OUVERTE` | 422 | RG-INV-02 | Bien dans le périmètre d'une campagne d'inventaire ouverte |
| `CAMPAGNE_STATUT_INCOMPATIBLE` | 422 | modele-domaine §3 | Action incompatible avec le statut de la campagne |
| `CATEGORIE_NON_UTILISABLE` | 422 | RG-BIEN-01 / US-012 | Catégorie inactive ou paramètres comptables non validés |
| `CHAMP_COMPTABLE_VERROUILLE` | 422 | RG-BIEN-04 | Champ comptable verrouillé après la première dotation comptabilisée |
| `CIRCUIT_ABSENT` | 422 | EF-WKF-01 / Q-77 | Aucun circuit en vigueur pour ce type de pièce dans l'entité |
| `CLOTURE_ANNUELLE_PREREQUIS` | 422 | US-058 | Prérequis de clôture annuelle non remplis |
| `COEFFICIENT_DEGRESSIF_INTROUVABLE` | 422 | RG-CPT-08 | Aucun coefficient dégressif pour cette durée |
| `COMPOSANTS_NON_TRAITES` | 422 | RG-BIEN-05 | Sortie du parent sans décision sur ses composants |
| `COMPTAGE_INCOMPLET` | 422 | RG-INV-04 | Double comptage non concordant ou non validé |
| `CUMUL_DE_PROFILS_INTERDIT` | 422 | Q-23 | Cumul administrateur système et profil métier interdit |
| `DATE_EFFET_ANTERIEURE_DOTATIONS_COMPTABILISEES` | 422 | US-051 | Date d'effet antérieure à des dotations déjà comptabilisées |
| `DATE_MISE_EN_SERVICE_ABSENTE` | 422 | RG-BIEN-02 | Date de mise en service absente : plan non calculable |
| `DATE_MISE_EN_SERVICE_ANTERIEURE` | 422 | RG-BIEN-02 | Date de mise en service antérieure à la date d'acquisition |
| `DATE_SORTIE_ANTERIEURE_CONSTAT` | 422 | US-083 / Q-39 | Date de sortie antérieure à la date du constat |
| `DEVISE_VERROUILLEE` | 422 | RG-T05 / US-005 | Devise de tenue non modifiable après la première pièce |
| `DOCUMENT_GENERE_IMMUABLE` | 422 | RG-T04 / US-093 | Un document généré ne se modifie pas ; réédition seulement |
| `DOCUMENT_MODIFIE` | 422 | RG-T11 / US-094 | Empreinte du document différente de celle présentée au signataire |
| `DOCUMENT_VERROUILLE` | 422 | RG-T04 | Document ou pièce validé : non modifiable |
| `DOTATIONS_COMPTABILISEES_POSTERIEURES` | 422 | US-054 | Des dotations comptabilisées existent après la date d'effet |
| `ECARTS_SANS_DECISION` | 422 | RG-INV-05 | Validation impossible : écart sans décision |
| `ECRITURE_DESEQUILIBREE` | 422 | RG-CPT-09 | Écriture déséquilibrée (débit ≠ crédit) |
| `ECRITURE_NON_MODIFIABLE` | 422 | RG-T04 | Écriture exportée : contre-passation seulement |
| `ETIQUETTE_NE_CORRESPOND_PAS` | 422 | RG-ACQ-04 / US-023 | L'étiquette scannée ne correspond pas au bien |
| `ETIQUETTE_NON_CONFIRMEE` | 422 | RG-ACQ-04 | Étiquetage non confirmé par scan : mise en service impossible |
| `EXERCICE_CHEVAUCHEMENT` | 422 | US-050 | Dates de l'exercice en chevauchement avec un exercice existant |
| `EXERCICE_CLOTURE` | 422 | RG-T06 | Exercice clôturé : dotations gelées |
| `EXERCICE_DISCONTINU` | 422 | US-050 | L'exercice ne suit pas immédiatement le précédent |
| `FICHIER_REFUSE` | 422 | RG-T11 | Type MIME non autorisé, taille > 20 Mo ou fichier infecté |
| `IMPORT_TROP_VOLUMINEUX` | 422 | Q-44 | Fichier au-delà de 50 000 lignes (100 000 pour la reprise) |
| `INVENTORISTE_DEUX_COMPTAGES` | 422 | RG-INV-04 | Un même inventoriste ne participe pas aux deux comptages d'une zone |
| `MOUVEMENT_PARTIEL_LOT_INTERDIT` | 422 | Q-41 / RG-BIEN-06 | Mouvement partiel d'un lot : éclatement préalable obligatoire |
| `OPERATION_INTERDITE_BIEN_SORTI` | 422 | RG-SOR-03 | Opération comptable interdite sur un bien sorti |
| `PARAMETRE_SANS_EFFET_RETROACTIF` | 422 | RG-REF-01 / Q-42 | Un paramètre ne peut pas prendre effet à une date passée |
| `PARAMETRES_ENTITE_NON_VALIDES` | 422 | US-005 | Paramètres comptables de l'entité non validés |
| `PERIMETRE_EN_CHEVAUCHEMENT` | 422 | RG-INV-01 / US-070 | Périmètre déjà couvert par une autre campagne active |
| `PERIODE_CLOTUREE` | 422 | RG-T06 | Date d'effet dans une période clôturée |
| `PERIODE_NON_CLOTURABLE` | 422 | RG-T06 / RG-CPT-05 | Clôture impossible (traitement définitif absent, pièces en cours) |
| `PERIODE_NON_CLOTUREE` | 422 | RG-T06 | Action réservée à une période clôturée |
| `PERIODE_PRECEDENTE_OUVERTE` | 422 | RG-T06 | La période précédente n'est pas clôturée |
| `PLAINTE_OBLIGATOIRE` | 422 | US-083 | Un vol exige la plainte avant l'exécution |
| `QUANTITE_INFERIEURE_A_RECUE` | 422 | US-020 | Quantité commandée inférieure à la quantité déjà reçue |
| `QUORUM_NON_ATTEINT` | 422 | US-081 | Nombre de signataires du PV inférieur au quorum de la commission |
| `RECEPTION_SUPERIEURE_A_COMMANDE` | 422 | RG-ACQ-02 | Quantité acceptée cumulée supérieure à la quantité commandée |
| `REDELEGATION_INTERDITE` | 422 | RG-DRT-01 / US-004 | Un délégataire ne peut pas redéléguer |
| `REEVALUATION_INFERIEURE_VNC` | 422 | US-055 | Valeur réévaluée inférieure à la VNC |
| `RELEVE_UNITES_ABSENT` | 422 | US-053 | Méthode des unités d'œuvre sans relevé pour la période |
| `SCHEMA_COMPTABLE_INCOMPLET` | 422 | RG-CPT-09 | Événement comptable sans compte paramétré |
| `STATUT_NON_MODIFIABLE` | 422 | RG-CYC-01 | Le statut d'un bien ne se saisit jamais directement |
| `SUPPRESSION_INTERDITE` | 422 | RG-T02 | Suppression d'un enregistrement validé interdite |
| `TABLE_COEFFICIENTS_NON_VALIDEE` | 422 | Q-05 / RG-CPT-08 | Table des coefficients dégressifs non validée |
| `TRANSITION_INTERDITE` | 422 | modele-domaine §3 | Action incompatible avec le statut de la pièce, de la campagne ou du dossier |
| `TROP_D_EXERCICES_OUVERTS` | 422 | US-050 | Nombre maximal d'exercices ouverts atteint |
| `UNITES_TOTALES_DEPASSEES` | 422 | US-053 | Cumul des unités relevées supérieur au potentiel total |
| `VARIABLE_INCONNUE` | 422 | US-093 | Variable de modèle non déclarée pour ce type de document |
| `ZONE_LOCAL_DEJA_AFFECTE` | 422 | US-070 | Local déjà affecté à une autre zone de la campagne |
| `ZONE_TROP_VOLUMINEUSE` | 422 | Q-13 | Zone au-delà de 50 000 biens ou 5 000 photos : découpage requis |
| `ZONE_VALIDEE` | 422 | RG-INV-03 | Constat reçu pour une zone validée : rouvrir la zone |
| `LIMITE_DE_DEBIT_ATTEINTE` | 429 | ENF-SEC | Trop de requêtes ; réessayer après Retry-After |

## 7. Pagination, tri et recherche

- Paramètres : `page` (à partir de 1, défaut 1), `taille` (défaut 50, **200 au maximum**),
  `tri` (champs séparés par des virgules, préfixe `-` pour l'ordre décroissant :
  `tri=-dateAcquisition,codeBien`), `q` (recherche libre plein texte et trigrammes, D-09 ;
  2 caractères au minimum).
- Réponse : enveloppe `{ "donnees": [...], "page": 1, "taille": 50, "total": 1234 }`
  (schémas `Page<Ressource>`).
- Filtres : paramètres nommés comme les propriétés (`statut`, `categorieId`, `siteId`, `du`,
  `au`…) ; un filtre multiple se répète (`statut=EN_SERVICE&statut=EN_PRET`) ; les filtres
  hiérarchiques incluent les descendants (catégorie, localisation).
- Exception documentée : les données d'un rapport personnalisé pour le connecteur BI
  (`GET /rapports-personnalises/{id}/donnees`) sont paginées **par curseur** (`curseur`,
  `taille` ≤ 10 000, lien `next`), conformément à `module-reporting.md` (voir Q-98).
- Exports volumineux : jamais par pagination ; ils passent par un traitement asynchrone (§8).

## 8. Traitements asynchrones

- Tout traitement long (import, reprise, ouverture de campagne, rapprochement, traitement de
  dotation, clôture annuelle, lot d'export, état lourd, impression d'étiquettes, modification
  en masse, export de réversibilité, vérification d'intégrité de l'audit) répond
  **`202 Accepted`** avec :
  - `Location: /api/v1/taches-asynchrones/{id}` ;
  - `Retry-After` (secondes) ;
  - un corps `TacheAsynchrone` (`statut`, `progression`, `message`).
- `GET /taches-asynchrones/{id}` : `EN_ATTENTE` → `EN_COURS` → `TERMINEE` | `ECHOUEE` |
  `ANNULEE`. Une fois `TERMINEE`, `resultat.lien` désigne la ressource produite (ex.
  `/api/v1/lots-export/{id}`) et `resultat.documentId` le fichier, téléchargeable par
  `GET /taches-asynchrones/{id}/resultat` (redirection `303` vers une URL signée de 5 minutes).
  En cas d'échec, `probleme` contient un `Probleme` RFC 9457.
- L'utilisateur est notifié à la fin (US-095) ; il peut quitter l'écran.
- `/taches` désigne **exclusivement** les tâches de workflow (corbeille US-091) ; les traitements
  longs n'y figurent jamais (voir Q-90).
- Une même route peut répondre `200` (fichier produit en moins de 10 secondes) ou `202`
  (production longue) : `GET /rapports/{codeEtat}`, `POST /rapports-personnalises/{id}/execution`.

## 9. Synchronisation mobile (inventaire hors ligne)

Référence : ADR-007, D-07, Q-13, `module-inventaire.md` §0.4.

1. **Mes zones** : `GET /moi/zones-inventaire` (avec `X-Entite-Id: TOUTES` possible).
2. **Téléchargement** : `GET /zones-inventaire/{id}/paquet-synchronisation` — réponse
   compressée (`Accept-Encoding: gzip`), `ETag` = version du paquet, `?depuisVersion=` pour le
   différentiel ; `404` si la zone n'est pas affectée à l'appelant ;
   `422 ZONE_TROP_VOLUMINEUSE` au-delà de 50 000 biens ou 5 000 photos (découper la zone).
3. **Travail hors ligne** : constats, fiches provisoires et locaux inaccessibles identifiés par
   des UUID générés sur le terminal ; base SQLCipher ; 7 jours sans reconnexion (Q-75).
4. **Envoi** : `POST /zones-inventaire/{id}/constats:synchroniser`
   - lot de **500 constats au plus** (`LotSynchronisation`) ;
   - `Idempotency-Key` **obligatoire**, égale à `lotId` ;
   - réponse `200` `AccuseSynchronisation` avec un sort **par élément** (`ACCEPTE`,
     `DEJA_RECU`, `CONFLIT`, `REJETE`) ; un rejeu renvoie le même accusé (`rejoue: true`) ;
   - `paquetPerime: true` invite à retélécharger le paquet ; `ecartHorlogeSignale: true` si
     l'horloge du terminal dérive de plus de 10 minutes.
5. **Photos** : `PUT /constats/{constatId}/photos/{photoId}` en arrière-plan, après les
   constats ; idempotent par `photoId` (JPEG 1 600 px, qualité 80 %).
6. **Règles serveur** : le serveur fait foi ; un désaccord n'est jamais bloquant, il est
   enregistré comme conflit (RG-INV-03) et arbitré par le chef d'équipe
   (`GET /campagnes-inventaire/{id}/conflits`, `POST /conflits-synchronisation/{id}/arbitrage`) ;
   un constat reçu pour une zone validée est rejeté (`ZONE_VALIDEE`) et conservé sur le
   terminal.
7. **Terminal perdu** : `POST /terminaux/{id}/revocation` ; toute requête ultérieure répond
   `403 TERMINAL_REVOQUE`.

Stratégie de reprise du client : file d'envoi persistante, réémission du même lot avec la même
clé après une coupure, puis des photos ; aucune suppression locale avant l'accusé.

## 10. Export comptable vers l'ERP et accusés

Référence : `module-comptabilite.md` US-057, Q-16, dossier d'architecture §6.4.

| Étape | Route | Effet |
|-------|-------|-------|
| Générer | `POST /lots-export` (`Idempotency-Key`, `202`) | Lot `GENERE` (préfixe `LEX`), empreinte SHA-256 du fichier |
| Contrôler | `GET /lots-export/{id}/controle` | Équilibre débit = crédit, anomalies |
| Télécharger | `GET /lots-export/{id}/fichier` | CSV normé (gabarit de l'entité) |
| Transmettre | `POST /lots-export/{id}/transmission` (`If-Match`) | `TRANSMIS` |
| Accuser | `POST /lots-export/{id}/accuses` (`Idempotency-Key`) | Accusé `INTEGRE`, `PARTIELLEMENT_INTEGRE` ou `REJETE` ; écritures `INTEGREE` / `REJETEE` |
| Retransmettre | `POST /lots-export/{id}/retransmission` | Nouvelle transmission d'un lot non acquitté |
| Régénérer | `POST /lots-export/{id}/regeneration` puis `POST /regenerations-lot/{id}/validation` (DAF) | Nouveau lot ; l'ancien passe `REMPLACE` |

- L'accusé est déposé par l'ERP (client `SYSTEME_ERP`, flux *Client Credentials*, portée
  `sigp:erp`, droit `export-comptable:accuser`) ou saisi manuellement par le comptable.
- Idempotence : même clé → même réponse ; un nouvel accusé après un accusé définitif `INTEGRE`
  répond `409 LOT_DEJA_INTEGRE`.
- Les écritures sont immuables : une correction passe par contre-passation
  (`422 ECRITURE_NON_MODIFIABLE`).

## 11. Versionnage et compatibilité

- **Version majeure dans le chemin** (`/api/v1`). Une rupture de compatibilité crée `/api/v2` ;
  `v1` reste servie au moins 6 mois après la mise à disposition de `v2`.
- **Compatible (version mineure du contrat, `info.version` 1.x)** : nouvelle route, nouveau
  paramètre facultatif, nouvelle propriété de réponse, nouveau code d'erreur, assouplissement
  d'une contrainte d'entrée. Les clients doivent ignorer les propriétés inconnues et traiter une
  valeur d'énumération inconnue en sortie comme « autre » (affichage du libellé brut).
- **Incompatible (version majeure)** : suppression ou renommage d'une route, d'une propriété
  ou d'une valeur d'énumération ; nouveau champ obligatoire en entrée ; durcissement d'un
  motif ; changement de type ou de statut HTTP d'un cas existant.
- **Dépréciation** : `deprecated: true` dans le contrat et en-têtes `Deprecation` et
  `Sunset` (RFC 9745, RFC 8594) sur la route concernée.
- **Contrôles en intégration continue** (paquet `packages/contracts`) :
  - `npx @redocly/cli lint packages/contracts/openapi.yaml` (configuration `redocly.yaml`,
    règles `recommended`) ;
  - `npx @stoplight/spectral-cli lint packages/contracts/openapi.yaml --ruleset
    packages/contracts/.spectral.yaml` (règles `spectral:oas`) ;
  - `oasdiff breaking <contrat de la branche principale> packages/contracts/openapi.yaml
    --fail-on ERR` : toute rupture bloque la fusion, sauf passage à une nouvelle version majeure ;
  - génération des types TypeScript du client et des DTO NestJS à partir du contrat (le
    contrat est la source, jamais l'inverse) et tests de contrat sur les réponses réelles.
- **Résultat du lint à la livraison** : Redocly : contrat valide, 0 erreur, 19 avertissements
  `no-ambiguous-paths` (§13) ; Spectral `spectral:oas` : 0 erreur, 0 avertissement.

## 12. Webhooks (lot 2)

Déclarés dans `webhooks` pour figer le format, marqués `x-lot: L2` : `bienCree`,
`pieceMouvementValidee`, `campagneCloturee`, `sortieExecutee` (CDC §17). Enveloppe commune
`EvenementWebhook` (`id` de déduplication, `type`, `survenuLe`, `entiteId`, `versionSchema`,
`donnees`), alimentée par l'outbox (ADR-006) ; signature `X-SIGP-Signature`
(`t=<horodatage>,v1=<HMAC-SHA256 hex>`) ; livraison « au moins une fois », l'abonné répond
`204` et déduplique sur `id`. La gestion des abonnements n'est pas exposée en L1 (Q-97).

## 13. Écarts relevés entre les sources et questions nouvelles (Q-90 à Q-99)

### 13.1 Avertissements de lint conservés

- 18 × `no-ambiguous-paths` entre `/biens/par-code/{codeBien}` et `/biens/{id}/…` : `{id}`
  est un UUID (`format: uuid`), `par-code` n'en est jamais un ; le routeur déclare les
  routes littérales en premier. Route conservée car demandée par la spécification (US-027,
  scan d'étiquette).
- 1 × `no-ambiguous-paths` entre `/detenteurs/{typeDetenteur}/{detenteurId}` et
  `/{objetType}/{objetId}/commentaires` : `objetType` est une énumération fermée qui exclut
  `detenteurs`. Route générique conservée car prescrite par `module-workflow-documents.md`
  (US-092).

### 13.2 Questions

| ID | Question | Sources en conflit | Hypothèse appliquée dans le contrat | Stories |
|----|----------|--------------------|--------------------------------------|---------|
| Q-90 | Quelle URL de suivi pour les traitements longs ? | `module-patrimoine-acquisition.md` §0.5 et `module-comptabilite.md` §0.1, §0.6, US-053, US-058, US-059 : `202` + `/taches/{id}` ; `module-inventaire.md` §0.6, `module-workflow-documents.md` §0.5, `module-reporting.md` : `/taches-asynchrones/{id}` | `Location: /api/v1/taches-asynchrones/{id}` partout ; `/taches` réservé aux tâches de workflow. Les deux premières spécifications sont à corriger | US-019, US-031, US-053, US-057, US-058, US-059, US-091 |
| Q-91 | Quels noms de ressources retenir quand le CDC §17 et le dossier d'architecture diffèrent des spécifications ? | CDC §17 et SKILL partie 5 : `/mouvements`, `/inventaires`, `par-code/{codePatrimoine}` ; dossier d'architecture §4.1 : `/mouvements`, §6.4 : `/exports-comptables/{id}/accuses` | Vocabulaire du glossaire et des spécifications : `/pieces-mouvement`, `/campagnes-inventaire`, `/biens/par-code/{codeBien}`, `/lots-export/{id}/accuses` ; `/ecritures` et `/amortissements` du CDC conservés en lecture. Dossier d'architecture à mettre à jour | US-027, US-040 à US-046, US-057, US-070 |
| Q-92 | Faut-il harmoniser les codes d'erreur et leurs statuts HTTP ? | `module-sortie.md` §0.7 : `SEUIL_APPROBATION_DEPASSE` ; autres modules : seuil de validation (Q-32) ; `module-inventaire.md` : `CAMPAGNE_STATUT_INCOMPATIBLE` à côté de `TRANSITION_INTERDITE` ; aucune spécification ne fixe le statut HTTP des codes | Code unique `SEUIL_DE_VALIDATION_DEPASSE` ; `CAMPAGNE_STATUT_INCOMPATIBLE` conservé pour l'inventaire. Statuts : `SEPARATION_DES_TACHES` et seuils → 403, `BIEN_DEJA_ENGAGE` et doublons → 409, `If-Match` absent → 428, périmé → 412, règle de gestion → 422 (§6.1) | US-081, toutes |
| Q-93 | Quels statuts communs pour les pièces soumises au circuit ? | `modele-domaine.md` §3 : statuts au masculin (Soumis, Validé) ; spécifications : au féminin (Soumise, Validée) ; `module-comptabilite.md` US-054 et `module-sortie.md` US-082 : statut « Renvoyée » ; `module-patrimoine-acquisition.md` : le renvoi ramène au brouillon | Énumération unique `StatutPiece` : `BROUILLON`, `SOUMISE`, `EN_VALIDATION`, `VALIDEE`, `EXPEDIEE`, `RECEPTIONNEE`, `CLOTUREE`, `REJETEE`, `ANNULEE` ; le renvoi ramène à `BROUILLON` avec le motif tracé (pas de statut `RENVOYEE`) | US-021, US-040, US-054, US-082 |
| Q-94 | Comment concilier `X-Entite-Id` obligatoire et la vue « toutes mes entités » ? | US-007 et US-104 (vue consolidée), `module-reporting.md` (`?entites=ENT01,ENT02`) ; US-005 (`/entites/{id}/parametres` porte aussi l'entité dans le chemin) | Valeur `X-Entite-Id: TOUTES` admise sur les seules routes de consultation (`XEntiteIdConsultation`), combinable avec `?entites=` ; aucune écriture consolidée. Pour `/entites/{id}/…`, l'identifiant du chemin doit être égal à l'en-tête (`403` sinon) | US-005, US-007, US-076, US-100, US-104 |
| Q-95 | Les façades de validation des modules sont-elles maintenues à côté de `/taches/{id}/…` ? | Liste imposée des actions de `/pieces-mouvement` (soumission, validation, rejet, annulation, expedition, reception) ; spécifications : en plus `renvoi` et `signatures` ; `module-sortie.md` : `/pv-reforme/{id}/signatures`, `/dossiers-sortie/{id}/approbation` ; `module-workflow-documents.md` §0.2 : façades | Façades conservées (mêmes contrôles que `/taches/{id}/…`, documentées dans chaque opération) ; signature canonique `POST /taches/{id}/signature` | US-040 à US-046, US-079, US-081, US-091, US-094 |
| Q-96 | Faut-il garder les routes contextuelles ou génériques des spécifications ? | US-041 : `/sites/{id}/receptions-attendues` ; US-014 : `/referentiels/{type}/{id}/fusion` générique ; `/parametres/masque-code` sans préfixe `/referentiels` ; US-092 : `/{objetType}/{objetId}/commentaires` ; US-030 : « regrouper » sans route (bloqué par Q-47) | `/receptions-attendues?siteId=` ; fusions concrètes `/referentiels/fournisseurs/{id}/fusion`, `/referentiels/marques/{id}/fusion`, `/referentiels/modeles/{id}/fusion` ; `/parametres/masque-code` conservé ; commentaires génériques avec énumération fermée d'objets ; aucune route de regroupement tant que Q-47 n'est pas tranchée | US-014, US-018, US-030, US-041, US-092 |
| Q-97 | Quand et comment gérer les abonnements aux webhooks ? | CDC §17 : abonnements webhook ; aucune story L1 ne les spécifie | Format des 4 événements figé (`x-lot: L2`), signature HMAC-SHA256 ; aucune route d'abonnement en L1 | — (L2) |
| Q-98 | Les écarts aux conventions imposées par les spécifications sont-ils acceptés ? | Conventions : pagination `page`/`taille` ≤ 200, actions en sous-ressources kebab-case ; spécifications : pagination par curseur du connecteur BI (US-102), méthodes `:synchroniser` et `:generer` (US-070, US-075), `GET /rapports/{code}` pouvant répondre `202`, `PUT` d'avis et de justification (US-081, US-059) | Écarts conservés et documentés (§7, §8, §9) ; à confirmer par l'architecte avant la génération des clients | US-059, US-070, US-075, US-081, US-101, US-102 |
| Q-99 | Faut-il compléter le modèle du domaine avec les statuts introduits par les spécifications ? | `modele-domaine.md` §3 ; `module-sortie.md` §0.3 (`BROUILLON`, `ANNULE` d'un dossier de sortie, exécution partielle) ; `module-inventaire.md` §0.2 (statuts de zone, `ANNULEE` de campagne) ; `module-comptabilite.md` (statuts de plan `A_COMPLETER`, `SOLDE`, `ANNULE` ; traitement `A_VALIDER`, `TERMINE_SIMULATION`) ; `module-workflow-documents.md` (versions de circuit) | Statuts des spécifications repris dans le contrat (`StatutDossierSortie`, `ZoneInventaire.statut`, `StatutPlan`, `StatutTraitementDotation`, `StatutDefinitionCircuit`) ; `StatutBien` strictement identique au modèle du domaine | US-051, US-053, US-070, US-080, US-090 |

## 14. Tableau récapitulatif : route → permission → story

444 opérations, dans l'ordre du contrat. Les permissions suivent la matrice
RBAC (`objet:action`) ; `authentifie` = tout utilisateur connecté ; `public` = sans jeton.

| Méthode | Route (préfixe `/api/v1`) | Module | Permission | Stories |
|---------|---------------------------|--------|------------|---------|
| GET | `/moi` | identite | `authentifie` | US-001, US-007 |
| GET | `/moi/permissions` | identite | `authentifie` | US-003 |
| PUT | `/moi/preferences` | identite | `authentifie` | US-007 |
| GET | `/entites` | identite | `authentifie` | US-007 |
| GET | `/entites/{id}/parametres` | identite | `parametre-entite:lire` | US-005 |
| PATCH | `/entites/{id}/parametres` | identite | `parametre-entite:modifier` | US-005 |
| POST | `/entites/{id}/parametres/validation` | identite | `parametre-comptable:valider` | US-005 |
| GET | `/utilisateurs` | identite | `utilisateur:lire` | US-002 |
| POST | `/utilisateurs` | identite | `utilisateur:creer` | US-002 |
| GET | `/utilisateurs/{id}` | identite | `utilisateur:lire` | US-002 |
| PATCH | `/utilisateurs/{id}` | identite | `utilisateur:creer` | US-002 |
| POST | `/utilisateurs/{id}/suspension` | identite | `utilisateur:suspendre` | US-002 |
| POST | `/utilisateurs/{id}/reactivation` | identite | `utilisateur:suspendre` | US-002 |
| POST | `/utilisateurs/{id}/deverrouillage` | identite | `utilisateur:deverrouiller` | US-002 |
| POST | `/utilisateurs/{id}/reinitialisation-mfa` | identite | `utilisateur:deverrouiller` | US-002 |
| DELETE | `/utilisateurs/{id}/sessions` | identite | `utilisateur:suspendre` | US-002 |
| POST | `/utilisateurs/{id}/profils` | identite | `attribution:creer` | US-003 |
| POST | `/attributions/{id}/approbation` | identite | `attribution:approuver` | US-003 |
| POST | `/attributions/{id}/rejet` | identite | `attribution:approuver` | US-003 |
| GET | `/profils` | identite | `profil:lire` | US-003 |
| POST | `/profils` | identite | `profil:administrer` | US-003 |
| GET | `/profils/{id}` | identite | `profil:lire` | US-003 |
| PATCH | `/profils/{id}` | identite | `profil:administrer` | US-003 |
| GET | `/delegations` | identite | `authentifie` | US-004 |
| POST | `/delegations` | identite | `delegation:creer` | US-004 |
| POST | `/delegations/{id}/interruption` | identite | `delegation:creer` | US-004 |
| GET | `/referentiels/structures` | referentiel | `structure:lire` | US-010 |
| POST | `/referentiels/structures` | referentiel | `structure:gerer` | US-010 |
| GET | `/referentiels/structures/{id}` | referentiel | `structure:lire` | US-010 |
| PATCH | `/referentiels/structures/{id}` | referentiel | `structure:gerer` | US-010 |
| POST | `/referentiels/structures/{id}/desactivation` | referentiel | `structure:gerer` | US-010 |
| POST | `/referentiels/structures/{id}/deplacement` | referentiel | `structure:gerer` | US-010 |
| GET | `/referentiels/localisations` | referentiel | `localisation:lire` | US-011 |
| POST | `/referentiels/localisations` | referentiel | `localisation:gerer` | US-011 |
| GET | `/referentiels/localisations/{id}` | referentiel | `localisation:lire` | US-011 |
| PATCH | `/referentiels/localisations/{id}` | referentiel | `localisation:gerer` | US-011 |
| POST | `/referentiels/localisations/{id}/desactivation` | referentiel | `localisation:gerer` | US-011 |
| POST | `/referentiels/localisations/etiquettes` | referentiel | `localisation:imprimer-qr` | US-011 |
| GET | `/referentiels/categories` | referentiel | `categorie:lire` | US-012 |
| POST | `/referentiels/categories` | referentiel | `categorie:gerer` | US-012 |
| GET | `/referentiels/categories/{id}` | referentiel | `categorie:lire` | US-012 |
| PATCH | `/referentiels/categories/{id}` | referentiel | `categorie:gerer` | US-012 |
| POST | `/referentiels/categories/{id}/desactivation` | referentiel | `categorie:gerer` | US-012 |
| POST | `/referentiels/categories/{id}/parametres-comptables` | referentiel | `categorie:gerer` | US-012 |
| POST | `/referentiels/categories/{id}/parametres-comptables/validation` | referentiel | `parametre-comptable:valider` | US-012 |
| GET | `/referentiels/categories/{id}/attributs` | referentiel | `categorie:lire` | US-013 |
| POST | `/referentiels/categories/{id}/attributs` | referentiel | `attribut-dynamique:gerer` | US-013 |
| GET | `/referentiels/fournisseurs` | referentiel | `fournisseur:lire` | US-014 |
| POST | `/referentiels/fournisseurs` | referentiel | `fournisseur:gerer` | US-014 |
| GET | `/referentiels/fournisseurs/{id}` | referentiel | `fournisseur:lire` | US-014 |
| PATCH | `/referentiels/fournisseurs/{id}` | referentiel | `fournisseur:gerer` | US-014 |
| GET | `/referentiels/marques` | referentiel | `fournisseur:lire` | US-014 |
| POST | `/referentiels/marques` | referentiel | `fournisseur:gerer` | US-014 |
| GET | `/referentiels/marques/{id}` | referentiel | `fournisseur:lire` | US-014 |
| PATCH | `/referentiels/marques/{id}` | referentiel | `fournisseur:gerer` | US-014 |
| GET | `/referentiels/modeles` | referentiel | `fournisseur:lire` | US-014 |
| POST | `/referentiels/modeles` | referentiel | `fournisseur:gerer` | US-014 |
| GET | `/referentiels/modeles/{id}` | referentiel | `fournisseur:lire` | US-014 |
| PATCH | `/referentiels/modeles/{id}` | referentiel | `fournisseur:gerer` | US-014 |
| POST | `/referentiels/fournisseurs/{id}/fusion` | referentiel | `fournisseur:fusionner` | US-014 |
| POST | `/referentiels/marques/{id}/fusion` | referentiel | `fournisseur:fusionner` | US-014 |
| POST | `/referentiels/modeles/{id}/fusion` | referentiel | `fournisseur:fusionner` | US-014 |
| GET | `/contrats` | referentiel | `contrat:lire` | US-015 |
| POST | `/contrats` | referentiel | `contrat:gerer` | US-015 |
| GET | `/contrats/{id}` | referentiel | `contrat:lire` | US-015 |
| PATCH | `/contrats/{id}` | referentiel | `contrat:gerer` | US-015 |
| POST | `/contrats/{id}/biens` | referentiel | `contrat:gerer` | US-015 |
| GET | `/referentiels/listes/{typeReferentiel}` | referentiel | `categorie:lire` | US-016 |
| POST | `/referentiels/listes/{typeReferentiel}` | referentiel | `liste-valeur:gerer` | US-016 |
| GET | `/referentiels/devises/{codeDevise}/taux` | referentiel | `parametre-entite:lire` | US-016 |
| POST | `/referentiels/devises/{codeDevise}/taux` | referentiel | `taux-change:saisir` | US-016 |
| GET | `/referentiels/agents` | referentiel | `agent:lire` | US-017 |
| POST | `/referentiels/agents` | referentiel | `agent:gerer` | US-017 |
| GET | `/referentiels/agents/{id}` | referentiel | `agent:lire` | US-017 |
| PATCH | `/referentiels/agents/{id}` | referentiel | `agent:gerer` | US-017 |
| POST | `/referentiels/agents/{id}/depart` | referentiel | `agent:gerer` | US-017, US-042 |
| GET | `/parametres/masque-code` | referentiel | `masque-code:lire` | US-018 |
| PUT | `/parametres/masque-code` | referentiel | `masque-code:modifier` | US-018 |
| POST | `/parametres/masque-code/validation` | referentiel | `masque-code:valider` | US-018 |
| GET | `/parametres/masque-code/apercu` | referentiel | `masque-code:lire` | US-018 |
| GET | `/parametres/modeles-etiquettes` | referentiel | `masque-code:lire` | US-018 |
| POST | `/parametres/modeles-etiquettes` | referentiel | `modele-etiquette:gerer` | US-018 |
| GET | `/biens` | patrimoine | `bien:lire` | US-027 |
| GET | `/biens/par-code/{codeBien}` | patrimoine | `bien:lire` | US-027 |
| GET | `/biens/par-etiquette/{identifiantEtiquette}` | patrimoine | `bien:lire` | US-023, US-027 |
| GET | `/recherche` | patrimoine | `bien:lire` | US-027 |
| GET | `/vues-liste` | patrimoine | `bien:lire` | US-027 |
| POST | `/vues-liste` | patrimoine | `bien:lire` | US-027 |
| POST | `/biens/exports` | patrimoine | `bien:exporter` | US-027 |
| GET | `/biens/{id}` | patrimoine | `bien:lire` | US-028 |
| PATCH | `/biens/{id}` | patrimoine | `bien:modifier` | US-029 |
| GET | `/biens/{id}/affectations` | patrimoine | `bien:lire` | US-028, US-044 |
| GET | `/biens/{id}/valorisation` | patrimoine | `bien:lire` | US-028 |
| GET | `/biens/{id}/composants` | patrimoine | `bien:lire` | US-025, US-028 |
| POST | `/biens/{id}/composants` | patrimoine | `composant:rattacher` | US-025 |
| POST | `/biens/{id}/detachement` | patrimoine | `composant:rattacher` | US-025 |
| POST | `/biens/{id}/decompositions` | patrimoine | `decomposition:creer` | US-025 |
| GET | `/decompositions/{id}` | patrimoine | `bien:lire` | US-025 |
| POST | `/decompositions/{id}/soumission` | patrimoine | `decomposition:creer` | US-025 |
| POST | `/decompositions/{id}/validation` | patrimoine | `decomposition:valider` | US-025 |
| POST | `/decompositions/{id}/rejet` | patrimoine | `decomposition:valider` | US-025 |
| GET | `/biens/{id}/actions-disponibles` | patrimoine | `bien:lire` | US-028 |
| GET | `/biens/{id}/fiche.pdf` | patrimoine | `bien:lire` | US-028 |
| GET | `/biens/{id}/historique` | patrimoine | `bien:lire` | US-044 |
| GET | `/biens/{id}/situation` | patrimoine | `bien:lire` | US-044 |
| GET | `/biens/{id}/historique/export` | patrimoine | `bien:exporter` | US-044 |
| GET | `/biens/{id}/documents` | patrimoine | `document:lire` | US-026 |
| POST | `/biens/etiquettes` | patrimoine | `etiquette:imprimer` | US-023 |
| POST | `/biens/{id}/confirmation-etiquetage` | patrimoine | `etiquette:confirmer` | US-023 |
| POST | `/biens/confirmations-etiquetage` | patrimoine | `etiquette:confirmer` | US-023 |
| POST | `/biens/{id}/corrections-acquisition` | patrimoine | `correction-acquisition:creer` | US-029 |
| GET | `/corrections-acquisition/{id}` | patrimoine | `bien:lire` | US-029 |
| POST | `/corrections-acquisition/{id}/validation` | patrimoine | `correction-acquisition:valider` | US-029 |
| POST | `/corrections-acquisition/{id}/rejet` | patrimoine | `correction-acquisition:valider` | US-029 |
| POST | `/biens/modifications-en-masse` | patrimoine | `bien:modifier` | US-029 |
| POST | `/biens/{id}/eclatements` | patrimoine | `eclatement:creer` | US-030 |
| GET | `/eclatements/{id}` | patrimoine | `bien:lire` | US-030 |
| POST | `/eclatements/{id}/soumission` | patrimoine | `eclatement:creer` | US-030 |
| POST | `/eclatements/{id}/validation` | patrimoine | `eclatement:valider` | US-030 |
| POST | `/eclatements/{id}/rejet` | patrimoine | `eclatement:valider` | US-030 |
| POST | `/eclatements/{id}/renvoi` | patrimoine | `eclatement:valider` | US-030 |
| GET | `/immobilisations-en-cours` | patrimoine | `bien:lire` | US-024 |
| POST | `/immobilisations-en-cours` | patrimoine | `immobilisation-en-cours:gerer` | US-024 |
| GET | `/immobilisations-en-cours/{id}` | patrimoine | `bien:lire` | US-024 |
| POST | `/immobilisations-en-cours/{id}/decomptes` | patrimoine | `immobilisation-en-cours:gerer` | US-024 |
| POST | `/immobilisations-en-cours/{id}/mises-en-service` | patrimoine | `immobilisation-en-cours:gerer` | US-024 |
| POST | `/immobilisations-en-cours/{id}/cloture` | patrimoine | `immobilisation-en-cours:cloturer` | US-024 |
| GET | `/commandes` | acquisition | `commande:lire` | US-020 |
| POST | `/commandes` | acquisition | `commande:gerer` | US-020 |
| GET | `/commandes/{id}` | acquisition | `commande:lire` | US-020 |
| PATCH | `/commandes/{id}` | acquisition | `commande:gerer` | US-020 |
| POST | `/commandes/{id}/lignes` | acquisition | `commande:gerer` | US-020 |
| POST | `/commandes/{id}/lignes/{ligneId}/solde` | acquisition | `commande:gerer` | US-020 |
| POST | `/commandes/{id}/annulation` | acquisition | `commande:gerer` | US-020 |
| GET | `/pieces-entree` | acquisition | `piece-entree:lire` | US-021, US-022 |
| POST | `/pieces-entree` | acquisition | `piece-entree:creer` | US-021, US-022 |
| GET | `/pieces-entree/{id}` | acquisition | `piece-entree:lire` | US-021, US-022 |
| PATCH | `/pieces-entree/{id}` | acquisition | `piece-entree:creer` | US-021, US-022 |
| POST | `/pieces-entree/{id}/soumission` | acquisition | `piece-entree:creer` | US-021, US-022, US-024 |
| POST | `/pieces-entree/{id}/validation` | acquisition | `piece-entree:valider` | US-021, US-022, US-024 |
| POST | `/pieces-entree/{id}/rejet` | acquisition | `piece-entree:valider` | US-021, US-022, US-024 |
| POST | `/pieces-entree/{id}/renvoi` | acquisition | `piece-entree:valider` | US-021, US-022, US-024 |
| POST | `/pieces-entree/{id}/annulation` | acquisition | `piece-entree:creer` | US-021, US-022, US-024 |
| GET | `/pieces-entree/{id}/document` | acquisition | `piece-entree:lire` | US-021 |
| GET | `/pieces-mouvement` | mouvement | `piece-mouvement:lire` | US-040, US-041, US-042 |
| POST | `/pieces-mouvement` | mouvement | `piece-mouvement:creer` | US-040, US-041, US-042 |
| GET | `/pieces-mouvement/{id}` | mouvement | `piece-mouvement:lire` | US-040, US-041, US-042 |
| PATCH | `/pieces-mouvement/{id}` | mouvement | `piece-mouvement:creer` | US-040, US-041, US-042 |
| POST | `/pieces-mouvement/{id}/lignes` | mouvement | `piece-mouvement:creer` | US-040, US-041, US-042, US-045 |
| DELETE | `/pieces-mouvement/{id}/lignes/{ligneId}` | mouvement | `piece-mouvement:creer` | US-040, US-041, US-042 |
| POST | `/pieces-mouvement/{id}/soumission` | mouvement | `piece-mouvement:creer` | US-040, US-041, US-042, US-046 |
| POST | `/pieces-mouvement/{id}/validation` | mouvement | `piece-mouvement:valider` | US-040, US-041, US-042, US-046 |
| POST | `/pieces-mouvement/{id}/rejet` | mouvement | `piece-mouvement:valider` | US-040, US-041, US-042, US-046 |
| POST | `/pieces-mouvement/{id}/renvoi` | mouvement | `piece-mouvement:valider` | US-040, US-041 |
| POST | `/pieces-mouvement/{id}/annulation` | mouvement | `piece-mouvement:annuler` | US-046 |
| POST | `/pieces-mouvement/{id}/expedition` | mouvement | `piece-mouvement:expedier` | US-041 |
| POST | `/pieces-mouvement/{id}/reception` | mouvement | `piece-mouvement:receptionner` | US-041 |
| POST | `/pieces-mouvement/{id}/signatures` | mouvement | `piece-mouvement:signer` | US-040, US-042, US-047, US-094 |
| GET | `/pieces-mouvement/{id}/document` | mouvement | `piece-mouvement:lire` | US-040, US-041, US-042 |
| POST | `/biens/{id}/affectations` | mouvement | `piece-mouvement:creer` | US-040 |
| POST | `/biens/{id}/transferts` | mouvement | `piece-mouvement:creer` | US-041 |
| POST | `/biens/{id}/restitutions` | mouvement | `piece-mouvement:creer` | US-042 |
| GET | `/receptions-attendues` | mouvement | `piece-mouvement:receptionner` | US-041 |
| POST | `/agents/{id}/attestations-non-detention` | mouvement | `attestation:demander` | US-042 |
| GET | `/attestations-non-detention/{id}` | mouvement | `piece-mouvement:lire` | US-042 |
| POST | `/attestations-non-detention/{id}/signature` | mouvement | `attestation:signer` | US-042 |
| GET | `/attestations-non-detention/{id}/document` | mouvement | `piece-mouvement:lire` | US-042 |
| GET | `/verification/{jeton}` | document | `public` | US-042, US-093 |
| GET | `/detenteurs/{typeDetenteur}/{detenteurId}` | mouvement | `detenteur:lire` | US-043 |
| GET | `/detenteurs/{typeDetenteur}/{detenteurId}/biens` | mouvement | `detenteur:lire` | US-043 |
| GET | `/detenteurs/{typeDetenteur}/{detenteurId}/quitus` | mouvement | `detenteur:lire` | US-043 |
| GET | `/paniers/courant` | mouvement | `piece-mouvement:creer` | US-045 |
| POST | `/paniers/courant/lignes` | mouvement | `piece-mouvement:creer` | US-045 |
| DELETE | `/paniers/courant/lignes/{bienId}` | mouvement | `piece-mouvement:creer` | US-045 |
| POST | `/paniers/courant/vidage` | mouvement | `piece-mouvement:creer` | US-045 |
| POST | `/paniers/courant/apercu` | mouvement | `piece-mouvement:creer` | US-045 |
| POST | `/paniers/courant/conversion` | mouvement | `piece-mouvement:creer` | US-045 |
| GET | `/portail/mes-biens` | portail | `portail:consulter` | US-047 |
| GET | `/portail/mes-biens/{id}` | portail | `portail:consulter` | US-047 |
| GET | `/portail/pieces-a-signer` | portail | `portail:consulter` | US-047, US-094 |
| GET | `/portail/mes-documents` | portail | `portail:consulter` | US-047 |
| GET | `/portail/biens-de-ma-structure` | portail | `portail:consulter` | US-047 |
| POST | `/portail/declarations-perte` | portail | `perte-vol:declarer` | US-083 |
| GET | `/campagnes-inventaire` | inventaire | `campagne:lire` | US-070, US-076 |
| POST | `/campagnes-inventaire` | inventaire | `campagne:creer` | US-070 |
| GET | `/campagnes-inventaire/{id}` | inventaire | `campagne:lire` | US-070 |
| PATCH | `/campagnes-inventaire/{id}` | inventaire | `campagne:creer` | US-070 |
| GET | `/campagnes-inventaire/{id}/zones` | inventaire | `campagne:lire` | US-070, US-076 |
| POST | `/campagnes-inventaire/{id}/zones` | inventaire | `campagne:creer` | US-070 |
| POST | `/campagnes-inventaire/{id}/zones:generer` | inventaire | `campagne:creer` | US-070 |
| GET | `/campagnes-inventaire/{id}/controle-ouverture` | inventaire | `campagne:lire` | US-070 |
| POST | `/campagnes-inventaire/{id}/ouverture` | inventaire | `campagne:ouvrir` | US-071 |
| POST | `/campagnes-inventaire/{id}/annulation` | inventaire | `campagne:ouvrir` | US-070 |
| GET | `/campagnes-inventaire/{id}/instantane` | inventaire | `campagne:lire` | US-071, US-077 |
| GET | `/zones-inventaire/{id}` | inventaire | `campagne:lire` | US-070, US-075 |
| PATCH | `/zones-inventaire/{id}` | inventaire | `campagne:creer` | US-070 |
| GET | `/moi/zones-inventaire` | inventaire | `constat:saisir` | US-072 |
| GET | `/zones-inventaire/{id}/paquet-synchronisation` | inventaire | `zone:telecharger` | US-072 |
| POST | `/zones-inventaire/{id}/constats:synchroniser` | inventaire | `constat:saisir` | US-073, US-074, US-075 |
| PUT | `/constats/{constatId}/photos/{photoId}` | inventaire | `constat:saisir` | US-073, US-074 |
| POST | `/terminaux/{id}/revocation` | inventaire | `utilisateur:suspendre` | US-072 |
| GET | `/campagnes-inventaire/{id}/constats` | inventaire | `campagne:lire` | US-075, US-076 |
| GET | `/fiches-provisoires/{id}` | inventaire | `campagne:lire` | US-074 |
| POST | `/fiches-provisoires/{id}/etiquettes` | inventaire | `constat:saisir` | US-074 |
| POST | `/zones-inventaire/{id}/cloture-comptage` | inventaire | `constat:saisir` | US-075 |
| GET | `/campagnes-inventaire/{id}/conflits` | inventaire | `synchronisation:arbitrer` | US-075 |
| POST | `/conflits-synchronisation/{id}/arbitrage` | inventaire | `synchronisation:arbitrer` | US-075 |
| GET | `/zones-inventaire/{id}/comparaison-comptages` | inventaire | `synchronisation:arbitrer` | US-075 |
| POST | `/zones-inventaire/{id}/arbitrages` | inventaire | `synchronisation:arbitrer` | US-075 |
| POST | `/zones-inventaire/{id}/validation` | inventaire | `synchronisation:arbitrer` | US-075 |
| POST | `/zones-inventaire/{id}/reouverture` | inventaire | `synchronisation:arbitrer` | US-075 |
| POST | `/zones-inventaire/{id}/retrait` | inventaire | `campagne:ouvrir` | US-075 |
| GET | `/campagnes-inventaire/{id}/avancement` | inventaire | `campagne:lire` | US-076 |
| GET | `/campagnes-inventaire/{id}/avancement/rythme` | inventaire | `campagne:lire` | US-076 |
| GET | `/campagnes-inventaire/{id}/avancement/export` | inventaire | `campagne:lire` | US-076 |
| GET | `/campagnes-inventaire/{id}/anomalies` | inventaire | `campagne:lire` | US-076 |
| POST | `/campagnes-inventaire/{id}/rapprochement` | inventaire | `campagne:creer` | US-077 |
| GET | `/campagnes-inventaire/{id}/resultats` | inventaire | `campagne:lire` | US-077 |
| GET | `/campagnes-inventaire/{id}/ecarts` | inventaire | `campagne:lire` | US-077, US-078 |
| POST | `/ecarts-inventaire/{id}/decision` | inventaire | `ecart:traiter` | US-078 |
| POST | `/ecarts-inventaire/decisions` | inventaire | `ecart:traiter` | US-078 |
| POST | `/campagnes-inventaire/{id}/lots-regularisation` | inventaire | `ecart:traiter` | US-078 |
| GET | `/lots-regularisation/{id}` | inventaire | `campagne:lire` | US-078 |
| POST | `/lots-regularisation/{id}/soumission` | inventaire | `ecart:traiter` | US-078, US-091 |
| POST | `/campagnes-inventaire/{id}/validation` | inventaire | `campagne:cloturer` | US-079 |
| GET | `/campagnes-inventaire/{id}/documents` | inventaire | `campagne:lire` | US-079 |
| POST | `/campagnes-inventaire/{id}/commission/remplacements` | inventaire | `campagne:ouvrir` | US-079 |
| GET | `/exercices` | comptabilite | `exercice:lire` | US-050, US-007 |
| POST | `/exercices` | comptabilite | `exercice:gerer` | US-050 |
| GET | `/exercices/{id}` | comptabilite | `exercice:lire` | US-050 |
| DELETE | `/exercices/{id}` | comptabilite | `exercice:gerer` | US-050 |
| GET | `/exercices/{id}/periodes` | comptabilite | `exercice:lire` | US-050 |
| GET | `/periodes` | comptabilite | `exercice:lire` | US-050 |
| POST | `/periodes/{id}/cloture` | comptabilite | `periode:cloturer` | US-050, US-058 |
| GET | `/periodes/{id}/controles-cloture` | comptabilite | `exercice:lire` | US-058 |
| POST | `/exercices/{id}/cloture` | comptabilite | `cloture-exercice:creer` | US-058 |
| GET | `/clotures-annuelles/{id}` | comptabilite | `exercice:lire` | US-058 |
| POST | `/clotures-annuelles/{id}/validation` | comptabilite | `cloture-exercice:valider` | US-058 |
| POST | `/clotures-annuelles/{id}/rejet` | comptabilite | `cloture-exercice:valider` | US-058 |
| POST | `/periodes/{id}/reouvertures` | comptabilite | `reouverture:creer` | US-058 |
| POST | `/exercices/{id}/reouvertures` | comptabilite | `reouverture:creer` | US-058 |
| POST | `/reouvertures/{id}/validation` | comptabilite | `reouverture:valider` | US-058 |
| POST | `/reouvertures/{id}/rejet` | comptabilite | `reouverture:valider` | US-058 |
| GET | `/amortissements-derogatoires` | comptabilite | `plan-amortissement:lire` | US-060 |
| GET | `/biens/{id}/derogatoires` | comptabilite | `plan-amortissement:lire` | US-060 |
| GET | `/periodes/{id}` | comptabilite | `exercice:lire` | US-050 |
| GET | `/amortissements` | comptabilite | `plan-amortissement:lire` | US-051, US-053 |
| GET | `/plans-amortissement` | comptabilite | `plan-amortissement:lire` | US-051, US-053 |
| GET | `/plans-amortissement/{id}` | comptabilite | `plan-amortissement:lire` | US-051 |
| GET | `/plans-amortissement/{id}/lignes` | comptabilite | `plan-amortissement:lire` | US-051 |
| GET | `/plans-amortissement/{id}/previsionnel` | comptabilite | `plan-amortissement:lire` | US-051, US-052 |
| GET | `/biens/{id}/plans-amortissement` | comptabilite | `plan-amortissement:lire` | US-028, US-051 |
| POST | `/plans-amortissement/{id}/modifications-parametres` | comptabilite | `plan-amortissement:simuler` | US-051 |
| POST | `/modifications-plan/{id}/validation` | comptabilite | `parametre-comptable:valider` | US-051 |
| POST | `/modifications-plan/{id}/rejet` | comptabilite | `parametre-comptable:valider` | US-051 |
| GET | `/tables-coefficients-degressifs` | comptabilite | `plan-amortissement:lire` | US-051 |
| POST | `/tables-coefficients-degressifs` | comptabilite | `schema-comptable:modifier` | US-051 |
| POST | `/tables-coefficients-degressifs/{id}/validation` | comptabilite | `parametre-comptable:valider` | US-051 |
| POST | `/simulations-plan` | comptabilite | `plan-amortissement:simuler` | US-052 |
| POST | `/simulations-plan/export` | comptabilite | `plan-amortissement:simuler` | US-052 |
| GET | `/operations-valorisation` | comptabilite | `bien:lire-valorisation` | US-054, US-055 |
| POST | `/operations-valorisation` | comptabilite | `operation-valorisation:creer` | US-054, US-055 |
| POST | `/operations-valorisation/apercu` | comptabilite | `operation-valorisation:creer` | US-054 |
| POST | `/operations-valorisation/import` | comptabilite | `operation-valorisation:creer` | US-055 |
| GET | `/operations-valorisation/{id}` | comptabilite | `bien:lire-valorisation` | US-054 |
| POST | `/operations-valorisation/{id}/soumission` | comptabilite | `operation-valorisation:creer` | US-054, US-055 |
| POST | `/operations-valorisation/{id}/validation` | comptabilite | `operation-valorisation:valider` | US-054, US-055 |
| POST | `/operations-valorisation/{id}/rejet` | comptabilite | `operation-valorisation:valider` | US-054, US-055 |
| POST | `/operations-valorisation/{id}/renvoi` | comptabilite | `operation-valorisation:valider` | US-054, US-055 |
| POST | `/operations-valorisation/{id}/annulation` | comptabilite | `operation-valorisation:creer` | US-054, US-055 |
| GET | `/traitements-dotation` | comptabilite | `plan-amortissement:lire` | US-053 |
| POST | `/traitements-dotation` | comptabilite | `traitement-dotation:creer` | US-053, US-060 |
| GET | `/traitements-dotation/{id}` | comptabilite | `plan-amortissement:lire` | US-053 |
| GET | `/traitements-dotation/{id}/anomalies` | comptabilite | `plan-amortissement:lire` | US-053 |
| GET | `/traitements-dotation/{id}/lignes` | comptabilite | `plan-amortissement:lire` | US-053 |
| POST | `/traitements-dotation/{id}/soumission` | comptabilite | `traitement-dotation:creer` | US-053 |
| POST | `/traitements-dotation/{id}/validation` | comptabilite | `traitement-dotation:valider` | US-053 |
| POST | `/traitements-dotation/{id}/rejet` | comptabilite | `traitement-dotation:valider` | US-053 |
| POST | `/traitements-dotation/{id}/annulation` | comptabilite | `traitement-dotation:creer` | US-053 |
| POST | `/biens/{id}/releves-unites` | comptabilite | `traitement-dotation:creer` | US-053 |
| POST | `/releves-unites/import` | comptabilite | `traitement-dotation:creer` | US-053 |
| GET | `/evenements-comptables` | comptabilite | `schema-comptable:lire` | US-056 |
| GET | `/schemas-comptables` | comptabilite | `schema-comptable:lire` | US-056 |
| POST | `/schemas-comptables` | comptabilite | `schema-comptable:modifier` | US-056 |
| GET | `/schemas-comptables/{id}` | comptabilite | `schema-comptable:lire` | US-056 |
| POST | `/schemas-comptables/{id}/versions` | comptabilite | `schema-comptable:modifier` | US-056 |
| PUT | `/schemas-comptables/{id}/versions/{versionSchema}/regles/{regleId}` | comptabilite | `schema-comptable:modifier` | US-056 |
| POST | `/schemas-comptables/{id}/versions/{versionSchema}/soumission` | comptabilite | `schema-comptable:modifier` | US-056 |
| POST | `/schemas-comptables/{id}/versions/{versionSchema}/validation` | comptabilite | `parametre-comptable:valider` | US-056 |
| POST | `/schemas-comptables/{id}/versions/{versionSchema}/rejet` | comptabilite | `parametre-comptable:valider` | US-056 |
| POST | `/schemas-comptables/{id}/controle` | comptabilite | `schema-comptable:lire` | US-056 |
| GET | `/ecritures` | comptabilite | `ecriture:lire` | US-057 |
| GET | `/ecritures/{id}` | comptabilite | `ecriture:lire` | US-057 |
| GET | `/lots-export` | comptabilite | `ecriture:lire` | US-057 |
| POST | `/lots-export` | comptabilite | `ecriture:generer` | US-057 |
| GET | `/lots-export/{id}` | comptabilite | `ecriture:lire` | US-057 |
| GET | `/lots-export/{id}/fichier` | comptabilite | `ecriture:generer` | US-057 |
| GET | `/lots-export/{id}/controle` | comptabilite | `ecriture:lire` | US-057 |
| POST | `/lots-export/{id}/retransmission` | comptabilite | `export-comptable:transmettre` | US-057 |
| POST | `/lots-export/{id}/regeneration` | comptabilite | `ecriture:generer` | US-057 |
| POST | `/regenerations-lot/{id}/validation` | comptabilite | `export-comptable:transmettre` | US-057 |
| POST | `/regenerations-lot/{id}/rejet` | comptabilite | `export-comptable:transmettre` | US-057 |
| POST | `/lots-export/{id}/transmission` | comptabilite | `export-comptable:transmettre` | US-057 |
| POST | `/lots-export/{id}/accuses` | comptabilite | `export-comptable:accuser` | US-057 |
| POST | `/rapprochements-comptables` | comptabilite | `rapprochement-comptable:executer` | US-059 |
| GET | `/rapprochements-comptables/{id}` | comptabilite | `rapprochement-comptable:executer` | US-059 |
| PUT | `/rapprochements-comptables/{id}/justifications/{compte}` | comptabilite | `rapprochement-comptable:executer` | US-059 |
| POST | `/rapprochements-comptables/{id}/soumission` | comptabilite | `rapprochement-comptable:executer` | US-059 |
| POST | `/rapprochements-comptables/{id}/validation` | comptabilite | `rapprochement-comptable:executer` | US-059 |
| POST | `/rapprochements-comptables/{id}/rejet` | comptabilite | `rapprochement-comptable:executer` | US-059 |
| GET | `/dossiers-sortie` | sortie | `dossier-sortie:lire` | US-080, US-081, US-082, US-083 |
| POST | `/dossiers-sortie` | sortie | `dossier-sortie:creer` | US-080, US-083 |
| POST | `/dossiers-sortie/apercu-masse` | sortie | `dossier-sortie:creer` | US-080 |
| GET | `/dossiers-sortie/{id}` | sortie | `dossier-sortie:lire` | US-080 |
| PATCH | `/dossiers-sortie/{id}` | sortie | `dossier-sortie:creer` | US-080 |
| POST | `/dossiers-sortie/{id}/lignes` | sortie | `dossier-sortie:creer` | US-080 |
| DELETE | `/dossiers-sortie/{id}/lignes/{ligneId}` | sortie | `dossier-sortie:creer` | US-080 |
| POST | `/dossiers-sortie/{id}/soumission` | sortie | `dossier-sortie:creer` | US-080 |
| POST | `/dossiers-sortie/{id}/annulation` | sortie | `dossier-sortie:creer` | US-080 |
| GET | `/commissions-reforme` | sortie | `dossier-sortie:lire` | US-081 |
| POST | `/commissions-reforme` | sortie | `avis-reforme:emettre` | US-081 |
| GET | `/commissions-reforme/{id}` | sortie | `dossier-sortie:lire` | US-081 |
| PATCH | `/commissions-reforme/{id}` | sortie | `avis-reforme:emettre` | US-081 |
| POST | `/commissions-reforme/{id}/seances` | sortie | `avis-reforme:emettre` | US-081 |
| POST | `/dossiers-sortie/{id}/examen` | sortie | `avis-reforme:emettre` | US-081 |
| PUT | `/dossiers-sortie/{id}/lignes/{ligneId}/avis` | sortie | `avis-reforme:emettre` | US-081 |
| POST | `/dossiers-sortie/{id}/pv-reforme` | sortie | `avis-reforme:emettre` | US-081 |
| GET | `/pv-reforme/{id}` | sortie | `dossier-sortie:lire` | US-081 |
| POST | `/pv-reforme/{id}/signatures` | sortie | `avis-reforme:emettre` | US-081, US-094 |
| POST | `/pv-reforme/{id}/soumission` | sortie | `avis-reforme:emettre` | US-081 |
| POST | `/dossiers-sortie/{id}/approbation` | sortie | `pv-reforme:approuver` | US-081 |
| POST | `/dossiers-sortie/{id}/rejet` | sortie | `pv-reforme:approuver` | US-081 |
| POST | `/dossiers-sortie/{id}/renvoi` | sortie | `pv-reforme:approuver` | US-081 |
| POST | `/dossiers-sortie/{id}/execution` | sortie | `sortie:executer` | US-082, US-083 |
| POST | `/dossiers-sortie/{id}/execution/apercu` | sortie | `sortie:executer` | US-082 |
| GET | `/executions-sortie/{id}` | sortie | `dossier-sortie:lire` | US-082 |
| POST | `/executions-sortie/{id}/soumission` | sortie | `sortie:executer` | US-082, US-083 |
| POST | `/executions-sortie/{id}/validation` | sortie | `sortie:valider` | US-082, US-083 |
| POST | `/executions-sortie/{id}/rejet` | sortie | `sortie:valider` | US-082, US-083 |
| POST | `/executions-sortie/{id}/renvoi` | sortie | `sortie:valider` | US-082, US-083 |
| GET | `/executions-sortie/{id}/ordre-sortie` | sortie | `dossier-sortie:lire` | US-082 |
| POST | `/dossiers-sortie/{id}/cloture` | sortie | `sortie:executer` | US-082 |
| GET | `/declarations-perte` | sortie | `dossier-sortie:lire` | US-083 |
| POST | `/declarations-perte` | sortie | `perte-vol:declarer` | US-083, US-047 |
| GET | `/declarations-perte/{id}` | sortie | `dossier-sortie:lire` | US-083 |
| POST | `/declarations-perte/{id}/qualification` | sortie | `perte-vol:qualifier` | US-083 |
| POST | `/declarations-perte/{id}/rejet` | sortie | `perte-vol:qualifier` | US-083 |
| POST | `/declarations-perte/{id}/levee-imputation` | sortie | `perte-vol:qualifier` | US-083, US-042 |
| POST | `/dossiers-sortie/{id}/lignes/{ligneId}/retrouve` | sortie | `dossier-sortie:creer` | US-083 |
| POST | `/dossiers-sortie/{id}/indemnites` | sortie | `sortie:executer` | US-083 |
| POST | `/indemnites/{id}/validation` | sortie | `sortie:valider` | US-083 |
| POST | `/indemnites/{id}/rejet` | sortie | `sortie:valider` | US-083 |
| GET | `/types-piece` | workflow | `circuit:lire` | US-090 |
| GET | `/definitions-circuit` | workflow | `circuit:lire` | US-090 |
| POST | `/definitions-circuit` | workflow | `circuit:modifier` | US-090 |
| GET | `/definitions-circuit/{id}` | workflow | `circuit:lire` | US-090 |
| PATCH | `/definitions-circuit/{id}` | workflow | `circuit:modifier` | US-090 |
| POST | `/definitions-circuit/{id}/soumission` | workflow | `circuit:modifier` | US-090 |
| POST | `/definitions-circuit/{id}/approbation` | workflow | `circuit:valider` | US-090 |
| POST | `/definitions-circuit/{id}/rejet` | workflow | `circuit:valider` | US-090 |
| POST | `/definitions-circuit/{id}/simulation` | workflow | `circuit:modifier` | US-090 |
| GET | `/taches` | workflow | `authentifie` | US-091 |
| GET | `/taches/{id}` | workflow | `authentifie` | US-091 |
| POST | `/taches/{id}/prise-en-charge` | workflow | `authentifie` | US-091 |
| POST | `/taches/{id}/approbation` | workflow | `authentifie` | US-091 |
| POST | `/taches/{id}/rejet` | workflow | `authentifie` | US-091 |
| POST | `/taches/{id}/renvoi` | workflow | `authentifie` | US-091 |
| POST | `/taches/{id}/demande-avis` | workflow | `authentifie` | US-091 |
| POST | `/taches/{id}/delegation` | workflow | `authentifie` | US-091 |
| POST | `/taches/{id}/reponse-avis` | workflow | `authentifie` | US-091 |
| POST | `/taches/{id}/signature` | workflow | `authentifie` | US-094, US-079, US-081 |
| POST | `/taches/approbations` | workflow | `authentifie` | US-091 |
| GET | `/instances-circuit/{id}` | workflow | `circuit:lire` | US-091, US-044 |
| GET | `/documents` | document | `document:lire` | US-026, US-092 |
| POST | `/documents` | document | `document:deposer` | US-026, US-092 |
| GET | `/documents/conservation-depassee` | document | `document:retirer` | US-092 |
| GET | `/documents/{id}` | document | `document:lire` | US-092 |
| GET | `/documents/{id}/versions` | document | `document:lire` | US-092 |
| POST | `/documents/{id}/versions` | document | `document:deposer` | US-026, US-092 |
| POST | `/documents/{id}/retrait` | document | `document:retirer` | US-026, US-092 |
| GET | `/documents/{id}/contenu` | document | `document:lire` | US-026, US-092 |
| GET | `/documents/{id}/signatures` | document | `document:lire` | US-094 |
| GET | `/documents/{id}/reedition` | document | `document:lire` | US-093 |
| GET | `/{objetType}/{objetId}/commentaires` | document | `document:lire` | US-092 |
| POST | `/{objetType}/{objetId}/commentaires` | document | `document:deposer` | US-092 |
| GET | `/modeles-document` | document | `modele-document:gerer` | US-093 |
| POST | `/modeles-document` | document | `modele-document:gerer` | US-093 |
| GET | `/modeles-document/{id}` | document | `modele-document:gerer` | US-093 |
| PATCH | `/modeles-document/{id}` | document | `modele-document:gerer` | US-093 |
| POST | `/modeles-document/{id}/apercu` | document | `modele-document:gerer` | US-093 |
| POST | `/modeles-document/{id}/soumission` | document | `modele-document:gerer` | US-093 |
| POST | `/modeles-document/{id}/approbation` | document | `circuit:valider` | US-093 |
| POST | `/modeles-document/{id}/rejet` | document | `circuit:valider` | US-093 |
| GET | `/types-document/{typeDocument}/variables` | document | `modele-document:gerer` | US-093 |
| POST | `/verification/{jeton}/comparaison` | document | `public` | US-093 |
| GET | `/notifications` | notification | `authentifie` | US-095 |
| POST | `/notifications/{id}/lecture` | notification | `authentifie` | US-095 |
| POST | `/notifications/lecture-globale` | notification | `authentifie` | US-095 |
| GET | `/notifications/envois` | notification | `audit:lire` | US-095 |
| GET | `/moi/preferences-notification` | notification | `authentifie` | US-095 |
| PUT | `/moi/preferences-notification` | notification | `authentifie` | US-095 |
| GET | `/tableau-de-bord` | reporting | `tableau-bord:lire` | US-100, US-104 |
| GET | `/tableau-de-bord/export` | reporting | `tableau-bord:lire` | US-100 |
| GET | `/rapports` | reporting | `etat:produire` | US-101 |
| GET | `/rapports/productions` | reporting | `etat:produire` | US-101 |
| GET | `/rapports/{codeEtat}` | reporting | `etat:produire` | US-101, US-104, US-079, US-043, US-006 |
| GET | `/sources-rapport` | reporting | `rapport:construire` | US-102 |
| GET | `/rapports-personnalises` | reporting | `rapport:construire` | US-102 |
| POST | `/rapports-personnalises` | reporting | `rapport:construire` | US-102 |
| GET | `/rapports-personnalises/{id}` | reporting | `rapport:construire` | US-102 |
| PATCH | `/rapports-personnalises/{id}` | reporting | `rapport:construire` | US-102 |
| POST | `/rapports-personnalises/{id}/execution` | reporting | `rapport:construire` | US-102 |
| POST | `/rapports-personnalises/{id}/partages` | reporting | `rapport:construire` | US-102 |
| POST | `/rapports-personnalises/{id}/planifications` | reporting | `rapport:construire` | US-102 |
| GET | `/rapports-personnalises/{id}/donnees` | reporting | `rapport:construire` | US-102 |
| GET | `/comptes-service-bi` | reporting | `parametre-technique:modifier` | US-102 |
| POST | `/comptes-service-bi` | reporting | `parametre-technique:modifier` | US-102 |
| POST | `/comptes-service-bi/{id}/approbation` | reporting | `attribution:approuver` | US-102 |
| POST | `/exports-reversibilite` | reporting | `export-reversibilite:creer` | US-103 |
| GET | `/exports-reversibilite/{id}` | reporting | `export-reversibilite:creer` | US-103 |
| POST | `/exports-reversibilite/{id}/approbation` | reporting | `export-reversibilite:valider` | US-103 |
| POST | `/exports-reversibilite/{id}/rejet` | reporting | `export-reversibilite:valider` | US-103 |
| GET | `/exports-reversibilite/{id}/volumes/{numeroVolume}` | reporting | `export-reversibilite:creer` | US-103 |
| GET | `/exports-reversibilite/{id}/manifeste` | reporting | `export-reversibilite:creer` | US-103 |
| GET | `/audit/entrees` | audit | `audit:lire` | US-006 |
| GET | `/audit/connexions` | audit | `audit:lire` | US-006 |
| POST | `/audit/verifications-integrite` | audit | `audit:verifier-integrite` | US-006 |
| GET | `/imports` | imports | `import:lire` | US-019, US-020 |
| POST | `/imports` | imports | `import-referentiel:executer` | US-019, US-020, US-002 |
| GET | `/imports/{id}` | imports | `import:lire` | US-019 |
| GET | `/imports/{id}/rapport` | imports | `import:lire` | US-019 |
| GET | `/reprises` | imports | `reprise:lire` | US-031 |
| POST | `/reprises` | imports | `reprise:executer` | US-031 |
| GET | `/reprises/{id}` | imports | `reprise:lire` | US-031 |
| POST | `/reprises/{id}/controle-a-blanc` | imports | `reprise:executer` | US-031 |
| POST | `/reprises/{id}/rapprochement` | imports | `reprise:executer` | US-031 |
| POST | `/reprises/{id}/validation-totaux` | imports | `reprise:valider-totaux` | US-031 |
| POST | `/reprises/{id}/chargement` | imports | `reprise:executer` | US-031 |
| GET | `/reprises/{id}/rapport` | imports | `reprise:lire` | US-031 |
| POST | `/entites/{id}/reprise/cloture` | imports | `reprise:autoriser-chargement` | US-031 |
| GET | `/taches-asynchrones` | taches-asynchrones | `authentifie` | US-019, US-053, US-101 |
| GET | `/taches-asynchrones/{id}` | taches-asynchrones | `authentifie` | US-019, US-053, US-101 |
| GET | `/taches-asynchrones/{id}/resultat` | taches-asynchrones | `authentifie` | US-023, US-027, US-101 |
| POST | `/taches-asynchrones/{id}/annulation` | taches-asynchrones | `authentifie` | US-019 |
