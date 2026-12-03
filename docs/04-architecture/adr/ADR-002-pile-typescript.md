# ADR-002 — Pile TypeScript de bout en bout (NestJS, React, React Native / Expo, PostgreSQL 16 + PostGIS)

| Champ | Valeur |
|-------|--------|
| Date | 2026-11-30 |
| Statut | Accepté |
| Décideurs | MOE (mandat MOA du 30/11/2026) |
| Exigences concernées | ENF-ARC-01, ENF-ARC-02, ENF-ARC-03, ENF-EXP-03, ENF-ERG-01, ENF-ACC-01, ENF-MAT-01, EF-INV-02, EF-REF-02 |

## Contexte

Le SIGP comporte trois clients d'une même API : back-office web responsive
(ENF-ERG-01, WCAG 2.1 AA — ENF-ACC-01), application mobile d'inventaire hors ligne
Android / iOS (EF-INV-02, ENF-MAT-01) et portail détenteur. Les technologies doivent
être éprouvées et justifiées (ENF-ARC-02), le code cédé et maintenable par le MOA ou un
tiers local (ENF-EXP-03, Q-20). Le SGBD doit être relationnel et transactionnel
(ENF-ARC-03) et porter les coordonnées GPS des localisations (EF-REF-02).

La PARTIE 3 de la méthode propose deux piles de référence (Java / Spring Boot ou
TypeScript / NestJS). L'enjeu principal est de limiter le nombre de langages pour une
petite équipe tout en partageant les contrats (types, validations) entre clients et
serveur.

## Options étudiées

| Option | Avantages | Inconvénients | Coût / risque |
|--------|-----------|---------------|---------------|
| A — Java 21 / Spring Boot 3 (API) + React (web) + Flutter (mobile) | Écosystème entreprise très mature ; JasperReports, Flowable disponibles ; typage fort | Trois langages (Java, TypeScript, Dart) ; pas de partage de types entre clients et serveur ; empreinte mémoire plus élevée | Modéré ; risque de compétences dispersées |
| B — .NET 8 (API) + React (web) + .NET MAUI (mobile) | Bon outillage ; intégration AD naturelle | MAUI moins mûr pour le scan et le hors ligne massif ; deux langages ; vivier local plus restreint hors environnements Microsoft | Modéré à élevé (mobile) |
| C — TypeScript partout : Node.js 24 LTS + NestJS 11 (API), React 19 + Vite (web), React Native / Expo (mobile), PostgreSQL 16 + PostGIS 3.4 | Un seul langage ; types et schémas partagés (`packages/contracts`, `packages/shared-kernel`) ; client API généré depuis OpenAPI 3.1 ; vivier de développeurs JavaScript/TypeScript important localement ; React Native réutilise les compétences React | Arithmétique décimale non native (traitée par ADR-010) ; Node.js mono-thread pour le calcul intensif (traité par les workers) ; écosystème npm à surveiller (chaîne d'approvisionnement) | Faible à modéré |

## Décision

**Option C retenue**, conformément à D-02 :

| Couche | Choix | Version de référence |
|--------|-------|----------------------|
| Exécution serveur | Node.js LTS | 24.x (LTS active) |
| API et workers | NestJS (Fastify comme adaptateur HTTP), `@nestjs/swagger` → OpenAPI 3.1 | 11.x |
| Web | React + Vite, SPA, composants accessibles (`packages/ui`) | React 19, Vite ≥ 6 |
| Mobile | React Native (nouvelle architecture) / Expo, *development build* (pas Expo Go, nécessaire pour SQLCipher et les SDK de scan) | SDK Expo courant ≥ 54 |
| Base | PostgreSQL + PostGIS (`geography(Point, 4326)` pour les localisations) | 16.x / 3.4 |
| Langage | TypeScript en mode `strict` | 5.x |
| Monorepo | pnpm workspaces + Turborepo | — |

Justification : un seul langage réduit le coût de maintenance et de transfert de
compétences (ENF-EXP-03) ; les contrats partagés suppriment une classe entière de
défauts d'intégration entre web, mobile et API (ENF-ARC-01) ; NestJS fournit
l'injection de dépendances et la modularité nécessaires à l'architecture hexagonale
(ADR-001) ; PostgreSQL 16 apporte contraintes d'exclusion, RLS, partitionnement,
`JSONB` et recherche plein texte utilisés par les ADR-003, 004, 009 et 011.

## Conséquences

- Positives :
  - le `shared-kernel` (`Montant`, `Periode`, erreurs métier) est compilé pour l'API, le
    web et le mobile ;
  - les DTO et clients HTTP sont générés depuis l'OpenAPI : un changement de contrat
    casse la compilation des clients, pas la production ;
  - la même équipe peut intervenir sur les trois applications.
- Négatives / dette acceptée :
  - calcul intensif (moteur d'amortissement) sur Node.js mono-thread : parallélisme
    obtenu par plusieurs répliques de workers et lots de 5 000 biens (§6.3), pas par des
    threads ;
  - absence de type décimal natif : discipline imposée par ADR-010 ;
  - dépendance à l'écosystème npm (nombre élevé de paquets transitifs) : risque de
    chaîne d'approvisionnement ;
  - React Native / Expo impose des *development builds* et des modules natifs pour
    SQLCipher et, en L2, les SDK RFID des lecteurs (Q-14) ;
  - PostgreSQL 16 est en fin de support communautaire en novembre 2028 ; une montée de
    version majeure (17 ou 18) sera à planifier pendant la vie du produit.
- Actions de suivi :
  - verrouiller les versions (`pnpm-lock.yaml`), activer l'analyse des dépendances
    (`pnpm audit`, OSV-Scanner) et produire une SBOM CycloneDX à chaque build ;
  - choisir et acter en phase 7 la bibliothèque d'accès SQL des repositories
    (constructeur de requêtes typé, sans migrations ORM — cf. ADR-003) ;
  - valider sur les terminaux cibles (ENF-MAT-01) les performances du scan
    (`react-native-vision-camera` ou `expo-camera`) : réponse locale < 300 ms
    (ENF-ERG-03) ;
  - planifier la montée de version PostgreSQL avant fin 2028 (test `pg_upgrade` en
    préproduction).
