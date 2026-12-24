# Image du front : fichiers statiques, l'API reste sur la même origine (cookie de session).
FROM node:24-bookworm-slim AS build
RUN corepack enable && corepack prepare pnpm@10.34.9 --activate
WORKDIR /app
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/contracts/package.json packages/contracts/
COPY packages/shared-kernel/package.json packages/shared-kernel/
RUN pnpm install --frozen-lockfile
COPY apps/web apps/web
COPY packages packages
# Adresse publique de l'application mobile d'inventaire (QR code de l'écran « Application mobile »).
ARG VITE_URL_MOBILE
RUN pnpm --filter @sigp/web... run build

# Agent SIGP pour Windows (apps/agent-windows) : compilé ici, servi en téléchargement par le web.
FROM golang:1.24-alpine AS agent
WORKDIR /src
COPY apps/agent-windows/ .
ARG VERSION_AGENT=1.0.0
RUN CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build -trimpath \
      -ldflags "-s -w -X main.version=${VERSION_AGENT}" -o /out/sigp-agent.exe . \
 && CGO_ENABLED=0 GOOS=windows GOARCH=arm64 go build -trimpath \
      -ldflags "-s -w -X main.version=${VERSION_AGENT}" -o /out/sigp-agent-arm64.exe . \
 && cd /out && sha256sum sigp-agent.exe sigp-agent-arm64.exe > SHA256SUMS.txt

FROM nginx:1.28-alpine
# API_URL (ex. https://api-xxxx.onrender.com, sans slash final) : adresse à laquelle ce service
# relaie /api, /auth et /sante. En local (docker-compose), http://api:3300 (réseau du compose).
# Sur Render, l'API n'est pas joignable par son nom privé depuis un service gratuit (seul l'appel
# sortant fonctionne sur le plan gratuit) : il faut passer son URL publique (fromService /
# envVarKey RENDER_EXTERNAL_URL dans render.yaml).
ENV API_URL=http://api:3300
COPY infra/nginx/web.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
COPY --from=agent /out/ /usr/share/nginx/html/telechargements/
EXPOSE 80
