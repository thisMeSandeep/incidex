// Hybrid search (step 5.4), shared by solutions and similar incidents: keywords and meaning in
// one query (data.fusedSearchQuery), and what each result says about how it matched.
import type { incidents, solutions } from "@incidex/db";
import { getDb } from "../db";
import * as data from "./data";
import type { QueryVector } from "./query";

export type { MeaningStatus } from "./query";

/**
 * Nearest rows further than this cosine distance are not matches: vector search always
 * returns the nearest rows, even when nothing is related, and an agent would be handed fixes
 * for another problem. Calibrated on mongodb/voyage-4-lite with real queries in step 5.4
 * (docs/04-learning.md §6); another model may need another value.
 */
export const MAX_DISTANCE = 0.55;

/** How a result matched: its words, its meaning, or both, and how close in meaning (0 to 1). */
export interface Match {
  by: "keywords" | "meaning" | "both";
  similarity: number | null;
}

export type Hit = data.FusedHit & { match: Match };

export async function hybridSearch(
  table: typeof solutions | typeof incidents,
  workspaceId: string,
  search: {
    text?: string;
    meaning: QueryVector;
    excludeId?: string;
    limit: number;
  },
): Promise<Hit[]> {
  const meaning =
    search.meaning.status === "used"
      ? { vector: search.meaning.vector, model: search.meaning.model }
      : undefined;
  const hits = await getDb().transaction(async (tx) => {
    if (meaning) await data.allowFilteredVectorSearch(tx);
    return data.fusedSearch(tx, table, workspaceId, {
      text: search.text,
      meaning,
      maxDistance: MAX_DISTANCE,
      excludeId: search.excludeId,
      limit: search.limit,
    });
  });
  return hits.map((hit) => ({
    ...hit,
    match: {
      by:
        hit.keywordRank !== null && hit.meaningRank !== null
          ? "both"
          : hit.keywordRank !== null
            ? "keywords"
            : "meaning",
      similarity:
        hit.distance === null
          ? null
          : Math.round((1 - hit.distance) * 1000) / 1000,
    },
  }));
}

/** Rows in the order of the hits, each with its match; rows deleted meanwhile are left out. */
export function inHitOrder<R extends { id: string }>(
  hits: Hit[],
  rows: R[],
): (R & { match: Match })[] {
  const byId = new Map(rows.map((row) => [row.id, row]));
  return hits.flatMap((hit) => {
    const row = byId.get(hit.id);
    return row ? [{ ...row, match: hit.match }] : [];
  });
}
