import {
  type Actor,
  getIncident,
  listActionItems,
  listFindings,
  listIncidents,
  listTimelineEvents,
} from "@incidex/core";
import { incidentIdSchema, listIncidentsSchema } from "@incidex/shared";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { toolResult } from "../result";

// The validation is the shared schemas' (CLAUDE.md rule 3); only the descriptions, which are
// the agent's documentation, are added here. Strict: a misspelled argument is refused rather
// than ignored, because ignoring a filter returns a full list that looks filtered.
const list = listIncidentsSchema.shape;
const listInput = z.strictObject({
  status: list.status.describe(
    "Only incidents with one of these statuses. Open incidents are investigating, identified and mitigated.",
  ),
  severity: list.severity.describe(
    "Only incidents with one of these severities. SEV1 is the most severe.",
  ),
  q: list.q.describe(
    "Keywords to find in titles and descriptions. All words must match; 'a or b' and \"exact phrase\" work.",
  ),
  cursor: list.cursor.describe(
    "The nextCursor of the previous page, with the same filters. Leave out for the first page.",
  ),
  limit: list.limit.describe("How many incidents to return."),
});

const getInput = z.strictObject({
  incidentId: incidentIdSchema.shape.incidentId.describe(
    "The incident's id (a UUID), from list_incidents.",
  ),
});

const readOnly = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  // Only Incidex's own data.
  openWorldHint: false,
};

/** `getActor` is called on every tool call, so a removed agent loses access at once. */
export function registerIncidentTools(
  server: McpServer,
  getActor: () => Promise<Actor>,
): void {

  // list incidents tool 
  server.registerTool(
    "list_incidents",
    {
      title: "List incidents",
      description:
        "Find incidents (outages, production bugs, failed deployments) in the workspace, newest first. Returns JSON: items with id, title, severity, status, commander and times, and nextCursor, which is null on the last page. Use get_incident to read one in full.",
      inputSchema: listInput,
      annotations: readOnly,
    },
    (input) => toolResult(async () => listIncidents(await getActor(), input)),
  );


  // get incidents tool
  server.registerTool(
    "get_incident",
    {
      title: "Get incident",
      description:
        "Read one incident in full. Returns JSON: the incident (description, severity, status, commander), its timeline (oldest first), findings (hypotheses and root causes with confidence and evidence) and action items. Each entry says who wrote it: a human or an agent.",
      inputSchema: getInput,
      annotations: readOnly,
    },
    (input) =>
      toolResult(async () => {
        const actor = await getActor();
        const [incident, timeline, findings, actionItems] = await Promise.all([
          getIncident(actor, input),
          listTimelineEvents(actor, input),
          listFindings(actor, input),
          listActionItems(actor, input),
        ]);
        return { incident, timeline, findings, actionItems };
      }),
  );
}
