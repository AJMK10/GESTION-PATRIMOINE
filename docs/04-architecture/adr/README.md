# Registre des décisions d'architecture (ADR) — SIGP

| Champ | Valeur |
|-------|--------|
| Version / date | 1.0 — 30/11/2026 |
| Références | Dossier d'architecture §5 ; registre des décisions D-01 à D-13 |
| Gabarit | `SKILL_SIGP_COMPLET.md`, annexe C |

## Index

| N° | Titre | Statut | Décision du registre | Exigences concernées |
|----|-------|--------|----------------------|----------------------|
| [ADR-001](ADR-001-monolithe-modulaire.md) | Monolithe modulaire à architecture hexagonale | Accepté | D-01 | ENF-ARC-01, ENF-ARC-02, ENF-ARC-03, ENF-EVOL-01, ENF-EXP-03, ENF-DISP-01, EF-MVT-06, EF-CPT-05, EF-CPT-10 |
| [ADR-002](ADR-002-pile-typescript.md) | Pile TypeScript de bout en bout (NestJS, React, React Native / Expo, PostgreSQL 16 + PostGIS) | Accepté | D-02 | ENF-ARC-01, ENF-ARC-02, ENF-ARC-03, ENF-EXP-03, ENF-ERG-01, ENF-ACC-01, ENF-MAT-01, EF-INV-02, EF-REF-02 |
| [ADR-003](ADR-003-migrations-sql-flyway.md) | Migrations SQL versionnées exécutées par Flyway | Accepté | D-03 | ENF-ARC-03, ENF-ARC-05, ENF-SEC-04, ENF-DON-01, ENF-DISP-01, ENF-ARC-04, EF-MVT-06, EF-CPT-06 |
| [ADR-004](ADR-004-attributs-dynamiques-jsonb.md) | Attributs dynamiques en `JSONB` validés par JSON Schema | Accepté | D-04 | EF-REF-05, ENF-EXP-01, EF-BIEN-01, EF-BIEN-02, EF-REF-07, ENF-PERF-02, ENF-EXP-04 |
| [ADR-005](ADR-005-keycloak-federation-ad.md) | Keycloak comme fournisseur d'identité, fédéré à l'Active Directory | Accepté | D-05 (Q-17, Q-45) | ENF-SEC-01, ENF-SEC-10, ENF-INT-02, ENF-SEC-08, ENF-ARC-07, ENF-API-01, EF-ADM-01, EF-ADM-05, EF-PORT-01 |
| [ADR-006](ADR-006-outbox-transactionnelle.md) | Outbox transactionnelle et files BullMQ / Redis | Accepté | D-06 (Q-16) | EF-CPT-05, ENF-INT-01, ENF-INT-03, EF-PIL-04, ENF-PERF-03, ENF-PERF-04, ENF-API-01, EF-MVT-06, ENF-EVOL-01 |
| [ADR-007](ADR-007-mobile-hors-ligne.md) | Application mobile hors ligne : SQLite chiffrée, lots idempotents, serveur maître | Accepté | D-07 (Q-13) | ENF-MOB-01, EF-INV-02, EF-INV-03, EF-INV-04, EF-INV-07, ENF-ERG-03, ENF-SEC-05, ENF-MAT-01, ENF-ARC-06 |
| [ADR-008](ADR-008-stockage-objet-et-pdf.md) | Stockage objet S3 (MinIO) et génération PDF par Gotenberg | Accepté | D-08 | EF-ACQ-08, EF-WKF-02, EF-WKF-03, EF-WKF-04, EF-ACQ-04, EF-PIL-03, ENF-PI-01, ENF-DON-04, ENF-SEC-05, ENF-SEC-08, ENF-EXP-04, ENF-SEC-09 |
| [ADR-009](ADR-009-recherche-postgresql.md) | Recherche globale par PostgreSQL (plein texte + trigrammes) | Accepté | D-09 | ENF-ERG-04, ENF-PERF-01, ENF-PERF-02, EF-BIEN-01, EF-WKF-02, ENF-ARC-05 |
| [ADR-010](ADR-010-montants-decimaux.md) | Montants en décimaux exacts (`decimal.js`, `NUMERIC`, chaînes dans l'API) | Accepté | D-10 (Q-03) | EF-CPT-01, EF-CPT-02, EF-CPT-03, EF-CPT-04, EF-CPT-05, EF-CPT-07, EF-CPT-09, EF-ENT-01, EF-ENT-02, ENF-API-01 |
| [ADR-011](ADR-011-cloisonnement-entite-rls.md) | Cloisonnement par `entite_id` : filtrage applicatif et Row Level Security | Accepté | D-11 | ENF-ARC-05, ENF-SEC-02, ENF-SEC-04, ENF-SEC-06, EF-ENT-01, EF-ADM-02, EF-PIL-03, EF-MVT-02 |
| [ADR-012](ADR-012-moteur-workflow-interne.md) | Moteur de workflow interne paramétrable | Accepté | D-12 | EF-WKF-01, ENF-EXP-01, ENF-SEC-03, EF-ADM-02, EF-MVT-02, EF-SOR-02, EF-INV-05, EF-PIL-04, ENF-SEC-04 |
| [ADR-013](ADR-013-hebergement-kubernetes.md) | Hébergement conteneurisé sur Kubernetes (k3s / RKE2) sur site, Docker Compose en développement | Accepté | D-13 (Q-15) | ENF-ARC-04, ENF-ARC-07, ENF-SEC-08, ENF-SEC-05, ENF-SEC-09, ENF-DISP-01, ENF-PRA-01, ENF-EVOL-01, ENF-EXP-02, ENF-ARC-06 |

## Règles de gestion du registre

- Un ADR accepté n'est jamais modifié sur le fond : une nouvelle décision fait l'objet
  d'un nouvel ADR et l'ancien passe au statut « Remplacé par ADR-xxx ».
- Tout passage à une architecture en microservices, tout nouveau composant
  d'infrastructure ou tout changement de pile exige un ADR (PARTIE 3 de la méthode).
- Les actions de suivi des ADR sont reprises dans le plan de la phase 7.
