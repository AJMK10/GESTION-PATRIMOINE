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

FROM nginx:1.28-alpine
COPY infra/nginx/web.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 80
