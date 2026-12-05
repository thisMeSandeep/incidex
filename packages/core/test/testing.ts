// Test helpers for apps (import from "@incidex/core/testing"). Apps may not import
// @incidex/db, even in tests, so they set up the test database and its rows through here.
import { incidents } from "@incidex/db";
import { testDatabaseUrl, truncateAll } from "@incidex/db/testing";
import { and, eq, sql } from "drizzle-orm";
import { getDb } from "../src/db";

export { migrateTestDb, testDatabaseUrl } from "@incidex/db/testing";
export {
  addMember,
  deleteAgent,
  makeAgent,
  makeUser,
  makeWorkspace,
} from "./helpers";

/** Points this process at the *_test database. Call before the first query. */
export function pointAtTestDatabase(): void {
  process.env.DATABASE_URL = testDatabaseUrl();
}

/** Empties every table. */
export async function emptyTestDatabase(): Promise<void> {
  await truncateAll(getDb());
}

/**
 * Renames the documents table until the returned function puts it back. Saves and loads fail
 * meanwhile with a real Postgres error (42P01), as they would while the database is down.
 */
export async function hideDocumentsTable(): Promise<() => Promise<void>> {
  await getDb().execute(sql`ALTER TABLE documents RENAME TO documents_hidden`);
  return async () => {
    await getDb().execute(
      sql`ALTER TABLE documents_hidden RENAME TO documents`,
    );
  };
}

/** Deletes an incident row (core has no deleteIncident yet); its documents go with it. */
export async function deleteIncidentRow(
  workspaceId: string,
  incidentId: string,
): Promise<void> {
  await getDb()
    .delete(incidents)
    .where(
      and(eq(incidents.workspaceId, workspaceId), eq(incidents.id, incidentId)),
    );
}
