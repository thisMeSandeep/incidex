import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // `next build` also writes .next/standalone: server.js plus only the node_modules files the
  // app uses, so the Docker image needs no `bun install`. The trace starts at the monorepo
  // root (found from bun.lock), so the server lands at .next/standalone/apps/web/server.js.
  output: "standalone",
  // Workspace packages export TypeScript source; Next.js compiles them.
  transpilePackages: ["@incidex/core", "@incidex/db", "@incidex/shared"],
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
