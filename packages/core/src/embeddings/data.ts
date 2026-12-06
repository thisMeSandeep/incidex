// Embedding queries (step 5.3, CLAUDE.md rule 8). Every function filters by workspace_id,
// except findMissing: the worker's sweep looks across workspaces (no actor, no request), and
// each job it queues then reads its row by workspace and id.
import { type Executor, incidents, solutions } from "@incidex/db";
import { and, eq, isNull, lt, ne, or, type SQL, sql } from "drizzle-orm";

export type EmbeddingKind = "solution" | "incident";

/** The text an embedding is made from, and the embedding the row has now. */
export interface SolutionSource {
  title: string;
  symptoms: string;
  rootCause: string;
  fix: string;
  tags: string[];
}
export interface IncidentSource {
  title: string;
  description: string;
}
type Current = { embeddingModel: string | null };

export async function findSolutionSource(
  db: Executor,
  workspaceId: string,
  id: string,
): Promise<(SolutionSource & Current) | undefined> {
  const [row] = await db
    .select({
      title: solutions.title,
      symptoms: solutions.symptoms,
      rootCause: solutions.rootCause,
      fix: solutions.fix,
      tags: solutions.tags,
      embeddingModel: solutions.embeddingModel,
    })
    .from(solutions)
    .where(and(eq(solutions.workspaceId, workspaceId), eq(solutions.id, id)));
  return row;
}

export async function findIncidentSource(
  db: Executor,
  workspaceId: string,
  id: string,
): Promise<(IncidentSource & Current) | undefined> {
  const [row] = await db
    .select({
      title: incidents.title,
      description: incidents.description,
      embeddingModel: incidents.embeddingModel,
    })
    .from(incidents)
    .where(and(eq(incidents.workspaceId, workspaceId), eq(incidents.id, id)));
  return row;
}

/**
 * Stores the embedding only if the row still has the text it was made from (compare-and-set):
 * an edit while the model was answering made it stale, and the edit's own job writes the new
 * one. Returns whether it was stored.
 */
export async function storeSolutionEmbedding(
  db: Executor,
  workspaceId: string,
  id: string,
  source: SolutionSource,
  embedding: number[],
  model: string,
) {
  const rows = await db
    .update(solutions)
    .set({ embedding, embeddingModel: model })
    .where(
      and(
        eq(solutions.workspaceId, workspaceId),
        eq(solutions.id, id),
        eq(solutions.title, source.title),
        eq(solutions.symptoms, source.symptoms),
        eq(solutions.rootCause, source.rootCause),
        eq(solutions.fix, source.fix),
        eq(solutions.tags, source.tags),
      ),
    )
    .returning({ id: solutions.id });
  return rows.length > 0;
}

export async function storeIncidentEmbedding(
  db: Executor,
  workspaceId: string,
  id: string,
  source: IncidentSource,
  embedding: number[],
  model: string,
) {
  const rows = await db
    .update(incidents)
    .set({ embedding, embeddingModel: model })
    .where(
      and(
        eq(incidents.workspaceId, workspaceId),
        eq(incidents.id, id),
        eq(incidents.title, source.title),
        eq(incidents.description, source.description),
      ),
    )
    .returning({ id: incidents.id });
  return rows.length > 0;
}

/**
 * For an UPDATE's SET: keeps the embedding when `same` (the new text equals the old; SET
 * expressions see the row before the update) and clears it otherwise, so an edited row never
 * keeps the meaning of its old text. Nothing when no text is being changed.
 */
export function clearEmbeddingUnless(
  table: typeof solutions | typeof incidents,
  same: SQL | undefined,
) {
  if (!same) return {};
  return {
    embedding: sql`CASE WHEN ${same} THEN ${table.embedding} END`,
    embeddingModel: sql`CASE WHEN ${same} THEN ${table.embeddingModel} END`,
  };
}

/**
 * Rows without an embedding from `model` (none yet, or another model's), changed more than
 * `quietSeconds` ago: a newer change has its own job on the way. Oldest first, at most `limit`
 * of each kind. Across workspaces (see the top of this file).
 */
export async function findMissing(
  db: Executor,
  model: string,
  quietSeconds: number,
  limit: number,
) {
  const missing = (table: typeof solutions | typeof incidents) =>
    db
      .select({ workspaceId: table.workspaceId, id: table.id })
      .from(table)
      .where(
        and(
          or(isNull(table.embeddingModel), ne(table.embeddingModel, model)),
          lt(
            table.updatedAt,
            sql`now() - make_interval(secs => ${quietSeconds})`,
          ),
        ),
      )
      .orderBy(table.updatedAt)
      .limit(limit);
  const [solutionRows, incidentRows] = await Promise.all([
    missing(solutions),
    missing(incidents),
  ]);
  return [
    ...solutionRows.map((r) => ({ kind: "solution" as const, ...r })),
    ...incidentRows.map((r) => ({ kind: "incident" as const, ...r })),
  ];
}
