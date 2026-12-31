FROM docker.io/library/node:24-bookworm-slim AS deps
WORKDIR /workspace
ENV CHECKPOINT_DISABLE=1
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && npm install --global pnpm@10.34.10
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .pnpmfile.cjs tsconfig.base.json ./
COPY apps/api/package.json apps/api/
RUN pnpm --filter @libera-ai/api install --frozen-lockfile

FROM deps AS build
COPY apps/api/ apps/api/
RUN pnpm --filter @libera-ai/api build \
    && pnpm --filter @libera-ai/api deploy --legacy --prod /runtime

FROM deps AS db-tools
WORKDIR /workspace/apps/api
COPY apps/api/prisma.config.ts ./
COPY apps/api/prisma/ prisma/
COPY --from=build /workspace/apps/api/dist/ dist/

FROM docker.io/library/node:24-bookworm-slim AS api
WORKDIR /workspace/apps/api
ENV NODE_ENV=production
COPY --from=build --chown=node:node /runtime/ ./
COPY --chown=node:node docs/api/openapi.json docs/api/openapi.yaml /workspace/docs/api/
USER node
CMD ["node", "dist/main.js"]
