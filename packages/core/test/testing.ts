// Test helpers for apps (import from "@incidex/core/testing"). Apps may not import
// @incidex/db, even in tests, so they set up the test database and its rows through here.
import { testDatabaseUrl, truncateAll } from "@incidex/db/testing";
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
