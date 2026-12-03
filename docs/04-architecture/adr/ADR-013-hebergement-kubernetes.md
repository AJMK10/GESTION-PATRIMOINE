# ADR-013 — Hébergement conteneurisé sur Kubernetes (k3s / RKE2) sur site, Docker Compose en développement

| Champ | Valeur |
|-------|--------|
| Date | 2026-11-30 |
| Statut | Accepté |
| Décideurs | MOE (mandat MOA du 30/11/2026) |
| Exigences concernées | ENF-ARC-04, ENF-ARC-07, ENF-SEC-08, ENF-SEC-05, ENF-SEC-09, ENF-DISP-01, ENF-PRA-01, ENF-EVOL-01, ENF-EXP-02, ENF-ARC-06 |

## Contexte

Le SIGP doit être déployable sur site (datacenter du MOA) ou en cloud souverain
ivoirien, sans SaaS hors pays (Q-15, ENF-ARC-07, ENF-SEC-08). L'architecture doit être
conteneurisée, orchestrée, avec CI/CD (ENF-ARC-04) ; disponibilité ≥ 99,5 % en heures
ouvrées avec maintenance annoncée 72 h à l'avance (ENF-DISP-01) ; RPO ≤ 15 min visé
(≤ 24 h exigé) et RTO ≤ 4 h (ENF-PRA-01) ; sauvegardes complète hebdomadaire,
incrémentale quotidienne, WAL continu, rétention 90 jours, copie hors site, test
trimestriel (ENF-SEC-09) ; supervision et cinq environnements (ENF-EXP-02) ; montée en
charge horizontale (ENF-EVOL-01) ; horodatage NTP (ENF-ARC-06) ; chiffrement TLS 1.3
et AES-256 au repos (ENF-SEC-05).

Composants à héberger (§3 du dossier) : API (3 répliques), workers (4), Keycloak (2),
PostgreSQL 16 primaire + réplica, Redis Sentinel, MinIO 4 nœuds, Gotenberg, ClamAV,
pile d'observabilité (OpenTelemetry, Prometheus, Grafana, Loki).

## Options étudiées

| Option | Avantages | Inconvénients | Coût / risque |
|--------|-----------|---------------|---------------|
| A — Machines virtuelles + services systemd, déploiement Ansible | Familier pour une DSI classique ; pas de couche d'orchestration | Pas de redémarrage automatique ni de répartition ; déploiements progressifs à scripter ; dérive de configuration ; ENF-ARC-04 « orchestration recommandée » non satisfaite | Modéré ; risque sur ENF-DISP-01 |
| B — Docker Compose / Swarm en production | Simple ; identique au développement | Swarm en déclin ; haute disponibilité et mises à jour progressives limitées ; écosystème (opérateurs, Helm) absent | Modéré à élevé |
| C — OpenShift / Kubernetes d'éditeur | Très complet, support éditeur | Licences coûteuses ; lourd pour la taille du système | Élevé |
| D — Kubernetes CNCF certifié **RKE2** (production, profil CIS) ou **k3s** (environnements légers), charts **Helm 3**, images signées | Portable sur site et sur tout cloud souverain offrant Kubernetes ou des VM ; redémarrage automatique, mises à jour progressives, mise à l'échelle horizontale ; open source (Apache 2.0) | Compétences Kubernetes à acquérir par la DSI ; couche supplémentaire à maintenir (mises à jour trimestrielles) | Modéré |

## Décision

**Option D retenue** (D-13).

**Plateforme** :

- production et préproduction : **RKE2** (Kubernetes ≥ 1.31, profil CIS activé), 3 nœuds
  plan de contrôle (etcd embarqué) + nœuds de travail dimensionnés selon §7 du dossier ;
  intégration et recette : **k3s** ; développement : **Docker Compose** (PostgreSQL,
  Keycloak, MinIO, Redis, Mailpit, Gotenberg — §8) ;
- entrée : contrôleur d'ingress / Gateway API maintenu (Traefik, livré avec k3s, ou
  équivalent), TLS 1.3 uniquement, certificats par cert-manager, WAF (Coraza / règles
  OWASP CRS), limitation de débit ;
- `NetworkPolicy` « refus par défaut » : seuls l'ingress → API, API / workers →
  PostgreSQL, Redis, MinIO, Gotenberg, ClamAV, Keycloak → AD (LDAPS) sont ouverts ;
- secrets : Kubernetes Secrets chiffrés au repos (chiffrement etcd) alimentés par
  External Secrets depuis un coffre (OpenBao / Vault) ;
- chiffrement au repos AES-256 des volumes persistants (LUKS sur les disques des nœuds
  ou chiffrement de la baie) — PostgreSQL ne fournit pas de chiffrement transparent
  natif ;
- NTP (`chrony`) sur tous les nœuds, alerte au-delà de 100 ms de dérive (ENF-ARC-06).

**Déploiement** :

- chart Helm `sigp` (API, workers, web statique, Gotenberg, ClamAV) avec un fichier de
  valeurs par environnement ; **une image par version, promue sans reconstruction**
  (build once, deploy many), signée avec cosign et vérifiée à l'admission ;
- migrations Flyway en **Job hook `pre-upgrade`** (ADR-003) ; mise à jour progressive
  `maxUnavailable: 0`, sondes `readiness` / `liveness`, `PodDisruptionBudget`
  (≥ 2 répliques API disponibles), tests de fumée post-déploiement ; retour arrière par
  `helm rollback` (migrations rétrocompatibles) ;
- `HorizontalPodAutoscaler` sur l'API (CPU) et sur les workers (longueur des files
  BullMQ exposée à Prometheus).

**Données et continuité** :

- PostgreSQL 16 : primaire + réplica synchrone + réplica de lecture pour les états ;
  sauvegardes **pgBackRest** (complète hebdomadaire, différentielle / incrémentale
  quotidienne, archivage WAL continu, rétention 90 jours, chiffrement AES-256, dépôt
  vers un stockage S3 distant) ⇒ RPO ≤ 15 min et restauration PITR ;
- MinIO : réplication vers le site distant ;
- test de restauration trimestriel complet (base + objets + Keycloak) mesurant le RTO.

**Observabilité** : OpenTelemetry (traces), Prometheus + Alertmanager (métriques,
alertes), Loki (journaux), Grafana (tableaux de bord, dont la disponibilité
ENF-DISP-01 par sonde externe).

Justification : l'option D est la seule à satisfaire simultanément la portabilité sur
site / cloud souverain (ENF-ARC-07, ENF-SEC-08), l'orchestration et le déploiement sans
interruption (ENF-ARC-04, ENF-DISP-01) et la mise à l'échelle horizontale
(ENF-EVOL-01) avec des composants open source.

## Conséquences

- Positives :
  - le même chart Helm se déploie au datacenter du MOA ou chez un hébergeur souverain ;
  - redémarrage automatique, mises à jour sans interruption, mise à l'échelle par
    rôle ;
  - environnements reproductibles de l'intégration à la production.
- Négatives / dette acceptée :
  - **emplacement de PostgreSQL non tranché** par le dossier : dans le cluster (opérateur
    compatible pgBackRest, ex. Crunchy PGO) ou sur VM dédiées hors cluster (Patroni +
    pgBackRest) ; les deux respectent les décisions, mais l'exploitation diffère
    fortement ;
  - **réplica synchrone unique** : s'il tombe, les validations de transaction sur le
    primaire sont bloquées sauf repli automatique en asynchrone ; et s'il sert aussi les
    états lourds, les conflits de réplication (`hot_standby_feedback`, annulations de
    requêtes) peuvent ralentir le primaire ;
  - un seul datacenter de production : ENF-DISP-01 (99,5 % ouvrées) est atteignable,
    mais un sinistre de site se traite par PRA (RTO 4 h), pas par bascule active ;
  - compétences Kubernetes à constituer à la DSI du MOA (formation, transfert) ;
  - écart développement (Compose) / production (Kubernetes) : défauts de configuration
    découverts tardivement ; atténué par l'environnement d'intégration sous k3s ;
  - ingress-nginx (projet Kubernetes) a été retiré : ne pas le retenir malgré sa
    popularité.
- Actions de suivi :
  - trancher avec la DSI l'emplacement de PostgreSQL et la topologie des réplicas
    (synchrone dédié à la durabilité, asynchrone dédié aux états) avant la phase 7 ;
  - formaliser le dimensionnement des nœuds et le plan d'adressage avec la DSI ou
    l'hébergeur souverain (Q-15) ;
  - écrire le runbook d'exploitation (mises à jour RKE2, rotation des certificats,
    restauration pgBackRest, bascule PostgreSQL) et le PRA ;
  - planifier la formation Kubernetes / Helm de l'équipe d'exploitation du MOA ;
  - premier test de restauration complet en préproduction avant la mise en production.

## Suivi

- 01/12/2026 : emplacement de PostgreSQL tranché par **D-14** (registre des décisions) : 3 VM dédiées hors cluster, Patroni + etcd + pgBackRest, réplica synchrone en mode non strict et réplica asynchrone pour les états lourds.
