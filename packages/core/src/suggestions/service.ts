// Similar incidents on the incident page (step 5.5): earlier incidents close in meaning to this
// one, and the fixes worth trying, each with its similarity, root cause and fix. Read with the
// incident's stored embedding, never by embedding on the page's request: the worker embeds a
// saved incident a second or two later (debounced) and then publishes a hint, and the page
// fetches this again. Until then the status is "pending".
//
// Fixes come two ways: solutions whose own text is close to the incident, and solutions
// recorded on similar incidents (with that incident's similarity). Each keeps the better of
// the two. The incident's own solutions are not suggested; the ones marked used on it are
// listed apart, with who marked them, embeddings or not.
import { incidents, solutions } from "@incidex/db";
import { incidentIdSchema } from "@incidex/shared";
import { type Actor, assertCan } from "../actor";
import { getDb } from "../db";
import * as embeddingsData from "../embeddings/data";
import { queryModel } from "../embeddings/query";
import { hybridSearch, type Match } from "../embeddings/search";
import { NotFound } from "../errors";
import * as incidentsData from "../incidents/data";
import * as solutionsData from "../solutions/data";

/** How many of each the page shows. */
const INCIDENTS_SHOWN = 5;
const FIXES_SHOWN = 5;

/**
 * - ready: compared with the incident's embedding.
 * - pending: the incident has no embedding from this model yet (just saved or edited).
 * - off: search by meaning is not set up (no OpenRouter key).
 */
export type SuggestionStatus = "ready" | "pending" | "off";

type SolutionRow = Awaited<
  ReturnType<typeof solutionsData.findSolutionsByIds>
>[number];

export interface SuggestedFix extends SolutionRow {
  /** 0 to 1: its own text's, or the similar incident's it was recorded on. */
  similarity: number;
  /** Close in its own text ("solution"), or recorded on a similar incident ("incident"). */
  via: "solution" | "incident";
}

export async function incidentSuggestions(actor: Actor, input: unknown) {
  assertCan(actor, "incidents.read");
  // From a URL: a malformed id is NotFound, like an unknown one.
  const parsed = incidentIdSchema.safeParse(input);
  if (!parsed.success) throw new NotFound("Incident");
  const { incidentId } = parsed.data;
  const { workspaceId } = actor;
  const db = getDb();

  const source = await embeddingsData.findIncidentForSimilarity(
    db,
    workspaceId,
    incidentId,
  );
  if (!source) throw new NotFound("Incident");
  const used = await solutionsData.listUsedOnIncident(
    db,
    workspaceId,
    incidentId,
  );
  const none = { used, fixes: [], incidents: [] };

  const model = queryModel();
  if (!model) return { status: "off" as SuggestionStatus, ...none };
  if (!source.embedding || source.embeddingModel !== model) {
    return { status: "pending" as SuggestionStatus, ...none };
  }

  const meaning = {
    status: "used" as const,
    vector: source.embedding,
    model,
  };
  const [incidentHits, solutionHits] = await Promise.all([
    hybridSearch(incidents, workspaceId, {
      meaning,
      excludeId: incidentId,
      limit: INCIDENTS_SHOWN,
    }),
    // More than shown: this incident's own and the used ones are left out below.
    hybridSearch(solutions, workspaceId, { meaning, limit: FIXES_SHOWN * 3 }),
  ]);
  const incidentIds = incidentHits.map((hit) => hit.id);
  const [incidentRows, onSimilar, closeFixes] = await Promise.all([
    incidentsData.findIncidentSummaries(db, workspaceId, incidentIds),
    solutionsData.findSolutionsOnIncidents(db, workspaceId, incidentIds),
    solutionsData.findSolutionsByIds(
      db,
      workspaceId,
      solutionHits.map((hit) => hit.id),
    ),
  ]);

  const similarityOf = (match: Match | undefined) => match?.similarity ?? 0;
  const incidentMatch = new Map(incidentHits.map((h) => [h.id, h.match]));
  const fixes = new Map<string, SuggestedFix>();
  const offer = (
    solution: SolutionRow,
    fix: Omit<SuggestedFix, keyof SolutionRow>,
  ) => {
    const known = fixes.get(solution.id);
    if (!known || fix.similarity > known.similarity) {
      fixes.set(solution.id, { ...solution, ...fix });
    }
  };
  for (const hit of solutionHits) {
    const row = closeFixes.find((s) => s.id === hit.id);
    if (row)
      offer(row, { similarity: similarityOf(hit.match), via: "solution" });
  }
  for (const row of onSimilar) {
    if (!row.incidentId) continue;
    offer(row, {
      similarity: similarityOf(incidentMatch.get(row.incidentId)),
      via: "incident",
    });
  }
  const usedIds = new Set(used.map((s) => s.id));
  const suggested = [...fixes.values()]
    .filter((fix) => fix.incidentId !== incidentId && !usedIds.has(fix.id))
    // Best first; equal ones newest first (ids are UUID v7).
    .sort((a, b) => b.similarity - a.similarity || (a.id < b.id ? 1 : -1))
    .slice(0, FIXES_SHOWN);

  const fixCount = (id: string) =>
    onSimilar.filter((s) => s.incidentId === id).length;
  const similar = incidentHits.flatMap((hit) => {
    const row = incidentRows.find((r) => r.id === hit.id);
    return row
      ? [
          {
            id: row.id,
            title: row.title,
            severity: row.severity,
            status: row.status,
            startedAt: row.startedAt,
            similarity: similarityOf(hit.match),
            solutionCount: fixCount(row.id),
          },
        ]
      : [];
  });

  return {
    status: "ready" as SuggestionStatus,
    used,
    fixes: suggested,
    incidents: similar,
  };
}

export type IncidentSuggestions = Awaited<
  ReturnType<typeof incidentSuggestions>
>;
