import type { Actor } from "./actor";
import { Conflict } from "./errors";

/**
 * Stops an agent that loops from burying an incident under its entries. People have no such
 * limit, so an agent can never stop one from writing. Not exact: calls running at the same
 * moment can each add one more, which does no harm.
 */
export async function assertRoom(
  actor: Actor,
  countWritten: () => Promise<number>,
  max: number,
  what: string,
): Promise<void> {
  if (actor.type !== "agent") return;
  if ((await countWritten()) >= max) {
    throw new Conflict(
      "AGENT_LIMIT",
      `You have added ${max} ${what} to this incident, the most an agent may add. Stop adding more and tell the person you are working with.`,
    );
  }
}
