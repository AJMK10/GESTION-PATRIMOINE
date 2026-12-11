# SIGP — Système d'information de gestion du patrimoine

Conception : `docs/` (méthode `SKILL_SIGP_COMPLET.md`, phases 1 à 7 terminées, synthèse dans
`docs/00-pilotage/synthese-conception.md`). Réalisation en cours : itération 0 (socle).

# Démarrage en développement

Prérequis : Node.js 24, pnpm 10 (`npm install -g pnpm`), Docker, Python 3.12.

```bash
docker compose -f infra/docker-compose.yml up -d   # PostgreSQL, Flyway, Keycloak, Valkey, S3, Mailpit, Gotenberg
pnpm install
cp apps/api/.env.exemple apps/api/.env
pnpm dev                                            # API sur :3300, web sur :5173
```

Ouvrir http://localhost:5173 et se connecter. Comptes de démonstration (mot de passe
`Patrimoine-Dev-2026`) : `k.traore` (directeur du patrimoine), `a.bamba` (gestionnaire),
`m.ouedraogo` (directrice financière), `f.konate` (administratrice fonctionnelle),
`admin.kone` (administrateur système). Première connexion : jeton démo `SIGP-INIT-DEV` si demandé (interdit en production).

Parcours guidé : [`docs/DEMO.md`](docs/DEMO.md) (Assurances séparées, flotte, SoD réservations).

Secrets API utiles (`apps/api/.env`) : `SIGP_ANTIVIRUS_BYPASS=1` (dev uniquement, ignoré en
production), `SIGP_TELECHARGEMENT_SECRET` (HMAC des liens document, sinon `OIDC_CLIENT_SECRET`).

La console Keycloak est sur http://localhost:8080 (admin / admin_dev), les courriels capturés
sur http://localhost:8025.

## Contrôles

```bash
pnpm run lint          # ESLint + frontières de modules (dependency-cruiser)
pnpm run typecheck
pnpm test              # dont le parcours du socle, si l'environnement Docker tourne
pnpm run contrat:lint  # OpenAPI : Redocly + Spectral
python tools/tracabilite/generer_matrice.py
python tools/rbac/generer_migration_rbac.py
```

Les migrations `db/migrations` sont la définition du schéma (Flyway, ADR-003). Les profils et
permissions (`V015`) sont générés depuis la matrice RBAC : ne pas les modifier à la main.

## Intégration

À chaque fusion sur `main`, le workflow construit les images et vérifie la santé de la pile
(`infra/docker-compose.integration.yml`). En local, sans toucher aux ports du développement :

```bash
docker compose -f infra/docker-compose.integration.yml up -d --wait --build
curl http://localhost:8088/sante
```
