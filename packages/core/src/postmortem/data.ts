// Published postmortems (step 8.2, CLAUDE.md rule 8). Every function filters by workspace_id.
import { type Executor, publishedPostmortems, users } from "@incidex/db";
import { and, eq, sql } from "drizzle-orm";

const ofIncident = (workspaceId: string, incidentId: string) =>
  and(
    eq(publishedPostmortems.workspaceId, workspaceId),
    eq(publishedPostmortems.incidentId, incidentId),
  );

export async function findPublished(
  db: Executor,
  workspaceId: string,
  incidentId: string,
) {
  const [row] = await db
    .select({
      version: publishedPostmortems.version,
      state: publishedPostmortems.state,
      publishedAt: publishedPostmortems.publishedAt,
      publishedByName: users.name,
    })
    .from(publishedPostmortems)
    .innerJoin(users, eq(users.id, publishedPostmortems.publishedByUserId))
    .where(ofIncident(workspaceId, incidentId));
  return row;
}

/**
 * Publishes over `version` (0: nothing published yet). False if it is another by now. A new text
 * has no embedding until the worker made one.
 */
export async function savePublished(
  db: Executor,
  row: {
    workspaceId: string;
    incidentId: string;
    state: Uint8Array;
    title: string;
    text: string;
    publishedByUserId: string;
  },
  version: number,
): Promise<boolean> {
  if (version === 0) {
    const rows = await db
      .insert(publishedPostmortems)
      .values(row)
      .onConflictDoNothing()
      .returning({ version: publishedPostmortems.version });
    return rows.length > 0;
  }
  const { workspaceId, incidentId, ...values } = row;
  const rows = await db
    .update(publishedPostmortems)
    .set({
      ...values,
      version: version + 1,
      publishedAt: sql`now()`,
      embedding: null,
      embeddingModel: null,
    })
    .where(
      and(
        ofIncident(workspaceId, incidentId),
        eq(publishedPostmortems.version, version),
      ),
    )
    .returning({ version: publishedPostmortems.version });
  return rows.length > 0;
}

export async function deletePublished(
  db: Executor,
  workspaceId: string,
  incidentId: string,
  version: number,
): Promise<boolean> {
  const rows = await db
    .delete(publishedPostmortems)
    .where(
      and(
        ofIncident(workspaceId, incidentId),
        eq(publishedPostmortems.version, version),
      ),
    )
    .returning({ version: publishedPostmortems.version });
  return rows.length > 0;
}
