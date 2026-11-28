// Health queries (CLAUDE.md rule 8). The one query here touches no table, so it has no
// workspace_id to filter by.
import type { Executor } from "@incidex/db";
import { sql } from "drizzle-orm";

/** Resolves when Postgres answers a trivial query; rejects if it cannot be reached. */
export async function pingDatabase(db: Executor): Promise<void> {
  await db.execute(sql`select 1`);
}
