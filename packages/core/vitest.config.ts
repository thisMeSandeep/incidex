import { defineConfig } from "vitest/config";

// This file is loaded by plain Node, which cannot import our TypeScript packages, so the
// test DATABASE_URL is set in test/setup.ts instead.
export default defineConfig({
  test: {
    env: {
      BETTER_AUTH_URL: "http://localhost:3000",
      BETTER_AUTH_SECRET: "test-secret-that-is-at-least-32-characters-long",
    },
    globalSetup: ["./test/global-setup.ts"],
    setupFiles: ["./test/setup.ts"],
    // All test files share one database and truncate it, so they run one at a time.
    fileParallelism: false,
  },
});
