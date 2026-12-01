// Arguments several tools take. Validation is the shared schemas' (CLAUDE.md rule 3); the
// descriptions, which are the agent's documentation, are added here.
import {
  agentIncidentIdSchema,
  agentInstantSchema,
  idempotencyKeySchema,
} from "@incidex/shared";

export const incidentId = agentIncidentIdSchema.describe(
  "The incident's id (a UUID), from list_incidents or create_incident.",
);

export const idempotencyKey = idempotencyKeySchema.describe(
  "Names this one action, so that retrying it does not do it twice. Make it unique, also among your other sessions: say what the action is about and end it with 8 random letters and digits of your own, like add-finding-pool-size-XXXXXXXX. Use a new key for every new action. If a call fails or times out, repeat it with the same key and the same arguments.",
);

export const instant = (description: string) =>
  agentInstantSchema
    .optional()
    .describe(
      `${description} ISO 8601 with a time zone, like 2026-11-30T14:05:00Z. Not in the future.`,
    );
