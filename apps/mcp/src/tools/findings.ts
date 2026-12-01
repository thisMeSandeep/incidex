import { addFinding } from "@incidex/core";
import { addFindingSchema } from "@incidex/shared";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { McpContext } from "../admit";
import { idempotencyKey, incidentId } from "./common";
import { defineWriteTool } from "./define";

const { kind, statement, confidence, evidence } = addFindingSchema.shape;
const addInput = z.strictObject({
  incidentId,
  kind: kind.describe(
    "hypothesis: a possible cause. root_cause: the cause, shown by evidence.",
  ),
  statement: statement.describe(
    "The claim, in a sentence or two: 'v2.14 lowered the pool to 10 connections; peak traffic exhausts it'.",
  ),
  confidence: confidence.describe("How sure you are, honestly."),
  evidence: evidence.describe(
    "What supports it: log lines, a diff, a file and line, test output. Leave out secrets and personal data.",
  ),
  idempotencyKey,
});

export function registerFindingTools(
  server: McpServer,
  context: McpContext,
): void {
  defineWriteTool(
    server,
    context,
    {
      name: "add_finding",
      title: "Add finding",
      description:
        "Record a claim about the cause of an incident (a hypothesis or the root cause), with how sure you are and the evidence. Add it when you first suspect it, as a hypothesis with low confidence; people can correct it. Returns the finding as JSON.",
      input: addInput,
    },
    addFinding,
  );
}
