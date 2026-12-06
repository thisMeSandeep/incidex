// Results and errors, as the agent reads them. An error says what to do next.
import { CoreError, NotFound, ValidationFailed } from "@incidex/core";
import {
  type CallToolResult,
  ProtocolError,
  ProtocolErrorCode,
  ResourceNotFoundError,
} from "@modelcontextprotocol/server";
import type { z } from "zod";

/** A value as a tool result. Dates become ISO strings. */
export function success(value: unknown): CallToolResult {
  return text(JSON.stringify(value));
}

/** Over the rate limit. Thrown before anything is done. */
export class TooManyCalls extends Error {
  constructor(allowance: string, retryAfterSeconds: number) {
    super(
      `Too many calls: this token may make ${allowance}. Nothing was done. Wait ${retryAfterSeconds} second${retryAfterSeconds === 1 ? "" : "s"}, then call again. If you are repeating the same call, stop and rethink.`,
    );
  }
}

/** A thrown error as a tool result. */
export function failure(
  error: unknown,
  { isWrite }: { isWrite: boolean },
): CallToolResult {
  return { ...text(messageFor(error, isWrite)), isError: true };
}

/**
 * A thrown error from a resource or a prompt, which have no error results: they fail with a
 * protocol error. With `uri`, a missing incident is the protocol's own "no such resource".
 */
export function protocolFailure(error: unknown, uri?: string): ProtocolError {
  const message = messageFor(error, false);
  if (error instanceof NotFound && uri !== undefined) {
    return new ResourceNotFoundError(uri, message);
  }
  const wrongInput =
    error instanceof ValidationFailed || error instanceof NotFound;
  return new ProtocolError(
    wrongInput
      ? ProtocolErrorCode.InvalidParams
      : ProtocolErrorCode.InternalError,
    message,
  );
}

/**
 * What the caller reads. Errors are never left to the SDK, which would send any error's message
 * to the model: an unexpected one (a failed query) contains SQL, so it goes to the log only. A
 * CoreError's message is written for the caller.
 */
function messageFor(error: unknown, isWrite: boolean): string {
  if (error instanceof ValidationFailed) return badInput(error.fieldErrors);
  if (error instanceof NotFound) {
    // The same for an unknown id and another workspace's: nothing about others leaks.
    return error.entity === "Solution"
      ? `${error.message}. Check the id: it is in the solution:// address of a solution you can see.`
      : `${error.message}. Check the id: list_incidents shows the incidents you can see.`;
  }
  if (error instanceof CoreError || error instanceof TooManyCalls) {
    return error.message;
  }

  console.error("Unexpected error in an MCP call", error);
  return `Incidex could not handle this call because of a problem on its side, not with your input. ${
    isWrite
      ? "It may or may not have been saved: try again in a minute with the same idempotencyKey and the same arguments, which can't save it twice."
      : "Try again in a minute."
  } If it keeps failing, tell the person you are working with.`;
}

/** Arguments that failed the schema: every problem, not just the first. */
export function invalidArguments(
  error: z.ZodError,
  allowed: string[],
): ValidationFailed {
  const problems: Record<string, string> = {};
  for (const issue of error.issues) {
    if (issue.code === "unrecognized_keys") {
      // A key can be as long as the request; do not send all of that back.
      const names = issue.keys.slice(0, 5).map((k) => k.slice(0, 50));
      problems[names.join(", ")] =
        `unknown argument. Allowed: ${allowed.join(", ")}`;
    } else {
      // The argument's name only: "severity.0" would puzzle a caller that sent one value.
      const field = String(issue.path[0] ?? "arguments");
      problems[field] ??= issue.message;
    }
  }
  return new ValidationFailed(problems);
}

function badInput(problems: Record<string, string>): string {
  const lines = Object.entries(problems).map(
    ([field, message]) => `- ${field}: ${message}`,
  );
  return `Nothing was done. Fix these arguments and call again:\n${lines.join("\n")}`;
}

function text(value: string): CallToolResult {
  return { content: [{ type: "text", text: value }] };
}
