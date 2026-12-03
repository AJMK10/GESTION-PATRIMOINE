# ADR-009 — Recherche globale par PostgreSQL (plein texte + trigrammes)

| Champ | Valeur |
|-------|--------|
| Date | 2026-11-30 |
| Statut | Accepté |
| Décideurs | MOE (mandat MOA du 30/11/2026) |
| Exigences concernées | ENF-ERG-04, ENF-PERF-01, ENF-PERF-02, EF-BIEN-01, EF-WKF-02, ENF-ARC-05 |

## Contexte

La recherche globale doit être « instantanée » sur le code bien, le libellé, le
détenteur, la localisation, le n° de série, le n° de pièce et le scan QR
(ENF-ERG-04) : cible **p95 < 1 s sur 500 000 biens** (§7 du dossier). Elle doit
tolérer les fautes de frappe, les accents et les saisies partielles, et respecter le
cloisonnement par entité (ENF-ARC-05). En L1, la GED offre une recherche plein texte
sur les PDF natifs et les métadonnées, l'OCR étant reporté en L2 (Q-29, EF-WKF-02).
La PARTIE 3 de la méthode fixe le seuil indicatif de passage à un moteur dédié à
environ 1 million de biens.

## Options étudiées

| Option | Avantages | Inconvénients | Coût / risque |
|--------|-----------|---------------|---------------|
| A — OpenSearch / Elasticsearch | Pertinence avancée, facettes, montée en volume au-delà de plusieurs millions | Grappe JVM à exploiter (3 nœuds), index secondaire à synchroniser (latence, incohérences) ; cloisonnement par entité à réimplémenter hors RLS ; sauvegarde distincte | Élevé pour 500 000 biens |
| B — Meilisearch / Typesense | Très rapide, tolérance aux fautes native, simple | Composant supplémentaire, synchronisation et cloisonnement à gérer ; haute disponibilité limitée en version libre | Modéré |
| C — PostgreSQL : `tsvector` (configuration française + `unaccent`) + `pg_trgm` + index B-tree d'égalité | Aucun composant de plus ; cohérence transactionnelle ; RLS appliquée d'office ; volume largement supporté | Pertinence moins fine ; tolérance aux fautes limitée à la similarité trigramme ; table de recherche dénormalisée à maintenir | Faible |

## Décision

**Option C retenue** (D-09).

- Configuration de recherche `sigp_fr` : copie de `french` avec le dictionnaire
  `unaccent` en tête (`ALTER TEXT SEARCH CONFIGURATION … ALTER MAPPING … WITH unaccent,
  french_stem`) ; fonction `immutable_unaccent()` enveloppant `unaccent` pour les index.
- Table dénormalisée `patrimoine.recherche_bien(bien_id, entite_id, code, numero_serie,
  libelle, detenteur, localisation, document_tsv tsvector, texte_trgm text)` mise à jour
  dans la transaction qui modifie le bien et par les consommateurs d'événements
  d'affectation (ADR-006) — une colonne générée ne peut pas référencer le détenteur
  ou la localisation, portés par d'autres tables.
- Pondération : code et n° de série (A), libellé (B), détenteur et localisation (C).
- Index : GIN sur le `tsvector` ; **GIN `gin_trgm_ops`** sur `texte_trgm` (libellé,
  détenteur, localisation normalisés) ; B-tree sur `code` et `numero_serie` (égalité et
  préfixe `text_pattern_ops`) ; tous précédés ou filtrés par `entite_id`.
- Stratégie de requête en cascade : (1) correspondance exacte code / n° de série / n° de
  pièce ou contenu du QR → accès direct ; (2) plein texte `websearch_to_tsquery('sigp_fr',
  …)` classé par `ts_rank_cd` ; (3) à défaut, similarité trigramme
  (`word_similarity`, seuil 0,4) ; limite 20 résultats par type, `statement_timeout`
  de 2 s.
- Documents (Q-29) : texte des PDF natifs extrait par un worker (`pdftotext` /
  Poppler) dans `document.texte_document(tsvector)` ; les images et PDF scannés ne
  sont indexés que par leurs métadonnées jusqu'à l'OCR de L2.
- Seuil de révision : passage à un moteur dédié si le volume dépasse ≈ 1 million de
  biens **ou** si le p95 mesuré dépasse 1 s en préproduction.

Justification : à 500 000 biens, PostgreSQL tient ENF-ERG-04 avec un composant de
moins, une cohérence immédiate et un cloisonnement garanti par la RLS (ADR-011).

## Conséquences

- Positives :
  - résultats toujours à jour (même transaction) ;
  - aucune fuite inter-entités possible par l'index de recherche ;
  - aucune grappe supplémentaire à exploiter, sauvegarder ou sécuriser.
- Négatives / dette acceptée :
  - tolérance aux fautes moins bonne qu'un moteur dédié (pas de distance d'édition
    réglable par mot) ;
  - la table `recherche_bien` est une dénormalisation : risque de dérive si un chemin
    de modification l'oublie ; contrôle de cohérence nocturne et reconstruction
    possible par tâche worker ;
  - la RLS ajoute un prédicat à chaque requête : les index doivent intégrer
    `entite_id` pour rester efficaces avec un périmètre multi-entités (consolidation
    groupe) ;
  - les index GIN trigrammes sont volumineux et ralentissent légèrement les écritures
    en masse (reprise de 100 000 biens — Q-44) : reconstruction après import massif.
- Actions de suivi :
  - mesurer le p95 de la recherche globale avec k6 sur 600 000 biens et 300 utilisateurs
    virtuels (ENF-PERF-01) ;
  - régler `pg_trgm.word_similarity_threshold` et la pondération avec un échantillon de
    requêtes réelles des gestionnaires ;
  - documenter la procédure de reconstruction de `recherche_bien` ;
  - réévaluer cet ADR au passage du million de biens ou lors du déploiement multi-entités
    publiques (L2).
