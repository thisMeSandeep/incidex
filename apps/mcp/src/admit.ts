// Around every tool call, resource read and prompt: who is calling, the rate limit, and the audit
// log (step 7.2). Nothing may be answered from the database without it.
import { type Actor, CoreError, recordAgentCall } from "@incidex/core";
import type { AgentTokenScope, AuditKind, AuditOutcome } from "@incidex/shared";
import type { z } from "zod";
import type { RateLimiter } from "./rate-limit";
import { invalidArguments, TooManyCalls } from "./result";

/** Who is calling, and with which token. */
export interface Caller {
  actor: Actor;
  tokenId: string;
}

/** Who is connected, by name: for the instructions an agent reads when it connects. */
export interface Identity {
  scope: AgentTokenScope;
  agent: { name: string };
  workspace: { name: string };
}

export interface McpContext {
  /** Asked on every call, so a revoked token stops working at once. */
  getCaller: () => Promise<Caller>;
  /** Outlives the McpServer, which over HTTP exists for one request only. */
  limiter: RateLimiter;
}

/** What the work can add to the call's entry in the audit log. */
export interface CallNotes {
  incidentId?: string;
  /** An earlier call's result was returned, and nothing written. */
  replayed?: boolean;
}

/**
 * Runs a call if the caller may make one now, and records how it ended, also when it failed. The
 * only way to learn who is calling, so no call can skip the limit or the log. An invalid token is
 * not recorded: it belongs to no workspace.
 */
export async function admit<T>(
  { getCaller, limiter }: McpContext,
  call: { kind: AuditKind; name: string; input: unknown },
  run: (caller: Caller, notes: CallNotes) => Promise<T>,
): Promise<T> {
  const started = performance.now();
  const caller = await getCaller();
  const notes: CallNotes = {};
  // Waited for: over stdio the process may end as soon as the answer is out.
  const record = (
    outcome: AuditOutcome,
    more: { error?: string; incidentId?: string },
  ) =>
    recordAgentCall(caller.actor, {
      ...call,
      ...more,
      tokenId: caller.tokenId,
      outcome,
      durationMs: performance.now() - started,
    });
  try {
    const { allowed, retryAfterSeconds } = await limiter.take(caller.tokenId);
    if (!allowed) {
      throw new TooManyCalls(limiter.description, retryAfterSeconds);
    }
    const result = await run(caller, notes);
    await record(notes.replayed ? "replayed" : "ok", {
      incidentId: notes.incidentId,
    });
    return result;
  } catch (error) {
    const expected =
      error instanceof CoreError || error instanceof TooManyCalls;
    await record(error instanceof TooManyCalls ? "limited" : "error", {
      // Anything else can hold SQL. It goes to the server's log (result.ts).
      error: expected ? error.message : "A problem on Incidex's side.",
    });
    throw error;
  }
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
