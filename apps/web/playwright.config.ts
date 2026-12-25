// Browser tests (step U.2): the production build and a real realtime server, on their own
// ports and the *_test database, so they can run beside `bun run dev`. Not beside
// `bun run test`, which empties the same database.
import { resolve } from "node:path";
import { defineConfig, devices } from "@playwright/test";

// The package script runs from apps/web. (Playwright loads this file as CommonJS, which has no
// import.meta.)
const root = resolve(process.cwd(), "../..");
try {
  // Turborepo and Playwright do not load it; CI has none and sets the variables itself.
  process.loadEnvFile(resolve(root, ".env"));
} catch {}

const databaseUrl = process.env.TEST_DATABASE_URL ?? "";
if (!/_test$/.test(new URL(databaseUrl).pathname)) {
  throw new Error("TEST_DATABASE_URL must name a *_test database.");
}

const WEB = "http://localhost:3100";
// Set here, so neither a developer's .env nor its keys reach the servers.
const env = {
  DATABASE_URL: databaseUrl,
  TEST_DATABASE_URL: databaseUrl,
  BETTER_AUTH_URL: WEB,
  BETTER_AUTH_SECRET: "e2e-better-auth-secret-0123456789abcdef",
  REALTIME_TOKEN_SECRET: "e2e-realtime-token-secret-0123456789abcdef",
  REALTIME_PORT: "3104",
  // Every second instead of every minute, so a role change shows up quickly.
  REALTIME_ACCESS_CHECK_SECONDS: "1",
  OPENROUTER_API_KEY: "",
  RESEND_API_KEY: "",
  EMAIL_FROM: "",
  GITHUB_CLIENT_ID: "",
  GITHUB_CLIENT_SECRET: "",
};
Object.assign(process.env, env);

export default defineConfig({
  testDir: "./e2e",
  // Not .test.ts or .spec.ts: Vitest would run those too.
  testMatch: "*.e2e.ts",
  globalSetup: "./e2e/global-setup.ts",
  // The tests share one workspace.
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  reporter: "list",
  use: { baseURL: WEB, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: devices["Desktop Chrome"] }],
  webServer: [
    {
      command: "node .next/standalone/apps/web/server.js",
      url: `${WEB}/api/health`,
      env: {
        ...env,
        PORT: "3100",
        HOSTNAME: "localhost",
        // With a key, the page offers to read pasted logs; the tests answer for the model. The
        // address leads nowhere, so nothing can reach the real one.
        OPENROUTER_API_KEY: "e2e",
        OPENROUTER_BASE_URL: "http://127.0.0.1:9",
      },
    },
    {
      command: "bun src/main.ts",
      cwd: resolve(root, "apps/realtime"),
      port: 3104,
      env,
    },
  ],
});
