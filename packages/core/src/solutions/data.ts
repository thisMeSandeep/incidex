// Solution queries (CLAUDE.md rule 8): SQL only, no actor, no permission checks. Every
// function filters by workspace_id.
import { type Executor, incidents, solutions, solutionUses } from "@incidex/db";
import {
  type SolutionSort,
  type SortOrder,
  searchWords,
} from "@incidex/shared";
import {
  type AnyColumn,
  and,
  arrayOverlaps,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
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

export interface PageFilters {
  q?: string;
  /** Any of these. */
  tags: string[];
  writers: ("human" | "agent")[];
}

const authorName = sql`coalesce(${author.user.name}, ${author.agent.name})`;
const incidentTitle = sql`coalesce(${incidents.title}, '')`;
const contains = (text: SQL | AnyColumn, word: string) =>
  sql`strpos(lower(${text}), lower(${word})) > 0`;

/** What a row of the web list shows, so a match there needs no excerpt. */
const shownText = sql`(${solutions.title} || ' ' || solutions_tags_text(${solutions.tags}) || ' ' || ${incidentTitle} || ' ' || ${authorName})`;
/** The rest of a solution. chr(10): a word is never found across two fields. */
const hiddenText = sql`(${solutions.fix} || chr(10) || ${solutions.symptoms} || chr(10) || ${solutions.rootCause})`;

/**
 * The rows of the web list (step U.8). Like the incident list's: it runs while someone types, so
 * parts of words count, and it reads every solution of the workspace, which a few thousand allow.
 */
function matchingPage(
  workspaceId: string,
  { q = "", tags, writers }: PageFilters,
): SQL | undefined {
  const { words, plain } = searchWords(q);
  const query = keywords(q);
  const fullText = sql`${solutions.search} @@ ${query}`;
  return and(
    eq(solutions.workspaceId, workspaceId),
    tags.length > 0 ? arrayOverlaps(solutions.tags, tags) : undefined,
    writers.length === 1
      ? writers[0] === "agent"
        ? isNotNull(solutions.createdByAgentId)
        : isNull(solutions.createdByAgentId)
      : undefined,
    words.length === 0
      ? undefined
      : plain
        ? or(
            and(
              ...words.map((word) =>
                contains(sql`(${shownText} || chr(10) || ${hiddenText})`, word),
              ),
            ),
            // For other forms of a word: "failing" finds "fails".
            fullText,
          )
        : fullText,
  );
}

/** Joined like selectSolutions: the search reads the incident's title and the author's name. */
export async function countPage(
  db: Executor,
  workspaceId: string,
  filters: PageFilters,
): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(solutions)
    .leftJoin(
      incidents,
      and(
        eq(incidents.workspaceId, solutions.workspaceId),
        eq(incidents.id, solutions.incidentId),
      ),
    )
    .leftJoin(author.user, authorOn.user)
    .leftJoin(author.agent, authorOn.agent)
    .where(matchingPage(workspaceId, filters));
  return row?.total ?? 0;
}

const SORT_BY: Record<SolutionSort, SQL | AnyColumn> = {
  created: solutions.createdAt,
  title: sql`lower(${solutions.title})`,
  incident: sql`lower(${incidents.title})`,
  used: solutions.usageCount,
  author: sql`lower(${authorName})`,
};

/** One numbered page of the web list. `excerpt`: where the text matches, if no column shows it. */
export function listPage(
  db: Executor,
  workspaceId: string,
  filters: PageFilters & {
    sort: SolutionSort;
    order: SortOrder;
    offset: number;
    limit: number;
  },
) {
  const excerpts = searchWords(filters.q ?? "").words.map(
    (word) =>
      sql`CASE WHEN NOT ${contains(shownText, word)} AND ${contains(hiddenText, word)} THEN substring(${hiddenText} from greatest(strpos(lower(${hiddenText}), lower(${word})) - 40, 1) for 160) END`,
  );
  const direction = filters.order === "asc" ? sql`ASC` : sql`DESC`;
  return db
    .select({
      id: solutions.id,
      title: solutions.title,
      tags: solutions.tags,
      incidentTitle: incidents.title,
      usageCount: solutions.usageCount,
      ...authorFields(
        author,
        solutions.createdByUserId,
        solutions.createdByAgentId,
      ),
      createdAt: solutions.createdAt,
      excerpt: sql<
        string | null
      >`coalesce(${sql.join([...excerpts, sql`NULL::text`, sql`NULL::text`], sql`, `)})`,
    })
    .from(solutions)
    .leftJoin(
      incidents,
      and(
        eq(incidents.workspaceId, solutions.workspaceId),
        eq(incidents.id, solutions.incidentId),
      ),
    )
    .leftJoin(author.user, authorOn.user)
    .leftJoin(author.agent, authorOn.agent)
    .where(matchingPage(workspaceId, filters))
    .orderBy(
      // Without an incident: last, whichever way the titles go.
      sql`${SORT_BY[filters.sort]} ${direction} NULLS LAST`,
      desc(solutions.id),
    )
    .limit(filters.limit)
    .offset(filters.offset);
}

/** Of these solutions, the ones the list finds with these filters. */
export async function findOnPages(
  db: Executor,
  workspaceId: string,
  ids: string[],
  filters: PageFilters,
): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await db
    .select({ id: solutions.id })
    .from(solutions)
    .leftJoin(
      incidents,
      and(
        eq(incidents.workspaceId, solutions.workspaceId),
        eq(incidents.id, solutions.incidentId),
      ),
    )
    .leftJoin(author.user, authorOn.user)
    .leftJoin(author.agent, authorOn.agent)
    .where(and(inArray(solutions.id, ids), matchingPage(workspaceId, filters)));
  return new Set(rows.map(({ id }) => id));
}

/** The workspace's tags, the most used first. */
export async function listTags(
  db: Executor,
  workspaceId: string,
  limit: number,
): Promise<{ tag: string; count: number }[]> {
  const { rows } = await db.execute<{ tag: string; count: number }>(
    sql`SELECT tag, count(*)::int AS count FROM ${solutions}, unnest(${solutions.tags}) AS tag WHERE ${solutions.workspaceId} = ${workspaceId} GROUP BY tag ORDER BY count(*) DESC, tag LIMIT ${limit}`,
  );
  return rows;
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
