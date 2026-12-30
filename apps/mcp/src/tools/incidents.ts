import {
  type Actor,
  type Approval,
  changeIncidentStatus,
  createIncident,
  getIncident,
  latestApproval,
  listActionItems,
  listFindings,
  listIncidents,
  listTimelineEvents,
  searchSimilarIncidents,
} from "@incidex/core";
import {
  changeStatusSchema,
  createIncidentSchema,
  incidentPartSchema,
  incidentStatusSchema,
  listIncidentsSchema,
  searchSolutionsSchema,
} from "@incidex/shared";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { McpContext } from "../admit";
import { idempotencyKey, incidentId, instant } from "./common";
import { defineReadTool, defineWriteTool } from "./define";
import { incidentPart } from "./incident-parts";
import { meaningNote } from "./solutions";

// An object, not the shared schema's refine: the advertised JSON schema stays plain; core
// checks that exactly one of incidentId and q is given, and says so.
const similarInput = z.strictObject({
  incidentId: incidentId
    .optional()
    .describe(
      "Find incidents like this one (a UUID, from list_incidents or create_incident). Give this or q.",
    ),
  q: searchSolutionsSchema.shape.q
    .optional()
    .describe(
      "Or describe the problem in a few words or a sentence (the error, the service, what users see). Give this or incidentId.",
    ),
  limit: z
    .int("limit must be a whole number")
    .min(1, "limit must be at least 1")
    .max(20, "limit must be at most 20")
    .default(5)
    .describe("How many incidents to return, best first (1 to 20, default 5)."),
});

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
    "investigating: the cause is unknown. identified: the cause is known. mitigated: users are no longer affected. resolved: fixed, and over; a person has to approve it. A resolved incident can only go back to investigating, which a person has to approve too.",
  ),
  reason: changeStatusSchema.shape.reason.describe(
    "Needed to resolve or reopen, and used only then: why, and how you checked it. The person who decides reads it. Leave out secrets and personal data.",
  ),
  idempotencyKey,
});

/** One part of an incident with everything in it. Also what the resource returns. */
export async function readIncident(
  actor: Actor,
  incidentId: string,
  part: number,
) {
  const [incident, approval, timeline, findings, actionItems] =
    await Promise.all([
      getIncident(actor, { incidentId }),
      latestApproval(actor, { incidentId }),
      listTimelineEvents(actor, { incidentId }),
      listFindings(actor, { incidentId }),
      listActionItems(actor, { incidentId }),
    ]);
  // Only when there is one: most incidents have none.
  const shown = approval
    ? { ...incident, statusRequest: statusRequest(approval) }
    : incident;
  return incidentPart(shown, { timeline, findings, actionItems }, part);
}

/** A request as an agent reads it: what was asked, and what a person said to it. */
function statusRequest(approval: Approval) {
  return {
    action: approval.action,
    reason: approval.reason,
    status: approval.status,
    requestedBy: approval.agentName,
    requestedAt: approval.createdAt,
    decidedBy: approval.decidedByName,
    decidedAt: approval.decidedAt,
    note: approval.decisionNote,
  };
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
      name: "search_similar_incidents",
      title: "Search similar incidents",
      description:
        "Find past or open incidents like this one: the same problem may have happened before, and how it ended tells you where to look. By incidentId (closest in meaning) or by q (keywords and meaning). Returns JSON: items, best first, each with title, description, severity, status, times, how it matched (matchedBy, similarity 0 to 1), the solutions recorded on it (read them with solution://<id>), and hasPublishedPostmortem: if true, what people concluded is in postmortem://<incident id>. A published postmortem is searched too, so an incident can match by its cause. Similar is not the same: check before you rely on it.",
      input: similarInput,
    },
    async (actor, input) => {
      const { items, byMeaning } = await searchSimilarIncidents(actor, input);
      const notes = [
        input.incidentId && byMeaning !== "used"
          ? "Incidents like this one are found by meaning, which is not available right now: search with q instead, using the error's words."
          : meaningNote(byMeaning),
        items.length === 0 && byMeaning === "used"
          ? "No similar incident found."
          : undefined,
      ].filter(Boolean);
      return {
        items: items.map(({ match, ...incident }) => ({
          ...incident,
          description: incident.description.slice(0, 1_000),
          matchedBy: match.by,
          similarity: match.similarity,
        })),
        ...(notes.length > 0 && { note: notes.join(" ") }),
      };
    },
  );

  defineReadTool(
    server,
    context,
    {
      name: "get_incident",
      title: "Get incident",
      description:
        "Read one incident in full. Returns JSON: the incident (description, severity, status, commander), its timeline (oldest first), findings (hypotheses and root causes with confidence and evidence) and action items. Each entry says who wrote it: a human or an agent. statusRequest is the last request to resolve or reopen it, with what a person decided. A long incident comes in parts: if parts is more than 1, call again with part 2, 3, ... for the older entries.",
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
        "Change an incident's status as the work moves on: investigating, identified or mitigated. The change is added to the timeline. Setting resolved, or investigating on a resolved incident, asks a person instead: give a reason, and the status stays as it is until they approve. Returns the incident as JSON, with statusRequest and a note if it now waits for a person.",
      input: updateStatusInput,
    },
    async (actor, input, idempotency) => {
      const { incident, approval } = await changeIncidentStatus(
        actor,
        input,
        idempotency,
      );
      if (!approval) return incident;
      return {
        ...incident,
        statusRequest: statusRequest(approval),
        note: "The status has not changed: a person has to approve this request first. Tell the person you are working with. Don't ask again or wait for it; get_incident shows the decision in statusRequest.",
      };
    },
  );
}
