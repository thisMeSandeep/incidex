// Test helpers for apps (import from "@incidex/core/testing"). Apps may not import
// @incidex/db, even in tests, so they set up the test database and its rows through here.
import { incidents } from "@incidex/db";
import { testDatabaseUrl, truncateAll } from "@incidex/db/testing";
import { and, eq, sql } from "drizzle-orm";
import { getDb } from "../src/db";
import { signDocumentToken } from "../src/documents/token";
import { setQueryEmbedderForTests } from "../src/embeddings/query";
import { emptyEmbeddingQueue } from "../src/embeddings/service";
import { emptyPostmortemQueue } from "../src/postmortem/service";

export { migrateTestDb, testDatabaseUrl } from "@incidex/db/testing";
export { devOutbox } from "../src/email/mailer";
export { setQueryEmbedderForTests } from "../src/embeddings/query";
export { embedRow } from "../src/embeddings/service";
export { setTimelineExtractorForTests } from "../src/extraction/service";
export { conceptEmbedder } from "./concept-embedder";
export {
  addMember,
  deleteAgent,
  endSession,
  givePassword,
  joinWorkspace,
  makeAgent,
  makeUser,
  makeWorkspace,
} from "./helpers";

/**
 * The document-token secret for tests: the same in the test process (which signs tokens
 * through core) and in the realtime server it starts. Fixed, so a developer's .env does not
 * matter.
 */
export const TEST_REALTIME_TOKEN_SECRET =
  "test-realtime-token-secret-0123456789abcdef";

/** Makes core sign and check document tokens with TEST_REALTIME_TOKEN_SECRET. */
export function setTestRealtimeSecret(): void {
  process.env.REALTIME_TOKEN_SECRET = TEST_REALTIME_TOKEN_SECRET;
}

/**
 * Points this process at the *_test database. Call before the first query. Also keeps it
 * from calling OpenRouter with a key from the developer's .env (step 5.4): searches run on
 * keywords alone unless a test sets a model with setQueryEmbedderForTests.
 */
export function pointAtTestDatabase(): void {
  process.env.DATABASE_URL = testDatabaseUrl();
  process.env.OPENROUTER_API_KEY = "";
  setQueryEmbedderForTests(null);
}

/**
 * Empties every table, and the test database's queues: saves queue jobs that no
 * worker runs in tests (step 5.3), and they would pile up in Redis from run to run.
 */
export async function emptyTestDatabase(): Promise<void> {
  await truncateAll(getDb());
  await emptyEmbeddingQueue();
  await emptyPostmortemQueue();
}

/**
 * Renames a table until the returned function puts it back. Queries on it fail meanwhile with
 * a real Postgres error (42P01), as they would while the database is down: `documents` for
 * loads and saves, `members` for access checks.
 */
export async function hideTable(
  table: "documents" | "members",
): Promise<() => Promise<void>> {
  const hidden = `${table}_hidden`;
  await getDb().execute(
    sql`ALTER TABLE ${sql.identifier(table)} RENAME TO ${sql.identifier(hidden)}`,
  );
  return async () => {
    await getDb().execute(
      sql`ALTER TABLE ${sql.identifier(hidden)} RENAME TO ${sql.identifier(table)}`,
    );
  };
}

/**
 * A document token signed with the test secret for any name, also one the web app would never
 * issue (another workspace's incident, a mangled name), so tests can reach the checks behind
 * the signature. `expiresAt` defaults to a minute from now.
 */
export function signTestDocumentToken(claims: {
  document: string;
  userId: string;
  sessionId: string;
  expiresAt?: number;
}): string {
  return signDocumentToken({
    ...claims,
    expiresAt: claims.expiresAt ?? Math.floor(Date.now() / 1000) + 60,
  });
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
