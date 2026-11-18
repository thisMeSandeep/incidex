import { createDb, type Db } from "@incidex/db";
import { databaseEnv } from "./env";

// Kept on globalThis because `next dev` re-imports modules on every edit; a module-level
// variable would open a new pool (10 more connections) each time.
const globalForDb = globalThis as typeof globalThis & { incidexDb?: Db };

/** The process's one database pool, created on first use. */
export function getDb(): Db {
  globalForDb.incidexDb ??= createDb(databaseEnv().DATABASE_URL).db;
  return globalForDb.incidexDb;
}
