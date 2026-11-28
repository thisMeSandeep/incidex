// Applies pending migrations to DATABASE_URL. In production this is the one-off `migrate`
// container that deploy/deploy.sh runs before starting a new web version. Locally,
// `bun run db:migrate` (drizzle-kit) does the same job; both record what they applied in
// drizzle.__drizzle_migrations, so either can follow the other.
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { createDb } from "./client";
import { loadRootEnv, requireEnv } from "./env";

// Any fixed number; every migrate run uses the same one.
const MIGRATION_LOCK_ID = 726_100_001;

loadRootEnv();

const { db, pool } = createDb(requireEnv("DATABASE_URL"), {
  // One connection, so the advisory lock below and the migrations share a session.
  max: 1,
  // A migration may build an index on a large table; the app's 10-second limit is too short.
  statementTimeoutMs: 10 * 60_000,
});
const migrationsFolder = new URL("../migrations", import.meta.url).pathname;

try {
  // Drizzle applies all pending migrations in one transaction (all or nothing), but it reads
  // "what is applied" before that transaction and takes no lock. Two runs at once (a deploy
  // and a manual run) would both try the same migration. The lock makes the second wait.
  await db.execute(sql`select pg_advisory_lock(${MIGRATION_LOCK_ID})`);
  console.log("Applying pending migrations...");
  await migrate(db, { migrationsFolder });
  console.log("Migrations are up to date.");
} finally {
  // Ending the pool closes the session, which also releases the lock if anything failed.
  await pool.end();
}
