import type { Executor } from "@incidex/db";
import { solutions } from "@incidex/db";
import {
  incidentIdSchema,
  listSolutionsSchema,
  recordSolutionSchema,
  searchSolutionsSchema,
  similarSolutionsSchema,
  solutionIdSchema,
  solutionPageSchema,
  solutionUseSchema,
  updateSolutionSchema,
} from "@incidex/shared";
import {
  type Actor,
  assertCan,
  assertMayDelete,
  assertMayEdit,
  authorColumns,
  editorColumns,
} from "../actor";
import { assertRoom } from "../agent-limits";
import { getDb } from "../db";
import { embedQuery } from "../embeddings/query";
import { hybridSearch, inHitOrder } from "../embeddings/search";
import { queueEmbedding } from "../embeddings/service";
import { NotFound, ValidationFailed } from "../errors";
import { publishRowEvent, publishSuggestionsChanged } from "../events/service";
import { type Idempotency, once } from "../idempotency/service";
import * as incidentsData from "../incidents/data";
import { parse } from "../validate";
import * as solutionsData from "./data";
import { keywordText } from "./keywords";

// A solution is a known fix (step 5.1, docs/06-data-model.md §4.11). It belongs to the
// workspace; the incident it came from is optional for people and required for agents, so an
// agent's solution always shows on the incident it worked on. Pages with that incident open
// get it live, on the incident's channel.

// Per incident. One or two is normal; a loop reaches this.
const MAX_SOLUTIONS_PER_AGENT = 20;

const AGENTS_LINK =
  "Agents record a solution on the incident it solved: give incidentId (from list_incidents or create_incident).";

export type Solution = NonNullable<
  Awaited<ReturnType<typeof solutionsData.findSolution>>
>;

export async function recordSolution(
  actor: Actor,
  input: unknown,
  idempotency?: Idempotency,
) {
  const data = parse(recordSolutionSchema, input);
  assertCan(actor, "solutions.write");
  const { incidentId, ...values } = data;
  if (actor.type === "agent" && !incidentId) {
    throw new ValidationFailed({ incidentId: AGENTS_LINK });
  }

  const solution = await once(
    actor,
    idempotency,
    "recordSolution",
    data,
    async (tx) => {
      if (incidentId) {
        // Locked, so the incident cannot be deleted before this row points at it.
        if (
          !(await incidentsData.lockIncidentKey(
            tx,
            actor.workspaceId,
            incidentId,
          ))
        ) {
          throw new NotFound("Incident");
        }
        await assertRoom(
          actor,
          () =>
            solutionsData.countByAgent(
              tx,
              actor.workspaceId,
              incidentId,
              actor.id,
            ),
          MAX_SOLUTIONS_PER_AGENT,
          "solutions",
        );
      }
      const row = await solutionsData.insertSolution(tx, {
        workspaceId: actor.workspaceId,
        incidentId: incidentId ?? null,
        ...values,
        ...authorColumns(actor),
      });
      return mustFind(tx, actor, row.id);
    },
  );
  await announce(actor.workspaceId, null, solution);
  await embedLater(actor, solution.id);
  return solution;
}

/** One solution. A malformed id is NotFound, like an unknown one (it comes from a URL). */
export async function getSolution(actor: Actor, input: unknown) {
  assertCan(actor, "incidents.read");
  const parsed = solutionIdSchema.safeParse(input);
  if (!parsed.success) throw new NotFound("Solution");
  return mustFind(getDb(), actor, parsed.data.solutionId);
}

/** The workspace's solutions, newest first, a page at a time. */
export async function listSolutions(actor: Actor, input: unknown = {}) {
  assertCan(actor, "incidents.read");
  const { cursor, limit } = parse(listSolutionsSchema, input);
  // One more than asked: whether it comes back says if there is a next page.
  const rows = await solutionsData.listSolutions(getDb(), actor.workspaceId, {
    cursor,
    limit: limit + 1,
  });
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  return {
    items,
    nextCursor: rows.length > limit && last ? last.id : undefined,
  };
}

/**
 * The list for the web page (step U.8), like listIncidentsPage: numbered pages with a total, any
 * order, and a search that finds parts of words, also in names. Its search is words only, so it
 * answers while someone types; similarSolutions adds the rest.
 */
export async function listSolutionsPage(actor: Actor, input: unknown = {}) {
  const { sort, order, page, limit, ...filters } = parse(
    solutionPageSchema,
    input,
  );
  assertCan(actor, "incidents.read");
  const db = getDb();
  const total = await solutionsData.countPage(db, actor.workspaceId, filters);
  const pages = Math.max(1, Math.ceil(total / limit));
  const shown = Math.min(page, pages);
  const items = await solutionsData.listPage(db, actor.workspaceId, {
    ...filters,
    sort,
    order,
    offset: (shown - 1) * limit,
    limit,
  });
  return { items, total, page: shown, pages, limit };
}

/** The tags in use, most used first: what the list's filter offers. */
export async function listSolutionTags(actor: Actor) {
  assertCan(actor, "incidents.read");
  return solutionsData.listTags(getDb(), actor.workspaceId, 200);
}

/**
 * Beside the web list's search: solutions close in meaning that its words do not find on any
 * page. Apart, because it asks OpenRouter, which can take seconds or be down.
 */
export async function similarSolutions(actor: Actor, input: unknown) {
  const { q, tags, writers } = parse(similarSolutionsSchema, input);
  assertCan(actor, "incidents.read");
  const meaning = await embedQuery(q);
  if (meaning.status !== "used")
    return { items: [], byMeaning: meaning.status };
  const hits = await hybridSearch(solutions, actor.workspaceId, {
    meaning,
    limit: 20,
  });
  const db = getDb();
  const ids = hits.map((hit) => hit.id);
  const [rows, listed] = await Promise.all([
    solutionsData.findSolutionsByIds(db, actor.workspaceId, ids),
    solutionsData.findOnPages(db, actor.workspaceId, ids, { q, tags, writers }),
  ]);
  const items = inHitOrder(hits, rows)
    .filter(
      (row) =>
        !listed.has(row.id) &&
        (tags.length === 0 || row.tags.some((tag) => tags.includes(tag))) &&
        (writers.length === 0 || writers.includes(row.createdByType)),
    )
    .slice(0, 5)
    .map(({ id, title, fix, match }) => ({
      id,
      title,
      fix: fix.slice(0, 300),
      similarity: match.similarity,
    }));
  return { items, byMeaning: meaning.status };
}

const TOO_COMMON =
  "These words are too common to search for (like the, of, and). Search for distinctive words: the error message, the service, the setting.";

/**
 * Search (steps 5.2 and 5.4): the workspace's solutions that contain every word, and those
 * closest in meaning, merged by reciprocal rank fusion, best first, at most `limit`. Each says
 * how it matched. Readers may search, like they may read. Without embeddings (no key, or
 * OpenRouter down) it is keywords alone, and `byMeaning` says why.
 */
export async function searchSolutions(actor: Actor, input: unknown) {
  assertCan(actor, "incidents.read");
  const { q, limit } = parse(searchSolutionsSchema, input);
  const text = keywordText(q);
  const db = getDb();
  const wordsUsable = !(await solutionsData.isEmptyKeywordQuery(db, text));
  // "It is down" has no searchable word, but it has a meaning.
  const meaning = await embedQuery(q);
  if (!wordsUsable && meaning.status !== "used") {
    throw new ValidationFailed({ q: TOO_COMMON });
  }
  const hits = await hybridSearch(solutions, actor.workspaceId, {
    text: wordsUsable ? text : undefined,
    meaning,
    limit,
  });
  const rows = await solutionsData.findSolutionsByIds(
    db,
    actor.workspaceId,
    hits.map((hit) => hit.id),
  );
  return { items: inHitOrder(hits, rows), byMeaning: meaning.status };
}

/** One search result: a solution, and how it matched. */
export type SolutionHit = Awaited<
  ReturnType<typeof searchSolutions>
>["items"][number];

/** An incident's solutions, oldest first. An unknown incident is NotFound, not []. */
export async function listIncidentSolutions(actor: Actor, input: unknown) {
  assertCan(actor, "incidents.read");
  const parsed = incidentIdSchema.safeParse(input);
  if (!parsed.success) throw new NotFound("Incident");
  const { incidentId } = parsed.data;
  const db = getDb();
  if (
    !(await incidentsData.incidentExists(db, actor.workspaceId, incidentId))
  ) {
    throw new NotFound("Incident");
  }
  return solutionsData.listIncidentSolutions(db, actor.workspaceId, incidentId);
}

/**
 * Changes the fields given and records who edited it last. A new incidentId moves the
 * solution (the old incident's page drops it, the new one's shows it); null unlinks it.
 */
export async function updateSolution(actor: Actor, input: unknown) {
  const { solutionId, ...changes } = parse(updateSolutionSchema, input);
  assertCan(actor, "solutions.write");
  if (actor.type === "agent" && changes.incidentId === null) {
    throw new ValidationFailed({ incidentId: AGENTS_LINK });
  }

  const { before, solution } = await getDb().transaction(async (tx) => {
    const before = await solutionsData.lockSolution(
      tx,
      actor.workspaceId,
      solutionId,
    );
    if (!before) throw new NotFound("Solution");
    assertMayEdit(actor, before, "solutions");
    if (
      changes.incidentId &&
      !(await incidentsData.lockIncidentKey(
        tx,
        actor.workspaceId,
        changes.incidentId,
      ))
    ) {
      throw new NotFound("Incident");
    }
    await solutionsData.updateSolution(tx, actor.workspaceId, solutionId, {
      ...changes,
      ...editorColumns(actor),
    });
    return { before, solution: await mustFind(tx, actor, solutionId) };
  });
  await announce(actor.workspaceId, before.incidentId, solution);
  // A changed text cleared the embedding; the same text kept it, and the job will see that.
  if (TEXT_FIELDS.some((field) => changes[field] !== undefined)) {
    await embedLater(actor, solutionId);
  }
  return solution;
}

/** Deletes the solution for good. People only, like every delete. */
export async function deleteSolution(actor: Actor, input: unknown) {
  const { solutionId } = parse(solutionIdSchema, input);
  assertCan(actor, "solutions.write");
  assertMayDelete(actor, "solutions");
  const deleted = await solutionsData.deleteSolution(
    getDb(),
    actor.workspaceId,
    solutionId,
  );
  if (!deleted) throw new NotFound("Solution");
  if (deleted.incidentId) {
    await publishRowEvent(actor.workspaceId, deleted.incidentId, "solution", {
      op: "delete",
      id: deleted.id,
    });
  }
}

/**
 * "Used this fix" (step 5.5): the solution was applied on this incident. Counted once per
 * incident: marking it again (a double click, a second person, an agent's retry) changes
 * nothing and says so. People on the incident page; agents through mark_solution_used.
 */
export async function markSolutionUsed(
  actor: Actor,
  input: unknown,
  idempotency?: Idempotency,
) {
  const data = parse(solutionUseSchema, input);
  assertCan(actor, "solutions.write");
  const { solutionId, incidentId } = data;
  const result = await once(
    actor,
    idempotency,
    "markSolutionUsed",
    data,
    async (tx) => {
      await lockUseTargets(tx, actor, solutionId, incidentId);
      const added = await solutionsData.insertUse(tx, {
        workspaceId: actor.workspaceId,
        solutionId,
        incidentId,
        ...authorColumns(actor),
      });
      // The count moves only with a row actually added, in the same transaction.
      const usageCount = added
        ? await solutionsData.addToUsageCount(
            tx,
            actor.workspaceId,
            solutionId,
            1,
          )
        : await solutionsData.findUsageCount(tx, actor.workspaceId, solutionId);
      return {
        solutionId,
        incidentId,
        usageCount: usageCount ?? 0,
        alreadyMarked: !added,
      };
    },
  );
  if (!result.alreadyMarked) {
    await publishSuggestionsChanged(actor.workspaceId, incidentId);
  }
  return result;
}

/** Undoes "Used this fix" on this incident. Undoing what is not marked changes nothing. */
export async function unmarkSolutionUsed(actor: Actor, input: unknown) {
  const { solutionId, incidentId } = parse(solutionUseSchema, input);
  assertCan(actor, "solutions.write");
  const result = await getDb().transaction(async (tx) => {
    await lockUseTargets(tx, actor, solutionId, incidentId);
    const removed = await solutionsData.deleteUse(
      tx,
      actor.workspaceId,
      solutionId,
      incidentId,
    );
    const usageCount = removed
      ? await solutionsData.addToUsageCount(
          tx,
          actor.workspaceId,
          solutionId,
          -1,
        )
      : await solutionsData.findUsageCount(tx, actor.workspaceId, solutionId);
    return { solutionId, incidentId, usageCount: usageCount ?? 0, removed };
  });
  if (result.removed) {
    await publishSuggestionsChanged(actor.workspaceId, incidentId);
  }
  return result;
}

/**
 * Both must exist in the actor's workspace (another workspace's id is NotFound) and stay
 * until the transaction ends: neither can be deleted under the use.
 */
async function lockUseTargets(
  tx: Executor,
  actor: Actor,
  solutionId: string,
  incidentId: string,
) {
  if (
    !(await incidentsData.lockIncidentKey(tx, actor.workspaceId, incidentId))
  ) {
    throw new NotFound("Incident");
  }
  if (
    !(await solutionsData.lockSolutionKey(tx, actor.workspaceId, solutionId))
  ) {
    throw new NotFound("Solution");
  }
}

/**
 * Tells the pages of the incident it is on now, and of the one it left (a move or an unlink),
 * after the commit. An unlinked solution is on no incident's page, so nobody is told.
 */
async function announce(
  workspaceId: string,
  previousIncidentId: string | null,
  solution: Solution,
) {
  if (previousIncidentId && previousIncidentId !== solution.incidentId) {
    await publishRowEvent(workspaceId, previousIncidentId, "solution", {
      op: "delete",
      id: solution.id,
    });
  }
  if (solution.incidentId) {
    await publishRowEvent(workspaceId, solution.incidentId, "solution", {
      op: "upsert",
      row: solution,
    });
  }
}

/** The fields an embedding is made from (step 5.3). */
const TEXT_FIELDS = ["title", "symptoms", "rootCause", "fix", "tags"] as const;

/** After the commit: the worker embeds it in the background. Never fails the save. */
function embedLater(actor: Actor, id: string) {
  return queueEmbedding({
    kind: "solution",
    workspaceId: actor.workspaceId,
    id,
  });
}

async function mustFind(db: Executor, actor: Actor, solutionId: string) {
  const solution = await solutionsData.findSolution(
    db,
    actor.workspaceId,
    solutionId,
  );
  if (!solution) throw new NotFound("Solution");
  return solution;
}
