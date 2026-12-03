# ADR-001 — Monolithe modulaire à architecture hexagonale

| Champ | Valeur |
|-------|--------|
| Date | 2026-11-30 |
| Statut | Accepté |
| Décideurs | MOE (mandat MOA du 30/11/2026) |
| Exigences concernées | ENF-ARC-01, ENF-ARC-02, ENF-ARC-03, ENF-EVOL-01, ENF-EXP-03, ENF-DISP-01, EF-MVT-06, EF-CPT-05, EF-CPT-10 |

## Contexte

Le SIGP couvre en lot 1 une douzaine de contextes délimités (référentiel, acquisition,
patrimoine, mouvement, inventaire, comptabilité, sortie, workflow, document, identité,
audit, notification, reporting, portail). Plusieurs opérations métier doivent modifier
**atomiquement** des données de plusieurs contextes : la validation d'une pièce de
mouvement met à jour la pièce, les biens, les affectations historisées, la numérotation
sans trou (RG-T07), la piste d'audit chaînée (RG-T03, RG-DATA-01) et l'outbox des
événements comptables (EF-CPT-05). La moindre incohérence entre ces écritures est une
non-conformité (objectif d'architecture n° 1 : exactitude et traçabilité).

Forces en présence :

- exploitation par la DSI du MOA, sur site ou cloud souverain (Q-15), avec une équipe
  réduite ; le code est cédé au MOA (Q-20, ENF-EXP-03) ;
- volumétrie élevée mais connue (500 000 biens, 300 simultanés — Q-19) et montée en
  charge horizontale exigée (ENF-EVOL-01) ;
- architecture n-tiers modulaire et API REST OpenAPI 3 exigées (ENF-ARC-01) ;
- besoin d'évolutivité vers les lots 2 et 3 (maintenance, automobile, immobilier,
  SIGFiP) sans refonte.

## Options étudiées

| Option | Avantages | Inconvénients | Coût / risque |
|--------|-----------|---------------|---------------|
| A — Monolithe en couches classique (contrôleurs / services / DAO partagés) | Démarrage le plus rapide ; un seul déployable ; transactions ACID natives | Couplage croissant entre domaines (« grosse boule de boue ») ; règles métier dispersées ; extraction future quasi impossible | Faible au départ, élevé à 3–5 ans (maintenabilité, ENF-EXP-03) |
| B — Microservices (un service par contexte, base par service, bus de messages) | Déploiement et mise à l'échelle indépendants ; isolation forte des équipes | Transactions distribuées (sagas) pour chaque mouvement à impact comptable ; 12+ déployables, 12+ bases à sauvegarder et superviser ; latence réseau ; observabilité distribuée obligatoire | Élevé : surcoût d'exploitation incompatible avec une petite DSI ; risque fort d'incohérence comptable |
| C — Monolithe modulaire hexagonal (un déployable, modules isolés, ports applicatifs publics, événements internes via outbox) | Transactions ACID entre modules dans une seule base ; frontières vérifiées en CI ; un seul artefact à exploiter ; extraction d'un module possible plus tard (ports et événements déjà en place) | Discipline de conception requise ; mise à l'échelle par rôle (api / worker) et non par module ; un défaut mémoire peut affecter tous les modules d'une réplique | Modéré ; risque maîtrisé par `dependency-cruiser` en CI |

## Décision

**Option C retenue** : monolithe modulaire, architecture hexagonale par module
(`domain` / `application` / `infrastructure` / `interface`), conforme au §4 du dossier
d'architecture.

- **Un seul code, deux rôles d'exécution** : la même image NestJS démarre en rôle `api`
  (REST `/api/v1`, sans état, ≥ 2 répliques) ou `worker` (files BullMQ : dotations,
  imports, rapprochement, PDF, outbox, exports ERP) selon la variable `SIGP_ROLE`. Cela
  satisfait ENF-EVOL-01 (mise à l'échelle horizontale indépendante des deux rôles).
- **Frontières** : un module n'expose que `<module>/application/api.ts` ; `domain`
  n'importe que `domain` et `packages/shared-kernel` ; aucune requête SQL ne traverse les
  tables d'un autre module (sauf `reporting`, qui lit le schéma `reporting`). Les règles
  sont codées dans `.dependency-cruiser.cjs` et bloquent la fusion en CI.
- **Une transaction par commande métier** : le cas d'usage ouvre la transaction
  PostgreSQL, appelle les ports des modules concernés, insère audit et événements
  d'outbox (ADR-006), puis valide. EF-MVT-06 et EF-CPT-05 sont garantis par l'ACID de
  PostgreSQL (ENF-ARC-03) plutôt que par des sagas.
- **Microservices interdits sans ADR** : l'extraction d'un module n'est envisageable que
  si une ENF chiffrée (§7 du dossier) n'est pas tenable autrement.

Justification : l'option C est la seule qui concilie l'exactitude transactionnelle
(priorité 1), la simplicité d'exploitation sur site (priorités 6 et 7) et l'évolutivité
(ENF-EVOL-01, ENF-ARC-01).

## Conséquences

- Positives :
  - un seul pipeline CI/CD, une seule image signée, une seule base à sauvegarder
    (ENF-SEC-09, ENF-PRA-01) ;
  - cohérence forte entre biens, mouvements, écritures et audit sans transaction
    distribuée ;
  - les modules L2 (maintenance, automobile, immobilier) s'ajoutent comme nouveaux
    modules sans toucher aux existants ;
  - tests d'architecture automatisés (frontières), tests de domaine en TypeScript pur
    sans base de données.
- Négatives / dette acceptée :
  - une fuite mémoire ou une boucle CPU dans un module affecte toute la réplique ;
    atténuation : séparation des rôles `api` / `worker`, limites de ressources
    Kubernetes, files BullMQ dédiées par type de traitement ;
  - les points de sérialisation sont partagés par tous les modules : verrou de ligne sur
    `sequence_numerotation` (`UPDATE … RETURNING`, §6.2) et éventuel verrou de chaînage
    de l'audit SHA-256 ; une validation en masse (panier de mouvements EF-MVT-07,
    centaines de pièces) peut créer de la contention ;
  - le déploiement d'un correctif sur un module redéploie tout le monolithe (atténué par
    le déploiement progressif sans interruption, ADR-013) ;
  - la tentation de contourner les ports (accès direct aux tables d'un autre module)
    reste réelle ; seule la CI la bloque.
- Actions de suivi :
  - livrer `.dependency-cruiser.cjs` et la règle ESLint `eslint-plugin-boundaries` dès
    le squelette du dépôt (phase 7, sprint 0) ;
  - mesurer en test de charge (k6, jeu de 600 000 biens) la contention sur
    `sequence_numerotation` et sur l'insertion chaînée de `journal_audit` lors d'une
    validation de 500 pièces ;
  - documenter dans chaque module la liste des événements publiés et consommés
    (catalogue d'événements, ADR-006) ;
  - revoir cet ADR si une ENF chiffrée n'est pas tenue en préproduction.
