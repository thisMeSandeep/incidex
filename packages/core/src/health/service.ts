// System health, for Docker's health check and the deploy workflow (GET /api/health).
// The one core service without an actor: it is public, reads no workspace data and
// answers only "up" or "down", so there is nothing to authorize.
import type { Executor } from "@incidex/db";
import { getDb } from "../db";
import { pingDatabase } from "./data";

export interface Health {
  ok: boolean;
}

/**
 * Checks that this process can reach Postgres within `timeoutMs`. Never throws: a broken
 * configuration (bad DATABASE_URL) or a down database is reported as `{ ok: false }`, with
 * the reason logged on the server and never returned to the caller.
 *
 * The timeout matters: the pool waits up to 5 s for a connection, and a health check that
 * hangs is worse than one that fails, because the checker's own timeout then hides the cause.
 */
export async function checkHealth(
  db?: Executor,
  timeoutMs = 2_000,
): Promise<Health> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`Postgres did not answer within ${timeoutMs} ms`)),
      timeoutMs,
    );
  });
  try {
    // Inside the try: getDb() throws when DATABASE_URL is missing or invalid.
    await Promise.race([pingDatabase(db ?? getDb()), timeout]);
    return { ok: true };
  } catch (error) {
    console.error("Health check failed:", error);
    return { ok: false };
  } finally {
    clearTimeout(timer);
  }
}
