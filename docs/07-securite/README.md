# Phase 7 — Sécurité et conformité : synthèse

| Champ | Valeur |
|-------|--------|
| Version / date | 1.0 — 30/11/2026 |
| Statut | Livré par la MOE ; décisions Q-100 à Q-109 à confirmer par les responsables indiqués |
| Méthode | `SKILL_SIGP_COMPLET.md` partie 6 ; OWASP ASVS 4.0.3 niveau 2 ; EBIOS Risk Manager (démarche simplifiée) |

## 1. Livrables

| Fichier | Contenu | Chiffres clés |
|---------|---------|---------------|
| [`matrice-rbac.md`](matrice-rbac.md) | Rôles, permissions fines `objet:action`, matrice permission × rôle, périmètres, séparation des tâches, arbitrage des écarts | 15 rôles + 3 comptes de service ; 148 permissions (134 en L1, 14 propres au L2) ; 10 règles de séparation des tâches ; 23 écarts arbitrés |
| [`analyse-risques.md`](analyse-risques.md) | Analyse EBIOS RM simplifiée : valeurs métier, événements redoutés, sources de risque, écosystème, scénarios, mesures, risques résiduels | 8 valeurs métier ; 18 scénarios opérationnels ; 42 mesures |
| [`exigences-securite-asvs.md`](exigences-securite-asvs.md) | Exigences ASVS niveau 2 (V1 à V14) adaptées, composant de mise en œuvre et mode de vérification ; tests d'accès paramétrés ; secrets ; en-têtes ; téléversements ; limitation de débit ; journalisation ; chiffrement ; sauvegardes | 14 chapitres + 15 exigences propres au SIGP |
| [`protection-donnees-personnelles.md`](protection-donnees-personnelles.md) | Registre des traitements, minimisation, durées, droits, transferts, formalités ARTCI, anonymisation et pseudonymisation | 8 traitements ; points juridiques marqués « à confirmer par le DPO / juriste » |
| [`concordance-permissions-api.md`](concordance-permissions-api.md) | Projection des `x-permission` du contrat sur le catalogue §4, et permissions du catalogue sans route | 444 opérations ; 121 permissions citées ; contrôle `tools/rbac/verifier_concordance.py` |

## 2. Points saillants

- **Contrôle d'accès** : refus par défaut, contrôle serveur, permission × périmètre
  (entité, site, structure, catégorie, seuil, désignation), `404` hors périmètre, RLS
  PostgreSQL en seconde barrière ; l'administrateur système n'a aucun droit d'écriture
  métier (Q-23) ; la séparation des tâches n'est pas désactivable (Q-09) et porte sur la
  personne, y compris par délégation.
- **Risques majeurs avant traitement** (4 critiques) : sortie frauduleuse d'actifs,
  manipulation des valeurs comptables, usurpation d'un valideur, rançongiciel.
- **Risques résiduels** : aucun élevé ni critique ; 7 moyens (sortie frauduleuse,
  manipulation comptable, fuite par export, usurpation de valideur, rançongiciel, abus
  d'un administrateur, chaîne d'approvisionnement logicielle) à **accepter formellement
  par le comité de pilotage** (`analyse-risques.md` §7).
- **Mesures structurantes** : MFA pour les rôles sensibles et step-up sur les actions
  critiques ; piste d'audit chaînée avec ancrage quotidien signé ; exports maîtrisés ;
  mobile chiffré (SQLCipher) avec verrouillage par PIN ; coffre de secrets ; sauvegardes
  chiffrées dont une copie immuable ; tests d'accès générés depuis la matrice (100 % des
  routes × 15 rôles).
- **Données personnelles** : hébergement en Côte d'Ivoire, anonymisation 5 ans après le
  départ (sous réserve des pièces conservées 10 ans), pseudonymisation hors production,
  géolocalisation limitée au constat, signature en image statique.

## 3. Vérification du critère de sortie de la phase 7

| Critère | Preuve | Statut |
|---------|--------|--------|
| Matrice RBAC complète : chaque rôle, chaque permission, périmètre, SoD | `matrice-rbac.md` §2 à §6 ; cohérence catalogue ↔ matrice contrôlée par script (148 = 148) ; chaque cellule du CDC §15 couverte ou arbitrée (§7) | **Atteint** |
| Matrice alignée sur les spécifications | Relecture de tous les fichiers de `docs/03-specifications/` (y compris comptabilité, inventaire, workflow / documents, reporting apparus en cours de phase) ; écarts E-20 à E-23 arbitrés ; reports listés (§8) | **Atteint** — reports à intégrer par les auteurs des spécifications |
| Analyse de risques avec mesures et risque résiduel | `analyse-risques.md` §4 à §7 ; chaque scénario relié à des mesures, chaque mesure à une exigence | **Atteint** — acceptation des risques résiduels par le comité de pilotage **à obtenir** |
| Exigences de sécurité vérifiables | `exigences-securite-asvs.md` : chaque exigence a un composant et un mode de vérification (test automatisé, CI, revue, test d'intrusion, essai) | **Atteint** |
| Conformité protection des données | Registre, durées, droits, mesures, formalités | **Partiel** — formalités ARTCI et interprétations juridiques **à confirmer par le DPO / juriste** avant la mise en production |
| Aucune question bloquante ouverte sans décision | Q-100 à Q-109 toutes dotées d'une décision MOE | **Atteint** (décisions provisoires) |

**Conclusion** : la phase 7 peut être close sous réserve de trois actions de la MOA :
validation des décisions Q-100 à Q-109, acceptation des risques résiduels, lancement des
formalités ARTCI par le DPO.

## 4. Questions créées (Q-100 à Q-109)

| N° | Question | Décision MOE | À confirmer par |
|----|----------|--------------|-----------------|
| Q-100 | Comment appliquer Q-26 (anonymisation 5 ans après le départ) alors que les pièces citant l'agent sont conservées 10 ans et que la piste d'audit est chaînée ? | Anonymisation à la plus tardive des dates : départ + 5 ans, fin de conservation de la dernière pièce citant l'agent ; dans l'audit, champs personnels chiffrés par personne et effacés par destruction de la clé (la chaîne reste vérifiable) ; partitions d'audit purgées après 10 ans | DPO / juriste |
| Q-101 | Qui prépare, valide et rouvre les clôtures ? (CDC §15 : DAF « V / C ») | Rôle `COMPTABLE` qui prépare (cohérent avec Q-60) ; clôture annuelle demandée par CPT ou DAF, validée par le DAF ≠ demandeur ; clôture mensuelle par le DAF ; réouverture demandée par le CPT validée par le DAF, demandée par le DAF approuvée par la `DIRECTION` | DAF |
| Q-102 | Qui saisit les opérations de valorisation (révision, dépréciation…) ? | DPA et CPT : tous types ; GES : révision de base, dépense ultérieure, valorisation d'un bien ancien ; validation toujours par le DAF (aligné sur `module-comptabilite.md` §0.2) | DAF |
| Q-103 | Expiration des mots de passe à 90 jours (CDC RG-ADM-02) contraire à ASVS 2.1.10 | Paramètre conservé, 90 jours par défaut pour les comptes locaux conformément au CDC ; écart ASVS déclaré ; recommandation de le désactiver pour les comptes protégés par MFA | RSSI |
| Q-104 | Où et comment gérer les secrets et clés ? | Coffre OpenBao (compatible Vault) en haute disponibilité, descellement par parts DSI / RSSI, External Secrets Operator, etcd chiffré, chiffrement MinIO par KES, clés de sauvegarde en séquestre hors ligne | DSI |
| Q-105 | Durées non fixées par Q-26 (journaux, photos, exports, notifications) | Journaux de connexion 12 mois ; journaux techniques 30 jours ; photos et positions de constats conformes 3 ans après la campagne, sinon durée de la pièce ; exports temporaires 7 jours ; notifications 1 an | DPO |
| Q-106 | Qui peut déclencher l'export intégral de réversibilité ? | Demande par l'ASY, approbation par le DPA **et** le DAF, archive chiffrée, lien à usage unique, tracé | MOA |
| Q-107 | Forme de la signature manuscrite sur tablette | Image statique uniquement ; aucune donnée biométrique dynamique | DPO |
| Q-108 | Encadrement de la télémaintenance par la MOE | Bastion en Côte d'Ivoire, comptes nominatifs avec MFA, accès sur ticket approuvé, sessions enregistrées, aucune extraction de données, jeux pseudonymisés pour le diagnostic | MOA / DSI / DPO |
| Q-109 | Qui modifie les circuits de validation et les seuils ? | L'AFO propose ; le DPA valide (le DAF pour les circuits comptables) ; invariant : au moins un valideur distinct de l'initiateur | MOA |

## 5. Actions pour les phases suivantes

1. Transcrire la matrice en `rbac.yaml` et rendre l'extension `x-permission` obligatoire
   dans l'OpenAPI (contrôle en CI).
2. Intégrer les reports de `matrice-rbac.md` §8 dans les spécifications concernées.
3. Mettre en place le pipeline de sécurité (SAST, SCA, secrets, analyse d'image, SBOM)
   dès le premier sprint.
4. Planifier le test d'intrusion avant production et le premier test de restauration.
5. Lancer les formalités ARTCI et l'analyse d'impact (inventaire géolocalisé).
