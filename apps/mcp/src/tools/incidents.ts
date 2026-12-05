import {
  type Actor,
  createIncident,
  getIncident,
  listActionItems,
  listFindings,
  listIncidents,
  listTimelineEvents,
  updateIncident,
} from "@incidex/core";
import {
  createIncidentSchema,
  incidentPartSchema,
  incidentStatusSchema,
  listIncidentsSchema,
} from "@incidex/shared";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { McpContext } from "../admit";
import { idempotencyKey, incidentId, instant } from "./common";
import { defineReadTool, defineWriteTool } from "./define";
import { incidentPart } from "./incident-parts";

// Strict: a misspelled argument is refused rather than ignored, because ignoring a filter
// returns a full list that looks filtered.
const list = listIncidentsSchema.shape;
const listInput = z.strictObject({
  status: list.status.describe(
    "Only incidents with one of these statuses. Open incidents are investigating, identified and mitigated.",
  ),
  severity: list.severity.describe(
    "Only incidents with one of these severities. SEV1 is the most severe.",
  ),
  q: list.q.describe(
    "Keywords to find in titles and descriptions. All words must match, so others' wording is easily missed; 'a or b' and \"exact phrase\" work. Leave out to see every incident.",
  ),
  cursor: list.cursor.describe(
    "The nextCursor of the previous page, with the same filters. Leave out for the first page.",
  ),
  limit: list.limit.describe("How many incidents to return."),
});

const getInput = z.strictObject({
  incidentId,
  part: incidentPartSchema.describe(
    "Which part to read, when the result says there is more than one. Part 1 has the newest entries.",
  ),
});

const create = createIncidentSchema.shape;
const createInput = z.strictObject({
  title: create.title.describe(
    "The symptom, as people would notice it, not the cause: 'Checkout API returns 502 for 20% of requests'.",
  ),
  description: create.description.describe(
    "What you have seen so far: symptoms, scope, error messages. Causes go in add_finding. Leave out secrets and personal data.",
  ),
  severity: create.severity.describe(
    "SEV1: most users or a core function are down. SEV2: many users or an important function. SEV3: some users, or a workaround exists. SEV4: minor, no users affected yet.",
  ),
  startedAt: instant(
    "When the problem began, if you know the exact time from a log or a person. Leave out otherwise, and put what you know, like 'since this morning', in the description.",
  ),
  idempotencyKey,
});

const updateStatusInput = z.strictObject({
  incidentId,
  status: incidentStatusSchema.describe(
    "investigating: the cause is unknown. identified: the cause is known. mitigated: users are no longer affected. Agents can't set resolved, or change a resolved incident.",
  ),
  idempotencyKey,
});

/** One part of an incident with everything in it. Also what the resource returns. */
export async function readIncident(
  actor: Actor,
  incidentId: string,
  part: number,
) {
  const [incident, timeline, findings, actionItems] = await Promise.all([
    getIncident(actor, { incidentId }),
    listTimelineEvents(actor, { incidentId }),
    listFindings(actor, { incidentId }),
    listActionItems(actor, { incidentId }),
  ]);
  return incidentPart(incident, { timeline, findings, actionItems }, part);
}

export function registerIncidentTools(
  server: McpServer,
  context: McpContext,
): void {
  defineReadTool(
    server,
    context,
    {
      name: "list_incidents",
      title: "List incidents",
      description:
        "Find incidents (outages, production bugs, failed deployments) in the workspace, newest first. Returns JSON: items with id, title, severity, status, commander and times, and nextCursor, which is null on the last page. Use get_incident to read one in full.",
      input: listInput,
    },
    listIncidents,
  );

  defineReadTool(
    server,
    context,
    {
      name: "get_incident",
      title: "Get incident",
      description:
        "Read one incident in full. Returns JSON: the incident (description, severity, status, commander), its timeline (oldest first), findings (hypotheses and root causes with confidence and evidence) and action items. Each entry says who wrote it: a human or an agent. A long incident comes in parts: if parts is more than 1, call again with part 2, 3, ... for the older entries.",
      input: getInput,
    },
    (actor, { incidentId, part }) => readIncident(actor, incidentId, part),
  );

  defineWriteTool(
    server,
    context,
    {
      name: "create_incident",
      title: "Create incident",
      description:
        "Open a new incident for a problem people should know about, as soon as you have seen it and before you know the cause. First check that it is not already there: list the open incidents with list_incidents, without q, since others may word it differently. If it is there, add to that one instead. It starts as investigating. Returns the incident as JSON, with the id the other tools need.",
      input: createInput,
      // The new incident: its page shows the agent that opened it.
      incidentOf: (_input, incident) => (incident as { id: string }).id,
    },
    createIncident,
  );

  defineWriteTool(
    server,
    context,
    {
      name: "update_status",
      title: "Update status",
      description:
        "Change an incident's status as the work moves on: investigating, identified or mitigated. The change is added to the timeline. To have it resolved or reopened, ask a person. Returns the incident as JSON.",
      input: updateStatusInput,
    },
    updateIncident,
  );
}
