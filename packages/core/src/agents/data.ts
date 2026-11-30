// Agent queries (CLAUDE.md rule 8): SQL only, no permission checks.
import { agents, type Executor } from "@incidex/db";
import { eq } from "drizzle-orm";

/**
 * The agent with this id, in any workspace. An identity lookup, like finding a user by
 * session: the workspace is what it returns, so there is none to filter by yet.
 */
export async function findAgent(db: Executor, agentId: string) {
  const [row] = await db
    .select({
      id: agents.id,
      name: agents.name,
      workspaceId: agents.workspaceId,
    })
    .from(agents)
    .where(eq(agents.id, agentId));
  return row;
}
