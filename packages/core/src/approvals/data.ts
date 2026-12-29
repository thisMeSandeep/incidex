// Approval queries (CLAUDE.md rule 8). Every function filters by workspace_id.
import {
  agents,
  approvals,
  type Executor,
  incidents,
  users,
} from "@incidex/db";
import type { ApprovalAction } from "@incidex/shared";
import { and, asc, desc, eq, ne, sql } from "drizzle-orm";

function selectApprovals(db: Executor) {
  return db
    .select({
      id: approvals.id,
      incidentId: approvals.incidentId,
      incidentTitle: incidents.title,
      incidentStatus: incidents.status,
      incidentSeverity: incidents.severity,
      action: approvals.action,
      reason: approvals.reason,
      status: approvals.status,
      agentId: approvals.requestedByAgentId,
      agentName: agents.name,
      decidedByName: users.name,
      decidedAt: approvals.decidedAt,
      decisionNote: approvals.decisionNote,
      createdAt: approvals.createdAt,
      updatedAt: approvals.updatedAt,
    })
    .from(approvals)
    .innerJoin(incidents, eq(incidents.id, approvals.incidentId))
    .innerJoin(agents, eq(agents.id, approvals.requestedByAgentId))
    .leftJoin(users, eq(users.id, approvals.decidedByUserId));
}

export async function insertApproval(
  db: Executor,
  values: {
    workspaceId: string;
    incidentId: string;
    action: ApprovalAction;
    reason: string;
    requestedByAgentId: string;
  },
) {
  const [row] = await db
    .insert(approvals)
    .values(values)
    .returning({ id: approvals.id });
  if (!row) throw new Error("insert into approvals returned no row");
  return row;
}

export async function findApproval(
  db: Executor,
  workspaceId: string,
  approvalId: string,
) {
  const [row] = await selectApprovals(db).where(
    and(eq(approvals.workspaceId, workspaceId), eq(approvals.id, approvalId)),
  );
  return row;
}

/** The incident's last request, decided or not. */
export async function findLatest(
  db: Executor,
  workspaceId: string,
  incidentId: string,
) {
  const [row] = await selectApprovals(db)
    .where(
      and(
        eq(approvals.workspaceId, workspaceId),
        eq(approvals.incidentId, incidentId),
      ),
    )
    .orderBy(desc(approvals.createdAt), desc(approvals.id))
    .limit(1);
  return row;
}

/** What waits for a person, the longest waiting first. `incidentId`: only on that incident. */
export function listPending(
  db: Executor,
  workspaceId: string,
  limit: number,
  incidentId?: string,
) {
  return selectApprovals(db)
    .where(
      and(
        eq(approvals.workspaceId, workspaceId),
        eq(approvals.status, "pending"),
        incidentId ? eq(approvals.incidentId, incidentId) : undefined,
      ),
    )
    .orderBy(asc(approvals.createdAt), asc(approvals.id))
    .limit(limit);
}

export function countPending(db: Executor, workspaceId: string) {
  return db.$count(
    approvals,
    and(
      eq(approvals.workspaceId, workspaceId),
      eq(approvals.status, "pending"),
    ),
  );
}

/** The latest decisions, superseded requests included. */
export function listDecided(db: Executor, workspaceId: string, limit: number) {
  return selectApprovals(db)
    .where(
      and(
        eq(approvals.workspaceId, workspaceId),
        ne(approvals.status, "pending"),
      ),
    )
    .orderBy(desc(approvals.decidedAt), desc(approvals.id))
    .limit(limit);
}

/** Decides a pending request. Undefined if it is decided already: only one caller wins. */
export async function decide(
  db: Executor,
  workspaceId: string,
  approvalId: string,
  decision: "approved" | "rejected",
  userId: string,
  note: string | undefined,
) {
  const [row] = await db
    .update(approvals)
    .set({
      status: decision,
      decidedByUserId: userId,
      decidedAt: sql`now()`,
      decisionNote: decision === "rejected" ? (note ?? null) : null,
      updatedAt: sql`now()`,
    })
    .where(
      and(
        eq(approvals.workspaceId, workspaceId),
        eq(approvals.id, approvalId),
        eq(approvals.status, "pending"),
      ),
    )
    .returning({ id: approvals.id });
  return row;
}

/** Closes what waits on the incident without a decision. Returns the ids. */
export async function supersedePending(
  db: Executor,
  workspaceId: string,
  incidentId: string,
) {
  const rows = await db
    .update(approvals)
    .set({
      status: "superseded",
      decidedAt: sql`now()`,
      updatedAt: sql`now()`,
    })
    .where(
      and(
        eq(approvals.workspaceId, workspaceId),
        eq(approvals.incidentId, incidentId),
        eq(approvals.status, "pending"),
      ),
    )
    .returning({ id: approvals.id });
  return rows.map((row) => row.id);
}

/** How many requests this agent made on the incident, decided ones included. */
export function countByAgent(
  db: Executor,
  workspaceId: string,
  incidentId: string,
  agentId: string,
) {
  return db.$count(
    approvals,
    and(
      eq(approvals.workspaceId, workspaceId),
      eq(approvals.incidentId, incidentId),
      eq(approvals.requestedByAgentId, agentId),
    ),
  );
}
