// Shared-document queries (CLAUDE.md rule 8). Every function filters by workspace_id.
import { documents, type Executor, incidents } from "@incidex/db";
import type { DocumentRef } from "@incidex/shared";
import { and, eq, sql } from "drizzle-orm";

/**
 * The incident and its stored document in one query: `undefined` when the incident does not
 * exist in this workspace, `{ state: null }` when it exists but the document was never saved.
 */
export async function findDocument(db: Executor, ref: DocumentRef) {
  const [row] = await db
    .select({ state: documents.state })
    .from(incidents)
    .leftJoin(
      documents,
      and(
        eq(documents.workspaceId, incidents.workspaceId),
        eq(documents.incidentId, incidents.id),
        eq(documents.kind, ref.kind),
      ),
    )
    .where(
      and(
        eq(incidents.workspaceId, ref.workspaceId),
        eq(incidents.id, ref.incidentId),
      ),
    );
  return row;
}

/** Writes the whole state, replacing what was stored. */
export async function upsertDocument(
  db: Executor,
  ref: DocumentRef,
  state: Uint8Array,
) {
  await db
    .insert(documents)
    .values({ ...ref, state })
    .onConflictDoUpdate({
      target: [documents.workspaceId, documents.incidentId, documents.kind],
      set: { state, updatedAt: sql`now()` },
    });
}
