// The one way to add a tool, so that every call goes through the same steps in this order:
// who is calling, rate limit, arguments, the work, errors as text the agent can act on.
import type { Actor, Idempotency } from "@incidex/core";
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
}

export function defineReadTool<S extends z.ZodObject>(
  server: McpServer,
  context: McpContext,
  config: ToolConfig<S>,
  run: (actor: Actor, input: z.output<S>) => Promise<unknown>,
): void {
  define(server, context, config, false, async ({ actor }, input) =>
    success(await run(actor, input)),
  );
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
    const result = success(
      await run(actor, input, { tokenId, key: key as string, onReplay }),
    );
    if (replayed) result.content.push({ type: "text", text: REPLAYED });
    return result;
  });
}

// So that an agent that reused a key by mistake can notice.
const REPLAYED =
  "This idempotencyKey was used before, so nothing new was written: the result above is the first call's, and may have changed since. If you meant a new action, call again with a new key.";

function define<S extends z.ZodObject>(
  server: McpServer,
  context: McpContext,
  { name, title, description, input }: ToolConfig<S>,
  isWrite: boolean,
  run: (caller: Caller, input: z.output<S>) => Promise<CallToolResult>,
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
        const caller = await admit(context);
        return await run(caller, parseArguments(input, args));
      } catch (error) {
        return failure(error, { isWrite });
      }
    },
  );
}
