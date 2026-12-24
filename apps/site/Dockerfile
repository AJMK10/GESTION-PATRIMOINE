# Image du site vitrine SaaS : fichiers statiques ; seules /api/v1/public/* et l’activation des invités sont relayées.
FROM node:24-bookworm-slim AS build
RUN corepack enable && corepack prepare pnpm@10.34.9 --activate
WORKDIR /app
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY apps/site/package.json apps/site/
RUN pnpm install --frozen-lockfile --filter @sigp/site...
COPY apps/site apps/site
# Adresse publique de l'application et identité légale de l'éditeur (pages légales), fixées au build.
ARG VITE_URL_APPLICATION
ARG VITE_EDITEUR_FORME_CAPITAL
ARG VITE_EDITEUR_ADRESSE
ARG VITE_EDITEUR_RCCM
ARG VITE_EDITEUR_NCC
ARG VITE_EDITEUR_TELEPHONE
ARG VITE_EDITEUR_EMAIL
ARG VITE_EDITEUR_EMAIL_DONNEES
ARG VITE_EDITEUR_DIRECTEUR_PUBLICATION
ARG VITE_EDITEUR_HEBERGEUR
ARG VITE_EDITEUR_DECLARATION_ARTCI
RUN pnpm --filter @sigp/site run build

# Agent SIGP pour Windows (apps/agent-windows), proposé en téléchargement sur la page #/agent.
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
# Voir apps/web/Dockerfile : même mécanisme pour joindre l'API (nom privé en local, URL publique
# sur Render car l'API, en plan gratuit, n'accepte pas les appels entrants du réseau privé).
ENV API_URL=http://api:3300
COPY infra/nginx/site.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/apps/site/dist /usr/share/nginx/html
COPY --from=agent /out/ /usr/share/nginx/html/telechargements/
EXPOSE 80
