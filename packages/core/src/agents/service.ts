import { agentIdSchema } from "@incidex/shared";
import type { Actor } from "../actor";
import { getDb } from "../db";
import { NotFound } from "../errors";
import * as agentsData from "./data";

/**
 * Resolves an agent id into the actor for one call. Not authentication: whoever calls this
 * vouches for the id. In step 3.1 that is the local stdio server, started by someone who
 * already holds DATABASE_URL; step 3.2 authenticates remote agents with tokens instead.
 *
 * The role is viewer, because an id carries no scope and the first tools only read. A token's
 * scope decides it from step 3.2.
 */
export async function getAgentContext(input: unknown) {
  const parsed = agentIdSchema.safeParse(input);
  if (!parsed.success) throw new NotFound("Agent");
  const agent = await agentsData.findAgent(getDb(), parsed.data.agentId);
  if (!agent) throw new NotFound("Agent");

  const actor: Actor = {
    type: "agent",
    id: agent.id,
    workspaceId: agent.workspaceId,
    role: "viewer",
  };
  return { agent: { id: agent.id, name: agent.name }, actor };
}
