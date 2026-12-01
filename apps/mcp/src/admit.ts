// The first steps of every tool call, resource read and prompt: who is calling, rate limit,
// arguments. Nothing may be answered from the database without them.
import type { Actor } from "@incidex/core";
import type { z } from "zod";
import type { RateLimiter } from "./rate-limit";
import { invalidArguments, TooManyCalls } from "./result";

/** Who is calling, and with which token. */
export interface Caller {
  actor: Actor;
  tokenId: string;
}

export interface McpContext {
  /** Asked on every call, so a revoked token stops working at once. */
  getCaller: () => Promise<Caller>;
  /** Outlives the McpServer, which over HTTP exists for one request only. */
  limiter: RateLimiter;
}

/** The caller, if they may make another call now. */
export async function admit({
  getCaller,
  limiter,
}: McpContext): Promise<Caller> {
  const caller = await getCaller();
  const { allowed, retryAfterSeconds } = await limiter.take(caller.tokenId);
  if (!allowed) throw new TooManyCalls(limiter.description, retryAfterSeconds);
  return caller;
}

export function parseArguments<S extends z.ZodObject>(
  schema: S,
  args: unknown,
): z.output<S> {
  const parsed = schema.safeParse(args);
  if (!parsed.success) {
    throw invalidArguments(parsed.error, Object.keys(schema.shape));
  }
  return parsed.data;
}

/**
 * The schema clients see, without the SDK checking it. The SDK would answer invalid arguments
 * before our code runs: an agent looping on a bad call would never reach the rate limit, and
 * the messages would be the SDK's.
 */
export function advertised<S extends z.ZodObject>(schema: S) {
  return {
    "~standard": {
      ...schema["~standard"],
      validate: (value: unknown) => ({ value }),
    },
  };
}
