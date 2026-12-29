// Agent and agent token queries (CLAUDE.md rule 8): SQL only, no actor, no permission checks.
import { agents, agentTokens, type Executor, workspaces } from "@incidex/db";
import type { AgentTokenScope } from "@incidex/shared";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";

export async function insertAgent(
  db: Executor,
  values: { workspaceId: string; name: string; createdByUserId: string },
) {
  const [row] = await db
    .insert(agents)
    .values(values)
    .returning({ id: agents.id, name: agents.name });
  if (!row) throw new Error("insert into agents returned no row");
  return row;
}

export async function findAgent(
  db: Executor,
  workspaceId: string,
  agentId: string,
) {
  const [row] = await db
    .select({
      id: agents.id,
      name: agents.name,
      disabledAt: agents.disabledAt,
    })
    .from(agents)
    .where(and(eq(agents.workspaceId, workspaceId), eq(agents.id, agentId)));
  return row;
}

/** Disables or enables it. Disabling again keeps the first time. Undefined if none matched. */
export async function setDisabled(
  db: Executor,
  workspaceId: string,
  agentId: string,
  disabled: boolean,
) {
  const [row] = await db
    .update(agents)
    .set({
      disabledAt: disabled ? sql`coalesce(${agents.disabledAt}, now())` : null,
    })
    .where(and(eq(agents.workspaceId, workspaceId), eq(agents.id, agentId)))
    .returning({
      id: agents.id,
      name: agents.name,
      disabledAt: agents.disabledAt,
    });
  return row;
}

export function listAgents(db: Executor, workspaceId: string) {
  return db
    .select({
      id: agents.id,
      name: agents.name,
      createdAt: agents.createdAt,
      disabledAt: agents.disabledAt,
    })
    .from(agents)
    .where(eq(agents.workspaceId, workspaceId))
    .orderBy(asc(sql`lower(${agents.name})`));
}

export async function insertAgentToken(
  db: Executor,
  values: {
    workspaceId: string;
    agentId: string;
    tokenHash: string;
    scope: AgentTokenScope;
    createdByUserId: string;
    label?: string;
  },
  expiresInDays?: number,
) {
  const [row] = await db
    .insert(agentTokens)
    .values({
      ...values,
      // By the database's clock, which is also the one that refuses it later.
      expiresAt: expiresInDays
        ? sql`now() + make_interval(days => ${expiresInDays})`
        : null,
    })
    .returning({ id: agentTokens.id, expiresAt: agentTokens.expiresAt });
  if (!row) throw new Error("insert into agent_tokens returned no row");
  return row;
}

/** Every token of the workspace, newest first. Never the hash. */
export function listAgentTokens(db: Executor, workspaceId: string) {
  return db
    .select({
      id: agentTokens.id,
      agentId: agents.id,
      agentName: agents.name,
      label: agentTokens.label,
      scope: agentTokens.scope,
      createdAt: agentTokens.createdAt,
      expiresAt: agentTokens.expiresAt,
      lastUsedAt: agentTokens.lastUsedAt,
      revokedAt: agentTokens.revokedAt,
    })
    .from(agentTokens)
    .innerJoin(agents, eq(agents.id, agentTokens.agentId))
    .where(eq(agentTokens.workspaceId, workspaceId))
    .orderBy(desc(agentTokens.createdAt), desc(agentTokens.id));
}

/**
 * The token with this hash, its agent and workspace, whether it still works or not. An identity lookup, like a session:
 * the workspace is what it returns, so there is none to filter by yet.
 */
export async function findTokenByHash(db: Executor, tokenHash: string) {
  const [row] = await db
    .select({
      id: agentTokens.id,
      workspaceId: agentTokens.workspaceId,
      workspaceName: workspaces.name,
      agentId: agents.id,
      agentName: agents.name,
      agentDisabledAt: agents.disabledAt,
      scope: agentTokens.scope,
      lastUsedAt: agentTokens.lastUsedAt,
      revokedAt: agentTokens.revokedAt,
      expired: sql<boolean>`coalesce(${agentTokens.expiresAt} <= now(), false)`,
    })
    .from(agentTokens)
    .innerJoin(agents, eq(agents.id, agentTokens.agentId))
    .innerJoin(workspaces, eq(workspaces.id, agentTokens.workspaceId))
    .where(eq(agentTokens.tokenHash, tokenHash));
  return row;
}

/** Records that the token was used now, unless that was recorded within the last minute. */
export async function touchToken(
  db: Executor,
  workspaceId: string,
  tokenId: string,
) {
  await db
    .update(agentTokens)
    .set({ lastUsedAt: sql`now()` })
    .where(
      and(
        eq(agentTokens.workspaceId, workspaceId),
        eq(agentTokens.id, tokenId),
        sql`(${agentTokens.lastUsedAt} IS NULL OR ${agentTokens.lastUsedAt} < now() - interval '1 minute')`,
      ),
    );
}

/** Revokes the token, keeping the first time if it already was. Undefined if none matched. */
export async function revokeToken(
  db: Executor,
  workspaceId: string,
  tokenId: string,
) {
  const [row] = await db
    .update(agentTokens)
    .set({ revokedAt: sql`coalesce(${agentTokens.revokedAt}, now())` })
    .where(
      and(
        eq(agentTokens.workspaceId, workspaceId),
        eq(agentTokens.id, tokenId),
      ),
    )
    .returning({ id: agentTokens.id, revokedAt: agentTokens.revokedAt });
  return row;
}

/** The names of these agents, only those in this workspace (agent presence, step 4.6). */
export async function findAgentNames(
  db: Executor,
  workspaceId: string,
  agentIds: string[],
) {
  if (agentIds.length === 0) return [];
  return db
    .select({ id: agents.id, name: agents.name })
    .from(agents)
    .where(
      and(eq(agents.workspaceId, workspaceId), inArray(agents.id, agentIds)),
    );
}
