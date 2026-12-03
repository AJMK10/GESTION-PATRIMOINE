# ADR-006 — Outbox transactionnelle et files BullMQ / Redis

| Champ | Valeur |
|-------|--------|
| Date | 2026-11-30 |
| Statut | Accepté |
| Décideurs | MOE (mandat MOA du 30/11/2026) |
| Exigences concernées | EF-CPT-05, ENF-INT-01, ENF-INT-03, EF-PIL-04, ENF-PERF-03, ENF-PERF-04, ENF-API-01, EF-MVT-06, ENF-EVOL-01 |

## Contexte

Une validation métier (réception, transfert, réforme, cession, dotation) doit
déclencher des effets secondaires : génération d'écritures comptables puis export vers
l'ERP (EF-CPT-05, ENF-INT-01, Q-16), notifications e-mail / SMS / in-app (EF-PIL-04,
ENF-INT-03), rafraîchissement du reporting, webhooks en L2 (ENF-API-01). Aucune
écriture comptable ne doit être **perdue ni dupliquée** (objectif n° 1). Les
traitements de masse (dotations de 500 000 biens < 30 min — ENF-PERF-04, états lourds
— ENF-PERF-03, imports) doivent s'exécuter en arrière-plan, de façon reprenable.

Le problème classique du « double écrit » : valider la transaction PostgreSQL puis
publier un message peut échouer entre les deux (message perdu) ; publier avant la
validation peut produire un message pour une transaction annulée (message fantôme).

## Options étudiées

| Option | Avantages | Inconvénients | Coût / risque |
|--------|-----------|---------------|---------------|
| A — Publication directe dans la file après `COMMIT` | Simple | Perte d'événement si le processus tombe entre `COMMIT` et publication ; incohérence comptable silencieuse | Élevé (exactitude) |
| B — Capture de changements (Debezium sur le WAL) + Kafka | Pas de polling ; ordre garanti par partition ; très robuste | Kafka, Kafka Connect et Debezium à exploiter sur site ; compétences rares ; disproportionné pour le volume | Élevé (exploitation) |
| C — `LISTEN / NOTIFY` PostgreSQL seul | Aucun composant | Notifications perdues si aucun écouteur ; pas de reprise, de délai ni de nouvelle tentative | Élevé |
| D — Outbox transactionnelle (table `outbox_evenement` écrite dans la transaction métier) + relais par worker + files **BullMQ 5.x** sur Redis + consommateurs idempotents | Atomicité garantie par PostgreSQL ; nouvelles tentatives avec attente exponentielle, délais, priorités, tâches planifiées (BullMQ) ; Redis déjà nécessaire (cache, limitation de débit) ; reprise naturelle | Latence de quelques centaines de ms ; livraison « au moins une fois » imposant l'idempotence ; ordre non garanti entre workers parallèles | Faible à modéré |

## Décision

**Option D retenue** (D-06).

Mécanisme :

1. **Écriture** : dans la transaction du cas d'usage, insertion dans
   `outbox_evenement(id UUID, type, version_type, agregat_type, agregat_id,
   entite_id, charge JSONB, cree_le, publie_le NULL, tentatives)` en même temps que
   les données métier et l'entrée d'audit (§4.1 du dossier).
2. **Relais** : un worker dédié lit par lots de 200
   `SELECT … WHERE publie_le IS NULL ORDER BY cree_le FOR UPDATE SKIP LOCKED`
   (index partiel `WHERE publie_le IS NULL`), réveillé par `NOTIFY outbox` avec un
   polling de secours toutes les 2 s ; il ajoute un job BullMQ par consommateur avec
   **`jobId` = identifiant de l'événement + consommateur** (déduplication native de
   BullMQ), puis renseigne `publie_le`.
3. **Consommation idempotente** : chaque consommateur insère
   `(consommateur, evenement_id)` dans `evenement_traite` (clé primaire) **dans la même
   transaction** que son effet ; un doublon est ignoré.
4. **Erreurs** : 8 tentatives avec attente exponentielle (base 5 s) ; au-delà, le job
   passe en échec, une alerte Prometheus est levée et l'événement est rejouable depuis
   l'écran d'administration des traitements (EF-ADM-05).
5. **Files** dédiées : `outbox`, `comptabilite`, `export-erp`, `notification`,
   `pdf`, `import`, `dotation`, `rapprochement-inventaire`, `reporting` ; concurrence
   réglée par file pour isoler les traitements lourds.
6. **Export ERP** : lots d'écritures portant une clé d'idempotence ; statuts Généré →
   Transmis → Intégré / Rejeté ; accusé reçu par `POST /exports-comptables/{id}/accuses`
   (§6.4).
7. **Redis** : 7.x (ou Valkey 8, compatible), Sentinel, persistance AOF
   `appendfsync everysec`, `maxmemory-policy noeviction` (exigence de BullMQ).
8. Purge des événements publiés après 90 jours (la piste d'audit, elle, est conservée
   selon ENF-DON-04).

Justification : l'option D garantit l'absence de perte et de doublon (EF-CPT-05) par la
transaction PostgreSQL et l'idempotence, sans introduire Kafka, et fournit
l'ordonnancement des traitements de masse (ENF-PERF-03, ENF-PERF-04).

## Conséquences

- Positives :
  - un événement existe si et seulement si la transaction métier est validée ;
  - rejouabilité complète (l'outbox est la source de vérité, Redis n'est qu'un
    transport) ;
  - la même outbox alimentera les webhooks sortants L2 sans changement d'architecture.
- Négatives / dette acceptée :
  - **perte possible de jobs en cas de bascule Redis Sentinel** (réplication
    asynchrone) après que `publie_le` a été renseigné : l'événement serait marqué publié
    sans être consommé ; atténuation obligatoire : tâche de réconciliation périodique
    qui republie les événements publiés depuis plus de 15 minutes sans entrée
    correspondante dans `evenement_traite` (sans risque grâce à l'idempotence) ;
  - **ordre non garanti** entre événements d'un même agrégat traités par des workers
    parallèles (les groupes ordonnés sont une fonction de l'édition payante BullMQ
    Pro) : les consommateurs comptables vérifient la `version` de l'agrégat et
    reportent un événement arrivé trop tôt ; à défaut, file à concurrence 1 pour
    `comptabilite` ;
  - `maxmemory-policy noeviction` est incompatible avec un usage « cache » qui
    compterait sur l'éviction : cache et files doivent être séparés (bases logiques
    distinctes au minimum, instances distinctes recommandées) ;
  - licence Redis (RSAL / SSPL puis AGPL selon les versions) à valider par le MOA ;
    Valkey (BSD) reste une alternative compatible ;
  - latence de bout en bout de 0,5 à 2 s entre validation et notification.
- Actions de suivi :
  - implémenter la tâche de réconciliation outbox / `evenement_traite` et sa métrique
    (« événements publiés non consommés ») ;
  - publier le catalogue des événements versionnés (`BienAcquis.v1`,
    `BienTransfere.v1`, `BienReforme.v1`, `BienCede.v1`, `DotationValidee.v1`,
    `ExerciceCloture.v1`…) dans `packages/contracts` ;
  - décider en phase 7 entre instance Redis unique (bases séparées) et deux instances
    (files / cache) ;
  - tester la bascule Sentinel en préproduction pendant un traitement de dotation.

## Suivi

- 01/12/2026 : **D-15** (registre des décisions) retient Valkey 8 (licence BSD) ; un relais republie tout événement d'outbox non acquitté, la perte de la file ne perd aucun événement.
