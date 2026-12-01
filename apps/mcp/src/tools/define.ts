// The one way to add a tool, so that every call goes through the same steps in this order:
// who is calling, rate limit, arguments, the work, errors as text the agent can act on.
import type { Actor, Idempotency } from "@incidex/core";
import type { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import type { z } from "zod";
import type { RateLimiter } from "../rate-limit";
import { failure, invalidArguments, rateLimited, success } from "../result";

/** Who is calling, and with which token. */
export interface Caller {
  actor: Actor;
  tokenId: string;
}

export interface ToolContext {
  /** Asked on every tool call, so a revoked token stops working at once. */
  getCaller: () => Promise<Caller>;
  /** Outlives the McpServer, which over HTTP exists for one request only. */
  limiter: RateLimiter;
}

interface ToolConfig<S extends z.ZodObject> {
  name: string;
  title: string;
  description: string;
  input: S;
}

export function defineReadTool<S extends z.ZodObject>(
  server: McpServer,
  context: ToolContext,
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
  context: ToolContext,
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
  { getCaller, limiter }: ToolContext,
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
        const caller = await getCaller();
        const { allowed, retryAfterSeconds } = await limiter.take(
          caller.tokenId,
        );
        if (!allowed)
          return rateLimited(limiter.description, retryAfterSeconds);

        const parsed = input.safeParse(args);
        if (!parsed.success) {
          return invalidArguments(parsed.error, Object.keys(input.shape));
        }
        return await run(caller, parsed.data);
      } catch (error) {
        return failure(error, { isWrite });
      }
    },
  );
}

/**
 * The schema clients see, without the SDK checking it. The SDK would answer invalid arguments
 * before our code runs: an agent looping on a bad call would never reach the rate limit, and
 * the messages would be the SDK's.
 */
function advertised<S extends z.ZodObject>(schema: S) {
  return {
    "~standard": {
      ...schema["~standard"],
      validate: (value: unknown) => ({ value }),
    },
  };
}
