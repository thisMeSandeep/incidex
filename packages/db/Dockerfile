# syntax=docker/dockerfile:1
# Image for the one-off `migrate` service: applies pending migrations, then exits.
# Build from the repository root:
#   docker build -f packages/db/Dockerfile -t incidex-migrate .

ARG BUN_IMAGE=oven/bun:1.4.4-slim

# 1. Prune to packages/db and what it depends on (packages/shared).
FROM ${BUN_IMAGE} AS prune
RUN bun add --global turbo@2.11.11
WORKDIR /repo
COPY . .
RUN "$(bun pm bin --global)/turbo" prune @incidex/db --docker

# 2. Run: production dependencies only (drizzle-orm, pg; not drizzle-kit), the migration
#    SQL files and src/migrate.ts. Bun runs the TypeScript directly, so there is no build.
FROM ${BUN_IMAGE} AS runtime
WORKDIR /app
COPY --from=prune /repo/out/json/ ./
RUN bun install --frozen-lockfile --production
COPY --from=prune /repo/out/full/ ./
USER bun
WORKDIR /app/packages/db
CMD ["bun", "src/migrate.ts"]
