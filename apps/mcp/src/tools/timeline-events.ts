import { addTimelineEvent } from "@incidex/core";
import { addTimelineEventSchema } from "@incidex/shared";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  type GetCaller,
  idempotencyKey,
  incidentId,
  instant,
  write,
  writeResult,
} from "./common";

const { eventType, body } = addTimelineEventSchema.shape;
const addInput = z.strictObject({
  incidentId,
  eventType: eventType.describe(
    "detection: how the problem was noticed (an alert, a failing test). action: something someone did (a deploy, a rollback, a restart). finding: a fact observed. communication: someone was told.",
  ),
  body: body.describe(
    "What happened, as one fact: 'Rolled back checkout-api to v2.13'.",
  ),
  occurredAt: instant(
    "When it happened, which can be before the incident started. Leave out for now.",
  ),
  idempotencyKey,
});

export function registerTimelineEventTools(
  server: McpServer,
  getCaller: GetCaller,
): void {
  server.registerTool(
    "add_timeline_event",
    {
      title: "Add timeline event",
      description:
        "Record something that happened during an incident, with its time. For what you think the cause is, use add_finding; for work left to do, add_action_item. Status changes are recorded automatically. Returns the event as JSON.",
      inputSchema: addInput,
      annotations: write,
    },
    (input) => writeResult(getCaller, input, addTimelineEvent),
  );
}
