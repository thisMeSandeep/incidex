// Shared-document queries (CLAUDE.md rule 8). Every function filters by workspace_id.
import {
  documents,
  type Executor,
  incidents,
  members,
  sessions,
  users,
} from "@incidex/db";
import type { DocumentRef, IncidentStatus, MemberRole } from "@incidex/shared";
import { and, eq, gt, sql } from "drizzle-orm";

/**
 * Everything the realtime server needs to decide about one person and one document, in one
 * round trip (it runs at connect and again every minute for each open connection): is the
 * login session still alive, is the person a member (and as what), the incident's status (null:
 * no such incident), and the person's name.
 */
export async function findDocumentAccess(
  db: Executor,
  ref: DocumentRef,
  who: { userId: string; sessionId: string },
) {
  const sessionAlive = db
    .select({ one: sql`1` })
    .from(sessions)
    .where(
      and(
        eq(sessions.id, who.sessionId),
        eq(sessions.userId, who.userId),
        gt(sessions.expiresAt, sql`now()`),
      ),
    );
  const role = db
    .select({ role: members.role })
    .from(members)
    .where(
      and(
        eq(members.workspaceId, ref.workspaceId),
        eq(members.userId, who.userId),
      ),
    );
  const incident = db
    .select({ status: incidents.status })
    .from(incidents)
    .where(
      and(
        eq(incidents.workspaceId, ref.workspaceId),
        eq(incidents.id, ref.incidentId),
      ),
    );
  const name = db
    .select({ name: users.name })
    .from(users)
    .where(eq(users.id, who.userId));
  const [row] = await db
    .select({
      signedIn: sql<boolean>`exists (${sessionAlive})`,
      role: sql<MemberRole | null>`(${role})`,
      incidentStatus: sql<IncidentStatus | null>`(${incident})`,
      // For cursors: the name others see is the one in the database, not one the browser sends.
      name: sql<string | null>`(${name})`,
    })
    .from(sql`(select 1) as one_row`);
  if (!row) throw new Error("findDocumentAccess returned no row");
  return row;
}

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

/**
 * The incident's status and whether the document was ever saved, without reading its state.
 * Undefined when the incident does not exist in this workspace.
 */
export async function findDocumentStatus(db: Executor, ref: DocumentRef) {
  const [row] = await db
    .select({
      incidentStatus: incidents.status,
      saved: sql<boolean>`${documents.kind} is not null`,
    })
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
