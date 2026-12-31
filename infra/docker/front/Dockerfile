FROM docker.io/library/node:24-bookworm-slim AS build
WORKDIR /workspace
RUN npm install --global pnpm@10.34.10
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .pnpmfile.cjs tsconfig.base.json ./
COPY apps/web/package.json apps/web/
COPY packages/api-client/package.json packages/api-client/
RUN pnpm --filter '@libera-ai/web...' install --frozen-lockfile
COPY apps/web/ apps/web/
COPY packages/api-client/ packages/api-client/
RUN pnpm --filter '@libera-ai/web...' build

FROM docker.io/library/nginx:1.31.3-alpine
COPY infra/docker/front/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /workspace/apps/web/dist/ /usr/share/nginx/html/
