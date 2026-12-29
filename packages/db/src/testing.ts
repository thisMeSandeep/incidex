// Test helpers, shared with packages/core from step 1.5 (import from "@incidex/db/testing").
import { getTableName, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { createDb, type Db } from "./client";
import { loadRootEnv, requireEnv } from "./env";
import * as schema from "./schema";

const migrationsFolder = new URL("../migrations", import.meta.url).pathname;

/** The test database URL. Refuses anything not named *_test, so tests never wipe dev data. */
export function testDatabaseUrl(): string {
  loadRootEnv();
  const url = requireEnv("TEST_DATABASE_URL");
  const name = new URL(url).pathname.slice(1);
  if (!name.endsWith("_test")) {
    throw new Error(
      `TEST_DATABASE_URL must point at a *_test database, got "${name}".`,
    );
  }
  return url;
}

/** Runs every migration on the test database. Called once per test run (Vitest globalSetup). */
export async function migrateTestDb(): Promise<void> {
  const { db, pool } = createDb(testDatabaseUrl(), { max: 1 });
  await migrate(db, { migrationsFolder });
  await pool.end();
}

const tables = [
  schema.auditLog,
  schema.approvals,
  schema.documents,
  schema.solutions,
  schema.timelineEvents,
  schema.findings,
  schema.actionItems,
  schema.incidents,
  schema.idempotencyKeys,
  schema.agentTokens,
  schema.agents,
  schema.invitations,
  schema.members,
  schema.workspaces,
  schema.sessions,
  schema.accounts,
  schema.verifications,
  schema.users,
];

/** Empties every table. Called before each test file, so files never see each other's rows. */
export async function truncateAll(db: Db): Promise<void> {
  const names = tables.map((t) => `"${getTableName(t)}"`).join(", ");
  await db.execute(sql.raw(`TRUNCATE ${names} CASCADE`));
}
