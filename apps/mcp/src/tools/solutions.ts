import {
  type MeaningStatus,
  markSolutionUsed,
  recordSolution,
  type SolutionHit,
  searchSolutions,
} from "@incidex/core";
import {
  recordSolutionSchema,
  SOLUTION_TAG_MAX,
  SOLUTION_TAGS_MAX,
  searchSolutionsSchema,
  solutionUseSchema,
} from "@incidex/shared";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { McpContext } from "../admit";
import { idempotencyKey, incidentId } from "./common";
import { defineReadTool, defineWriteTool } from "./define";

const { title, symptoms, rootCause, fix, link } = recordSolutionSchema.shape;
const recordInput = z.strictObject({
  // Required here: an agent's solution belongs to the incident it worked on (core checks too).
  incidentId: incidentId.describe(
    "The incident this fixed (a UUID), from list_incidents or create_incident.",
  ),
  title: title.describe(
    "What was fixed, in a line someone searching would recognize: 'Checkout 500s: connection pool too small after v2.14'.",
  ),
  symptoms: symptoms.describe(
    "What it looked like from outside: the error messages, failing requests, alerts. Others find this solution by its symptoms, so quote the exact error text.",
  ),
  rootCause: rootCause.describe(
    "Why it happened, if known. Leave it out when the fix works but the cause is still unknown.",
  ),
  fix: fix.describe(
    "What fixed it, specific enough to repeat: the change made, the setting and its new value, the command run.",
  ),
  link: link.describe(
    "The commit or pull request with the fix, as an http(s) URL. Leave it out if there is none.",
  ),
  // A plain list for the advertised schema; core lower-cases and checks each tag.
  tags: z
    .array(z.string())
    .max(SOLUTION_TAGS_MAX)
    .default([])
    .describe(
      `Up to ${SOLUTION_TAGS_MAX} short tags (letters, digits, dashes; at most ${SOLUTION_TAG_MAX} characters each), like postgres or connection-pool.`,
    ),
  idempotencyKey,
});

const useInput = z.strictObject({
  solutionId: solutionUseSchema.shape.solutionId.describe(
    "The solution you applied (a UUID), from search_solutions.",
  ),
  incidentId: incidentId.describe(
    "The incident you applied it on (a UUID), from list_incidents or create_incident.",
  ),
  idempotencyKey,
});

const searchInput = z.strictObject({
  q: searchSolutionsSchema.shape.q.describe(
    'The problem, in a few words or a sentence: the error code or message, the service, the setting, what users see, like ECONNREFUSED postgres or "checkout fails because the database ran out of connections". Matched by keywords (every word must appear; "quotes" for a phrase, -word to leave one out) and by meaning (other wording that says the same).',
  ),
  limit: z
    .int("limit must be a whole number")
    .min(1, "limit must be at least 1")
    .max(20, "limit must be at most 20")
    .default(5)
    .describe("How many solutions to return, best first (1 to 20, default 5)."),
});

// Long text is cut, so that five results cannot fill the agent's context; the address gives the rest.
const CUT = 1_000;
const cut = (text: string) =>
  text.length > CUT
    ? `${text.slice(0, CUT)}… (cut; read the solution:// address for all)`
    : text;

/** One result as the agent reads it. */
function brief(solution: SolutionHit) {
  return {
    id: solution.id,
    address: `solution://${solution.id}`,
    title: solution.title,
    symptoms: cut(solution.symptoms),
    rootCause: cut(solution.rootCause),
    fix: cut(solution.fix),
    link: solution.link,
    tags: solution.tags,
    incidentId: solution.incidentId,
    incidentTitle: solution.incidentTitle,
    usageCount: solution.usageCount,
    recordedBy: solution.createdByName,
    recordedByType: solution.createdByType,
    recordedAt: solution.createdAt,
    // keywords, meaning or both; similarity 0 to 1 when matched by meaning.
    matchedBy: solution.match.by,
    similarity: solution.match.similarity,
  };
}

/** What the agent should know about how this search was made, when it was not the full one. */
export function meaningNote(status: MeaningStatus): string | undefined {
  if (status === "used") return undefined;
  return status === "off"
    ? "Search by meaning is not set up on this server: these are keyword matches only, and every word must appear."
    : "Search by meaning is unavailable right now: these are keyword matches only, and every word must appear. Try again later, or with fewer words.";
}

const NONE =
  "No solution matches these words or their meaning. Try other words (the error code, the service name), or this is new: investigate it and record_solution once it is fixed.";

export function registerSolutionTools(
  server: McpServer,
  context: McpContext,
): void {
  defineReadTool(
    server,
    context,
    {
      name: "search_solutions",
      title: "Search solutions",
      description:
        "Look for fixes recorded earlier, by people or agents, before you start debugging: someone may have solved this already. Searches titles, tags, symptoms, root causes and fixes by keywords and by meaning, so other wording of the same problem is found too. Returns JSON: items, best match first, each with its symptoms, root cause, fix, the commit or pull request, the incident it came from, and how it matched (matchedBy, similarity). A match by meaning alone is a lead, not proof: check that the fix fits your case before applying it; read solution://<id> for the full text.",
      input: searchInput,
    },
    async (actor, input) => {
      const { items, byMeaning } = await searchSolutions(actor, input);
      const notes = [
        meaningNote(byMeaning),
        items.length === 0 ? NONE : undefined,
      ].filter(Boolean);
      return {
        items: items.map(brief),
        ...(notes.length > 0 && { note: notes.join(" ") }),
      };
    },
  );

  defineWriteTool(
    server,
    context,
    {
      name: "record_solution",
      title: "Record solution",
      description:
        "Save a fix that worked, so that people and agents who meet the same problem later can find it: the symptoms, the root cause, the fix, and the commit or pull request. Call it once the fix is verified (the failing test or request passes), not for an idea that is still untested. It shows on the incident's page at once. Returns the solution as JSON.",
      input: recordInput,
    },
    recordSolution,
  );

  defineWriteTool(
    server,
    context,
    {
      name: "mark_solution_used",
      title: "Mark solution used",
      description:
        "Say that you applied a solution found with search_solutions to this incident, once the fix worked. It raises the solution's usage count, which tells people and agents later which fixes are worth trying, and shows on the incident's page. Counted once per incident: marking it again changes nothing (alreadyMarked: true). Not for a fix you only read about. Returns JSON: solutionId, incidentId, usageCount, alreadyMarked.",
      input: useInput,
    },
    markSolutionUsed,
  );
}
