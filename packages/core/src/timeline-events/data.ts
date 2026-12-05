// Timeline event queries (CLAUDE.md rule 8): SQL only, no actor, no permission checks. Every
// function filters by workspace_id.
import { type Executor, timelineEvents } from "@incidex/db";
import type { TimelineEventType } from "@incidex/shared";
import { and, asc, eq, sql } from "drizzle-orm";
import type { AuthorColumns, EditorColumns } from "../actor";
import {
  authorFields,
  editorFields,
  writerJoins,
  writerTables,
} from "../authors";

const author = writerTables("author");
const editor = writerTables("editor");
const authorOn = writerJoins(
  author,
  timelineEvents.createdByUserId,
  timelineEvents.createdByAgentId,
);
const editorOn = writerJoins(
  editor,
  timelineEvents.updatedByUserId,
  timelineEvents.updatedByAgentId,
);

/** Events with their author's and last editor's names (four LEFT joins, see authors.ts). */
function selectEvents(db: Executor) {
  return db
    .select({
      id: timelineEvents.id,
      incidentId: timelineEvents.incidentId,
      occurredAt: timelineEvents.occurredAt,
      eventType: timelineEvents.eventType,
      body: timelineEvents.body,
      ...authorFields(
        author,
        timelineEvents.createdByUserId,
        timelineEvents.createdByAgentId,
      ),
      ...editorFields(
        editor,
        timelineEvents.updatedByUserId,
        timelineEvents.updatedByAgentId,
      ),
      createdAt: timelineEvents.createdAt,
      updatedAt: timelineEvents.updatedAt,
    })
    .from(timelineEvents)
    .leftJoin(author.user, authorOn.user)
    .leftJoin(author.agent, authorOn.agent)
    .leftJoin(editor.user, editorOn.user)
    .leftJoin(editor.agent, editorOn.agent);
}

export async function insertTimelineEvent(
  db: Executor,
  values: {
    workspaceId: string;
    incidentId: string;
    occurredAt: Date;
    eventType: TimelineEventType;
    body: string;
  } & AuthorColumns,
) {
  const [row] = await db
    .insert(timelineEvents)
    .values(values)
    .returning({ id: timelineEvents.id });
  if (!row) throw new Error("insert into timeline_events returned no row");
  return row;
}

/**
 * Inserts with the id the caller chose (step 4.7). Undefined when that id is taken, in any
 * workspace: the caller decides whether it is the same event sent again.
 */
export async function insertTimelineEventWithId(
  db: Executor,
  values: {
    id: string;
    workspaceId: string;
    incidentId: string;
    occurredAt: Date;
    eventType: TimelineEventType;
    body: string;
  } & AuthorColumns,
) {
  const [row] = await db
    .insert(timelineEvents)
    .values(values)
    .onConflictDoNothing({ target: timelineEvents.id })
    .returning({ id: timelineEvents.id });
  return row;
}

export async function findTimelineEvent(
  db: Executor,
  workspaceId: string,
  timelineEventId: string,
) {
  const [row] = await selectEvents(db).where(
    and(
      eq(timelineEvents.workspaceId, workspaceId),
      eq(timelineEvents.id, timelineEventId),
    ),
  );
  return row;
}

/**
 * Who wrote the event and where, for the agent edit rule and for a repeated add (step 4.7).
 * Undefined if it does not exist in this workspace.
 */
export async function findTimelineEventAuthor(
  db: Executor,
  workspaceId: string,
  timelineEventId: string,
) {
  const [row] = await db
    .select({
      incidentId: timelineEvents.incidentId,
      createdByUserId: timelineEvents.createdByUserId,
      createdByAgentId: timelineEvents.createdByAgentId,
    })
    .from(timelineEvents)
    .where(
      and(
        eq(timelineEvents.workspaceId, workspaceId),
        eq(timelineEvents.id, timelineEventId),
      ),
    );
  return row;
}

/** One incident's timeline in the order things happened (index: workspace, incident, occurred_at, id). */
export function listTimelineEvents(
  db: Executor,
  workspaceId: string,
  incidentId: string,
) {
  return (
    selectEvents(db)
      .where(
        and(
          eq(timelineEvents.workspaceId, workspaceId),
          eq(timelineEvents.incidentId, incidentId),
        ),
      )
      // id breaks ties between events at the same instant, so the order never shuffles.
      .orderBy(asc(timelineEvents.occurredAt), asc(timelineEvents.id))
  );
}

/** Changes only the fields given and records the editor. Returns the id, or undefined. */
export async function updateTimelineEvent(
  db: Executor,
  workspaceId: string,
  timelineEventId: string,
  changes: {
    occurredAt?: Date;
    eventType?: TimelineEventType;
    body?: string;
  } & EditorColumns,
) {
  const [row] = await db
    .update(timelineEvents)
    .set({ ...changes, updatedAt: sql`now()` })
    .where(
      and(
        eq(timelineEvents.workspaceId, workspaceId),
        eq(timelineEvents.id, timelineEventId),
      ),
    )
    .returning({ id: timelineEvents.id });
  return row?.id;
}

export async function deleteTimelineEvent(
  db: Executor,
  workspaceId: string,
  timelineEventId: string,
) {
  const [row] = await db
    .delete(timelineEvents)
    .where(
      and(
        eq(timelineEvents.workspaceId, workspaceId),
        eq(timelineEvents.id, timelineEventId),
      ),
    )
    .returning({
      id: timelineEvents.id,
      incidentId: timelineEvents.incidentId,
    });
  // The incident too: the delete is announced on its channel (step 4.5).
  return row;
}

/** How many of the incident's timeline events this agent wrote. */
export function countByAgent(
  db: Executor,
  workspaceId: string,
  incidentId: string,
  agentId: string,
) {
  return db.$count(
    timelineEvents,
    and(
      eq(timelineEvents.workspaceId, workspaceId),
      eq(timelineEvents.incidentId, incidentId),
      eq(timelineEvents.createdByAgentId, agentId),
    ),
  );
}
