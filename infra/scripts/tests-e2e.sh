#!/usr/bin/env bash
# Tests e2e de l'API sur une base JETABLE, recréée à chaque exécution (comme la CI) :
#   base « sigp_e2e » = migrations + amorçage de développement, rien d'autre.
# La base de développement « sigp » n'est jamais touchée.
#
# Prérequis : pile de dev lancée (docker compose -f infra/docker-compose.yml up -d).
# Usage : bash infra/scripts/tests-e2e.sh [fichiers de test vitest…]
set -euo pipefail

# « pwd -W » (Git Bash sous Windows) donne un chemin que Docker comprend ; « pwd » ailleurs.
RACINE="$(cd "$(dirname "$0")/../.." && (pwd -W 2>/dev/null || pwd))"
BASE="${SIGP_BASE_E2E:-sigp_e2e}"
# Tableau : le chemin du dépôt peut contenir des espaces.
COMPOSE=(docker compose -f "$RACINE/infra/docker-compose.yml")
export MSYS_NO_PATHCONV=1

echo "▶ Recréation de la base de test « $BASE »"
"${COMPOSE[@]}" exec -T postgres psql -U postgres -d postgres -v ON_ERROR_STOP=1 \
  -c "DROP DATABASE IF EXISTS $BASE WITH (FORCE)" \
  -c "CREATE DATABASE $BASE"

echo "▶ Migrations + amorçage de développement"
"${COMPOSE[@]}" run --rm flyway \
  -url="jdbc:postgresql://postgres:5432/$BASE" -user=postgres -password=postgres_dev \
  -locations=filesystem:/flyway/sql,filesystem:/flyway/dev -connectRetries=20 migrate >/dev/null

echo "▶ Tests de l'API sur $BASE"
cd "$RACINE/apps/api"
DATABASE_URL="postgres://sigp_api:sigp_api_dev@localhost:5432/$BASE" \
  SMTP_DESACTIVE=true SAAS_RELANCES_DESACTIVEES=true \
  npx vitest run "$@"
