import { existsSync } from "node:fs";
import { dirname, join } from "node:path";

/**
 * Loads the repository's root .env file, if there is one. Variables that are already set
 * win, so CI (which sets them directly and has no .env) is unaffected. Needed because
 * scripts run from packages/db, and neither Turborepo nor drizzle-kit loads .env files.
 */
export function loadRootEnv(): void {
  let dir = process.cwd();
  while (true) {
    const file = join(dir, ".env");
    if (existsSync(join(dir, "bun.lock"))) {
      if (existsSync(file)) process.loadEnvFile(file);
      return;
    }
    const parent = dirname(dir);
    if (parent === dir) return;
    dir = parent;
  }
}

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `${name} is not set. Copy .env.example to .env at the repository root.`,
    );
  }
  return value;
}
