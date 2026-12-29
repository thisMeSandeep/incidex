// The one way to add a tool, so that every call goes through the same steps in this order:
// who is calling, rate limit, arguments, the work, agent presence, errors as text the agent
// can act on, and an entry in the audit log.
import {
  type Actor,
  type Idempotency,
  recordAgentActivity,
} from "@incidex/core";
import type { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import type { z } from "zod";
import {
  admit,
  advertised,
  type Caller,
  type McpContext,
  parseArguments,
} from "../admit";
import { failure, success } from "../result";

interface ToolConfig<S extends z.ZodObject> {
  name: string;
  title: string;
  description: string;
  input: S;
  /**
   * The incident this call was about, to show the agent there (step 4.6). By default the
   * input's `incidentId`; a call about no single incident (list_incidents) shows nowhere.
   */
  incidentOf?: (input: z.output<S>, result: unknown) => string | undefined;
}

/** A finished call: what goes back to the agent, and whether an earlier call made it. */
interface Done {
  value: unknown;
  replayed?: boolean;
}

export function defineReadTool<S extends z.ZodObject>(
  server: McpServer,
  context: McpContext,
  config: ToolConfig<S>,
  run: (actor: Actor, input: z.output<S>) => Promise<unknown>,
): void {
  define(server, context, config, false, async ({ actor }, input) => ({
    value: await run(actor, input),
  }));
}

/** A write runs once per idempotencyKey, which its schema must require. */
export function defineWriteTool<
  S extends z.ZodObject<{ idempotencyKey: z.ZodType<string> }>,
>(
  server: McpServer,
  context: McpContext,
  config: ToolConfig<S>,
  run: (
    actor: Actor,
    input: Omit<z.output<S>, "idempotencyKey">,
    idempotency: Idempotency,
  ) => Promise<unknown>,
): void {
  define(server, context, config, true, async ({ actor, tokenId }, args) => {
    const { idempotencyKey: key, ...input } = args;
    let replayed = false;
    const onReplay = () => {
      replayed = true;
    };
    const value = await run(actor, input, {
      tokenId,
      key: key as string,
      onReplay,
    });
    return { value, replayed };
  });
}

// So that an agent that reused a key by mistake can notice.
const REPLAYED =
  "This idempotencyKey was used before, so nothing new was written: the result above is the first call's, and may have changed since. If you meant a new action, call again with a new key.";

function define<S extends z.ZodObject>(
  server: McpServer,
  context: McpContext,
  { name, title, description, input, incidentOf = incidentIdOf }: ToolConfig<S>,
  isWrite: boolean,
  run: (caller: Caller, input: z.output<S>) => Promise<Done>,
): void {
  server.registerTool(
    name,
    {
      title,
      description,
      inputSchema: advertised(input),
      annotations: {
        readOnlyHint: !isWrite,
        // Agents add; nothing is deleted, and a status change keeps the old one in the timeline.
        destructiveHint: false,
        // For a write: the same call with the same idempotencyKey has no further effect.
        idempotentHint: true,
        // Only Incidex's own data.
        openWorldHint: false,
      },
    },
    async (args: unknown) => {
      try {
        return await admit(
          context,
          { kind: "tool", name, input: args },
          async (caller, audit) => {
            const parsed = parseArguments(input, args);
            const { value, replayed } = await run(caller, parsed);
            // Only after it succeeded: a failed call (another workspace's incident is NotFound)
            // shows the agent nowhere. Not awaited: presence never delays or fails the call.
            const incidentId = incidentOf(parsed, value);
            if (incidentId) void recordAgentActivity(caller.actor, incidentId);
            audit.incidentId = incidentId;
            audit.replayed = replayed;
            const result: CallToolResult = success(value);
            if (replayed) result.content.push({ type: "text", text: REPLAYED });
            return result;
          },
        );
      } catch (error) {
        return failure(error, { isWrite });
      }
    },
  );
}

function incidentIdOf(input: unknown): string | undefined {
  const id = (input as { incidentId?: unknown }).incidentId;
  return typeof id === "string" ? id : undefined;
}
