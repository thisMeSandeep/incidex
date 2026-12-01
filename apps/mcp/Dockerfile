# syntax=docker/dockerfile:1
# Image for apps/mcp (the MCP server over HTTP). Build from the repository root:
#   docker build -f apps/mcp/Dockerfile -t incidex-mcp .
# Configuration comes from environment variables at run time; the image holds no secrets.

# Versions: Bun from "packageManager", turbo from package.json.
ARG BUN_IMAGE=oven/bun:1.4.4-slim

# 1. Prune: keep only apps/mcp and the workspace packages it depends on, with a lockfile cut
#    down to match. An unrelated change elsewhere then does not invalidate the install below.
FROM ${BUN_IMAGE} AS prune
RUN bun add --global turbo@2.11.11
WORKDIR /repo
COPY . .
RUN "$(bun pm bin --global)/turbo" prune @incidex/mcp --docker

# 2. Run: production dependencies only, and the source. Bun runs the TypeScript directly, so
#    there is no build.
FROM ${BUN_IMAGE} AS runtime
ENV NODE_ENV=production \
    MCP_PORT=3002 \
    # Every interface inside the container: Docker's port mapping does not reach the
    # container's loopback. What is reachable from outside is decided by `ports` in compose.
    MCP_LISTEN_ADDRESS=0.0.0.0
WORKDIR /app
COPY --from=prune /repo/out/json/ ./
# Without --omit=peer, Better Auth's optional peers that the repo has for development (vitest,
# drizzle-kit) would be installed too. A peer that is needed must be a dependency of its own.
RUN bun install --frozen-lockfile --production --omit=peer
COPY --from=prune /repo/out/full/ ./
# Bun reads compiler settings (JSX, for core's emails) from here; prune copies only workspaces.
COPY --from=prune /repo/tsconfig.base.json ./
USER bun
WORKDIR /app/apps/mcp
EXPOSE 3002
# Exec form: SIGTERM reaches Bun through `init: true` in compose, and calls in progress finish.
CMD ["bun", "src/http.ts"]
