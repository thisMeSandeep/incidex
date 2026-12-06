// Embedding queries (step 5.3, CLAUDE.md rule 8). Every function filters by workspace_id,
// except findMissing: the worker's sweep looks across workspaces (no actor, no request), and
// each job it queues then reads its row by workspace and id.
import { type Executor, incidents, solutions } from "@incidex/db";
import { and, eq, isNull, lt, ne, or, type SQL, sql } from "drizzle-orm";

type SearchTable = typeof solutions | typeof incidents;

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
  table: SearchTable,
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
  const missing = (table: SearchTable) =>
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

// --- Hybrid search (step 5.4) --------------------------------------------------------------

/** How many candidates each half brings before they are merged. */
const CANDIDATES = 50;
/** The usual constant of reciprocal rank fusion: rank 1 scores 1/61, rank 2 1/62, ... */
const RRF_K = 60;

/**
 * HNSW with a WHERE (workspace, model): by default the index returns ef_search (40) nearest
 * rows and the filter runs after, so a workspace could get fewer than it should. pgvector
 * 0.8's iterative scan keeps reading the index until the filter has let enough through, in
 * exact distance order. For the transaction it is called in.
 */
export async function allowFilteredVectorSearch(db: Executor) {
  await db.execute(sql`SET LOCAL hnsw.iterative_scan = strict_order`);
  await db.execute(sql`SET LOCAL hnsw.ef_search = 100`);
}

export interface FusedSearch {
  /** Keyword query text (web search syntax), or nothing to search by meaning alone. */
  text?: string;
  /** The query's embedding and its model, or nothing to search by keywords alone. */
  meaning?: { vector: number[]; model: string };
  /** Nearest rows further than this (cosine distance) are not matches. */
  maxDistance: number;
  /** A row to leave out (the incident whose similar incidents are wanted). */
  excludeId?: string;
  limit: number;
}

/**
 * One query: the best keyword matches (GIN, ts_rank) and the nearest embeddings (HNSW, cosine
 * distance) of one workspace, merged by reciprocal rank fusion: each row scores 1/(60 + rank)
 * in each list it is in, and the sums are ranked. Ranks, not scores, are added, so the two
 * scales (ts_rank and distance) never have to be compared.
 */
export function fusedSearchQuery(
  table: SearchTable,
  workspaceId: string,
  search: FusedSearch,
): SQL {
  const exclude = search.excludeId
    ? sql`AND ${table.id} <> ${search.excludeId}`
    : sql``;
  const keyword = search.text
    ? sql`SELECT ${table.id} AS id,
               row_number() OVER (ORDER BY ts_rank(${table.search}, q, 1) DESC, ${table.id} DESC) AS rank
          FROM ${table}, websearch_to_tsquery('english', ${search.text}) AS q
          WHERE ${table.workspaceId} = ${workspaceId} AND ${table.search} @@ q ${exclude}
          ORDER BY rank
          LIMIT ${sql.raw(String(CANDIDATES))}`
    : sql`SELECT NULL::uuid AS id, NULL::bigint AS rank WHERE false`;
  const vector = search.meaning
    ? sql`${JSON.stringify(search.meaning.vector)}::vector`
    : undefined;
  const meaning =
    search.meaning && vector
      ? sql`SELECT id, row_number() OVER (ORDER BY distance, id DESC) AS rank, distance
            FROM (
              SELECT ${table.id} AS id, ${table.embedding} <=> ${vector} AS distance
              FROM ${table}
              WHERE ${table.workspaceId} = ${workspaceId}
                AND ${table.embeddingModel} = ${search.meaning.model} ${exclude}
              ORDER BY ${table.embedding} <=> ${vector}
              LIMIT ${sql.raw(String(CANDIDATES))}
            ) AS nearest
            WHERE distance <= ${search.maxDistance}`
      : sql`SELECT NULL::uuid AS id, NULL::bigint AS rank, NULL::float8 AS distance WHERE false`;
  const k = sql.raw(String(RRF_K));
  return sql`WITH keyword AS (${keyword}), meaning AS (${meaning})
    SELECT coalesce(keyword.id, meaning.id) AS id,
           coalesce(1.0 / (${k} + keyword.rank), 0) + coalesce(1.0 / (${k} + meaning.rank), 0) AS score,
           keyword.rank AS keyword_rank,
           meaning.rank AS meaning_rank,
           meaning.distance AS distance
    FROM keyword FULL JOIN meaning ON meaning.id = keyword.id
    ORDER BY score DESC, id DESC
    LIMIT ${search.limit}`;
}

export interface FusedHit {
  id: string;
  score: number;
  /** Rank in the keyword list (1 = best), if it was in it. */
  keywordRank: number | null;
  /** Rank in the meaning list, if it was in it. */
  meaningRank: number | null;
  /** Cosine distance to the query (0 = same direction), if it was in the meaning list. */
  distance: number | null;
}

export async function fusedSearch(
  db: Executor,
  table: SearchTable,
  workspaceId: string,
  search: FusedSearch,
): Promise<FusedHit[]> {
  const { rows } = await db.execute<{
    id: string;
    score: string;
    keyword_rank: string | null;
    meaning_rank: string | null;
    distance: number | null;
  }>(fusedSearchQuery(table, workspaceId, search));
  const num = (v: string | null) => (v === null ? null : Number(v));
  return rows.map((r) => ({
    id: r.id,
    score: Number(r.score),
    keywordRank: num(r.keyword_rank),
    meaningRank: num(r.meaning_rank),
    distance: r.distance,
  }));
}

/** An incident's text and stored embedding, for incidents like it. */
export async function findIncidentForSimilarity(
  db: Executor,
  workspaceId: string,
  id: string,
) {
  const [row] = await db
    .select({
      title: incidents.title,
      description: incidents.description,
      embedding: incidents.embedding,
      embeddingModel: incidents.embeddingModel,
    })
    .from(incidents)
    .where(and(eq(incidents.workspaceId, workspaceId), eq(incidents.id, id)));
  return row;
}
