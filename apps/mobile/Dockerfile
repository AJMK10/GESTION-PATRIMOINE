# Image de l'application mobile d'inventaire (application web installable, hors ligne).
# Servie en HTTPS en production : l'installation et la caméra l'exigent.
FROM node:24-bookworm-slim AS build
RUN corepack enable && corepack prepare pnpm@10.34.9 --activate
WORKDIR /app
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY apps/mobile/package.json apps/mobile/
COPY packages/contracts/package.json packages/contracts/
RUN pnpm install --frozen-lockfile --filter @sigp/mobile...
COPY apps/mobile apps/mobile
COPY packages/contracts packages/contracts
# Adresse de l'espace web (lien « Gérer l'abonnement » du bandeau d'essai).
ARG VITE_URL_APPLICATION
RUN pnpm --filter @sigp/mobile run build

FROM nginx:1.28-alpine
# Adresses relayées par nginx (substituées au démarrage) : noms privés en local (docker-compose),
# URL publiques sur Render (voir apps/web/Dockerfile et render.yaml).
ENV API_URL=http://api:3300
ENV KEYCLOAK_URL=http://keycloak:8080
COPY infra/nginx/mobile.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/apps/mobile/dist /usr/share/nginx/html
EXPOSE 80
