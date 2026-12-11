# Bench k6 — SIGP

Smoke de performance aligné ENF-PERF-02 / ENF-ERG-04 (pas un jeu 500k).

## Prérequis

- API sur `:3300`, Keycloak sur `:8080`
- Client `sigp-test` (password grant)
- Dans `apps/api/.env` : `OIDC_MOBILE_CLIENT_ID=sigp-test` et `OIDC_AUDIENCE=` (vide) si les JWT n’ont pas d’`aud`

## Lancer (Docker)

```powershell
docker run --rm `
  -v "${PWD}/infra/k6:/scripts" `
  grafana/k6 run `
  -e API_BASE=http://host.docker.internal:3300 `
  -e KEYCLOAK=http://host.docker.internal:8080/realms/sigp `
  -e VUS=10 -e DUREE=30s `
  /scripts/biens-smoke.js
```

## Seuils

| Métrique        | Seuil       |
| --------------- | ----------- |
| Échecs HTTP     | &lt; 5 %    |
| Liste biens p95 | &lt; 2 s    |
| Recherche p95   | &lt; 1 s    |
| `/sante` p95    | &lt; 500 ms |

## Rate-limit

Sous Docker, tous les VU partagent la même IP → le plafond ASVS (600/min API, 120/min recherche) saute vite.
Pour mesurer la latence seule : `RATE_LIMIT_DISABLED=true` dans `apps/api/.env`, redémarrer l’API, lancer k6, puis retirer le flag.

Charge 500k biens / 300 VU : hors smoke — prévoir un jeu de données dédié + `VUS=50` / `DUREE=5m`.
