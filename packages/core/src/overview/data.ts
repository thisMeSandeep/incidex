// Queries for the overview page (step U.4), across a workspace's incidents (CLAUDE.md rule 8).
// Every function filters by workspace_id. No index of their own: one workspace has a few
// thousand rows at most (docs/06-data-model.md §5, query 4).
import {
  actionItems,
  agents,
  approvals,
  type Executor,
  findings,
  incidents,
  postmortemSuggestions,
  solutions,
  timelineEvents,
  users,
} from "@incidex/db";
import {
  type AnyColumn,
  and,
  asc,
  count,
  desc,
  eq,
  isNull,
  min,
  ne,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { authorFields, writerJoins, writerTables } from "../authors";

const commander = alias(users, "commander");
const author = writerTables("author");

/** Enough to recognise it by; the whole text can be 20,000 characters. */
const EXCERPT = 240;

const card = {
  id: incidents.id,
  title: incidents.title,
  excerpt: sql<string>`left(${incidents.description}, ${EXCERPT})`,
  severity: incidents.severity,
  status: incidents.status,
  commanderId: incidents.commanderId,
  commanderName: commander.name,
  startedAt: incidents.startedAt,
  resolvedAt: incidents.resolvedAt,
};

const openIncidents = (workspaceId: string) =>
  and(eq(incidents.workspaceId, workspaceId), ne(incidents.status, "resolved"));

/** Most severe first, then the newest. */
const worstFirst = [
  asc(incidents.severity),
  desc(incidents.startedAt),
  desc(incidents.id),
];

/** The open incident that matters most, if any is open. */
export async function findLead(db: Executor, workspaceId: string) {
  const [row] = await db
    .select(card)
    .from(incidents)
    .leftJoin(commander, eq(commander.id, incidents.commanderId))
    .where(openIncidents(workspaceId))
    .orderBy(...worstFirst)
    .limit(1);
  return row;
}

/** The last things that happened on an incident, latest first. */
export function latestEventsOf(
  db: Executor,
  workspaceId: string,
  incidentId: string,
  limit: number,
) {
  const on = writerJoins(
    author,
    timelineEvents.createdByUserId,
    timelineEvents.createdByAgentId,
  );
  return db
    .select({
      id: timelineEvents.id,
      occurredAt: timelineEvents.occurredAt,
      eventType: timelineEvents.eventType,
      text: sql<string>`left(${timelineEvents.body}, ${EXCERPT})`,
      ...authorFields(
        author,
        timelineEvents.createdByUserId,
        timelineEvents.createdByAgentId,
      ),
    })
    .from(timelineEvents)
    .leftJoin(author.user, on.user)
    .leftJoin(author.agent, on.agent)
    .where(
      and(
        eq(timelineEvents.workspaceId, workspaceId),
        eq(timelineEvents.incidentId, incidentId),
      ),
    )
    .orderBy(desc(timelineEvents.occurredAt), desc(timelineEvents.id))
    .limit(limit);
}

/** The best explanation so far: a root cause before a guess, then the surest, then the latest. */
export async function findBestFinding(
  db: Executor,
  workspaceId: string,
  incidentId: string,
) {
  const [row] = await db
    .select({
      kind: findings.kind,
      confidence: findings.confidence,
      statement: findings.statement,
    })
    .from(findings)
    .where(
      and(
        eq(findings.workspaceId, workspaceId),
        eq(findings.incidentId, incidentId),
      ),
    )
    .orderBy(
      sql`${findings.kind} = 'root_cause' DESC`,
      sql`CASE ${findings.confidence} WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END`,
      desc(findings.createdAt),
    )
    .limit(1);
  return row;
}

export function listLastResolved(
  db: Executor,
  workspaceId: string,
  limit: number,
) {
  return db
    .select(card)
    .from(incidents)
    .leftJoin(commander, eq(commander.id, incidents.commanderId))
    .where(
      and(
        eq(incidents.workspaceId, workspaceId),
        eq(incidents.status, "resolved"),
      ),
    )
    .orderBy(desc(incidents.resolvedAt), desc(incidents.id))
    .limit(limit);
}

/** Open incidents nobody commands, worst first, leaving one out (it has its own place). */
export function listWithoutCommander(
  db: Executor,
  workspaceId: string,
  exceptId: string,
  limit: number,
) {
  return db
    .select({
      id: incidents.id,
      title: incidents.title,
      severity: incidents.severity,
      status: incidents.status,
      total: sql<number>`count(*) OVER ()`.mapWith(Number).as("total"),
    })
    .from(incidents)
    .where(
      and(
        openIncidents(workspaceId),
        isNull(incidents.commanderId),
        ne(incidents.id, exceptId),
      ),
    )
    .orderBy(...worstFirst)
    .limit(limit);
}

export function countOpen(db: Executor, workspaceId: string) {
  return db.$count(incidents, openIncidents(workspaceId));
}

/** What a person still has to do, on any incident: earliest due day first, undated last. */
export function listOpenActionItemsOf(
  db: Executor,
  workspaceId: string,
  userId: string,
  limit: number,
) {
  return db
    .select({
      id: actionItems.id,
      title: actionItems.title,
      dueDate: actionItems.dueDate,
      incidentId: incidents.id,
      incidentTitle: incidents.title,
      total: sql<number>`count(*) OVER ()`.mapWith(Number).as("total"),
    })
    .from(actionItems)
    .innerJoin(incidents, eq(incidents.id, actionItems.incidentId))
    .where(
      and(
        eq(actionItems.workspaceId, workspaceId),
        eq(actionItems.ownerId, userId),
        isNull(actionItems.doneAt),
      ),
    )
    .orderBy(
      sql`${actionItems.dueDate} ASC NULLS LAST`,
      asc(actionItems.createdAt),
      asc(actionItems.id),
    )
    .limit(limit);
}

/**
 * Postmortems with suggestions nobody has decided on, one row per incident. Resolved incidents
 * only: after a reopen the postmortem is locked, so there is nothing to decide yet.
 */
export function listSuggestionsToReview(db: Executor, workspaceId: string) {
  return db
    .select({
      incidentId: incidents.id,
      incidentTitle: incidents.title,
      suggestions: count(postmortemSuggestions.id),
      agentNames: sql<
        string[]
      >`array_agg(DISTINCT ${agents.name}) FILTER (WHERE ${agents.name} IS NOT NULL)`,
    })
    .from(postmortemSuggestions)
    .innerJoin(incidents, eq(incidents.id, postmortemSuggestions.incidentId))
    .leftJoin(agents, eq(agents.id, postmortemSuggestions.createdByAgentId))
    .where(
      and(
        eq(postmortemSuggestions.workspaceId, workspaceId),
        eq(postmortemSuggestions.status, "pending"),
        eq(incidents.status, "resolved"),
      ),
    )
    .groupBy(incidents.id, incidents.title)
    .orderBy(asc(min(postmortemSuggestions.createdAt)), asc(incidents.id));
}

/** What agents asked for and a person has to decide (step 7.1), the longest waiting first. */
export function listApprovalsToDecide(db: Executor, workspaceId: string) {
  return db
    .select({
      id: approvals.id,
      action: approvals.action,
      agentName: agents.name,
      incidentId: incidents.id,
      incidentTitle: incidents.title,
    })
    .from(approvals)
    .innerJoin(incidents, eq(incidents.id, approvals.incidentId))
    .innerJoin(agents, eq(agents.id, approvals.requestedByAgentId))
    .where(
      and(
        eq(approvals.workspaceId, workspaceId),
        eq(approvals.status, "pending"),
      ),
    )
    .orderBy(asc(approvals.createdAt), asc(approvals.id));
}

// The latest rows of each kind. `exceptId`: an incident shown elsewhere on the page. IS DISTINCT
// FROM, because a solution may have no incident, and NULL <> x is not true.
const notOf = (column: AnyColumn, exceptId: string | undefined) =>
  exceptId ? sql`${column} IS DISTINCT FROM ${exceptId}` : undefined;

/** The latest incidents opened, by when they were added here (not when they started). */
export function latestIncidents(
  db: Executor,
  workspaceId: string,
  limit: number,
  exceptId?: string,
) {
  const on = writerJoins(
    author,
    incidents.createdByUserId,
    incidents.createdByAgentId,
  );
  return db
    .select({
      id: incidents.id,
      at: incidents.createdAt,
      text: sql<string>`left(${incidents.description}, ${EXCERPT})`,
      incidentId: incidents.id,
      incidentTitle: incidents.title,
      ...authorFields(
        author,
        incidents.createdByUserId,
        incidents.createdByAgentId,
      ),
    })
    .from(incidents)
    .leftJoin(author.user, on.user)
    .leftJoin(author.agent, on.agent)
    .where(
      and(
        eq(incidents.workspaceId, workspaceId),
        notOf(incidents.id, exceptId),
      ),
    )
    .orderBy(desc(incidents.createdAt), desc(incidents.id))
    .limit(limit);
}

export function latestTimelineEvents(
  db: Executor,
  workspaceId: string,
  limit: number,
  exceptId?: string,
) {
  const on = writerJoins(
    author,
    timelineEvents.createdByUserId,
    timelineEvents.createdByAgentId,
  );
  return db
    .select({
      id: timelineEvents.id,
      at: timelineEvents.createdAt,
      eventType: timelineEvents.eventType,
      text: sql<string>`left(${timelineEvents.body}, ${EXCERPT})`,
      incidentId: incidents.id,
      incidentTitle: incidents.title,
      ...authorFields(
        author,
        timelineEvents.createdByUserId,
        timelineEvents.createdByAgentId,
      ),
    })
    .from(timelineEvents)
    .innerJoin(incidents, eq(incidents.id, timelineEvents.incidentId))
    .leftJoin(author.user, on.user)
    .leftJoin(author.agent, on.agent)
    .where(
      and(
        eq(timelineEvents.workspaceId, workspaceId),
        notOf(timelineEvents.incidentId, exceptId),
      ),
    )
    .orderBy(desc(timelineEvents.createdAt), desc(timelineEvents.id))
    .limit(limit);
}

export function latestFindings(
  db: Executor,
  workspaceId: string,
  limit: number,
  exceptId?: string,
) {
  const on = writerJoins(
    author,
    findings.createdByUserId,
    findings.createdByAgentId,
  );
  return db
    .select({
      id: findings.id,
      at: findings.createdAt,
      findingKind: findings.kind,
      text: sql<string>`left(${findings.statement}, ${EXCERPT})`,
      incidentId: incidents.id,
      incidentTitle: incidents.title,
      ...authorFields(
        author,
        findings.createdByUserId,
        findings.createdByAgentId,
      ),
    })
    .from(findings)
    .innerJoin(incidents, eq(incidents.id, findings.incidentId))
    .leftJoin(author.user, on.user)
    .leftJoin(author.agent, on.agent)
    .where(
      and(
        eq(findings.workspaceId, workspaceId),
        notOf(findings.incidentId, exceptId),
      ),
    )
    .orderBy(desc(findings.createdAt), desc(findings.id))
    .limit(limit);
}

/** The latest solutions recorded. Their incident is optional. */
export function latestSolutions(
  db: Executor,
  workspaceId: string,
  limit: number,
  exceptId?: string,
) {
  const on = writerJoins(
    author,
    solutions.createdByUserId,
    solutions.createdByAgentId,
  );
  return db
    .select({
      id: solutions.id,
      at: solutions.createdAt,
      text: solutions.title,
      incidentId: incidents.id,
      incidentTitle: incidents.title,
      ...authorFields(
        author,
        solutions.createdByUserId,
        solutions.createdByAgentId,
      ),
    })
    .from(solutions)
    .leftJoin(incidents, eq(incidents.id, solutions.incidentId))
    .leftJoin(author.user, on.user)
    .leftJoin(author.agent, on.agent)
    .where(
      and(
        eq(solutions.workspaceId, workspaceId),
        notOf(solutions.incidentId, exceptId),
      ),
    )
    .orderBy(desc(solutions.createdAt), desc(solutions.id))
    .limit(limit);
}
