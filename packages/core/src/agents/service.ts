import {
  type AgentTokenScope,
  agentIdSchema,
  agentTokenIdSchema,
  agentTokenSchema,
  createAgentSchema,
  createAgentTokenSchema,
  type MemberRole,
} from "@incidex/shared";
import { type Actor, assertCan } from "../actor";
import { getDb } from "../db";
import { Conflict, NotFound, Unauthenticated } from "../errors";
import { hashToken, newToken } from "../secrets";
import { parse } from "../validate";
import * as agentsData from "./data";

// Admins and responders create agents and their tokens (docs/06-data-model.md §4.4, §4.8). A token works
// until it is revoked or expires, or its agent is disabled (step 7.3); it does not depend on the person who made it staying in the workspace.

/** What each scope lets an agent do, as the member role with the same permissions. */
const ROLE_OF_SCOPE: Record<AgentTokenScope, MemberRole> = {
  read: "viewer",
  read_write: "responder",
};

// Recording every use would turn every read into a write. The SQL checks this again.
const TOUCH_INTERVAL_MS = 60_000;

/** Sets up an agent. A person names it; the agent never names itself. */
export async function createAgent(actor: Actor, input: unknown) {
  const { name } = parse(createAgentSchema, input);
  assertCan(actor, "agents.manage");
  try {
    return await agentsData.insertAgent(getDb(), {
      workspaceId: actor.workspaceId,
      name,
      createdByUserId: actor.id,
    });
  } catch (error) {
    if (isNameTaken(error)) {
      throw new Conflict(
        "AGENT_NAME_TAKEN",
        `There is already an agent named "${name}" in this workspace.`,
      );
    }
    throw error;
  }
}

export async function listAgents(actor: Actor) {
  assertCan(actor, "agents.manage");
  return agentsData.listAgents(getDb(), actor.workspaceId);
}

/**
 * Stops an agent: none of its tokens work from their next use on, until it is enabled. What it
 * wrote stays. Doing it again changes nothing.
 */
export function disableAgent(actor: Actor, input: unknown) {
  return setDisabled(actor, input, true);
}

/** Its tokens work again, except the revoked and expired ones. */
export function enableAgent(actor: Actor, input: unknown) {
  return setDisabled(actor, input, false);
}

async function setDisabled(actor: Actor, input: unknown, disabled: boolean) {
  const { agentId } = parse(agentIdSchema, input);
  assertCan(actor, "agents.manage");
  const agent = await agentsData.setDisabled(
    getDb(),
    actor.workspaceId,
    agentId,
    disabled,
  );
  if (!agent) throw new NotFound("Agent");
  return agent;
}

/**
 * Creates a token for an agent. `token` is returned here and never again: only its hash is
 * stored. A lost token is replaced by creating another and revoking the old one.
 */
export async function createAgentToken(actor: Actor, input: unknown) {
  const { agentId, scope, label, expiresInDays } = parse(
    createAgentTokenSchema,
    input,
  );
  assertCan(actor, "agents.manage");

  const db = getDb();
  const agent = await agentsData.findAgent(db, actor.workspaceId, agentId);
  if (!agent) throw new NotFound("Agent");
  // Disabled a moment later, the token is made and refused: that is checked on every use.
  if (agent.disabledAt) {
    throw new Conflict(
      "AGENT_DISABLED",
      `${agent.name} is disabled, so a new token would not work. Enable it first.`,
    );
  }
  const token = `inx_${newToken()}`;
  const { id, expiresAt } = await agentsData.insertAgentToken(
    db,
    {
      workspaceId: actor.workspaceId,
      agentId,
      tokenHash: hashToken(token),
      scope,
      createdByUserId: actor.id,
      label,
    },
    expiresInDays,
  );
  return { id, token, scope, expiresAt, agentName: agent.name };
}

/** Every token of the workspace, revoked ones too. Never the tokens themselves. */
export async function listAgentTokens(actor: Actor) {
  assertCan(actor, "agents.manage");
  return agentsData.listAgentTokens(getDb(), actor.workspaceId);
}

/** Stops a token from working, from its next use on. Revoking it again changes nothing. */
export async function revokeAgentToken(actor: Actor, input: unknown) {
  const { tokenId } = parse(agentTokenIdSchema, input);
  assertCan(actor, "agents.manage");
  const revoked = await agentsData.revokeToken(
    getDb(),
    actor.workspaceId,
    tokenId,
  );
  if (!revoked) throw new NotFound("Token");
  return revoked;
}

/**
 * Proves who an agent is and builds its actor. Called on every request (nothing is cached),
 * so revoking a token takes effect on the next one. A wrong, malformed and revoked token all
 * get the same Unauthenticated; an expired one and a disabled agent's say so, which only whoever
 * holds the real token can learn. A database problem is a different error, so that a caller
 * never takes an outage for a bad token.
 */
export async function authenticateAgentToken(token: unknown) {
  // Checking the shape first keeps junk away from the database.
  const parsed = agentTokenSchema.safeParse(token);
  if (!parsed.success) throw invalidToken();

  const db = getDb();
  const found = await agentsData.findTokenByHash(db, hashToken(parsed.data));
  if (!found || found.revokedAt) throw invalidToken();
  if (found.expired) {
    throw new Unauthenticated(
      "This agent token has expired. Ask an admin or a responder of the workspace for a new one.",
    );
  }
  if (found.agentDisabledAt) {
    throw new Unauthenticated(
      "This agent is disabled. Ask an admin or a responder of the workspace to enable it.",
    );
  }

  if (
    !found.lastUsedAt ||
    found.lastUsedAt.getTime() < Date.now() - TOUCH_INTERVAL_MS
  ) {
    try {
      await agentsData.touchToken(db, found.workspaceId, found.id);
    } catch (error) {
      // Bookkeeping: it must not fail the call.
      console.error("Could not record agent token use", error);
    }
  }

  const actor: Actor = {
    type: "agent",
    id: found.agentId,
    workspaceId: found.workspaceId,
    role: ROLE_OF_SCOPE[found.scope],
  };
  return {
    tokenId: found.id,
    scope: found.scope,
    agent: { id: found.agentId, name: found.agentName },
    workspace: { name: found.workspaceName },
    actor,
  };
}

function invalidToken() {
  return new Unauthenticated(
    "This agent token is not valid: it is wrong, or it was revoked. Ask an admin or a responder of the workspace for a new one.",
  );
}

/** Postgres error 23505 on the name index. Drizzle wraps the pg error in `cause`. */
function isNameTaken(error: unknown): boolean {
  const pg = (error as { cause?: { code?: string; constraint?: string } })
    .cause;
  return pg?.code === "23505" && pg.constraint === "agents_workspace_name_key";
}
