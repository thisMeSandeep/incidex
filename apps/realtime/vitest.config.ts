import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globalSetup: ["./test/global-setup.ts"],
    setupFiles: ["./test/setup.ts"],
    // All test files share one database and truncate it, so they run one at a time.
    fileParallelism: false,
    // Each test starts and stops real server processes, and waits for saves.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
