// Shared by the tool files (one per domain).
import type { Actor, Idempotency } from "@incidex/core";
import {
  agentInstantSchema,
  idempotencyKeySchema,
  incidentIdSchema,
} from "@incidex/shared";
import type { CallToolResult } from "@modelcontextprotocol/server";
import { toolResult } from "../result";

/** Who is calling, and with which token. */
export interface Caller {
  actor: Actor;
  tokenId: string;
}

/** Asked on every tool call, so a revoked token stops working at once. */
export type GetCaller = () => Promise<Caller>;

export const readOnly = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  // Only Incidex's own data.
  openWorldHint: false,
};

export const write = {
  readOnlyHint: false,
  // Agents add; nothing is deleted, and a status change keeps the old status in the timeline.
  destructiveHint: false,
  // The same call with the same idempotencyKey has no further effect.
  idempotentHint: true,
  openWorldHint: false,
};

// Arguments several tools take. Validation is the shared schemas' (CLAUDE.md rule 3); the
// descriptions, which are the agent's documentation, are added here.
export const incidentId = incidentIdSchema.shape.incidentId.describe(
  "The incident's id (a UUID), from list_incidents or create_incident.",
);

export const idempotencyKey = idempotencyKeySchema.describe(
  "Names this one action, so that retrying it does not do it twice. Make it unique: say what the action is and add the date and time, like add-finding-pool-size-2026-11-30T14:05:12Z. Use a new key for every new action. If a call fails or times out, repeat it with the same key and the same arguments.",
);

export const instant = (description: string) =>
  agentInstantSchema
    .optional()
    .describe(
      `${description} ISO 8601 with a time zone, like 2026-11-30T14:05:00Z. Not in the future.`,
    );

/**
 * Runs a write once per idempotency key. On a retry, the result is the first call's, and a
 * second text block says that nothing new was written, so an agent that reused a key by
 * mistake can notice.
 */
export async function writeResult<I extends { idempotencyKey: string }>(
  getCaller: GetCaller,
  { idempotencyKey: key, ...input }: I,
  run: (
    actor: Actor,
    input: Omit<I, "idempotencyKey">,
    idempotency: Idempotency,
  ) => Promise<unknown>,
): Promise<CallToolResult> {
  let replayed = false;
  const result = await toolResult(async () => {
    const { actor, tokenId } = await getCaller();
    const onReplay = () => {
      replayed = true;
    };
    return run(actor, input, { tokenId, key, onReplay });
  });
  if (!replayed) return result;
  const note =
    "This idempotencyKey was used before, so nothing new was written: the result above is the first call's, and may have changed since. If you meant a new action, call again with a new key.";
  return {
    ...result,
    content: [...result.content, { type: "text", text: note }],
  };
}
