# Exigences de sécurité applicative — OWASP ASVS 4.0.3 niveau 2 décliné pour le SIGP

| Champ | Valeur |
|-------|--------|
| Phase | 7 — Sécurité et conformité |
| Version / date | 1.0 — 30/11/2026 |
| Statut | Arrêté par la MOE — Q-103 et Q-104 à confirmer (RSSI / DSI) |
| Entrées | CDC §6.1 SEC-01 à 09, §17 (API) ; ENF-SEC-01 à 10, ENF-ARC-05/06, ENF-API-01, ENF-PI-01, ENF-EXP-04, ENF-DON-04 ; dossier d'architecture §3, §6.7, §8 ; `matrice-rbac.md` ; `analyse-risques.md` |
| Référentiel | OWASP Application Security Verification Standard **4.0.3**, niveau 2 (applications traitant des données sensibles ou à valeur) |

---

## 0. Conventions

- Les identifiants `ASVS x.y.z` renvoient à ASVS 4.0.3 ; un même tableau regroupe parfois
  plusieurs exigences voisines. Les exigences propres au SIGP, sans équivalent direct dans
  ASVS, sont notées `SIGP-nn`.
- Les exigences ASVS de niveau 2 **non applicables** (SOAP, GraphQL, gestion mémoire des
  langages non gérés, etc.) sont listées au §16 avec leur justification.
- **Vérification** :

| Code | Mode |
|------|------|
| TA | Test automatisé (unitaire, intégration, E2E, contrat) exécuté en CI, bloquant |
| CI | Contrôle automatique de pipeline (SAST, SCA, détection de secrets, lint OpenAPI, analyse d'image, analyse de configuration) |
| RV | Revue (code, configuration, document) tracée dans la demande de fusion ou un PV |
| TI | Test d'intrusion par un tiers avant mise en production puis annuel (ENF-SEC-06) |
| EX | Essai d'exploitation documenté (restauration, rotation de clé, exercice) |

- **Composants** (dossier d'architecture §3) : `WEB` (React), `BFF` (couche session de
  l'API), `API` (NestJS), `WRK` (workers), `MOB` (React Native), `KC` (Keycloak), `PG`
  (PostgreSQL), `RD` (Redis), `S3` (MinIO), `GOT` (Gotenberg), `AV` (ClamAV), `RP` (ingress
  / reverse proxy), `K8S`, `CICD`, `OBS` (observabilité), `BAO` (coffre de secrets, Q-104).

---

## V1 — Architecture, conception et modélisation des menaces

| ASVS | Exigence adaptée au SIGP | Mise en œuvre | Vérif. |
|------|--------------------------|---------------|--------|
| 1.1.1, 1.1.2 | Cycle de développement sécurisé ; modélisation des menaces à chaque lot et à chaque changement d'architecture | `analyse-risques.md` révisée par lot ; rubrique « menaces » dans le modèle d'ADR | RV |
| 1.1.3 | Chaque story porte ses contraintes de sécurité (permissions, SoD, audit) | Section Permissions du gabarit de story ; report des décisions de `matrice-rbac.md` §8 | RV |
| 1.1.4, 1.1.5 | Frontières de confiance documentées : Internet / ingress, ingress / API, API / données, terminal mobile, ERP, AD | Vue des conteneurs (architecture §3) annotée ; NetworkPolicies alignées | RV |
| 1.1.6 | Contrôles de sécurité centralisés et réutilisés | Garde d'autorisation NestJS unique + service `Autorisation.exiger(permission, objet)` appelé par chaque cas d'usage ; validation par schéma unique ; journal d'audit unique | RV, TA |
| 1.2.1 | Comptes système à privilèges minimaux, distincts par composant | Rôles PostgreSQL `sigp_owner` (migrations), `sigp_app` (DML sans `UPDATE`/`DELETE` sur l'audit), `sigp_read` (réplica, états), `sigp_bi` ; comptes MinIO par bucket ; conteneurs non root | RV, TA |
| 1.2.2, 1.2.3 | Communications inter-composants authentifiées ; un seul mécanisme d'authentification utilisateur | OIDC Keycloak pour web et mobile ; mTLS / identifiants courts pour `SVC_ERP` ; mots de passe de service issus de `BAO` | RV |
| 1.4.1, 1.4.4, 1.4.5 | Contrôle d'accès sur un point de confiance unique, fondé sur permission × attributs (périmètre, seuil, désignation) | Modèle de `matrice-rbac.md` §3 ; filtrage SQL + RLS (D-11) | TA |
| 1.5.1 à 1.5.4 | Exigences d'entrée / sortie définies ; validation sur la couche de service ; encodage au plus près de l'interprète ; pas de désérialisation d'objets non fiables | Schémas OpenAPI 3.1 (contract-first) ; DTO `class-validator` ; React (échappement par défaut) ; JSON seulement | CI, TA |
| 1.6.1 à 1.6.4 | Politique de gestion des clés ; clés hors du code ; clés remplaçables ; aucun secret côté client | §V6 ; `BAO` ; aucun secret dans l'application web ni mobile (client public OIDC + PKCE) | RV, EX |
| 1.7.1, 1.7.2 | Format de journal commun ; envoi vers un système distant protégé | JSON structuré (OpenTelemetry), envoi vers `OBS` hors de portée des administrateurs applicatifs | RV |
| 1.8.1, 1.8.2 | Données sensibles identifiées et classées, niveau de protection défini | Classification §1.1 ci-dessous | RV |
| 1.9.1, 1.9.2 | Flux inter-composants chiffrés et authentifiés | §V9 | TA, RV |
| 1.10.1 | Gestion du code source avec revue obligatoire | Branches protégées, revue par un second développeur, CI verte avant fusion | CI |
| 1.11.1, 1.11.2 | Flux métier à forte valeur documentés et sûrs en concurrence | Machine à états du bien ; verrouillage optimiste `ETag` / `If-Match` ; contraintes d'exclusion (affectations) ; numérotation dans la transaction (architecture §6.2) | TA |
| 1.12.2 | Fichiers téléversés servis hors du domaine de l'application | `S3` exposé sur un nom d'hôte distinct (`fichiers.<domaine>`), sans cookie, téléchargement en pièce jointe | RV, TI |
| 1.14.1, 1.14.5 | Ségrégation des composants, conteneurisation | Espaces de noms Kubernetes séparés (application, données, identité, observabilité) ; NetworkPolicies refus par défaut ; Pod Security « restricted » | RV, CI |
| 1.14.2 à 1.14.4 | Binaires signés, pipeline signalant les composants obsolètes, déploiement sécurisé automatisé | Images signées (cosign) et vérifiées à l'admission ; SCA ; Helm versionné | CI |

### 1.1 Classification des données [MOE]

| Classe | Contenu | Exigences minimales |
|--------|---------|---------------------|
| C1 — Publique | Page de vérification d'un document (n° et nom du titulaire) | Intégrité |
| C2 — Interne | Référentiels (structures, localisations, catégories, fournisseurs) | Authentification, périmètre |
| C3 — Confidentielle | Registre des biens, valorisation, écritures, documents, données personnelles (agents, géolocalisation, photos, signatures), journaux | Périmètre, chiffrement au repos, exports maîtrisés, journalisation des accès sensibles |
| C4 — Secrète | Secrets, clés de chiffrement et de signature, secrets TOTP, sauvegardes | Coffre, accès nominatif, double détention des secrets maîtres |

---

## V2 — Authentification

| ASVS | Exigence adaptée au SIGP | Mise en œuvre | Vérif. |
|------|--------------------------|---------------|--------|
| 2.1.1, 2.1.2, 2.1.9 | Comptes locaux : ≥ 12 caractères, ≥ 64 autorisés, pas de règle de composition imposée | Politique de mot de passe `KC` (royaume `sigp`) ; comptes AD : politique AD | TA, RV |
| 2.1.7 | Refus des mots de passe compromis ou courants | Liste noire locale `KC` (sans appel à un service externe, souveraineté) | TA |
| 2.1.10 | Pas de rotation périodique imposée | **Écart avec CDC RG-ADM-02** (expiration à 90 jours) — Q-103 : paramètre conservé, appliqué aux comptes locaux | RV |
| 2.2.1 | Anti-automatisation : verrouillage après 5 échecs, alerte | Détection de force brute `KC` (RG-ADM-02, ENF-SEC-10) ; limitation de débit sur `/realms/*/login-actions` (§17) | TA |
| 2.2.2 | Authentificateurs faibles (SMS) limités au secours | OTP SMS refusé pour ASY, AFO, DIR, DPA, DAF ; ailleurs, secours seulement (Q-45) | TA |
| 2.2.3 | Notification à l'utilisateur après changement de facteur, de mot de passe ou connexion depuis un nouvel appareil | Événements `KC` → module `notification` | TA |
| 2.3.1 | Identifiants initiaux aléatoires et à usage unique | Invitation par lien à usage unique (US-002), expiration 72 h | TA |
| 2.4.1 à 2.4.5 | Stockage des mots de passe résistant au cassage | Comptes locaux dans `KC` (PBKDF2-SHA512, itérations ≥ valeur recommandée de la version déployée) ; comptes AD non stockés | RV |
| 2.5.1 à 2.5.6 | Récupération sûre, pas de question secrète, pas de compte par défaut | Réinitialisation par lien à usage unique et MFA ; comptes par défaut supprimés ; réinitialisation du second facteur par l'ASY seulement après vérification d'identité (US-002) | TA, TI |
| 2.7.1 à 2.7.4, 2.7.6 | OTP hors bande : durée ≤ 10 min, usage unique, limité | OTP SMS : 6 chiffres, 5 min, usage unique, 3 essais | TA |
| 2.8.1 à 2.8.4 | TOTP : fenêtre limitée, usage unique, algorithme conforme | TOTP RFC 6238 (30 s, 6 chiffres, tolérance ± 1 pas), rejeu refusé, codes de secours à usage unique | TA |
| 2.9 | (Facteurs cryptographiques) | FIDO2 / WebAuthn évalué en L2 pour DPA, DAF, ASY (`analyse-risques.md` §7) | — |
| 2.10.1 à 2.10.4 | Secrets de service non statiques, hors du code, dans un coffre | `SVC_ERP` : *client credentials* + mTLS, secret tournant ; secrets applicatifs dans `BAO` (§V6) | CI, RV |
| SIGP-01 | MFA obligatoire pour les rôles sensibles (`matrice-rbac.md` §2.1, E-19) ; activation d'une attribution sensible seulement après enrôlement | Politique d'authentification `KC` conditionnée au rôle ; contrôle à l'activation | TA |
| SIGP-02 | Mobile : connexion OIDC + PKCE par le navigateur système ; déverrouillage hors ligne par PIN (6 chiffres minimum) pendant 7 jours au plus après la dernière authentification en ligne (paramétrable de 5 à 10 jours) ; après 5 PIN erronés, verrouillage exigeant une ré-authentification en ligne, **sans perte des constats** chiffrés (Q-75) ; effacement des données locales seulement sur révocation du terminal ou par le MDM | `MOB` (AppAuth / `expo-auth-session`, `expo-secure-store`) | TA, TI |

---

## V3 — Gestion des sessions

| ASVS | Exigence adaptée au SIGP | Mise en œuvre | Vérif. |
|------|--------------------------|---------------|--------|
| 3.1.1 | Aucun jeton de session dans l'URL | Web : cookie BFF ; mobile : en-tête `Authorization` | TA |
| 3.2.1 à 3.2.3 | Nouveau jeton à l'authentification, entropie ≥ 64 bits, stockage sûr | Identifiant de session BFF aléatoire 256 bits ; jetons OIDC conservés côté serveur (`RD`), jamais dans le navigateur | TA |
| 3.3.1 à 3.3.4 | Déconnexion effective ; expiration après 30 min d'inactivité (paramétrable, US-001) et 10 h au maximum ; fermeture de toutes les sessions possible ; liste des sessions visible | `KC` (SSO idle 30 min, max 10 h) ; jeton d'accès 10 min ; rafraîchissement rotatif à usage unique ; US-002 « Sessions actives » | TA |
| 3.4.1 à 3.4.5 | Cookies `Secure`, `HttpOnly`, `SameSite=Strict`, préfixe `__Host-`, `Path=/` | `__Host-sigp_session` | TA |
| 3.5.1 à 3.5.3 | Révocation des jetons OAuth ; jetons sans état signés et vérifiés | Suspension d'un compte ⇒ révocation `KC` + purge des sessions BFF + refus des jetons en cours (contrôle de statut par requête, US-001 « Compte suspendu ») ; vérification de signature et d'audience des JWT | TA |
| 3.7.1 | Ré-authentification avant action sensible | Step-up MFA (< 5 min, `acr` exigé) pour les permissions `S2` (`matrice-rbac.md` §4) | TA |
| SIGP-03 | Terminal mobile : jeton de rafraîchissement lié au terminal enregistré, révocable ; paquet hors ligne expirant 7 jours après téléchargement | `MOB` + API `terminaux` (enregistrement, révocation) | TA |

---

## V4 — Contrôle d'accès

| ASVS | Exigence adaptée au SIGP | Mise en œuvre | Vérif. |
|------|--------------------------|---------------|--------|
| 4.1.1 | Contrôle sur le serveur, jamais seulement dans l'interface | Garde globale « refus par défaut » + `x-permission` obligatoire sur chaque opération OpenAPI | CI, TA |
| 4.1.2 | Attributs de contrôle non modifiables par l'utilisateur | Rôles, périmètre, seuil lus en base par le serveur ; `entiteId`, `initiateurId`, `statut` ignorés dans les corps de requête | TA |
| 4.1.3 | Moindre privilège | `matrice-rbac.md` (148 permissions, besoin d'en connaître) | RV, TA |
| 4.1.5 | Échec sûr | Toute exception du service d'autorisation ⇒ refus | TA |
| 4.2.1 | Protection contre l'accès direct aux objets (IDOR) | Chargement par identifiant **et** périmètre ; `404` hors périmètre (RG-T01) ; RLS `PG` (`app.entites` positionné par transaction) | TA, TI |
| 4.2.2 | Protection CSRF | `SameSite=Strict` + jeton anti-CSRF (double soumission) sur toute méthode non sûre du BFF | TA |
| 4.3.1 | Interfaces d'administration protégées par MFA | Console `KC`, écrans d'administration SIGP, MinIO, Grafana : MFA + accès par le bastion seulement pour les consoles techniques | TA, RV |
| 4.3.2 | Pas de listage de répertoires ni de métadonnées exposées | `RP` et `S3` (buckets privés, pas de listage public) | TI |
| 4.3.3 | Autorisation supplémentaire pour les opérations à forte valeur | Séparation des tâches R-SOD-01 à 10, seuils, step-up | TA |

### 4.1 Tests d'accès paramétrés (route × rôle × situation) — M-41

1. **Source unique** : `rbac.yaml` (transcription de `matrice-rbac.md`) et `x-permission`
   de chaque opération OpenAPI. Un test de cohérence échoue si une opération n'a pas de
   permission, si une permission n'existe pas dans la matrice, ou si la matrice et le YAML
   divergent.
2. **Monde de test** : deux entités (`ENT01`, `ENT02`), deux sites par entité, deux
   structures par site, deux catégories ; un utilisateur par rôle (15) attribué sur
   `ENT01 / Site A / Structure S1` avec un seuil `CHS` et `DPA` connu ; un détenteur `D1`
   et un détenteur `D2` ; un jeu d'objets par ressource dans chaque situation.
3. **Situations testées pour chaque opération et chaque rôle** :

| Code | Situation | Résultat attendu si la permission est accordée | Si refusée |
|------|-----------|-----------------------------------------------|-----------|
| S-IN | Objet dans le périmètre | `2xx` | `403 ACCES_REFUSE` |
| S-ENT | Objet d'une autre entité | `404` | `404` |
| S-SITE | Autre site de la même entité (attribution limitée au site) | `404` (lecture) / `403` (action sur objet lisible par une autre attribution) | idem |
| S-STR | Autre structure (rôles `St`) | `404` / `403` | idem |
| S-SEUIL | Montant au-delà du seuil (permissions `M`) | `403 SEUIL_DEPASSE` | `403` |
| S-PROPRE | Bien ou pièce d'un autre détenteur (rôles `P`) | `404` | `404` |
| S-DESIG | Zone ou dossier non désigné (rôles `Z`) | `404` | `404` |
| S-SOD | L'utilisateur est l'initiateur, le bénéficiaire ou valideur d'une autre étape | `403 SEPARATION_DES_TACHES` | `403` |
| S-STEP | Permission `S2` sans ré-authentification récente | `401 REAUTHENTIFICATION_REQUISE` | `403` |
| S-SUSP | Compte suspendu pendant la session | `401` | `401` |

4. **Listes, exports, états, recherche** : pour chaque rôle, le nombre et les identifiants
   des éléments renvoyés sont comparés à l'ensemble attendu (aucune fuite, aucun manque) ;
   les colonnes de valorisation sont absentes sans `bien:lire-valorisation`.
5. **Affectation de masse** : chaque `POST`/`PATCH` est rejoué avec des champs protégés
   (`entiteId`, `statut`, `initiateurId`, `valeurOrigine` après dotation) : ils sont
   refusés (`422`) ou ignorés, jamais appliqués.
6. **RLS** : test SQL direct avec le rôle `sigp_app` et `app.entites = ENT01` : aucune ligne
   de `ENT02` lisible ni modifiable, sur toutes les tables portant `entite_id`.
7. **Couverture exigée** : 100 % des opérations × 15 rôles × situations applicables ; le
   rapport de couverture est un artefact de CI ; toute régression bloque la fusion.

---

## V5 — Validation, assainissement et encodage

| ASVS | Exigence adaptée au SIGP | Mise en œuvre | Vérif. |
|------|--------------------------|---------------|--------|
| 5.1.1 à 5.1.4 | Validation positive et typée de toutes les entrées ; protection contre l'affectation de masse et la pollution de paramètres | Validation OpenAPI à l'entrée (types, formats, bornes, énumérations) ; DTO en liste blanche (`whitelist`, `forbidNonWhitelisted`) ; montants en chaînes décimales validées (D-10) ; attributs dynamiques validés par JSON Schema de la catégorie (D-04) | TA, CI |
| 5.1.5 | Redirections sur liste blanche | `redirect_uri` OIDC enregistrées strictement dans `KC` ; aucune redirection ouverte | TA |
| 5.2.1, 5.2.2 | Assainissement des contenus riches | Pas d'éditeur HTML pour les utilisateurs métier ; modèles de documents (US-093) : moteur de gabarits sans logique, liste blanche de balises, assainissement côté serveur | TA |
| 5.2.4, 5.2.5, 5.2.8 | Pas d'évaluation dynamique ni d'injection de gabarit | Gabarits pré-compilés, variables échappées, aucune expression utilisateur évaluée | RV, TI |
| 5.2.6, 12.6.1 | Protection SSRF | `GOT` sans accès réseau sortant (NetworkPolicy) ; ressources des PDF (logo, polices) injectées en ligne par l'API ; aucune URL fournie par l'utilisateur n'est appelée côté serveur | TA, TI |
| 5.2.7 | SVG scriptés interdits | SVG refusé au téléversement (§V12) ; logos en PNG / JPG | TA |
| 5.3.1, 5.3.3 | Encodage de sortie selon le contexte | React (échappement par défaut, `dangerouslySetInnerHTML` interdit par règle ESLint) ; e-mails en texte ou gabarits échappés | CI, TA |
| 5.3.4, 5.3.5 | Requêtes paramétrées | Requêtes SQL paramétrées ; tri et filtres dynamiques sur liste blanche de colonnes ; opérateurs `JSONB` paramétrés | CI (SAST), TA |
| 5.3.7 | Injection LDAP | Recherche d'annuaire déléguée à `KC` ; filtres échappés | TA |
| 5.3.8 | Injection de commandes système | Aucun appel shell ; conversions par API (`GOT`, `AV`) | CI |
| 5.5.2 à 5.5.4 | Analyseurs XML / désérialisation sûrs | Aucun XML accepté en L1 ; import Excel par bibliothèque sans entités externes ; `JSON.parse` uniquement | CI, TA |
| SIGP-04 | Neutralisation des formules dans les exports et imports tableur (cellules commençant par `=`, `+`, `-`, `@`, tabulation, retour chariot) | Préfixe d'apostrophe à l'export ; à l'import, refus des formules dans les champs texte | TA |
| SIGP-05 | Messages d'erreur métier en français sans donnée technique (erreurs RFC 9457 avec `code` et `regle`) | Filtre d'exception global | TA |

---

## V6 — Cryptographie stockée, secrets et clés

| ASVS | Exigence adaptée au SIGP | Mise en œuvre | Vérif. |
|------|--------------------------|---------------|--------|
| 6.1.1, 6.1.3, 8.3.7 | Données personnelles et financières chiffrées au repos en AES-256 (ENF-SEC-05) | `PG` : volumes LUKS2 (AES-256-XTS) ; `S3` : chiffrement côté serveur SSE-KMS (AES-256-GCM) avec clés gérées dans `BAO` via KES ; `RD` : volume chiffré ; sauvegardes pgBackRest `aes-256-cbc` | RV, EX |
| 6.2.1 à 6.2.5 | Algorithmes éprouvés, modes et IV corrects, pas d'algorithme obsolète | Bibliothèques standard (OpenSSL, `node:crypto`) ; AES-GCM / ChaCha20-Poly1305, SHA-256, Ed25519 ; MD5 et SHA-1 interdits hors TOTP RFC 6238 | CI (SAST), RV |
| 6.3.1, 6.3.2 | Aléa cryptographique | `crypto.randomUUID()` (UUID v4) pour les identifiants générés hors ligne et les jetons ; `crypto.randomBytes` pour les jetons de vérification | CI |
| 6.4.1, 6.4.2 | Gestion des clés dans un coffre ; matériel de clé non exposé à l'application | `BAO` (moteur *transit* pour la signature de l'ancrage d'audit et des QR d'authenticité ; l'application demande une signature, ne détient pas la clé) | RV, EX |
| SIGP-06 | **Mobile** : base SQLCipher 4 (AES-256) dont la clé aléatoire de 256 bits est protégée par le Keystore Android / Keychain iOS ; photos et signatures en attente stockées chiffrées (AES-256-GCM) dans le bac à sable de l'application ; aucune donnée en stockage externe | `MOB` (D-07) | TA, TI |
| SIGP-07 | **Secrets** (Q-104) : coffre OpenBao (ou HashiCorp Vault si la DSI en dispose) en haute disponibilité (3 nœuds, Raft) ; descellement par parts de Shamir réparties entre DSI et RSSI ; synchronisation vers Kubernetes par External Secrets Operator ; chiffrement d'etcd au repos ; rotation trimestrielle des mots de passe de service ; aucun secret dans le dépôt (détection de secrets en CI et en pré-commit) | `BAO`, `K8S`, `CICD` | CI, EX |
| SIGP-08 | **Séquestre des clés de sauvegarde** : clé de chiffrement des sauvegardes et instantané du coffre conservés hors ligne sous double contrôle, pour restaurer même si le coffre est détruit | Procédure d'exploitation | EX (test trimestriel) |
| SIGP-09 | **Ancrage de la piste d'audit** : chaque jour, l'empreinte de tête de chaque partition est signée (Ed25519, `BAO` transit) et déposée dans un bucket à verrouillage d'objet (mode conformité) et envoyée à l'auditeur | `WRK`, `S3` | TA, EX |

---

## V7 — Gestion des erreurs et journalisation

| ASVS | Exigence adaptée au SIGP | Mise en œuvre | Vérif. |
|------|--------------------------|---------------|--------|
| 7.1.1, 7.1.2 | Aucun secret, jeton, mot de passe, OTP ni donnée personnelle superflue dans les journaux techniques | Filtre de masquage du journaliseur (champs `authorization`, `password`, `otp`, `token`, `telephone`, `email`) ; corps de requêtes non journalisés | TA |
| 7.1.3, 7.2.1, 7.2.2 | Événements de sécurité journalisés (tableau ci-dessous) | Module `audit` (métier) + événements `KC` + journaux `RP` | TA |
| 7.1.4 | Chaque événement porte de quoi reconstituer la chronologie | Horodatage UTC (serveur NTP, ENF-ARC-06), utilisateur, agent, entité, IP, appareil, identifiant de corrélation, action, objet, résultat | TA |
| 7.3.1 | Encodage contre l'injection de journaux | JSON structuré (pas de concaténation) | CI |
| 7.3.3 | Journaux protégés | Piste d'audit en insertion seule chaînée (RG-DATA-01) ; journaux techniques dans `OBS`, en écriture seule pour les applications | TA, RV |
| 7.3.4 | Sources de temps synchronisées | NTP sur tous les nœuds, alerte au-delà de 1 s de dérive | EX |
| 7.4.1 à 7.4.3 | Message d'erreur générique avec identifiant ; gestion d'exception de dernier recours | Erreurs RFC 9457 + `correlationId` ; aucune pile d'appel renvoyée | TA |

### 7.1 Événements journalisés et destinations

| Événement | Piste d'audit (10 ans) | Journal des connexions (Q-105) | Alerte |
|-----------|:---:|:---:|:---:|
| Connexion, déconnexion, échec, verrouillage, réinitialisation de facteur | — | ● | Verrouillage, réinitialisation MFA |
| Refus `403` / `404` sur une ressource identifiée, refus `SEPARATION_DES_TACHES`, `SEUIL_DEPASSE` | ● | — | Répétition (M-11) |
| Création, modification (avant / après), validation, rejet, annulation de toute pièce ou référentiel | ● | — | — |
| Attribution, approbation, retrait de profil ; dérogation ; délégation | ● | — | ● |
| Export, impression d'étiquettes, téléchargement de zone, export intégral | ● | — | Volume anormal |
| Clôture, réouverture, traitement de dotation définitif ou annulé | ● | — | Réouverture |
| Vérification d'intégrité de l'audit, rupture de chaîne | ● | — | ● |
| Révocation de terminal, effacement à distance | ● | — | — |
| Utilisation du compte de secours, accès au bastion | ● (résumé) | ● | ● |

---

## V8 — Protection des données

| ASVS | Exigence adaptée au SIGP | Mise en œuvre | Vérif. |
|------|--------------------------|---------------|--------|
| 8.1.1, 8.1.2 | Pas de mise en cache des données sensibles par les intermédiaires | `Cache-Control: no-store` sur toute réponse authentifiée ; cache `RD` limité aux référentiels et permissions, chiffré en transit | TA |
| 8.1.3 | Minimisation des paramètres | Projections par rôle (pas de valorisation sans permission) ; paquet mobile minimisé | TA |
| 8.1.4 | Détection d'un nombre anormal de requêtes (aspiration) | Limites §17 + alerte (M-11, M-14) | TA |
| 8.2.1 à 8.2.3 | Aucune donnée sensible dans le stockage du navigateur ; nettoyage à la déconnexion | Web : pas de jeton ni de donnée métier en `localStorage` ; brouillon local de formulaire (US-001) chiffré en mémoire de session et purgé à la déconnexion | TA |
| 8.3.1 | Données sensibles dans le corps ou les en-têtes, jamais dans l'URL | Recherches par `POST` lorsque le critère contient une donnée personnelle (nom, matricule) | TA |
| 8.3.2 à 8.3.4 | Droits des personnes, information, inventaire des données sensibles | `protection-donnees-personnelles.md` | RV |
| 8.3.5 | Accès aux données sensibles journalisé | Consultation de la fiche détenteur, de la piste d'audit et exports tracés | TA |
| 8.3.8 | Conservation et purge automatisées | Tâches planifiées de purge et d'anonymisation (Q-26, Q-100, Q-105) | TA, EX |
| SIGP-10 | **Pseudonymisation hors production** : recette et préproduction alimentées par une copie pseudonymisée ; développement et intégration par un jeu synthétique | Outil de pseudonymisation versionné (`protection-donnees-personnelles.md` §7) | TA, RV |
| SIGP-11 | **Réversibilité** (ENF-EXP-04) : export intégral chiffré (archive AES-256, clé remise séparément), approuvé par DPA et DAF (Q-106), traçé, lien de retrait à usage unique 24 h | US-103 | TA, EX |

---

## V9 — Communications

| ASVS | Exigence adaptée au SIGP | Mise en œuvre | Vérif. |
|------|--------------------------|---------------|--------|
| 9.1.1 à 9.1.3 | TLS partout ; suites robustes ; versions récentes seulement | `RP` : **TLS 1.3 seul** pour le web, le portail et le mobile ; nom d'hôte « intégrations » (ERP, BI) acceptant TLS 1.2 avec ECDHE et chiffrements AEAD uniquement (ENF-SEC-05) ; HTTP redirigé puis HSTS | TA (scan TLS), TI |
| 9.2.1, 9.2.2 | Connexions sortantes et internes chiffrées avec certificats vérifiés | `PG` `sslmode=verify-full` ; `RD` TLS ; `S3` TLS ; `KC` → AD en LDAPS ; SMTP STARTTLS obligatoire | RV, TA |
| 9.2.3 | Connexions externes authentifiées | ERP : mTLS + OAuth ; passerelle SMS : jeton dans `BAO` | RV |
| 9.2.4 | Révocation des certificats | Agrafage OCSP au `RP` | TA |
| 9.2.5 | Échecs TLS des connexions sortantes journalisés | `OBS` | TA |
| SIGP-12 | Application mobile : contrôle des certificats par le magasin système ; épinglage de la clé publique de l'API en option si le MDM le permet (gestion du renouvellement) | `MOB` | TI |

---

## V10 — Code malveillant

| ASVS | Exigence adaptée au SIGP | Mise en œuvre | Vérif. |
|------|--------------------------|---------------|--------|
| 10.2.1 | Aucune communication vers des services non déclarés | Pas de télémétrie ni de rapport de plantage vers un SaaS étranger ; traces vers `OBS` interne ; trafic sortant sur liste blanche | RV, TI |
| 10.2.2 | Permissions mobiles minimales | Caméra (scan, photo), localisation « pendant l'utilisation » au moment du constat seulement, stockage interne ; **pas** de localisation en arrière-plan, contacts, micro | RV |
| 10.3.1, 10.3.2 | Mises à jour intègres | Publication par les magasins ou le MDM ; mises à jour à distance désactivées ou signées (M-42) ; SRI inutile (pas de ressource tierce chargée par le web) | RV |
| 10.3.3 | Pas de prise de contrôle de sous-domaine | Inventaire DNS revu à chaque mise en production | RV |

---

## V11 — Logique métier

| ASVS | Exigence adaptée au SIGP | Mise en œuvre | Vérif. |
|------|--------------------------|---------------|--------|
| 11.1.1 | Étapes séquentielles respectées | Machine à états du bien (`BIEN_TRANSITION_INTERDITE`), statuts des pièces, circuits | TA |
| 11.1.2, 11.1.3 | Limites réalistes par utilisateur | Imports ≤ 50 000 / 100 000 lignes (Q-44) ; paniers ≤ 1 000 biens [MOE] ; exports §17 | TA |
| 11.1.4 | Anti-automatisation des fonctions coûteuses | Limitation de débit §17 ; traitements de masse en file (`202`) | TA |
| 11.1.5 | Limites métier contre les menaces identifiées | Seuils de montant, séparation des tâches, périodes clôturées (RG-T06) | TA |
| 11.1.6 | Pas de concurrence exploitable (TOCTOU) | `If-Match` obligatoire sur validations ; `Idempotency-Key` obligatoire sur créations ; verrou de ligne sur la séquence de numérotation ; contrainte d'exclusion sur les affectations | TA |
| 11.1.7, 11.1.8 | Détection d'événements métier inhabituels, alertes paramétrables | Règles M-11 (`analyse-risques.md` §5) dans un tableau de bord du DPA et de l'auditeur | TA |

---

## V12 — Fichiers et ressources

| ASVS | Exigence adaptée au SIGP | Mise en œuvre | Vérif. |
|------|--------------------------|---------------|--------|
| 12.1.1 à 12.1.3 | Taille maximale, archives contrôlées, quota | 20 Mo par fichier, paramétrable (ENF-PI-01) ; archives ZIP refusées hors import (contrôle du taux de décompression) ; quota quotidien par utilisateur [MOE : 2 Go] | TA |
| 12.2.1 | Type vérifié par le contenu | Liste blanche RG-T11 : PDF, JPG, PNG, DOCX, XLSX, contrôlés par signature binaire et extension ; **refus** des documents à macros (`.docm`, `.xlsm`), des PDF contenant du JavaScript actif, des SVG, HTML, exécutables | TA |
| 12.3.1 à 12.3.5 | Noms de fichiers non utilisés dans les chemins ; pas d'inclusion distante | Clé d'objet = UUID ; nom d'origine conservé en métadonnée échappée | TA |
| 12.4.1 | Stockage hors racine web, droits limités | `S3` privé, buckets par usage (documents, photos, exports, imports, ancrage) | RV |
| 12.4.2 | Antivirus | `AV` (ClamAV) avant mise à disposition ; fichier en quarantaine tant que l'analyse n'est pas faite ; bases de signatures à jour (miroir interne) | TA |
| 12.5.1, 12.5.2 | Fichiers jamais exécutés par le navigateur | URL signées de 5 minutes (architecture §6.7), `Content-Disposition: attachment`, `Content-Type` forcé, `X-Content-Type-Options: nosniff`, domaine distinct (1.12.2) | TA, TI |
| SIGP-13 | Images ré-encodées à la réception (suppression des métadonnées EXIF, dont la position GPS) ; la géolocalisation d'un constat est stockée séparément, dans le constat | `API` | TA |
| SIGP-14 | Fichiers d'export temporaires purgés après 7 jours ; lien de téléchargement réservé au demandeur | `WRK`, `S3` (règle de cycle de vie) | TA |

---

## V13 — API et services web

| ASVS | Exigence adaptée au SIGP | Mise en œuvre | Vérif. |
|------|--------------------------|---------------|--------|
| 13.1.1 | Mêmes analyseurs partout | Un seul analyseur JSON, UTF-8 | RV |
| 13.1.3 | Aucune donnée sensible dans l'URL | Pas de clé d'API en paramètre ; seules exceptions : signature temporaire des URL de fichiers et jeton aléatoire de la page de vérification | RV |
| 13.1.4 | Autorisation au niveau de la ressource et de l'objet | §V4 | TA |
| 13.1.5, 13.2.5 | Types de contenu inattendus refusés | `415` hors `application/json`, `multipart/form-data` (téléversements) | TA |
| 13.2.1 | Méthodes HTTP limitées à celles déclarées | Routeur généré depuis l'OpenAPI ; `405` sinon ; pas de `TRACE` | TA |
| 13.2.2 | Validation des requêtes par schéma | Validation OpenAPI des requêtes **et** des réponses en test de contrat | TA |
| 13.2.3 | CSRF sur les API à cookie | §V4 4.2.2 | TA |
| SIGP-15 | API publique `/api/v1` (CDC §17) : OAuth 2.0, jetons à durée limitée, pagination bornée (taille ≤ 200), environnement de démonstration (sandbox) sans donnée réelle | `API`, `KC` | TA |

---

## V14 — Configuration

| ASVS | Exigence adaptée au SIGP | Mise en œuvre | Vérif. |
|------|--------------------------|---------------|--------|
| 14.1.1, 14.1.4 | Construction reproductible, déploiement automatisé | Une image par version, promue d'environnement en environnement (architecture §8) | CI |
| 14.1.3 | Configuration durcie | Benchmarks CIS Kubernetes et PostgreSQL appliqués ; analyse de configuration (kube-bench, Trivy config) | CI, RV |
| 14.2.1 à 14.2.6 | Composants à jour, inutiles retirés, provenance fiable, inventaire (SBOM), isolement | SCA bloquant sur vulnérabilité critique ; SBOM CycloneDX publié par version ; miroir npm et registre d'images internes ; dépendances épinglées | CI |
| 14.3.1 à 14.3.3 | Pas de divulgation (erreurs, mode débogage, versions) | Mode production ; en-têtes `Server` / `X-Powered-By` supprimés ; pages d'erreur génériques | TA, TI |
| 14.4.1 à 14.4.7 | En-têtes de sécurité | Tableau §14.1 | TA |
| 14.5.1 à 14.5.3 | Méthodes, `Origin`, CORS | CORS fermé par défaut ; origine du web seule autorisée sur l'API ; l'en-tête `Origin` n'est pas un mécanisme d'authentification | TA |

### 14.1 En-têtes HTTP de sécurité (web et API)

| En-tête | Valeur |
|---------|--------|
| `Strict-Transport-Security` | `max-age=63072000; includeSubDomains` |
| `Content-Security-Policy` | `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob: https://fichiers.<domaine>; connect-src 'self' https://<idp>; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self' https://<idp>; upgrade-insecure-requests` |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `no-referrer` |
| `Permissions-Policy` | `camera=(self), geolocation=(), microphone=(), payment=(), usb=()` (caméra pour le scan de QR sur smartphone, US-027) |
| `Cross-Origin-Opener-Policy` | `same-origin` |
| `Cross-Origin-Resource-Policy` | `same-origin` (API) |
| `Cache-Control` | `no-store` sur les réponses authentifiées |
| `Content-Type` | Avec `charset=utf-8` |
| `X-Frame-Options` | `DENY` (compatibilité, en plus de `frame-ancestors`) |

---

## 15. Exigences transverses spécifiques

### 15.1 Environnements (architecture §8)

| Environnement | Données | Exigences |
|---------------|---------|-----------|
| Développement | Jeu synthétique | Aucun secret réel ; Keycloak et MinIO locaux |
| Intégration | Jeu synthétique | Tests d'accès paramétrés, DAST de base |
| Recette | Reprise **pseudonymisée** | Accès limité aux recetteurs nominatifs ; MFA |
| Préproduction | Copie **pseudonymisée** de la production | Mêmes contrôles que la production ; test d'intrusion et de charge |
| Production | Réelles | Toutes les exigences du présent document |

### 15.2 Sauvegardes chiffrées (ENF-SEC-09, ENF-PRA-01)

| Élément | Exigence |
|---------|----------|
| Base | pgBackRest : complète hebdomadaire, incrémentale quotidienne, WAL continu ; dépôt chiffré `aes-256-cbc` ; rétention 90 jours |
| Documents | Réplication `S3` vers un site distant (chiffrée) + versionnement |
| Copie protégée contre le rançongiciel | Copie immuable (verrouillage d'objet en mode conformité, ou support déconnecté), sur une infrastructure d'administration distincte |
| Coffre et clés | Instantanés du coffre et clés de sauvegarde en séquestre hors ligne (SIGP-08) |
| Test | Restauration complète trimestrielle sur un environnement isolé, avec vérification de l'intégrité de la piste d'audit restaurée ; rapport signé (EX) |
| Localisation | Toutes les copies en Côte d'Ivoire (Q-15) |

---

## 16. Exigences ASVS de niveau 2 non applicables

| Exigences | Raison |
|-----------|--------|
| 5.4.x (mémoire, chaînes, entiers) | Langages à mémoire gérée (TypeScript) ; pas de code natif développé |
| 13.3.x (SOAP / XML) | Aucun service SOAP |
| 13.4.x (GraphQL) | API REST uniquement |
| 2.6.x (vérificateurs de secrets consultés) | Non utilisés |
| 1.14.6, 14.2.3 (technologies clientes obsolètes, SRI de ressources tierces) | Aucune ressource tierce chargée par le web |

---

## 17. Limitation de débit (valeurs initiales, paramétrables)

| Cible | Limite | Mise en œuvre | Réponse |
|-------|--------|---------------|---------|
| Authentification `KC` | 5 échecs ⇒ verrouillage du compte (RG-ADM-02) ; 20 tentatives / min / IP | `KC` + `RP` | `429` / compte verrouillé |
| API générale | 600 requêtes / min / utilisateur, rafale 100 | `RP` + `RD` (fenêtre glissante) | `429` + `Retry-After` |
| Recherche globale | 120 / min / utilisateur | `API` | `429` |
| Exports et états | 10 / heure / utilisateur, 2 simultanés ; step-up au-delà de 10 000 lignes | `API` | `429` / `401 REAUTHENTIFICATION_REQUISE` |
| Synchronisation mobile | 60 lots / min / terminal, 500 constats par lot | `API` | `429` |
| Téléversements | 30 / min / utilisateur ; quota quotidien | `API` | `429` / `413` |
| Page publique de vérification | 30 / min / IP | `RP` | `429` |
| Accusés ERP | 60 / min | `RP` | `429` |

---

## 18. Plan de vérification

| Jalon | Contrôles |
|-------|-----------|
| Chaque demande de fusion | TA (dont tests d'accès paramétrés), CI (SAST, SCA, secrets, lint OpenAPI, analyse d'image) |
| Chaque déploiement en intégration | DAST authentifié de base (un profil par rôle) |
| Fin de chaque lot | Revue de conformité ASVS par chapitre (ce document), mise à jour de l'analyse de risques |
| Avant production | Test d'intrusion par un tiers (web, API, mobile, configuration Kubernetes), test de restauration, test de charge ; corrections des vulnérabilités critiques et élevées avant mise en service |
| Production | Test d'intrusion annuel ; restauration trimestrielle ; revue trimestrielle des habilitations |
