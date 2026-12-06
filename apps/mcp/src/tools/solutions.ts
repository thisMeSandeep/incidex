import { recordSolution } from "@incidex/core";
import {
  recordSolutionSchema,
  SOLUTION_TAG_MAX,
  SOLUTION_TAGS_MAX,
} from "@incidex/shared";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { McpContext } from "../admit";
import { idempotencyKey, incidentId } from "./common";
import { defineWriteTool } from "./define";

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

export function registerSolutionTools(
  server: McpServer,
  context: McpContext,
): void {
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
