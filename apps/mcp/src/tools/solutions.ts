import { recordSolution, type Solution, searchSolutions } from "@incidex/core";
import {
  recordSolutionSchema,
  SOLUTION_TAG_MAX,
  SOLUTION_TAGS_MAX,
  searchSolutionsSchema,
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

const searchInput = z.strictObject({
  q: searchSolutionsSchema.shape.q.describe(
    'A few distinctive words from the problem: the error code or message, the service, the setting, like ECONNREFUSED postgres or "connection slots are reserved". Every word must appear in a solution, so fewer words find more. "Quotes" for an exact phrase, -word to leave one out.',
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
function brief(solution: Solution & { rank: number }) {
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
    // Only for ordering these results; it means nothing on its own.
    rank: Math.round(solution.rank * 1000) / 1000,
  };
}

const NONE =
  "No solution contains all of these words. Try fewer or other words (the error code, the service name), or this is new: investigate it and record_solution once it is fixed.";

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
        "Look for fixes recorded earlier, by people or agents, before you start debugging: someone may have solved this already. Searches titles, tags, symptoms, root causes and fixes by keywords (not by meaning yet). Returns JSON: items, best match first, each with its symptoms, root cause, fix, the commit or pull request, and the incident it came from. Check that a fix fits your case before applying it; read solution://<id> for the full text.",
      input: searchInput,
    },
    async (actor, input) => {
      const rows = await searchSolutions(actor, input);
      return rows.length > 0
        ? { items: rows.map(brief) }
        : { items: [], note: NONE };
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
}
