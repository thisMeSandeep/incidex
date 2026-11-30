import { createActionItem } from "@incidex/core";
import { createActionItemSchema } from "@incidex/shared";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  type GetCaller,
  idempotencyKey,
  incidentId,
  write,
  writeResult,
} from "./common";

const { title, ownerId, dueDate } = createActionItemSchema.shape;
const addInput = z.strictObject({
  incidentId,
  title: title.describe("The task: 'Add an alert on pool usage above 80%'."),
  ownerId: ownerId.describe(
    "The user id of the person who should do it, if you know it (a commanderId or ownerId from get_incident). An agent can't be an owner. Leave out for nobody yet.",
  ),
  dueDate: dueDate.describe(
    "The day it is due, like 2026-12-15. Leave out for none.",
  ),
  idempotencyKey,
});

export function registerActionItemTools(
  server: McpServer,
  getCaller: GetCaller,
): void {
  server.registerTool(
    "add_action_item",
    {
      title: "Add action item",
      description:
        "Add a follow-up task to an incident, for people to do. For something that has already happened, use add_timeline_event. Returns the action item as JSON.",
      inputSchema: addInput,
      annotations: write,
    },
    (input) => writeResult(getCaller, input, createActionItem),
  );
}
