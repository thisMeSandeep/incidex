// Solution queries (CLAUDE.md rule 8): SQL only, no actor, no permission checks. Every
// function filters by workspace_id.
import { type Executor, incidents, solutions, solutionUses } from "@incidex/db";
import { and, asc, desc, eq, inArray, lt, type SQL, sql } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import type { AuthorColumns, EditorColumns } from "../actor";
import {
  authorFields,
  editorFields,
  writerJoins,
  writerTables,
} from "../authors";
import { clearEmbeddingUnless } from "../embeddings/data";

const author = writerTables("author");
const editor = writerTables("editor");
const authorOn = writerJoins(
  author,
  solutions.createdByUserId,
  solutions.createdByAgentId,
);
const editorOn = writerJoins(
  editor,
  solutions.updatedByUserId,
  solutions.updatedByAgentId,
);

/** Solutions with their incident's title and their writers' names. */
function selectSolutions(db: Executor) {
  return selectSolutionsWith(db, {});
}

/** The same, with extra fields (a search adds its rank). */
function selectSolutionsWith<
  E extends Record<string, SQL.Aliased | SQL | PgColumn>,
>(db: Executor, extra: E) {
  return (
    db
      .select({
        ...extra,
        id: solutions.id,
        incidentId: solutions.incidentId,
        incidentTitle: incidents.title,
        title: solutions.title,
        symptoms: solutions.symptoms,
        rootCause: solutions.rootCause,
        fix: solutions.fix,
        link: solutions.link,
        tags: solutions.tags,
        usageCount: solutions.usageCount,
        ...authorFields(
          author,
          solutions.createdByUserId,
          solutions.createdByAgentId,
        ),
        ...editorFields(
          editor,
          solutions.updatedByUserId,
          solutions.updatedByAgentId,
        ),
        createdAt: solutions.createdAt,
        updatedAt: solutions.updatedAt,
      })
      .from(solutions)
      // Both columns, like the composite key: the incident is always the solution's workspace's.
      .leftJoin(
        incidents,
        and(
          eq(incidents.workspaceId, solutions.workspaceId),
          eq(incidents.id, solutions.incidentId),
        ),
      )
      .leftJoin(author.user, authorOn.user)
      .leftJoin(author.agent, authorOn.agent)
      .leftJoin(editor.user, editorOn.user)
      .leftJoin(editor.agent, editorOn.agent)
  );
}

export interface SolutionValues {
  incidentId: string | null;
  title: string;
  symptoms: string;
  rootCause: string;
  fix: string;
  link: string;
  tags: string[];
}

export async function insertSolution(
  db: Executor,
  values: { workspaceId: string } & SolutionValues & AuthorColumns,
) {
  const [row] = await db
    .insert(solutions)
    .values(values)
    .returning({ id: solutions.id });
  if (!row) throw new Error("insert into solutions returned no row");
  return row;
}

export async function findSolution(
  db: Executor,
  workspaceId: string,
  solutionId: string,
) {
  const [row] = await selectSolutions(db).where(
    and(eq(solutions.workspaceId, workspaceId), eq(solutions.id, solutionId)),
  );
  return row;
}

/**
 * Who wrote the solution and the incident it is on, locked until the transaction ends (FOR
 * UPDATE): an edit that moves it to another incident announces the move on the right channels
 * even when two edits run at once. Undefined if it does not exist.
 */
export async function lockSolution(
  db: Executor,
  workspaceId: string,
  solutionId: string,
) {
  const [row] = await db
    .select({
      createdByAgentId: solutions.createdByAgentId,
      incidentId: solutions.incidentId,
    })
    .from(solutions)
    .where(
      and(eq(solutions.workspaceId, workspaceId), eq(solutions.id, solutionId)),
    )
    .for("update");
  return row;
}

/**
 * The workspace's solutions, newest first, one page at a time (index: workspace, id DESC).
 * Ids are UUID v7, so id order is creation order and the id alone is the page cursor.
 */
export function listSolutions(
  db: Executor,
  workspaceId: string,
  { cursor, limit }: { cursor?: string; limit: number },
) {
  return selectSolutions(db)
    .where(
      and(
        eq(solutions.workspaceId, workspaceId),
        cursor ? lt(solutions.id, cursor) : undefined,
      ),
    )
    .orderBy(desc(solutions.id))
    .limit(limit);
}

/** The tsquery for words someone typed (web search syntax; never a syntax error). */
const keywords = (text: string) =>
  sql`websearch_to_tsquery('english', ${text})`;

/**
 * Whether the words make an empty query: only stop words ("the of"), or no words at all ("!!").
 * An empty query matches no row, which would look like "no solution exists". Not a table query.
 */
export async function isEmptyKeywordQuery(db: Executor, text: string) {
  const { rows } = await db.execute<{ empty: boolean }>(
    sql`SELECT numnode(${keywords(text)}) = 0 AS empty`,
  );
  return rows[0]?.empty ?? true;
}

/** Solutions by id, in no particular order (a search orders them). */
export function findSolutionsByIds(
  db: Executor,
  workspaceId: string,
  ids: string[],
) {
  if (ids.length === 0) return Promise.resolve([]);
  return selectSolutions(db).where(
    and(eq(solutions.workspaceId, workspaceId), inArray(solutions.id, ids)),
  );
}

/** The titles of the solutions recorded on these incidents (similar incidents show them). */
export function solutionTitlesForIncidents(
  db: Executor,
  workspaceId: string,
  incidentIds: string[],
) {
  if (incidentIds.length === 0) return Promise.resolve([]);
  return db
    .select({
      id: solutions.id,
      title: solutions.title,
      incidentId: solutions.incidentId,
    })
    .from(solutions)
    .where(
      and(
        eq(solutions.workspaceId, workspaceId),
        inArray(solutions.incidentId, incidentIds),
      ),
    )
    .orderBy(asc(solutions.id));
}

/** One incident's solutions in the order they were recorded (index: workspace, incident). */
export function listIncidentSolutions(
  db: Executor,
  workspaceId: string,
  incidentId: string,
) {
  return selectSolutions(db)
    .where(
      and(
        eq(solutions.workspaceId, workspaceId),
        eq(solutions.incidentId, incidentId),
      ),
    )
    .orderBy(asc(solutions.createdAt), asc(solutions.id));
}

/**
 * Changes only the fields given and records the editor. A change to the text clears the
 * embedding (step 5.3); the same text keeps it. Returns the id, or undefined.
 */
export async function updateSolution(
  db: Executor,
  workspaceId: string,
  solutionId: string,
  changes: Partial<SolutionValues> & EditorColumns,
) {
  const { title, symptoms, rootCause, fix, tags } = changes;
  const sameText = [
    title !== undefined && eq(solutions.title, title),
    symptoms !== undefined && eq(solutions.symptoms, symptoms),
    rootCause !== undefined && eq(solutions.rootCause, rootCause),
    fix !== undefined && eq(solutions.fix, fix),
    tags !== undefined && eq(solutions.tags, tags),
  ].filter((c) => c !== false);
  const [row] = await db
    .update(solutions)
    .set({
      ...changes,
      ...clearEmbeddingUnless(
        solutions,
        sameText.length > 0 ? and(...sameText) : undefined,
      ),
      updatedAt: sql`now()`,
    })
    .where(
      and(eq(solutions.workspaceId, workspaceId), eq(solutions.id, solutionId)),
    )
    .returning({ id: solutions.id });
  return row?.id;
}

export async function deleteSolution(
  db: Executor,
  workspaceId: string,
  solutionId: string,
) {
  const [row] = await db
    .delete(solutions)
    .where(
      and(eq(solutions.workspaceId, workspaceId), eq(solutions.id, solutionId)),
    )
    // The incident too: the delete is announced on its channel.
    .returning({ id: solutions.id, incidentId: solutions.incidentId });
  return row;
}

/** How many of the incident's solutions this agent recorded. */
export function countByAgent(
  db: Executor,
  workspaceId: string,
  incidentId: string,
  agentId: string,
) {
  return db.$count(
    solutions,
    and(
      eq(solutions.workspaceId, workspaceId),
      eq(solutions.incidentId, incidentId),
      eq(solutions.createdByAgentId, agentId),
    ),
  );
}

// --- Uses (step 5.5) ----------------------------------------------------------------------------

/**
 * Locks the solution against deletion until the transaction ends (FOR KEY SHARE), so a use
 * cannot point at a solution deleted meanwhile. False if it does not exist.
 */
export async function lockSolutionKey(
  db: Executor,
  workspaceId: string,
  solutionId: string,
) {
  const [row] = await db
    .select({ id: solutions.id })
    .from(solutions)
    .where(
      and(eq(solutions.workspaceId, workspaceId), eq(solutions.id, solutionId)),
    )
    .for("key share");
  return Boolean(row);
}

/**
 * Records the use; false if it was already recorded (a double click, a second person). A
 * second insert of the same pair waits for the first to commit, then does nothing.
 */
export async function insertUse(
  db: Executor,
  values: {
    workspaceId: string;
    solutionId: string;
    incidentId: string;
  } & AuthorColumns,
) {
  const rows = await db
    .insert(solutionUses)
    .values(values)
    .onConflictDoNothing()
    .returning({ solutionId: solutionUses.solutionId });
  return rows.length > 0;
}

/** Removes the use; false if there was none. */
export async function deleteUse(
  db: Executor,
  workspaceId: string,
  solutionId: string,
  incidentId: string,
) {
  const rows = await db
    .delete(solutionUses)
    .where(
      and(
        eq(solutionUses.workspaceId, workspaceId),
        eq(solutionUses.solutionId, solutionId),
        eq(solutionUses.incidentId, incidentId),
      ),
    )
    .returning({ solutionId: solutionUses.solutionId });
  return rows.length > 0;
}

/**
 * Moves usage_count by one, never below 0, and returns it. updated_at is left alone: a use
 * is not an edit of the solution.
 */
export async function addToUsageCount(
  db: Executor,
  workspaceId: string,
  solutionId: string,
  delta: 1 | -1,
) {
  const [row] = await db
    .update(solutions)
    .set({ usageCount: sql`greatest(0, ${solutions.usageCount} + ${delta})` })
    .where(
      and(eq(solutions.workspaceId, workspaceId), eq(solutions.id, solutionId)),
    )
    .returning({ usageCount: solutions.usageCount });
  return row?.usageCount;
}

export async function findUsageCount(
  db: Executor,
  workspaceId: string,
  solutionId: string,
) {
  const [row] = await db
    .select({ usageCount: solutions.usageCount })
    .from(solutions)
    .where(
      and(eq(solutions.workspaceId, workspaceId), eq(solutions.id, solutionId)),
    );
  return row?.usageCount;
}

const usedBy = writerTables("used_by");
const usedByOn = writerJoins(
  usedBy,
  solutionUses.createdByUserId,
  solutionUses.createdByAgentId,
);

/** The solutions used on an incident, in the order they were marked, with who marked them. */
export function listUsedOnIncident(
  db: Executor,
  workspaceId: string,
  incidentId: string,
) {
  const by = authorFields(
    usedBy,
    solutionUses.createdByUserId,
    solutionUses.createdByAgentId,
  );
  return selectSolutionsWith(db, {
    usedAt: solutionUses.createdAt,
    usedByName: by.createdByName,
    usedByType: by.createdByType,
  })
    .innerJoin(
      solutionUses,
      and(
        eq(solutionUses.workspaceId, solutions.workspaceId),
        eq(solutionUses.solutionId, solutions.id),
      ),
    )
    .leftJoin(usedBy.user, usedByOn.user)
    .leftJoin(usedBy.agent, usedByOn.agent)
    .where(
      and(
        eq(solutionUses.workspaceId, workspaceId),
        eq(solutionUses.incidentId, incidentId),
      ),
    )
    .orderBy(asc(solutionUses.createdAt));
}

/** Full solutions recorded on these incidents (their fixes are suggested for similar ones). */
export function findSolutionsOnIncidents(
  db: Executor,
  workspaceId: string,
  incidentIds: string[],
) {
  if (incidentIds.length === 0) return Promise.resolve([]);
  return selectSolutions(db)
    .where(
      and(
        eq(solutions.workspaceId, workspaceId),
        inArray(solutions.incidentId, incidentIds),
      ),
    )
    .orderBy(asc(solutions.id));
}
