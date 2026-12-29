// Audit log queries (CLAUDE.md rule 8). Rows are added and read; the database refuses the rest.
import { agents, auditLog, type Executor, incidents } from "@incidex/db";
import type { AuditKind, AuditOutcome } from "@incidex/shared";
import { and, asc, desc, eq, lt, sql } from "drizzle-orm";

export interface AuditValues {
  workspaceId: string;
  agentId: string;
  tokenId: string;
  incidentId?: string;
  kind: AuditKind;
  name: string;
  input: unknown;
  outcome: AuditOutcome;
  error?: string;
  durationMs: number;
}

export async function insertEntry(db: Executor, values: AuditValues) {
  await db.insert(auditLog).values({
    ...values,
    agentName: sql`(SELECT ${agents.name} FROM ${agents} WHERE ${agents.workspaceId} = ${values.workspaceId} AND ${agents.id} = ${values.agentId})`,
  });
}

/** Whether this token was already recorded as over its limit within the last minute. */
export async function limitedRecently(
  db: Executor,
  workspaceId: string,
  agentId: string,
  tokenId: string,
) {
  const [row] = await db
    .select({ id: auditLog.id })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.workspaceId, workspaceId),
        eq(auditLog.agentId, agentId),
        eq(auditLog.tokenId, tokenId),
        eq(auditLog.outcome, "limited"),
        sql`${auditLog.createdAt} > now() - interval '1 minute'`,
      ),
    )
    .limit(1);
  return Boolean(row);
}

export function listEntries(
  db: Executor,
  workspaceId: string,
  filters: {
    agentId?: string;
    name?: string;
    outcome?: AuditOutcome;
    before?: string;
    limit: number;
  },
) {
  const { agentId, name, outcome, before, limit } = filters;
  return db
    .select({
      id: auditLog.id,
      agentId: auditLog.agentId,
      agentName: auditLog.agentName,
      kind: auditLog.kind,
      name: auditLog.name,
      input: auditLog.input,
      outcome: auditLog.outcome,
      error: auditLog.error,
      durationMs: auditLog.durationMs,
      createdAt: auditLog.createdAt,
      // Set without a title: the incident was deleted since.
      incidentId: auditLog.incidentId,
      incidentTitle: incidents.title,
    })
    .from(auditLog)
    .leftJoin(
      incidents,
      and(
        eq(incidents.id, auditLog.incidentId),
        eq(incidents.workspaceId, auditLog.workspaceId),
      ),
    )
    .where(
      and(
        eq(auditLog.workspaceId, workspaceId),
        agentId ? eq(auditLog.agentId, agentId) : undefined,
        name ? eq(auditLog.name, name) : undefined,
        outcome ? eq(auditLog.outcome, outcome) : undefined,
        before ? lt(auditLog.id, before) : undefined,
      ),
    )
    .orderBy(desc(auditLog.id))
    .limit(limit);
}

/** The names that occur, for the filter. */
export async function listNames(db: Executor, workspaceId: string) {
  const rows = await db
    .selectDistinct({ name: auditLog.name })
    .from(auditLog)
    .where(eq(auditLog.workspaceId, workspaceId))
    .orderBy(asc(auditLog.name));
  return rows.map((row) => row.name);
}
