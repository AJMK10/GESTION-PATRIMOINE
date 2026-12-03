# ADR-004 — Attributs dynamiques en `JSONB` validés par JSON Schema

| Champ | Valeur |
|-------|--------|
| Date | 2026-11-30 |
| Statut | Accepté |
| Décideurs | MOE (mandat MOA du 30/11/2026) |
| Exigences concernées | EF-REF-05, ENF-EXP-01, EF-BIEN-01, EF-BIEN-02, EF-REF-07, ENF-PERF-02, ENF-EXP-04 |

## Contexte

Chaque catégorie de biens porte des caractéristiques propres (n° de châssis et
puissance fiscale pour un véhicule, processeur et mémoire pour un ordinateur, surface
pour un local…). L'administrateur fonctionnel doit pouvoir **créer, modifier et
désactiver ces attributs sans développement ni migration** (EF-REF-05, ENF-EXP-01,
RG-T10), avec type, caractère obligatoire, liste de valeurs, format. Les attributs
doivent être filtrables dans la liste des biens (EF-BIEN-01) avec p95 < 2 s
(ENF-PERF-02) sur 500 000 biens, importables (EF-REF-07) et exportables (ENF-EXP-04).
Un changement de paramétrage n'est pas rétroactif (RG-REF-01).

## Options étudiées

| Option | Avantages | Inconvénients | Coût / risque |
|--------|-----------|---------------|---------------|
| A — Modèle EAV (table `valeur_attribut(bien_id, attribut_id, valeur_texte, valeur_num, valeur_date)`) | Paramétrable ; typage par colonne ; requêtable en SQL standard | Une jointure par attribut filtré ; ~5 à 20 millions de lignes à 500 000 biens ; requêtes lentes et complexes ; lecture d'une fiche = N lignes | Élevé en performance |
| B — DDL dynamique (colonnes ou tables créées par catégorie à l'exécution) | Typage fort, index B-tree natifs | Le rôle applicatif devrait avoir des droits DDL (contraire à ADR-003 et à la sécurité) ; migrations non versionnées ; verrous `ACCESS EXCLUSIVE` en production | Très élevé |
| C — Colonne `attributs JSONB` sur `bien` + définition des attributs par catégorie, JSON Schema (draft 2020-12) généré et versionné, validation applicative (Ajv), index GIN | Aucune migration pour un nouvel attribut ; fiche lue en une ligne ; filtrage indexé (`@>`, `jsonb_path_ops`) ; export JSON direct | Intégrité référentielle impossible à l'intérieur du JSON ; statistiques du planificateur faibles sur les clés JSON ; typage vérifié par l'application et non par la base | Faible à modéré |
| D — Base documentaire dédiée (MongoDB) pour les caractéristiques | Schéma souple natif | Second SGBD à exploiter et sauvegarder ; perte de la transaction unique avec le bien (ADR-001) | Élevé |

## Décision

**Option C retenue** (D-04).

- Tables `referentiel.attribut_categorie` (code, libellé, type `texte | entier |
  decimal | date | booleen | liste | reference`, obligatoire, valeurs autorisées,
  expression régulière, ordre, actif) et `referentiel.schema_attributs_categorie`
  (catégorie, **version**, JSON Schema généré, date d'effet) ; toute modification
  validée produit une nouvelle version (RG-REF-01 : pas d'effet rétroactif).
- Colonne `patrimoine.bien.attributs JSONB NOT NULL DEFAULT '{}'` avec
  `CHECK (jsonb_typeof(attributs) = 'object')` et colonne
  `version_schema_attributs` indiquant le schéma appliqué lors de la dernière saisie.
- Validation dans le cas d'usage (création, modification, import) par **Ajv** compilé
  et mis en cache Redis par (catégorie, version) ; les erreurs sont restituées par
  attribut (format RFC 7807).
- Valeurs décimales stockées en **chaînes** dans le JSON (cohérence ADR-010) ; dates en
  ISO 8601 `AAAA-MM-JJ` ; attributs de type `reference` stockent l'UUID de l'élément du
  référentiel.
- Index : `CREATE INDEX … USING gin (attributs jsonb_path_ops)` pour l'égalité
  (`attributs @> '{"carburant":"diesel"}'`) ; pour les attributs déclarés
  « filtrables avec tri ou plage », index d'expression B-tree partiel par catégorie
  (`((attributs->>'puissance_fiscale')::int) WHERE categorie_id = …`), créé par une
  tâche d'administration contrôlée (`CREATE INDEX CONCURRENTLY`) et limité en nombre.
- Le schéma `reporting` expose des vues par famille qui « aplatissent » les attributs
  les plus utilisés pour l'outil BI.

Justification : l'option C est la seule qui satisfait simultanément le paramétrage sans
développement (EF-REF-05, ENF-EXP-01) et la performance de filtrage (ENF-PERF-02),
sans second SGBD ni droits DDL pour l'application.

## Conséquences

- Positives :
  - nouvel attribut disponible immédiatement après validation du paramétrage ;
  - lecture et écriture d'une fiche en une seule ligne ;
  - le même JSON Schema sert au formulaire dynamique web et mobile (rendu générique) et à
    la validation des imports.
- Négatives / dette acceptée :
  - pas de clé étrangère sur les attributs de type `reference` : contrôle applicatif à
    l'écriture et rapport d'intégrité nocturne ;
  - estimation de cardinalité médiocre du planificateur sur les prédicats JSON ;
    atténuée par `CREATE STATISTICS` sur les expressions indexées et par la pagination
    par curseur ;
  - un bien saisi sous une version antérieure du schéma peut ne pas contenir un
    attribut devenu obligatoire : il reste valide jusqu'à sa prochaine modification
    (choix cohérent avec RG-REF-01) et apparaît dans un état de complétude ;
  - le renommage ou le changement de type d'un attribut nécessite une reprise des
    données par lot (tâche worker), jamais une modification implicite.
- Actions de suivi :
  - fixer une limite (ex. 50 attributs par catégorie, 10 attributs indexés par
    catégorie) dans les paramètres généraux ;
  - tester en charge les filtres combinés sur attributs avec le jeu de 600 000 biens ;
  - livrer l'état « complétude des attributs par catégorie » ;
  - documenter la structure JSON des attributs dans le dictionnaire de données
    (ENF-DON-01).
