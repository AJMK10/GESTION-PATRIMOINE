# Image unique de l'API (dossier d'architecture §8 : une image par version).
FROM node:24-bookworm-slim AS build
RUN corepack enable && corepack prepare pnpm@10.34.9 --activate
WORKDIR /app
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/contracts/package.json packages/contracts/
COPY packages/shared-kernel/package.json packages/shared-kernel/
RUN pnpm install --frozen-lockfile
COPY apps/api apps/api
COPY packages packages
RUN pnpm --filter @sigp/api... run build

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app /app
# Photos et pièces jointes (repli local SIGP_STOCKAGE_LOCAL) : le compte « node » doit pouvoir y
# écrire, sinon tout dépôt de fichier échoue (EACCES).
RUN mkdir -p /app/.data/stockage && chown -R node:node /app/.data
USER node
EXPOSE 3300
CMD ["node", "apps/api/dist/main.js"]
