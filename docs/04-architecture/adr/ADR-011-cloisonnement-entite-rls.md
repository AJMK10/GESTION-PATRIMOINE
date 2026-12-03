# ADR-011 — Cloisonnement par `entite_id` : filtrage applicatif et Row Level Security

| Champ | Valeur |
|-------|--------|
| Date | 2026-11-30 |
| Statut | Accepté |
| Décideurs | MOE (mandat MOA du 30/11/2026) |
| Exigences concernées | ENF-ARC-05, ENF-SEC-02, ENF-SEC-04, ENF-SEC-06, EF-ENT-01, EF-ADM-02, EF-PIL-03, EF-MVT-02 |

## Contexte

Le SIGP est multi-sociétés (EF-ENT-01) : chaque donnée est rattachée à une entité et
un utilisateur ne voit que son périmètre (RG-T01, ENF-ARC-05). Les habilitations
combinent rôle × entité × site × catégorie × action (ENF-SEC-02, EF-ADM-02). Une fuite
de données entre sociétés est l'incident de sécurité le plus grave du système
(objectif d'architecture n° 2). Des cas particuliers existent :

- consolidation de groupe et utilisateurs multi-entités (EF-ENT-01) ;
- référentiels partagés au niveau du groupe : fournisseurs, marques, modèles (Q-43) ;
- transfert inter-sociétés : nouveau code chez le receveur, fiches liées (Q-36,
  EF-MVT-02) ;
- accès BI en lecture seule au schéma `reporting` (EF-PIL-03, §6.6) ;
- traitements de masse par entité (dotations, imports).

## Options étudiées

| Option | Avantages | Inconvénients | Coût / risque |
|--------|-----------|---------------|---------------|
| A — Une base PostgreSQL par entité | Isolation physique maximale | Consolidation de groupe et référentiels partagés très complexes ; N migrations, N sauvegardes ; transfert inter-sociétés distribué | Élevé |
| B — Un schéma par entité | Isolation logique forte | Explosion du nombre d'objets ; migrations répétées par schéma ; requêtes de consolidation par `UNION` dynamique | Élevé |
| C — Colonne `entite_id` + filtrage dans les repositories uniquement | Simple ; performant | Un seul oubli de `WHERE` dans une requête = fuite ; aucune protection pour l'accès BI direct | Modéré à élevé (risque de fuite) |
| D — Colonne `entite_id` + filtrage applicatif **et** Row Level Security PostgreSQL en défense en profondeur | Deux barrières indépendantes ; consolidation naturelle (liste d'entités) ; protège aussi les accès BI et les requêtes ad hoc ; un seul schéma à migrer | Complexité de mise au point ; coût de prédicat sur chaque requête ; contexte de session à positionner rigoureusement | Faible à modéré |

## Décision

**Option D retenue** (D-11).

**Modèle** : toute table métier porte `entite_id UUID NOT NULL` (référence
`referentiel.entite`), en tête des index composites et des clés d'unicité métier
(ex. `UNIQUE (entite_id, code_bien)`).

**Barrière 1 — application** : chaque cas d'usage vérifie permission × périmètre ×
seuil ; chaque repository ajoute le filtre de périmètre (entité, site, catégorie).

**Barrière 2 — RLS** :

```sql
ALTER TABLE patrimoine.bien ENABLE ROW LEVEL SECURITY;
ALTER TABLE patrimoine.bien FORCE ROW LEVEL SECURITY;
CREATE POLICY cloisonnement_entite ON patrimoine.bien
  USING (entite_id = ANY (string_to_array(
           current_setting('sigp.entite_ids', true), ',')::uuid[]))
  WITH CHECK (entite_id = ANY (string_to_array(
           current_setting('sigp.entite_ids', true), ',')::uuid[]));
```

- Au début de **chaque transaction**, l'API exécute
  `SELECT set_config('sigp.entite_ids', $1, true)` (équivalent `SET LOCAL`) avec la
  liste des entités du périmètre de l'acteur pour l'opération en cours ; paramètre
  absent ⇒ aucune ligne visible (échec fermé).
- Rôle applicatif `sigp_app` : non propriétaire des tables, sans `BYPASSRLS` ; seul
  `sigp_migration` (propriétaire, ADR-003) contourne la RLS.
- Workers : positionnent `sigp.entite_ids` sur l'entité du lot traité (dotation,
  import), jamais « toutes les entités » par défaut.
- **Référentiels partagés** (Q-43) : politique spécifique autorisant en lecture les
  lignes rattachées à l'entité « groupe » ; écriture réservée aux profils du groupe.
- **Transfert inter-sociétés** (Q-36) : le cas d'usage exige l'autorisation sur les
  deux entités et positionne temporairement les deux identifiants pour la
  transaction de validation.
- **BI** : rôle `sigp_bi` en lecture seule sur `reporting` ; politique fondée sur
  `current_user` et une table `identite.acces_bi(role_bi, entite_id)` (un outil BI ne
  sait pas positionner `sigp.entite_ids`).
- La piste d'audit et l'outbox portent aussi `entite_id` et sont soumises à la RLS.

Justification : seule l'option D offre deux barrières indépendantes (ENF-ARC-05,
ENF-SEC-02) tout en gardant un schéma unique compatible avec la consolidation de
groupe (EF-ENT-01) et l'accès BI (EF-PIL-03).

## Conséquences

- Positives :
  - un oubli de filtre applicatif ne provoque pas de fuite : la RLS renvoie zéro ligne ;
  - l'accès BI direct est cloisonné sans couche intermédiaire ;
  - consolidation de groupe par simple élargissement de la liste d'entités.
- Négatives / dette acceptée :
  - le paramètre de session doit être positionné **par transaction** : avec un pooler
    en mode transaction (PgBouncer, si introduit), seul `set_config(…, true)` est sûr ;
    un `SET` de session fuirait d'une requête à l'autre ;
  - coût du prédicat `= ANY(array)` : négligeable si `entite_id` est en tête des index,
    pénalisant sinon ; à vérifier par `EXPLAIN` sur les requêtes critiques ;
  - le dossier d'architecture pose « `entite_id` sur toute table métier » alors que les
    référentiels de groupe (Q-43) sont partagés : la convention « entité groupe » ci-
    dessus lève l'ambiguïté mais doit être reportée dans le modèle de données ;
  - la RLS ne filtre que par entité ; le filtrage par site et par catégorie reste
    uniquement applicatif (barrière unique pour ces dimensions) ;
  - débogage plus délicat (« zéro ligne » au lieu d'une erreur explicite).
- Actions de suivi :
  - test CI : chaque table des schémas métier a `relrowsecurity` et
    `relforcerowsecurity` vrais et au moins une politique (catalogue `pg_policies`) ;
  - tests d'intégration de non-fuite : deux entités, un utilisateur par entité, chaque
    point de terminaison de lecture testé ;
  - intercepteur NestJS unique (transaction + `set_config`) ; interdiction d'accès à la
    base hors de ce mécanisme ;
  - inscrire la convention « entité groupe » et la table `acces_bi` dans le modèle de
    données ;
  - inclure le contournement du cloisonnement dans le périmètre du test d'intrusion
    (ENF-SEC-06).
