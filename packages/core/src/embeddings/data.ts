// Embedding queries (step 5.3, CLAUDE.md rule 8). Every function filters by workspace_id,
// except findMissing: the worker's sweep looks across workspaces (no actor, no request), and
// each job it queues then reads its row by workspace and id.
import {
  type Executor,
  incidents,
  publishedPostmortems,
  solutions,
} from "@incidex/db";
import {
  type AnyColumn,
  and,
  eq,
  isNull,
  lt,
  ne,
  or,
  type SQL,
  sql,
} from "drizzle-orm";

type SearchTable = typeof solutions | typeof incidents;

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
/** A published postmortem (step 8.2). */
export interface PostmortemSource {
  title: string;
  text: string;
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

export async function findPostmortemSource(
  db: Executor,
  workspaceId: string,
  incidentId: string,
): Promise<(PostmortemSource & Current) | undefined> {
  const [row] = await db
    .select({
      title: publishedPostmortems.title,
      text: publishedPostmortems.text,
      embeddingModel: publishedPostmortems.embeddingModel,
    })
    .from(publishedPostmortems)
    .where(
      and(
        eq(publishedPostmortems.workspaceId, workspaceId),
        eq(publishedPostmortems.incidentId, incidentId),
      ),
    );
  return row;
}

export async function storePostmortemEmbedding(
  db: Executor,
  workspaceId: string,
  incidentId: string,
  source: PostmortemSource,
  embedding: number[],
  model: string,
) {
  const rows = await db
    .update(publishedPostmortems)
    .set({ embedding, embeddingModel: model })
    .where(
      and(
        eq(publishedPostmortems.workspaceId, workspaceId),
        eq(publishedPostmortems.incidentId, incidentId),
        eq(publishedPostmortems.title, source.title),
        eq(publishedPostmortems.text, source.text),
      ),
    )
    .returning({ id: publishedPostmortems.incidentId });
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
  const missing = (
    table: SearchTable | typeof publishedPostmortems,
    id: AnyColumn,
    changedAt: AnyColumn,
  ) =>
    db
      .select({
        workspaceId: sql<string>`${table.workspaceId}`,
        id: sql<string>`${id}`,
      })
      .from(table)
      .where(
        and(
          or(isNull(table.embeddingModel), ne(table.embeddingModel, model)),
          lt(changedAt, sql`now() - make_interval(secs => ${quietSeconds})`),
        ),
      )
      .orderBy(sql`${changedAt}`)
      .limit(limit);
  const [solutionRows, incidentRows, postmortemRows] = await Promise.all([
    missing(solutions, solutions.id, solutions.updatedAt),
    missing(incidents, incidents.id, incidents.updatedAt),
    missing(
      publishedPostmortems,
      publishedPostmortems.incidentId,
      publishedPostmortems.publishedAt,
    ),
  ]);
  return [
    ...solutionRows.map((r) => ({ kind: "solution" as const, ...r })),
    ...incidentRows.map((r) => ({ kind: "incident" as const, ...r })),
    ...postmortemRows.map((r) => ({ kind: "postmortem" as const, ...r })),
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
 * Where a search looks. An incident is also found by its published postmortem (step 8.2): that
 * is a second text of the same incident, and the better of the two counts.
 */
const textsOf = (table: SearchTable) =>
  table === incidents
    ? [
        { from: incidents, id: incidents.id },
        { from: publishedPostmortems, id: publishedPostmortems.incidentId },
      ]
    : [{ from: table, id: table.id }];

const unionAll = (queries: SQL[]) =>
  sql.join(
    queries.map((query) => sql`(${query})`),
    sql` UNION ALL `,
  );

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
  const texts = textsOf(table);
  const most = sql.raw(String(CANDIDATES));
  const exclude = (id: AnyColumn) =>
    search.excludeId ? sql`AND ${id} <> ${search.excludeId}` : sql``;
  const keyword = search.text
    ? sql`SELECT id, row_number() OVER (ORDER BY max(score) DESC, id DESC) AS rank
          FROM (${unionAll(
            texts.map(
              ({ from, id }) =>
                sql`SELECT ${id} AS id, ts_rank(${from.search}, q, 1) AS score
                    FROM ${from}, websearch_to_tsquery('english', ${search.text}) AS q
                    WHERE ${from.workspaceId} = ${workspaceId} AND ${from.search} @@ q ${exclude(id)}
                    ORDER BY score DESC, id DESC
                    LIMIT ${most}`,
            ),
          )}) AS found
          GROUP BY id`
    : sql`SELECT NULL::uuid AS id, NULL::bigint AS rank WHERE false`;
  const { meaning: query } = search;
  const vector = query && sql`${JSON.stringify(query.vector)}::vector`;
  const meaning = query
    ? sql`SELECT id, row_number() OVER (ORDER BY min(distance), id DESC) AS rank, min(distance) AS distance
          FROM (${unionAll(
            texts.map(
              ({ from, id }) =>
                sql`SELECT ${id} AS id, ${from.embedding} <=> ${vector} AS distance
                    FROM ${from}
                    WHERE ${from.workspaceId} = ${workspaceId}
                      AND ${from.embeddingModel} = ${query.model} ${exclude(id)}
                    ORDER BY ${from.embedding} <=> ${vector}
                    LIMIT ${most}`,
            ),
          )}) AS nearest
          WHERE distance <= ${search.maxDistance}
          GROUP BY id`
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
