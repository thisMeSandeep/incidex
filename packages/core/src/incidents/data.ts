// Incident queries (CLAUDE.md rule 8): SQL only, no actor, no permission checks. Every
// function filters by workspace_id.
import { type Executor, incidents, users } from "@incidex/db";
import type { IncidentStatus, Severity } from "@incidex/shared";
import { and, desc, eq, inArray, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { AuthorColumns } from "../actor";
import { authorFields, writerJoins, writerTables } from "../authors";
import { clearEmbeddingUnless } from "../embeddings/data";
import type { Cursor } from "./cursor";

const commander = alias(users, "commander");
const author = writerTables("author");
const authorOn = writerJoins(
  author,
  incidents.createdByUserId,
  incidents.createdByAgentId,
);

/** started_at as fixed-format UTC text with microseconds, for the page cursor. */
const startedAtCursor = sql<string>`to_char(${incidents.startedAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

export async function insertIncident(
  db: Executor,
  values: {
    workspaceId: string;
    title: string;
    description: string;
    severity: Severity;
    startedAt: Date;
  } & AuthorColumns,
) {
  const [row] = await db
    .insert(incidents)
    .values(values)
    .returning({ id: incidents.id });
  if (!row) throw new Error("insert into incidents returned no row");
  return row;
}

/** One incident with the names the detail page shows. */
export async function findIncident(
  db: Executor,
  workspaceId: string,
  incidentId: string,
) {
  const [row] = await db
    .select({
      id: incidents.id,
      title: incidents.title,
      description: incidents.description,
      severity: incidents.severity,
      status: incidents.status,
      commanderId: incidents.commanderId,
      commanderName: commander.name,
      ...authorFields(
        author,
        incidents.createdByUserId,
        incidents.createdByAgentId,
      ),
      startedAt: incidents.startedAt,
      resolvedAt: incidents.resolvedAt,
      createdAt: incidents.createdAt,
      updatedAt: incidents.updatedAt,
    })
    .from(incidents)
    .leftJoin(commander, eq(commander.id, incidents.commanderId))
    .leftJoin(author.user, authorOn.user)
    .leftJoin(author.agent, authorOn.agent)
    .where(
      and(eq(incidents.workspaceId, workspaceId), eq(incidents.id, incidentId)),
    );
  return row;
}

/**
 * docs/06-data-model.md §5, query 2: one page of a workspace's incidents, newest first.
 * Returns up to `limit` rows, each with its cursor.
 */
export function listIncidents(
  db: Executor,
  workspaceId: string,
  filters: {
    statuses?: IncidentStatus[];
    severities?: Severity[];
    search?: string;
    after?: Cursor;
    limit: number;
  },
) {
  const conditions: SQL[] = [eq(incidents.workspaceId, workspaceId)];
  if (filters.statuses?.length) {
    conditions.push(inArray(incidents.status, filters.statuses));
  }
  if (filters.severities?.length) {
    conditions.push(inArray(incidents.severity, filters.severities));
  }
  if (filters.search) {
    // websearch_to_tsquery accepts anything people type and never raises a syntax error.
    // A search of only stop words ("the", "a") parses to an empty query, which matches no
    // row; numnode() = 0 detects that, and the search is ignored instead.
    const query = sql`websearch_to_tsquery('english', ${filters.search})`;
    conditions.push(
      sql`(numnode(${query}) = 0 OR ${incidents.search} @@ ${query})`,
    );
  }
  if (filters.after) {
    // Row comparison: rows strictly after the cursor in (started_at DESC, id DESC) order.
    conditions.push(
      sql`(${incidents.startedAt}, ${incidents.id}) < (${filters.after.startedAt}::timestamptz, ${filters.after.id}::uuid)`,
    );
  }

  return db
    .select({
      id: incidents.id,
      title: incidents.title,
      severity: incidents.severity,
      status: incidents.status,
      commanderId: incidents.commanderId,
      commanderName: commander.name,
      startedAt: incidents.startedAt,
      resolvedAt: incidents.resolvedAt,
      cursorStartedAt: startedAtCursor,
    })
    .from(incidents)
    .leftJoin(commander, eq(commander.id, incidents.commanderId))
    .where(and(...conditions))
    .orderBy(desc(incidents.startedAt), desc(incidents.id))
    .limit(filters.limit);
}

/**
 * Changes only the fields given. Returns the id, or undefined if no incident matched.
 *
 * resolved_at follows status in the same statement, so the CHECK that ties them together
 * always holds: set when the incident becomes resolved (and kept if it already was), cleared
 * when it is reopened. GREATEST keeps it from landing before started_at, which may be up to
 * a minute in the future (clock skew allowed at creation).
 */
export async function updateIncident(
  db: Executor,
  workspaceId: string,
  incidentId: string,
  changes: {
    title?: string;
    description?: string;
    severity?: Severity;
    status?: IncidentStatus;
    commanderId?: string | null;
  },
) {
  const { status, ...rest } = changes;
  // A change to the text clears the embedding (step 5.3); the same text keeps it.
  const sameText = [
    rest.title !== undefined && eq(incidents.title, rest.title),
    rest.description !== undefined &&
      eq(incidents.description, rest.description),
  ].filter((c) => c !== false);
  const [row] = await db
    .update(incidents)
    .set({
      ...rest,
      ...clearEmbeddingUnless(
        incidents,
        sameText.length > 0 ? and(...sameText) : undefined,
      ),
      ...(status && {
        status,
        resolvedAt:
          status === "resolved"
            ? sql`CASE WHEN ${incidents.status} = 'resolved' THEN ${incidents.resolvedAt} ELSE GREATEST(now(), ${incidents.startedAt}) END`
            : null,
      }),
      updatedAt: sql`now()`,
    })
    .where(
      and(eq(incidents.workspaceId, workspaceId), eq(incidents.id, incidentId)),
    )
    .returning({ id: incidents.id });
  return row?.id;
}

/**
 * Makes a user the commander if there is none (or they are already). Undefined otherwise: of two
 * people at once, the second waits for the row, finds it taken and changes nothing.
 */
export async function takeEmptyCommand(
  db: Executor,
  workspaceId: string,
  incidentId: string,
  userId: string,
) {
  const [row] = await db
    .update(incidents)
    .set({ commanderId: userId, updatedAt: sql`now()` })
    .where(
      and(
        eq(incidents.workspaceId, workspaceId),
        eq(incidents.id, incidentId),
        sql`coalesce(${incidents.commanderId}, ${userId}) = ${userId}`,
      ),
    )
    .returning({ id: incidents.id });
  return row?.id;
}

/**
 * Removes a user as commander of every incident in the workspace (when they become a
 * viewer, who may not command). Leaving the workspace does the same through the foreign key.
 */
export async function clearCommander(
  db: Executor,
  workspaceId: string,
  userId: string,
) {
  await db
    .update(incidents)
    .set({ commanderId: null, updatedAt: sql`now()` })
    .where(
      and(
        eq(incidents.workspaceId, workspaceId),
        eq(incidents.commanderId, userId),
      ),
    );
}

/**
 * The incident's current status, with the row locked until the transaction ends (FOR
 * UPDATE), so a status change running at the same moment waits and then sees this one's
 * result. Undefined if no incident matched.
 */
export async function lockIncidentStatus(
  db: Executor,
  workspaceId: string,
  incidentId: string,
) {
  const [row] = await db
    .select({ status: incidents.status })
    .from(incidents)
    .where(
      and(eq(incidents.workspaceId, workspaceId), eq(incidents.id, incidentId)),
    )
    .for("update");
  return row?.status;
}

/**
 * Whether the incident exists, keeping it from being deleted until the transaction ends (FOR
 * KEY SHARE, the lock a foreign key check takes): a row that will point at it cannot lose
 * it between this check and the insert. Edits to the incident are not blocked.
 */
export async function lockIncidentKey(
  db: Executor,
  workspaceId: string,
  incidentId: string,
) {
  const [row] = await db
    .select({ id: incidents.id })
    .from(incidents)
    .where(
      and(eq(incidents.workspaceId, workspaceId), eq(incidents.id, incidentId)),
    )
    .for("key share");
  return Boolean(row);
}

/** Whether the incident exists in this workspace (before adding things to it). */
export async function incidentExists(
  db: Executor,
  workspaceId: string,
  incidentId: string,
) {
  const [row] = await db
    .select({ id: incidents.id })
    .from(incidents)
    .where(
      and(eq(incidents.workspaceId, workspaceId), eq(incidents.id, incidentId)),
    );
  return Boolean(row);
}

/** Incidents by id, briefly, in no particular order (similar incidents, step 5.4). */
export function findIncidentSummaries(
  db: Executor,
  workspaceId: string,
  ids: string[],
) {
  if (ids.length === 0) return Promise.resolve([]);
  return db
    .select({
      id: incidents.id,
      title: incidents.title,
      description: incidents.description,
      severity: incidents.severity,
      status: incidents.status,
      startedAt: incidents.startedAt,
      resolvedAt: incidents.resolvedAt,
    })
    .from(incidents)
    .where(
      and(eq(incidents.workspaceId, workspaceId), inArray(incidents.id, ids)),
    );
}
