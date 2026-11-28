# syntax=docker/dockerfile:1
# Image for apps/web (Next.js standalone server). Build from the repository root:
#   docker build -f apps/web/Dockerfile -t incidex-web .
# Configuration comes from environment variables at run time; the image holds no secrets.

# Versions: Node from .nvmrc, Bun from "packageManager", turbo from package.json.
ARG NODE_IMAGE=node:26.13.1-trixie-slim
ARG BUN_IMAGE=oven/bun:1.4.4-slim

FROM ${BUN_IMAGE} AS bun

# 1. Prune: keep only apps/web and the workspace packages it depends on, with a lockfile
#    cut down to match. An unrelated change elsewhere then does not invalidate stage 2.
FROM ${NODE_IMAGE} AS prune
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
RUN bun add --global turbo@2.11.11
WORKDIR /repo
COPY . .
RUN "$(bun pm bin --global)/turbo" prune @incidex/web --docker

# 2. Build: install from package.json files and the lockfile only (cached until they
#    change), then copy the source and build.
FROM ${NODE_IMAGE} AS build
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
ENV NEXT_TELEMETRY_DISABLED=1 TURBO_TELEMETRY_DISABLED=1
WORKDIR /repo
COPY --from=prune /repo/out/json/ ./
RUN --mount=type=cache,target=/root/.bun/install/cache bun install --frozen-lockfile
COPY --from=prune /repo/out/full/ ./
# Shared compiler settings at the root; prune copies only workspaces, so add it by hand.
COPY --from=prune /repo/tsconfig.base.json ./
RUN ./node_modules/.bin/turbo run build --filter=@incidex/web

# 3. Run: only Node and the standalone output. No Bun, no source, no dev dependencies.
FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    # server.js listens on the address in HOSTNAME, which Docker sets to the container id.
    # 0.0.0.0 means every interface inside the container: the network interface that
    # Docker's port mapping (VM 127.0.0.1:3001 → here :3000) delivers to, and the
    # container's own loopback, which the compose health check calls.
    HOSTNAME=0.0.0.0
WORKDIR /app
# Owned by `node` (not root) so Next.js can write its runtime cache in .next/cache.
COPY --from=build --chown=node:node /repo/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=node:node /repo/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
# Exec form: node is PID 1's child via `init: true` in compose and gets SIGTERM directly.
CMD ["node", "apps/web/server.js"]
