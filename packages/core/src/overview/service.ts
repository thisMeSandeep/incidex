// What the overview page shows (step U.4): the open incident that matters most, what waits for this
// person, what happened on the others, and what was resolved lately. Reads only, for anyone in the
// workspace.
import type { FindingKind, TimelineEventType } from "@incidex/shared";
import { type Actor, assertCan, can } from "../actor";
import { activeAgentNames } from "../agent-presence/service";
import type { WriterType } from "../authors";
import { getDb } from "../db";
import * as overviewData from "./data";

const LEAD_EVENTS = 3;
const RESOLVED_ROWS = 4;
/** Rows of one kind that can wait for a person. Their `total` counts the rest too. */
const MAX_WAITING = 50;
/** Rows read per kind of activity, before runs by one author are folded together. */
const ACTIVITY_WINDOW = 60;
const ACTIVITY_ROWS = 6;
/** For "all but the lead" when nothing leads: no row has this id. */
const NO_INCIDENT = "00000000-0000-0000-0000-000000000000";

/**
 * The whole page at once: the lead is chosen first, so that it can be left out of the other lists.
 * No lead means nothing is open; nothing in `resolved` either means there never was an incident.
 */
export async function overview(actor: Actor) {
  assertCan(actor, "incidents.read");
  const db = getDb();
  const { workspaceId } = actor;
  const lead = await overviewData.findLead(db, workspaceId);
  const [details, open, resolved, waiting, activity] = await Promise.all([
    lead && leadDetails(actor, lead.id),
    lead ? overviewData.countOpen(db, workspaceId) : 0,
    overviewData.listLastResolved(db, workspaceId, RESOLVED_ROWS),
    waitingFor(actor, lead?.id),
    recentActivity(actor, lead?.id),
  ]);
  return {
    /** How many incidents are open, the lead included. */
    open,
    lead: lead && details ? { ...lead, ...details } : undefined,
    resolved,
    waiting,
    activity,
  };
}

async function leadDetails({ workspaceId }: Actor, incidentId: string) {
  const db = getDb();
  const [events, finding, working] = await Promise.all([
    overviewData.latestEventsOf(db, workspaceId, incidentId, LEAD_EVENTS),
    overviewData.findBestFinding(db, workspaceId, incidentId),
    activeAgentNames(workspaceId, [incidentId]),
  ]);
  return { events, finding, workingAgents: working.get(incidentId) ?? [] };
}

/** How many incidents are not resolved, for the sidebar. */
export async function countOpenIncidents(actor: Actor) {
  assertCan(actor, "incidents.read");
  return overviewData.countOpen(getDb(), actor.workspaceId);
}

/**
 * What waits for this person: open incidents without a commander, their own open action items on
 * any incident, agents' requests (7.1) and postmortem suggestions to decide on. Nothing for agents and viewers, who can
 * do none of it.
 */
async function waitingFor(actor: Actor, leadId = NO_INCIDENT) {
  const db = getDb();
  const { workspaceId } = actor;
  const person = actor.type === "human";
  const [incidents, tasks, suggestions, approvals] = await Promise.all([
    person && can(actor, "incidents.command")
      ? overviewData.listWithoutCommander(db, workspaceId, leadId, MAX_WAITING)
      : [],
    person && can(actor, "actionItems.write")
      ? overviewData.listOpenActionItemsOf(
          db,
          workspaceId,
          actor.id,
          MAX_WAITING,
        )
      : [],
    person && can(actor, "incidents.write")
      ? overviewData.listSuggestionsToReview(db, workspaceId)
      : [],
    person && can(actor, "incidents.write")
      ? overviewData.listApprovalsToDecide(db, workspaceId)
      : [],
  ]);
  return {
    incidents: incidents.map(({ total: _, ...incident }) => incident),
    tasks: tasks.map(({ total: _, ...task }) => task),
    suggestions: suggestions.map((row) => ({
      ...row,
      agentNames: row.agentNames ?? [],
    })),
    approvals,
    total:
      (incidents[0]?.total ?? 0) +
      (tasks[0]?.total ?? 0) +
      suggestions.length +
      approvals.length,
  };
}

/** One line of recent activity: who did what, and where. */
export interface Activity {
  kind: "incident" | "event" | "finding" | "solution";
  /** The row's own id (a solution's page, or a key). */
  id: string;
  at: Date;
  text: string;
  incidentId: string | null;
  incidentTitle: string | null;
  createdByType: WriterType;
  createdById: string;
  createdByName: string;
  eventType?: TimelineEventType;
  findingKind?: FindingKind;
  /** Earlier rows just before this one, by the same author, of the same kind and incident. */
  earlier: number;
}

/**
 * The latest incidents, timeline events, findings and solutions, newest first by when they were
 * added. A run by one author on one incident is one line, so 40 events read from a pasted log
 * do not push everyone else off the page.
 */
async function recentActivity(
  actor: Actor,
  exceptId?: string,
): Promise<Activity[]> {
  const latest = [
    getDb(),
    actor.workspaceId,
    ACTIVITY_WINDOW,
    exceptId,
  ] as const;
  const [opened, events, found, solved] = await Promise.all([
    overviewData.latestIncidents(...latest),
    overviewData.latestTimelineEvents(...latest),
    overviewData.latestFindings(...latest),
    overviewData.latestSolutions(...latest),
  ]);
  const all: Activity[] = [
    ...opened.map((r) => ({ ...r, kind: "incident" as const, earlier: 0 })),
    ...events.map((r) => ({ ...r, kind: "event" as const, earlier: 0 })),
    ...found.map((r) => ({ ...r, kind: "finding" as const, earlier: 0 })),
    ...solved.map((r) => ({ ...r, kind: "solution" as const, earlier: 0 })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime() || (a.id < b.id ? 1 : -1));

  const lines: Activity[] = [];
  for (const row of all) {
    const last = lines.at(-1);
    if (
      last &&
      last.kind === row.kind &&
      row.kind !== "solution" && // Each solution is a page of its own.
      last.createdById === row.createdById &&
      last.incidentId === row.incidentId
    ) {
      last.earlier += 1;
      continue;
    }
    if (lines.length === ACTIVITY_ROWS) break;
    lines.push(row);
  }
  return lines;
}
