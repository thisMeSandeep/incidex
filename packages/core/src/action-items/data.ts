// Action item queries (CLAUDE.md rule 8): SQL only, no actor, no permission checks. Every
// function filters by workspace_id.
import { actionItems, type Executor, users } from "@incidex/db";
import { and, asc, eq, sql } from "drizzle-orm";
import type { AuthorColumns } from "../actor";

const columns = {
  id: actionItems.id,
  incidentId: actionItems.incidentId,
  title: actionItems.title,
  ownerId: actionItems.ownerId,
  ownerName: users.name,
  // "2026-11-19": a calendar day, kept as text so no time zone can shift it.
  dueDate: actionItems.dueDate,
  doneAt: actionItems.doneAt,
  createdAt: actionItems.createdAt,
  updatedAt: actionItems.updatedAt,
};

export async function insertActionItem(
  db: Executor,
  values: {
    workspaceId: string;
    incidentId: string;
    title: string;
    ownerId: string | null;
    dueDate: string | null;
  } & AuthorColumns,
) {
  const [row] = await db
    .insert(actionItems)
    .values(values)
    .returning({ id: actionItems.id });
  if (!row) throw new Error("insert into action_items returned no row");
  return row;
}

export async function findActionItem(
  db: Executor,
  workspaceId: string,
  actionItemId: string,
) {
  const [row] = await db
    .select(columns)
    .from(actionItems)
    .leftJoin(users, eq(users.id, actionItems.ownerId))
    .where(
      and(
        eq(actionItems.workspaceId, workspaceId),
        eq(actionItems.id, actionItemId),
      ),
    );
  return row;
}

/** An incident's action items in the order they were added (index: workspace, incident, created_at). */
export function listActionItems(
  db: Executor,
  workspaceId: string,
  incidentId: string,
) {
  return (
    db
      .select(columns)
      .from(actionItems)
      .leftJoin(users, eq(users.id, actionItems.ownerId))
      .where(
        and(
          eq(actionItems.workspaceId, workspaceId),
          eq(actionItems.incidentId, incidentId),
        ),
      )
      // id breaks ties between items added in the same instant, so the order never shuffles.
      .orderBy(asc(actionItems.createdAt), asc(actionItems.id))
  );
}

/** Changes only the fields given. Returns the id, or undefined if no item matched. */
export async function updateActionItem(
  db: Executor,
  workspaceId: string,
  actionItemId: string,
  changes: {
    title?: string;
    ownerId?: string | null;
    dueDate?: string | null;
  },
) {
  const [row] = await db
    .update(actionItems)
    .set({ ...changes, updatedAt: sql`now()` })
    .where(
      and(
        eq(actionItems.workspaceId, workspaceId),
        eq(actionItems.id, actionItemId),
      ),
    )
    .returning({ id: actionItems.id });
  return row?.id;
}

/**
 * Marks done or not done. Marking done again keeps the first done_at (when it was really
 * finished); not done clears it. Returns the id, or undefined if no item matched.
 */
export async function setActionItemDone(
  db: Executor,
  workspaceId: string,
  actionItemId: string,
  done: boolean,
) {
  const [row] = await db
    .update(actionItems)
    .set({
      doneAt: done ? sql`COALESCE(${actionItems.doneAt}, now())` : null,
      updatedAt: sql`now()`,
    })
    .where(
      and(
        eq(actionItems.workspaceId, workspaceId),
        eq(actionItems.id, actionItemId),
      ),
    )
    .returning({ id: actionItems.id });
  return row?.id;
}

export async function deleteActionItem(
  db: Executor,
  workspaceId: string,
  actionItemId: string,
) {
  const [row] = await db
    .delete(actionItems)
    .where(
      and(
        eq(actionItems.workspaceId, workspaceId),
        eq(actionItems.id, actionItemId),
      ),
    )
    .returning({ id: actionItems.id, incidentId: actionItems.incidentId });
  // The incident too: the delete is announced on its channel (step 4.5).
  return row;
}

/**
 * Unassigns a user from every action item in the workspace (when they become a viewer).
 * Leaving the workspace does the same through the foreign key.
 */
export async function clearOwner(
  db: Executor,
  workspaceId: string,
  userId: string,
) {
  await db
    .update(actionItems)
    .set({ ownerId: null, updatedAt: sql`now()` })
    .where(
      and(
        eq(actionItems.workspaceId, workspaceId),
        eq(actionItems.ownerId, userId),
      ),
    );
}

/** How many of the incident's action items this agent wrote. */
export function countByAgent(
  db: Executor,
  workspaceId: string,
  incidentId: string,
  agentId: string,
) {
  return db.$count(
    actionItems,
    and(
      eq(actionItems.workspaceId, workspaceId),
      eq(actionItems.incidentId, incidentId),
      eq(actionItems.createdByAgentId, agentId),
    ),
  );
}
