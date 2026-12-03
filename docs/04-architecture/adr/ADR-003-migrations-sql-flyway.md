# ADR-003 — Migrations SQL versionnées exécutées par Flyway

| Champ | Valeur |
|-------|--------|
| Date | 2026-11-30 |
| Statut | Accepté |
| Décideurs | MOE (mandat MOA du 30/11/2026) |
| Exigences concernées | ENF-ARC-03, ENF-ARC-05, ENF-SEC-04, ENF-DON-01, ENF-DISP-01, ENF-ARC-04, EF-MVT-06, EF-CPT-06 |

## Contexte

Le modèle de données du SIGP s'appuie sur des fonctions PostgreSQL avancées que la
plupart des ORM ne savent ni générer ni comparer :

- affectations historisées par intervalles `daterange` avec **contrainte d'exclusion**
  (`EXCLUDE USING gist (bien_id WITH =, periode WITH &&)`, extension `btree_gist`) pour
  interdire deux affectations simultanées d'un même bien (EF-MVT-06) ;
- **Row Level Security** sur toutes les tables métier (ADR-011, ENF-ARC-05) ;
- `journal_audit` en insertion seule, **partitionné par année**, avec `REVOKE UPDATE,
  DELETE` pour le rôle applicatif (ENF-SEC-04, RG-DATA-01) ;
- index GIN `jsonb_path_ops` (ADR-004), index trigrammes et `tsvector` (ADR-009),
  index partiels, vues et vues matérialisées du schéma `reporting` ;
- fonctions et déclencheurs (refus de modification des lignes comptabilisées, EF-CPT-06).

Le schéma doit être livré documenté (ENF-DON-01), versionné, rejoué à l'identique dans
les cinq environnements, et ses évolutions doivent permettre des déploiements sans
interruption (ENF-DISP-01).

## Options étudiées

| Option | Avantages | Inconvénients | Coût / risque |
|--------|-----------|---------------|---------------|
| A — Migrations générées par ORM (Prisma Migrate, TypeORM, Drizzle Kit) | Schéma déduit du code ; productif pour du CRUD | Ne modélise pas (ou mal) contraintes d'exclusion, RLS, partitions, politiques, déclencheurs ; SQL brut ajouté « à côté » et invisible du différentiel → dérive ; risque de migrations destructrices générées automatiquement | Élevé sur un schéma riche en fonctions PostgreSQL |
| B — Liquibase (changelogs XML / YAML / SQL) | Mature ; retour arrière déclaratif ; multi-SGBD | Abstraction multi-SGBD inutile (PostgreSQL seul) ; formats XML/YAML moins lisibles que le SQL pour la revue ; fonctionnalités avancées en édition payante | Modéré |
| C — Scripts SQL versionnés `V<nnn>__<description>.sql` exécutés par Flyway (édition Community 11.x), rejouables via conteneur | SQL natif : accès à 100 % des fonctions PostgreSQL ; scripts lisibles et revus en revue de code ; historique `flyway_schema_history` avec somme de contrôle ; exécution simple en CI et en Job Kubernetes | Pas de génération depuis le code : écriture manuelle ; retour arrière automatique (`undo`) réservé à l'édition payante ; outil JVM (image Docker dédiée) | Faible |

## Décision

**Option C retenue** (D-03) : les scripts SQL de `db/migrations/` sont la **seule
source de vérité** du schéma.

Règles :

1. Nommage `V001__creation_schemas.sql`, `V002__referentiel.sql`… ; scripts
   répétables `R__vues_reporting.sql` pour les vues et fonctions recréées à chaque
   changement de somme de contrôle.
2. **Aucun script appliqué n'est modifié** (`validateOnMigrate=true`, somme de contrôle
   vérifiée) ; toute correction passe par un nouveau script.
3. **Expand / contract** obligatoire (§8 du dossier) : ajout de colonne nullable ou avec
   valeur par défaut → déploiement du code compatible → bascule des données par lots →
   suppression de l'ancien élément dans une version ultérieure. Aucune migration ne
   casse la version N-1 de l'application, ce qui permet le retour arrière applicatif sans
   restauration.
4. Opérations longues sans verrou bloquant : `CREATE INDEX CONCURRENTLY` (script
   isolé, `executeInTransaction=false`), `ALTER TABLE … ADD CONSTRAINT … NOT VALID`
   puis `VALIDATE CONSTRAINT`, `lock_timeout` positionné à 5 s.
5. Exécution par un **rôle propriétaire** distinct (`sigp_migration`) ; le rôle
   applicatif `sigp_app` n'a ni droits DDL ni `BYPASSRLS`.
6. En production, Flyway tourne comme **Job Kubernetes en hook Helm `pre-upgrade`**
   (ADR-013) ; en développement, un service Docker Compose. Le démarrage de l'API
   vérifie que la version de schéma attendue est présente et refuse de démarrer sinon.
7. Le dictionnaire de données (ENF-DON-01) est généré depuis le catalogue PostgreSQL
   (`COMMENT ON` obligatoire sur chaque table et colonne, contrôle en CI).

Justification : seule l'option C exploite sans compromis les mécanismes qui portent
l'intégrité (contraintes d'exclusion, RLS, audit insert-only), exigences de premier
rang (ENF-SEC-04, ENF-ARC-05, EF-MVT-06).

## Conséquences

- Positives :
  - le schéma réel est exactement celui qui est revu et testé ;
  - les invariants critiques sont garantis par la base même en cas de défaut applicatif ;
  - migrations testées en CI sur une base PostgreSQL 16 éphémère (Testcontainers) puis
    sur une copie anonymisée de production en préproduction.
- Négatives / dette acceptée :
  - double description du modèle (SQL et types TypeScript des repositories) : risque de
    divergence ; atténué par la génération des types depuis le catalogue (ex.
    `kysely-codegen` ou équivalent) et des tests d'intégration ;
  - pas d'`undo` automatique (édition Community) : le retour arrière repose sur
    l'expand / contract et, en dernier recours, sur la restauration PITR (pgBackRest) ;
  - Flyway Community peut restreindre le support des versions récentes de PostgreSQL :
    la version de l'outil devra suivre les montées de version du SGBD ;
  - discipline d'écriture SQL nécessaire dans l'équipe (revue par un référent base de
    données).
- Actions de suivi :
  - créer `V001` (schémas par module, rôles `sigp_migration` / `sigp_app` /
    `sigp_bi`, extensions `postgis`, `btree_gist`, `pg_trgm`, `unaccent`, `pgcrypto`) au
    sprint 0 ;
  - ajouter en CI un test qui vérifie que chaque table métier a RLS activée et forcée
    (`relrowsecurity`, `relforcerowsecurity`) et un commentaire (`obj_description`) ;
  - rédiger le guide « migration expand / contract » et une liste de contrôle de revue
    (verrous, durée estimée sur 600 000 biens) ;
  - mesurer en préproduction la durée de chaque migration sur le volume cible avant mise
    en production.
