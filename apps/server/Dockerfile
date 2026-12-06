# Build context is the repository root:
#   docker build -f apps/server/Dockerfile -t weight-record-server .
FROM node:24-bookworm-slim AS build
ENV CI=true SCARF_ANALYTICS=false
RUN corepack enable && corepack prepare pnpm@12.15.0 --activate
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/server/package.json apps/server/
COPY packages/shared/package.json packages/shared/
RUN --mount=type=cache,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile --filter server...
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/server apps/server
RUN pnpm --filter server build
# @wr/shared is bundled into dist, so the runtime only needs server's own prod dependencies.
RUN pnpm --filter server deploy --prod --legacy /out \
    && cp -r apps/server/dist /out/dist \
    && cp -r apps/server/drizzle /out/drizzle \
    && cp -r apps/server/scripts /out/scripts

FROM node:24-bookworm-slim
ENV NODE_ENV=production DATA_DIR=/data MIGRATIONS_DIR=/app/drizzle
WORKDIR /app
COPY --from=build --chown=node:node /out/package.json ./
COPY --from=build --chown=node:node /out/node_modules ./node_modules
COPY --from=build --chown=node:node /out/dist ./dist
COPY --from=build --chown=node:node /out/drizzle ./drizzle
COPY --from=build --chown=node:node /out/scripts/backup.cjs ./scripts/backup.cjs
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "dist/main.js"]
