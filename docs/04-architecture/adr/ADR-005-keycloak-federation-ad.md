# ADR-005 — Keycloak comme fournisseur d'identité, fédéré à l'Active Directory

| Champ | Valeur |
|-------|--------|
| Date | 2026-11-30 |
| Statut | Accepté |
| Décideurs | MOE (mandat MOA du 30/11/2026) |
| Exigences concernées | ENF-SEC-01, ENF-SEC-10, ENF-INT-02, ENF-SEC-08, ENF-ARC-07, ENF-API-01, EF-ADM-01, EF-ADM-05, EF-PORT-01 |

## Contexte

Le SIGP doit offrir une authentification forte (mot de passe robuste + second facteur
TOTP, OTP SMS en secours — Q-45), le SSO SAML 2.0 / OIDC / AD (ENF-SEC-01), le
verrouillage après 5 échecs et l'expiration des mots de passe à 90 jours paramétrable
(ENF-SEC-10), l'import des comptes depuis l'AD / LDAP (EF-ADM-01, ENF-INT-02) et le
journal des connexions (EF-ADM-05). Les utilisateurs comprennent des agents présents
dans l'AD et des comptes hors AD (auditeurs, commissaires aux comptes, détenteurs sans
poste de travail). L'API ERP d'accusé (Q-16) doit être authentifiée en OAuth 2.0
(ENF-API-01). Tout doit être hébergeable sur site ou en cloud souverain (Q-15,
ENF-SEC-08) ; un IdP SaaS étranger est exclu.

Les **autorisations fines** (permission × entité × site × catégorie × seuil,
ENF-SEC-02, EF-ADM-02) relèvent du module `identite` du SIGP, pas de l'IdP.

## Options étudiées

| Option | Avantages | Inconvénients | Coût / risque |
|--------|-----------|---------------|---------------|
| A — Authentification développée dans l'API (bind LDAP direct + MFA maison) | Aucun composant supplémentaire | Réimplémentation de fonctions de sécurité critiques (MFA, verrouillage, sessions, SSO) ; pas de SAML ; risque OWASP élevé (ENF-SEC-06) | Élevé |
| B — AD FS (Microsoft) | Natif AD ; SAML / OIDC | Dépend de Windows Server ; MFA limitée sans services Microsoft complémentaires ; comptes hors AD mal gérés ; personnalisation des parcours faible | Modéré ; dépendance éditeur |
| C — IdP SaaS (Entra ID, Okta, Auth0) | Riche, sans exploitation | Hébergement hors pays : contraire à Q-15 / ENF-SEC-08 ; coût par utilisateur | Rédhibitoire |
| D — Keycloak 26.x (open source, Apache 2.0) avec *LDAP user federation* vers l'AD | OIDC, SAML 2.0, TOTP, détection de force brute, politiques de mot de passe, comptes locaux et fédérés, journaux d'événements ; hébergeable sur site ; clients standard | Composant supplémentaire à exploiter (2 répliques, base dédiée) ; OTP SMS non natif ; mise à jour régulière nécessaire | Faible à modéré |

## Décision

**Option D retenue** (D-05, Q-17).

Configuration de référence :

- **Royaume** `sigp` ; base PostgreSQL dédiée (`keycloak`, distincte de la base métier,
  même grappe autorisée) ; 2 répliques en grappe (cache Infinispan distribué).
- **Fédération LDAP** vers l'AD : LDAPS (port 636), mode d'édition `READ_ONLY`,
  synchronisation des utilisateurs modifiés toutes les 15 minutes et complète chaque
  nuit, import des attributs (matricule, e-mail, service) ; un compte désactivé dans
  l'AD est désactivé à la synchronisation suivante. Authentification Kerberos / SPNEGO
  optionnelle pour le SSO sur postes du domaine.
- **Comptes locaux** Keycloak pour les utilisateurs hors AD, avec politique : longueur
  ≥ 12, historique 5, expiration 90 jours (paramétrable), conforme à ENF-SEC-10.
- **MFA** : TOTP obligatoire (flux d'authentification conditionnel, obligatoire pour
  les profils sensibles Q-46 et l'administration) ; **OTP SMS en secours** via un
  authentificateur SPI branché sur la passerelle SMS (ENF-INT-03).
- **Force brute** : verrouillage temporaire après 5 échecs (ENF-SEC-10).
- **Clients** :
  - `sigp-web` : client confidentiel, *Authorization Code + PKCE* exécuté par le BFF
    léger de l'API (jetons conservés côté serveur, cookie `HttpOnly`, `Secure`,
    `SameSite=Strict` — §6.7) ;
  - `sigp-mobile` : client public, *Authorization Code + PKCE* (AppAuth), portée
    `offline_access` pour permettre la synchronisation après 5 jours hors ligne
    (ADR-007), jeton stocké dans le Keychain / Keystore ;
  - `sigp-erp` : *client credentials* limité à la portée `exports-comptables:accuser` ;
  - SAML 2.0 activable pour une application tierce si la DSI le demande.
- **Jetons** : accès 10 minutes, rafraîchissement rotatif (« Revoke Refresh Token »
  activé, réutilisation 0) ; le jeton ne porte que l'identité (`sub`, matricule) ; les
  permissions et périmètres sont résolus par le module `identite` (cache Redis,
  invalidé à chaque changement d'habilitation).
- **Journal** : événements de connexion et d'administration Keycloak transmis au SIGP
  (écouteur d'événements ou extraction périodique de l'API d'administration) pour le
  journal des connexions (EF-ADM-05).

Justification : Keycloak couvre nativement ENF-SEC-01, ENF-SEC-10 (comptes locaux) et
ENF-INT-02, sans développement de fonctions de sécurité, et reste souverain
(ENF-SEC-08, ENF-ARC-07).

## Conséquences

- Positives :
  - aucune donnée d'authentification (mot de passe, secret TOTP) dans la base métier ;
  - SSO pour les agents du domaine, MFA uniforme, comptes externes gérés au même endroit ;
  - protocoles standard (OIDC, SAML) facilitant les intégrations L2.
- Négatives / dette acceptée :
  - pour les comptes **fédérés AD**, la complexité, l'expiration à 90 jours et le
    verrouillage du mot de passe sont régis par les stratégies de groupe de l'AD, pas par
    Keycloak : ENF-SEC-10 dépend alors de la configuration AD de la DSI ;
  - l'OTP SMS n'est pas natif dans Keycloak : extension SPI à développer ou extension
    communautaire à qualifier, à maintenir à chaque version majeure ;
  - le jeton `offline_access` du mobile vit plus longtemps qu'une session web : un vol
    de terminal impose une révocation (console Keycloak + MDM) ; la révocation ne prend
    effet qu'à la prochaine tentative de synchronisation ;
  - le schéma de conteneurs (§3 du dossier) montre un flux « Web → Keycloak OIDC +
    PKCE » alors que §6.7 impose un BFF : l'échange de code est réalisé côté serveur ;
    le navigateur n'est redirigé vers Keycloak que pour la page de connexion ;
  - le BFF introduit un état de session côté serveur (stockage Redis), alors que l'API
    est décrite comme sans état : l'état est externalisé, les répliques restent
    interchangeables.
- Actions de suivi :
  - obtenir de la DSI la stratégie de mot de passe et de verrouillage AD et la
    consigner face à ENF-SEC-10 (avant recette) ;
  - qualifier ou développer l'authentificateur OTP SMS et le tester avec la passerelle
    retenue ;
  - fixer la durée maximale d'inactivité des sessions hors ligne (ex. 15 jours) et la
    procédure de révocation d'un terminal perdu ;
  - automatiser la configuration du royaume (export JSON versionné ou
    `keycloak-config-cli`) dans `infra/` ;
  - prévoir un compte d'administration de secours (*break-glass*) local, sous coffre.
